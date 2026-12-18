import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
export function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status })
}
const check = (ok, message = '项目格式有误') => {
  if (!ok) fail(message)
}
const validId = (id) => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id)
const validHash = (id) => typeof id === 'string' && /^[0-9a-f]{64}$/.test(id)
const MB = 1024 ** 2
export function openProjects(root, { local = false, quotaBytes = (local ? 4096 : 1024) * MB } = {}) {
  check(Number.isSafeInteger(quotaBytes) && quotaBytes > 0, '无效的存储配额')
  const db = new DatabaseSync(path.join(root, 'manuscripts.sqlite'))
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=FULL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS papers (
      owner TEXT NOT NULL,id TEXT NOT NULL,rev INTEGER NOT NULL,name TEXT NOT NULL,
      updated INTEGER NOT NULL,main TEXT NOT NULL,archived INTEGER NOT NULL DEFAULT 0,
      body BLOB NOT NULL, PRIMARY KEY(owner,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS versions (
      owner TEXT NOT NULL,id TEXT NOT NULL,time INTEGER NOT NULL,title TEXT NOT NULL,
      body BLOB NOT NULL, automatic INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(owner,id,time)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS blobs (
      owner TEXT NOT NULL,hash TEXT NOT NULL,body BLOB NOT NULL,uploaded INTEGER NOT NULL,PRIMARY KEY(owner,hash)
    ) STRICT;
  `)
  const stmt = new Map()
  function query(sql) {
    if (!stmt.has(sql)) stmt.set(sql, db.prepare(sql))
    return stmt.get(sql)
  }
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const v = fn()
      db.exec('COMMIT')
      return v
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  // Preserve older databases. Treat historical snapshots as manual and
  // give existing uploads a full grace period starting at migration.
  transaction(() => {
    if (
      !query('PRAGMA table_info(versions)')
        .all()
        .some((c) => c.name === 'automatic')
    )
      db.exec('ALTER TABLE versions ADD COLUMN automatic INTEGER NOT NULL DEFAULT 0')
    if (
      !query('PRAGMA table_info(blobs)')
        .all()
        .some((c) => c.name === 'uploaded')
    ) {
      db.exec('ALTER TABLE blobs ADD COLUMN uploaded INTEGER NOT NULL DEFAULT 0')
      query('UPDATE blobs SET uploaded=?').run(Date.now())
    }
    db.exec('CREATE INDEX IF NOT EXISTS auto_versions ON versions(owner,automatic,time)')
  })
  function forUser(uid) {
    check(typeof uid === 'string' && uid.length > 0)
    const get = (sql, ...args) => query(sql).get(uid, ...args)
    const run = (sql, ...args) => query(sql).run(uid, ...args)
    const all = (sql, ...args) => query(sql).all(uid, ...args)
    const rows = (table) => get('SELECT COUNT(*) AS n FROM ' + table + ' WHERE owner=?').n
    function cleanAssets() {
      // Include archived papers and every restorable snapshot. A duplicate
      // upload renews this grace period in case another tab has not saved yet.
      const cutoff = Date.now() - 86400000
      if (!get('SELECT 1 FROM blobs WHERE owner=? AND uploaded<=? LIMIT 1', cutoff)) return
      run(
        `DELETE FROM blobs WHERE owner=? AND uploaded<=? AND hash NOT IN (
        SELECT json_extract(f.value,'$.blob') FROM papers AS p,
        json_each(CAST(p.body AS TEXT),'$.files') AS f WHERE p.owner=? AND f.type='object'
        UNION
        SELECT json_extract(f.value,'$.blob') FROM versions AS v,
        json_each(CAST(v.body AS TEXT),'$.files') AS f WHERE v.owner=? AND f.type='object'
      )`,
        cutoff,
        uid,
        uid,
      )
    }
    function usage() {
      return ['papers', 'versions', 'blobs'].reduce(
        (v, t) => v + get('SELECT IFNULL(SUM(length(body)),0) AS n FROM ' + t + ' WHERE owner=?').n,
        0,
      )
    }
    function quota(rotate = false) {
      if (usage() <= quotaBytes) return
      cleanAssets()
      let total = usage()
      if (rotate && total > quotaBytes) {
        // Automatic backups must not lock users out of saving their live file.
        const old = all(
          'SELECT id,time,length(body) AS bytes FROM versions WHERE owner=? AND automatic=1 ORDER BY time',
        )
        for (const row of old) {
          run('DELETE FROM versions WHERE owner=? AND id=? AND time=?', row.id, row.time)
          total -= row.bytes
          if (total <= quotaBytes) return
        }
        if (old.length) {
          cleanAssets()
          total = usage()
        }
      }
      if (total > quotaBytes)
        fail('账号存储空间不足。请导出备份，再从归档中永久删除不需要的项目。新上传的附件保留 24 小时。', 413)
    }
    function list() {
      return all('SELECT id,name,main,updated FROM papers WHERE owner=? AND archived=0 ORDER BY updated DESC')
    }
    function archived() {
      return all(
        'SELECT id,name,main,updated,rev FROM papers WHERE owner=? AND archived=1 ORDER BY updated DESC',
      )
    }
    function read(id) {
      const row = validId(id) && get('SELECT body FROM papers WHERE owner=? AND id=? AND archived=0', id)
      if (!row) fail('找不到该项目', 404)
      return JSON.parse(Buffer.from(row.body).toString())
    }
    function asset(hash) {
      const row = validHash(hash) && get('SELECT body FROM blobs WHERE owner=? AND hash=?', hash)
      if (!row) fail('找不到附件', 404)
      return Buffer.from(row.body)
    }
    function upload(data) {
      const hash = createHash('sha256').update(data).digest('hex')
      return transaction(() => {
        run(
          'INSERT INTO blobs(owner,hash,body,uploaded) VALUES (?,?,?,?) ON CONFLICT(owner,hash) DO UPDATE SET uploaded=excluded.uploaded',
          hash,
          data,
          Date.now(),
        )
        if (rows('blobs') > 10000) cleanAssets()
        check(rows('blobs') <= 10000, '附件数量已达上限')
        quota()
        return { blob: hash }
      })
    }
    const unpack = (files) =>
      Object.fromEntries(
        Object.entries(files).map(([k, f]) => [k, typeof f === 'string' ? Buffer.from(f) : asset(f.blob)]),
      )
    function encode(p) {
      check(typeof p.name === 'string' && p.name.trim() && p.name.length <= 180, '请输入有效的项目名')
      check(['xelatex', 'pdflatex', ...(local ? ['lualatex'] : [])].includes(p.engine), '请选择可用编译器')
      check(p.files && typeof p.files === 'object' && !Array.isArray(p.files))
      const paths = new Set(),
        names = Object.keys(p.files)
      check(names.length >= 1 && names.length <= 3000, '每个项目支持 1 至 3000 个文件')
      let size = 0
      for (const name of names) {
        check(
          name.length <= 220 &&
            name
              .split('/')
              .every(
                (s) =>
                  s &&
                  !/[. ]$|[\\:*?"<>|\x00-\x1f]|^(?:con|nul|aux|prn|com\d|lpt\d)(?:\.|$)/i.test(s) &&
                  !['__proto__', 'constructor', 'prototype', '.git'].includes(s.toLowerCase()),
              ),
          '请检查文件路径',
        )
        check(!paths.has(name.toLowerCase()), '文件名重复')
        paths.add(name.toLowerCase())
        const f = p.files[name]
        if (typeof f === 'string') size += Buffer.byteLength(f)
        else {
          check(validHash(f?.blob) && Object.keys(f).length === 1)
          const bytes = get('SELECT length(body) n FROM blobs WHERE owner=? AND hash=?', f.blob)?.n
          if (bytes === undefined) fail('项目缺少附件', 404)
          size += bytes
        }
      }
      for (const key of paths) {
        const parts = key.split('/')
        while (parts.pop() && parts.length) check(!paths.has(parts.join('/')), '文件和文件夹重名')
      }
      check(size <= (local ? 200 : 40) * MB, '项目大小超限')
      check(
        typeof p.main === 'string' &&
          Object.hasOwn(p.files, p.main) &&
          typeof p.files[p.main] === 'string' &&
          /\.tex$/i.test(p.main),
        '请选择 UTF-8 编码的 .tex 主文件',
      )
      check(
        Array.isArray(p.comments) &&
          p.comments.every((c) => typeof c?.text === 'string' && typeof c.file === 'string'),
      )
      check(
        Array.isArray(p.chat) &&
          p.chat.every(
            (c) =>
              typeof c?.content === 'string' &&
              ['user', 'assistant'].includes(c.role) &&
              (!c.edits ||
                (Array.isArray(c.edits) &&
                  c.edits.every((e) => [e?.file, e?.before, e?.after].every((v) => typeof v === 'string')))),
          ),
      )
      const buf = Buffer.from(JSON.stringify(p))
      check(buf.length < (local ? 32 : 10) * MB, '项目文字和对话过长，请导出项目或清理对话')
      return buf
    }
    function insert(data) {
      check(rows('papers') < 500, '项目数量已达上限，请先清理归档')
      const p = {
        id: randomUUID(),
        rev: 1,
        updated: Date.now(),
        name: data.name,
        files: data.files,
        main: data.main,
        engine: data.engine || 'xelatex',
        auto: data.auto === true,
        chat: [],
        comments: [],
      }
      run(
        'INSERT INTO papers(owner,id,rev,name,updated,main,body) VALUES(?,?,?,?,?,?,?)',
        p.id,
        p.rev,
        p.name,
        p.updated,
        p.main,
        encode(p),
      )
      quota()
      return p
    }
    function create(data) {
      return transaction(() => insert(data))
    }
    function history(id) {
      read(id)
      return all('SELECT time,title FROM versions WHERE owner=? AND id=? ORDER BY time DESC', id)
    }
    function saveVersion(p, title, automatic = false) {
      const time = Math.max(
        Date.now(),
        (get('SELECT MAX(time) t FROM versions WHERE owner=? AND id=?', p.id).t || 0) + 1,
      )
      const label = String(title || '手动保存').slice(0, 55)
      query(
        'INSERT INTO versions(owner,id,time,title,body,automatic) SELECT owner,id,?,?,body,? FROM papers WHERE owner=? AND id=? AND archived=0',
      ).run(time, label, +automatic, uid, p.id)
      if (automatic)
        run(
          'DELETE FROM versions WHERE owner=? AND id=? AND automatic=1 AND time NOT IN (SELECT time FROM versions WHERE owner=? AND id=? AND automatic=1 ORDER BY time DESC LIMIT 40)',
          p.id,
          uid,
          p.id,
        )
      return { time, title: label }
    }
    function checkpoint(p, title) {
      return transaction(() => {
        const v = saveVersion(p, title)
        quota()
        return v
      })
    }
    function save(data) {
      return transaction(() => {
        const prev = read(data.id)
        if (data.rev !== prev.rev) fail('其他窗口已更新项目。请先导出当前 ZIP，再刷新页面。', 409)
        const { name, main, engine, files, comments, chat } = data
        const p = {
          name,
          main,
          engine,
          files,
          comments,
          chat,
          auto: data.auto === true,
          id: prev.id,
          rev: prev.rev + 1,
          updated: Date.now(),
        }
        const buf = encode(p)
        const last = get('SELECT MAX(time) t FROM versions WHERE owner=? AND id=?', p.id).t || 0
        if (p.updated - last > 900000) saveVersion(prev, '自动保存', true)
        query('UPDATE papers SET rev=?,name=?,updated=?,main=?,body=? WHERE owner=? AND id=?').run(
          p.rev,
          p.name,
          p.updated,
          p.main,
          buf,
          uid,
          p.id,
        )
        quota(true)
        return { rev: p.rev, updated: p.updated }
      })
    }
    function version(id, time) {
      read(id)
      const v =
        Number.isSafeInteger(time) &&
        get('SELECT body FROM versions WHERE owner=? AND id=? AND time=?', id, time)
      if (!v) fail('找不到这个版本', 404)
      return JSON.parse(Buffer.from(v.body).toString())
    }
    function archive(id, rev) {
      return transaction(() => {
        read(id)
        if (
          !Number.isSafeInteger(rev) ||
          run('UPDATE papers SET archived=1 WHERE owner=? AND id=? AND archived=0 AND rev=?', id, rev)
            .changes !== 1
        )
          fail('项目已更新，请刷新后再操作', 409)
        // Keep the editor usable even if the user archives the final paper.
        // At the project or storage limit the whole transaction rolls back.
        if (!list().length) insert(exampleData())
        return { ok: true }
      })
    }
    function restore(id) {
      return transaction(() => {
        const row = validId(id) && get('SELECT body FROM papers WHERE owner=? AND id=? AND archived=1', id)
        if (!row) fail('找不到该归档项目', 404)
        const p = JSON.parse(Buffer.from(row.body).toString())
        p.rev++
        p.updated = Date.now()
        query('UPDATE papers SET archived=0,rev=?,updated=?,body=? WHERE owner=? AND id=?').run(
          p.rev,
          p.updated,
          Buffer.from(JSON.stringify(p)),
          uid,
          id,
        )
        return { id }
      })
    }
    function purge(id, rev) {
      return transaction(() => {
        if (
          !validId(id) ||
          !Number.isSafeInteger(rev) ||
          run('DELETE FROM papers WHERE owner=? AND id=? AND archived=1 AND rev=?', id, rev).changes !== 1
        )
          fail('归档项目已变更，请刷新后再操作。', 409)
        run('DELETE FROM versions WHERE owner=? AND id=?', id)
        cleanAssets()
        return { ok: true }
      })
    }
    function exampleData() {
      const dir = fileURLToPath(new URL('../sample/', import.meta.url))
      const files = {}
      for (const rel of fs.readdirSync(dir, { recursive: true })) {
        const file = path.join(dir, rel)
        if (fs.statSync(file).isFile()) files[rel.replaceAll('\\', '/')] = fs.readFileSync(file, 'utf8')
      }
      return { name: 'The Geometry of Light', main: 'main.tex', engine: 'xelatex', files, auto: true }
    }
    function example() {
      return create(exampleData())
    }
    return {
      list,
      read,
      asset,
      upload,
      unpack,
      create,
      save,
      archive,
      archived,
      restore,
      purge,
      history,
      version,
      checkpoint,
      example,
    }
  }
  return { forUser, close: () => db.close() }
}
