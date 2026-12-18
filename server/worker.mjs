// Linux only. The supervisor owns /ipc/compile.sock but never loads TeX,
// decodes the project, reads artifacts, or exposes a network listener.
import http from 'node:http'
import { spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { chmod, chown, lstat, mkdtemp, readdir, readFile, realpath, rm, unlink } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { collect, compilerHealthy, decodeProject, encodeResult, MAX_INPUT, MAX_OUTPUT, SOCKET } from './isolated.mjs'

function requireState(ok) {
  if (!ok) throw new Error('Invalid TeX worker isolation settings')
}

async function job() {
  const uid = process.getuid()
  const status = await readFile('/proc/self/status', 'utf8')
  requireState(uid >= 20000 && process.getgid() === uid && process.getgroups().every(g => g === uid))
  requireState(/^CapEff:\s*0+$/m.test(status) && /^NoNewPrivs:\s*1$/m.test(status))
  process.umask(0o077)
  let project
  try {
    project = decodeProject(await collect(process.stdin, MAX_INPUT))
    const { compile } = await import('./compiler.mjs')
    const result = await compile(project)
    process.stdout.write(encodeResult(result))
  } catch (err) {
    const message = String(err.message).slice(0, 500)
    process.stdout.write(encodeResult({
      pdf: null, log: message,
      diagnostics: [{ severity: 'error', line: 1, file: project?.main, message }]
    }))
  }
}

// Also reap processes which left the job's original process group. The next
// project is not accepted until all tasks with this UID are gone.
async function terminateUid(uid) {
  for (let pass = 0; pass < 10; pass++) {
    let found = false
    for (const name of await readdir('/proc')) {
      if (!/^\d+$/.test(name)) continue
      try {
        const meta = await readFile('/proc/' + name + '/status', 'utf8')
        if (Number(meta.match(/^Uid:\s+(\d+)/m)?.[1]) !== uid) continue
        found = true
        process.kill(Number(name), 'SIGKILL')
      } catch (error) {
        if (!['ENOENT', 'ESRCH'].includes(error.code)) throw error
      }
    }
    if (!found) return
    await wait(50)
  }
  throw new Error('TeX process cleanup failed')
}

let nextUid = randomInt(20000, 60000)
async function runJob(input, signal) {
  const uid = nextUid++
  if (nextUid === 60000) nextUid = 20000
  const home = await mkdtemp('/tmp/prism-job-')
  try {
    await chown(home, uid, uid)
    signal.throwIfAborted()
    const child = spawn(process.execPath, [
      '--max-old-space-size=192', fileURLToPath(import.meta.url), '--job'
    ], {
      cwd: home, uid, gid: uid, detached: true, stdio: ['pipe', 'pipe', 'ignore'],
      env: { HOME: home, TMPDIR: home, PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', PRISM_TEX_JOB: '1' }
    })
    const terminate = () => {
      if (child.pid) {
        try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') }
      }
      child.stdout.destroy()
    }
    signal.addEventListener('abort', terminate, { once: true })
    const done = new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('close', code => code === 0 ? resolve() : reject(new Error('TeX job failed')))
    })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
    try {
      const [frame] = await Promise.all([collect(child.stdout, MAX_OUTPUT), done])
      signal.throwIfAborted()
      return frame
    } finally {
      signal.removeEventListener('abort', terminate)
      if (child.exitCode === null && child.signalCode === null) terminate()
    }
  } finally {
    try {
      await terminateUid(uid)
      requireState(/^\/tmp\/prism-job-[a-z0-9]{6}$/i.test(home) && (await realpath(home)) === home)
      await rm(home, { recursive: true, force: true, maxRetries: 2 })
    } catch {
      // Refuse further work. Container restart discards the whole tmpfs.
      console.error('Isolated job cleanup failed. Restarting worker.')
      process.exit(1)
    }
  }
}

let busy = false
async function serve(req, res) {
  const status = code => { res.writeHead(code, { Connection: 'close' }); res.end() }
  if (req.method === 'GET' && req.url === '/health') return status(200)
  if (req.method !== 'POST' || req.url !== '/compile') return status(404)
  if (busy) return status(429)
  const length = Number(req.headers['content-length'])
  if (!Number.isSafeInteger(length) || length < 4 || length > MAX_INPUT) return status(413)
  busy = true
  const cancel = new AbortController()
  const timeout = AbortSignal.timeout(90000)
  const signal = AbortSignal.any([timeout, cancel.signal])
  res.once('close', () => { if (!res.writableEnded) cancel.abort() })
  req.setTimeout(10000, () => { if (!req.complete) req.destroy() })
  try {
    const frame = await collect(req, MAX_INPUT)
    if (frame.length !== length) return status(400)
    const output = await runJob(frame, signal)
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream', 'Content-Length': output.length, Connection: 'close'
    })
    res.end(output)
  } catch {
    if (!res.destroyed) status(timeout.aborted ? 504 : 503)
  } finally {
    busy = false
  }
}

async function supervisor() {
  requireState(process.platform === 'linux' && process.getuid() === 0 && process.getgid() === 1000)
  process.setgroups([])
  process.umask(0o077)
  const mounts = (await readFile('/proc/self/mountinfo', 'utf8')).split('\n').map(m => m.split(' '))
  const root = mounts.find(m => m[4] === '/')
  const tmp = mounts.find(m => m[4] === '/tmp')
  requireState(root?.[5].split(',').includes('ro'))
  requireState(tmp?.includes('tmpfs') && ['noexec', 'nodev', 'nosuid'].every(opt => tmp[5].split(',').includes(opt)))
  requireState(((await lstat('/tmp')).mode & 0o022) === 0)
  requireState(/^NoNewPrivs:\s*1$/m.test(await readFile('/proc/self/status', 'utf8')))
  requireState((await readdir('/sys/class/net')).every(n => n === 'lo'))
  await chmod('/ipc', 0o755)
  const stale = await lstat(SOCKET).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (stale) {
    requireState(stale.isSocket())
    await unlink(SOCKET)
  }
  const server = http.createServer({ headersTimeout: 5000, requestTimeout: 15000 }, serve)
  server.maxConnections = 12
  server.maxRequestsPerSocket = 1
  server.listen(SOCKET, async () => {
    await chmod(SOCKET, 0o660)
    requireState((await lstat(SOCKET)).gid === 1000)
    console.log('Isolated TeX compiler ready.')
  })
}

if (process.argv[2] === '--healthcheck') process.exitCode = (await compilerHealthy()) ? 0 : 1
else if (process.argv[2] === '--job') await job()
else await supervisor()
