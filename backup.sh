#!/bin/sh
# The restore wrapper uses the same Compose project, format and validation.
set -eu
umask 077
export MSYS2_ARG_CONV_EXCL='*'
cd "$(dirname "$0")"
mode=backup
if [ "$#" = 2 ] && [ "$1" = --restore ]; then
  mode=restore
  archive=$2
  [ -f "$archive" ] && [ -s "$archive" ] || { echo 'Archive missing or empty.' >&2; exit 1; }
elif [ "$#" != 0 ]; then
  echo 'Usage: sh backup.sh' >&2
  exit 1
fi
docker compose config -q
mkdir -p backups
mkdir backups/.maintenance || { echo 'Maintenance already in progress.' >&2; exit 1; }
restart=no
finish() {
  code=$?
  trap - EXIT HUP INT TERM
  if [ "$restart" = yes ]; then
    docker compose start web >&2 || code=1
  fi
  rmdir backups/.maintenance
  exit "$code"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM

# Only Node and tar from the normal Alpine web image are needed. The secret
# stays inside the one-off container. Never put its value in the command line.
program=$(cat <<'NODE'
const fs = require("node:fs")
const {spawn,execFileSync} = require("node:child_process")
const {once} = require("node:events")
const {pipeline} = require("node:stream/promises")
const {DatabaseSync} = require("node:sqlite")
const {createHmac,hkdfSync,randomBytes,createCipheriv,createDecipheriv} = require("node:crypto")
process.umask(0o077)
const master=fs.readFileSync("/run/secrets/master_key","utf8").trim()
if(!/^[a-f0-9]{64}$/i.test(master)) throw Error("Invalid master key")
const secret=Buffer.from(master,"hex")
const seal=createHmac("sha256",secret).update("prism-web-v2:production").digest("hex")
const magic=Buffer.from("PWB1")
const derive=iv=>hkdfSync("sha256",secret,iv,"prism-web/backup/v1",32)
function verify(dir,restore=false) {
  if(fs.readFileSync(dir+"/installation","utf8")!==seal) throw Error("Wrong installation or master key")
  if(!fs.lstatSync(dir+"/providers").isDirectory()) throw Error("Missing provider settings")
  for(const [name,tables] of [["auth",["users","sessions","links"]],["manuscripts",["papers","versions","blobs"]]]) {
    const file=dir+"/"+name+".sqlite"
    if(!fs.lstatSync(file).isFile()) throw Error("Missing database")
    const db=new DatabaseSync(file)
    try {
      db.exec("PRAGMA trusted_schema=OFF")
      if(db.prepare("PRAGMA integrity_check").get().integrity_check!=="ok" ||
         db.prepare("PRAGMA foreign_key_check").get()) throw Error("Database integrity check failed")
      for(const table of tables) db.prepare("SELECT 1 FROM "+table+" LIMIT 1").get()
      // Restored sessions and outstanding password resets must not be replayed.
      if(restore && name==="auth") db.exec("BEGIN; DELETE FROM sessions; DELETE FROM links; COMMIT")
    } finally {db.close()}
  }
}
async function backup() {
  verify("/data")
  const iv=randomBytes(12)
  const cipher=createCipheriv("aes-256-gcm",derive(iv),iv)
  cipher.setAAD(magic)
  process.stdout.write(Buffer.concat([magic,iv]))
  const proc=spawn("tar",["-czf","-","-C","/data","."],{stdio:["ignore","pipe","inherit"]})
  const [[code]]=await Promise.all([once(proc,"close"),pipeline(proc.stdout,cipher,process.stdout,{end:false})])
  if(code!==0) throw Error("Archive creation failed")
  process.stdout.end(cipher.getAuthTag())
}
async function restore() {
  if(fs.readdirSync("/data").length) throw Error("Refusing to overwrite a nonempty data volume")
  const tmp=fs.mkdtempSync("/data/.recovery-")
  const dest=tmp+"/verified"
  const archive=tmp+"/source"
  try {
    await pipeline(process.stdin,fs.createWriteStream(archive,{flags:"wx"}))
    const size=fs.statSync(archive).size
    if(size<=32) throw Error("Incomplete archive")
    const head=Buffer.alloc(16),tag=Buffer.alloc(16)
    const fd=fs.openSync(archive,"r")
    fs.readSync(fd,head,0,16,0)
    fs.readSync(fd,tag,0,16,size-16)
    fs.closeSync(fd)
    if(!head.subarray(0,4).equals(magic)) throw Error("Unknown backup format")
    const iv=head.subarray(4)
    const decipher=createDecipheriv("aes-256-gcm",derive(iv),iv)
    decipher.setAAD(magic)
    decipher.setAuthTag(tag)
    // Do not unpack even a single file until authentication has completed.
    await pipeline(fs.createReadStream(archive,{start:16,end:size-17}),decipher,fs.createWriteStream(tmp+"/data.tgz"))
    fs.mkdirSync(dest)
    execFileSync("tar",["-xzf",tmp+"/data.tgz","-C",dest])
    verify(dest,true)
    if(fs.readdirSync("/data").length!==1) throw Error("Volume changed during recovery")
    // Hard links stay on this volume and fail if a file appears concurrently.
    function publish(from,to) {
      for(const file of fs.readdirSync(from,{withFileTypes:true})) {
        const src=from+"/"+file.name, target=to+"/"+file.name
        if(file.isFile()) fs.linkSync(src,target)
        else if(file.isDirectory()) { fs.mkdirSync(target); publish(src,target) }
        else throw Error("Unexpected archive entry")
      }
    }
    publish(dest,"/data")
  } finally {fs.rmSync(tmp,{recursive:true,force:true})}
}
;(process.argv[1]==="restore" ? restore() : backup()).catch(e=>{console.error(e.message);process.exitCode=1})
NODE
)
running=$(docker compose ps --services --status running web)
if [ "$mode" = restore ]; then
  [ -z "$running" ] || { echo 'Stop web before restoring.' >&2; exit 1; }
  docker compose run --rm -T --no-deps --entrypoint node web -e "$program" restore < "$archive"
  echo 'Restore verified. Start the stack manually after checking the configuration.'
else
  dir=backups/$(date -u +%Y%m%dT%H%M%SZ)
  mkdir "$dir"
  if [ "$running" = web ]; then
    restart=yes
    docker compose stop web
  fi
  docker compose run --rm -T --no-deps --entrypoint node web -e "$program" backup > "$dir/data.partial"
  [ -s "$dir/data.partial" ]
  mv "$dir/data.partial" "$dir/data.pwb"
  echo "$dir/data.pwb"
fi
