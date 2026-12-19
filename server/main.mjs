import http from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import fs from 'node:fs'
import path from 'node:path'
import { isIP } from 'node:net'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { root, local, secret, port, host, origin } from './config.mjs'
import { openProjects, fail } from './store.mjs'
import { createProviders } from './providers.mjs'
import { createAuth } from './auth.mjs'
import { compileIsolated, compilerHealthy } from './isolated.mjs'
import { compile } from './compiler.mjs'
import { search } from './search.mjs'
import { collect, take, workflowRequest, finish } from './workflows.mjs'

const projects = openProjects(root, { local })
const auth = createAuth({ root, secret, local })
const providers = createProviders({ root, secret, local })
const dist = fileURLToPath(new URL('../public/', import.meta.url))
const mime = {
  '.js': 'text/javascript',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
}
const builds = new Map(),
  rates = new Map(),
  locks = new Set()
const sample = JSON.parse(fs.readFileSync(new URL('./sample.json', import.meta.url)))
const MB = 1024 ** 2
let reserved = 0,
  requests = 0,
  working = 0
function bound(key, max, ms = 60000) {
  const now = Date.now()
  if (!rates.has(key) || now >= rates.get(key).until) rates.set(key, { n: 0, until: now + ms })
  if (++rates.get(key).n > max) fail('请求过于频繁，请稍后重试。', 429)
}
setInterval(() => {
  for (const [k, v] of rates) if (v.until < Date.now()) rates.delete(k)
}, 60000).unref()
async function exclusive(key, fn) {
  if (locks.has(key) || working >= 5) fail('服务正在处理其他任务，请稍后重试。', 429)
  working++
  locks.add(key)
  try {
    return await fn()
  } finally {
    working--
    locks.delete(key)
  }
}
async function providerCall(fn) {
  try {
    return await fn()
  } catch (e) {
    if (e.code || e.name !== 'Error' || /[\\/][\\/]|[A-Za-z]:\\|\/data\//.test(e.message))
      fail('模型服务暂时不可用，请检查配置。', 502)
    fail(e.message, 400)
  }
}
async function api(action, b, uid, signal) {
  const store = projects.forUser(uid)
  switch (action) {
    case 'init': {
      let list = store.list()
      if (!list.length) {
        store.example()
        list = store.list()
      }
      return {
        projects: list,
        current: store.read(list.find((p) => p.id === b.id)?.id || list[0].id),
        root: local ? root : null,
      }
    }
    case 'status':
      bound('status:' + uid, 45)
      return providerCall(() => providers.status(uid))
    case 'model-save':
      bound('model:' + uid, 30)
      return exclusive('ai:' + uid, () => providerCall(() => providers.save(uid, b)))
    case 'model-test':
      bound('test:' + uid, 8)
      return exclusive('ai:' + uid, () => providerCall(() => providers.test(uid, b, signal)))
    case 'create':
      return store.create(b)
    case 'sample':
      return store.example()
    case 'save':
      return store.save(b)
    case 'upload':
      return store.upload(b)
    case 'asset':
      return store.asset(b.blob)
    case 'archive':
      store.archive(b.id, b.rev)
      return {}
    case 'archived':
      return store.archived()
    case 'restore':
      return store.restore(b.id)
    case 'purge':
      return store.purge(b.id, b.rev)
    case 'checkpoint':
      bound('versions:' + uid, 60)
      return store.checkpoint(store.read(b.id), b.title)
    case 'history':
      return store.history(b.id)
    case 'version':
      return store.version(b.id, b.time)
    case 'search': {
      bound('search:' + uid, 20)
      if (typeof b.query !== 'string' || !b.query.trim() || b.query.length > 400)
        fail('请输入题名、作者或 DOI')
      return exclusive('search:' + uid, async () => {
        try {
          return await search(b.query, signal)
        } catch {
          fail('文献检索暂时不可用，请稍后重试。', 503)
        }
      })
    }
    case 'compile': {
      bound('compile:' + uid, 24)
      // A cancelled preview may still be releasing its TeX process when
      // a new project opens or a diagnostic build starts. Wait before
      // loading any files, and re-check the revision after the wait.
      const deadline = Date.now() + (b.revision === undefined ? 12000 : 45000)
      while (locks.has('tex:' + uid) && Date.now() < deadline) await delay(150, undefined, { signal })
      if (locks.has('tex:' + uid)) fail('预览仍在编译，请等编译结束后再试。', 429)
      const p = store.read(b.id)
      if (b.revision !== undefined && b.revision !== p.rev) fail('项目已更新，请重新运行编译修复。', 409)
      const hash = createHash('sha256')
        .update(JSON.stringify([p.main, p.engine, p.files]))
        .digest('hex')
      const key = uid + ':' + p.id + ':' + hash
      if (!b.force && builds.has(key)) return builds.get(key)
      if (!b.force && hash === sample.hash) return sample
      return exclusive('tex:' + uid, async () => {
        const options = {
          main: p.main,
          engine: p.engine,
          files: store.unpack(p.files),
          signal,
          projectId: uid + ':' + p.id,
          force: b.force === true,
        }
        let result
        try {
          result = await (local ? compile : compileIsolated)(options)
        } catch (e) {
          if (e.status === 429 || /busy|排队|忙|稍后/.test(e.message)) fail('编译器繁忙，请稍后再试。', 429)
          fail('隔离编译服务暂不可用，请联系站点管理员。', 503)
        }
        const obj = { ...result, pdf: result.pdf?.toString('base64') || null }
        if (obj.pdf && obj.pdf.length < 12 * MB) {
          builds.set(key, obj)
          if (builds.size > 4) builds.delete(builds.keys().next().value)
        }
        return obj
      })
    }
    case 'research': {
      bound('research:' + uid, 12)
      if (!local) bound('research-hour:' + uid, 90, 3600000)
      return exclusive('ai:' + uid, async () => {
        const p = store.read(b.id)
        if (b.revision !== p.rev) fail('项目已更新，请刷新后重试。', 409)
        const scope = { uid, id: p.id, revision: p.rev, provider: b.provider, model: b.model }
        const summarize = b.summarize === true && b.mode !== 'audit'
        let live = false
        if (summarize) {
          const status = await providerCall(() => providers.status(uid))
          if (status.provider !== b.provider || status.model !== b.model)
            fail('模型已切换，请刷新后重试。', 409)
          live = local && status.available && status.provider === 'codex'
        }
        return collect({
          scope,
          mode: b.mode,
          query: b.query,
          files: p.files,
          compile: () => api('compile', { id: p.id, force: true, revision: p.rev }, uid, signal),
          live,
          signal,
          summarize,
        })
      })
    }
    case 'agent': {
      bound('ask:' + uid, 10)
      if (!local) bound('hour:' + uid, 100, 3600000)
      if (
        typeof b.question !== 'string' ||
        typeof b.active !== 'string' ||
        (b.selection && typeof b.selection !== 'string') ||
        (b.log && typeof b.log !== 'string') ||
        !Array.isArray(b.history || [])
      )
        fail('问题格式无效')
      return exclusive('ai:' + uid, async () => {
        const p = store.read(b.id)
        if (b.revision !== p.rev) fail('项目已更新，请刷新后再发送。', 409)
        const status = await providerCall(() => providers.status(uid))
        if (status.provider !== b.provider || status.model !== b.model)
          fail('模型已切换，请刷新后核对当前服务再发送。', 409)
        if (!status.available) fail('请先配置 AI 模型。')
        if (b.image && (!['png', 'jpg', 'webp'].includes(b.image.ext) || typeof b.image.data !== 'string'))
          fail('不支持的图片格式')
        const image = b.image ? { ext: b.image.ext, data: Buffer.from(b.image.data, 'base64') } : undefined
        if (image?.data.length > 10 * MB) fail('图片超过 10 MB')
        const texts = Object.fromEntries(Object.entries(p.files).filter(([, t]) => typeof t === 'string'))
        if (b.workflow !== undefined) {
          const report = take(
            { uid, id: p.id, revision: p.rev, provider: status.provider, model: status.model },
            b.workflow,
          )
          const files = ['repair', 'review'].includes(report.mode) ? store.unpack(texts) : {}
          const request = workflowRequest(report, files, b.active, signal)
          const result = await providerCall(() => providers.ask(uid, request))
          return finish(report, result)
        }
        return providerCall(() =>
          providers.ask(uid, {
            files: store.unpack(texts),
            active: b.active,
            selection: b.selection || '',
            question: b.question,
            history: b.history || [],
            log: b.log || '',
            image,
            signal,
          }),
        )
      })
    }
    default:
      fail('请求无效', 404)
  }
}
async function readBody(req, action) {
  const limit =
    action === 'upload'
      ? (local ? 200 : 40) * MB
      : ['save', 'create'].includes(action)
        ? (local ? 34 : 12) * MB
        : action === 'agent'
          ? 16 * MB
          : 32768
  const length = Number(req.headers['content-length'])
  if (!Number.isSafeInteger(length) || length < 0 || length > limit) fail('请求体不符合大小要求', 413)
  if (reserved + length > (local ? 320 : 90) * MB) fail('服务器繁忙，请稍后再试。', 503)
  reserved += length
  try {
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > length) fail('请求体过大', 413)
      chunks.push(chunk)
    }
    if (size !== length) fail('传输不完整')
    const data = Buffer.concat(chunks)
    if (action === 'upload') return data
    let obj
    try {
      obj = JSON.parse(data)
    } catch {
      fail('无效的 JSON 请求')
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('请求格式无效')
    return obj
  } finally {
    reserved -= length
  }
}
const publicAuth = new Set(['auth-status', 'auth-login', 'auth-register', 'auth-reset'])
const server = http.createServer(
  { requestTimeout: 90000, headersTimeout: 10000, maxHeaderSize: 16384 },
  async (req, res) => {
    const c = new AbortController()
    res.once('close', () => {
      if (!res.writableEnded) c.abort()
    })
    const send = (value, status = 200) => {
      if (res.destroyed || res.writableEnded) return
      const binary = Buffer.isBuffer(value)
      const body = binary ? value : JSON.stringify(value)
      res.writeHead(status, {
        'Content-Type': binary ? 'application/octet-stream' : 'application/json; charset=utf-8',
      })
      res.end(body)
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; img-src 'self' data: blob:; font-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:",
    )
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    if (!local) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
    if (req.headers.host !== host) return send({}, 403)
    if (++requests > 96) {
      requests--
      return send({}, 503)
    }
    try {
      const pathname = new URL(req.url, origin).pathname
      if (req.method === 'POST' && pathname.startsWith('/api/')) {
        if (
          req.headers.origin !== origin ||
          req.headers['x-prism'] !== 'web2' ||
          (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
        )
          fail('请求来源无效', 403)
        const ip = local ? req.socket.remoteAddress : req.headers['x-prism-ip']
        if (!local && (!isIP(ip || '') || req.headers['x-forwarded-proto'] !== 'https'))
          fail('反向代理配置有误', 403)
        const action = pathname.slice(5)
        bound('ip:' + ip, local ? 4000 : 1600)
        const user = auth.session(req)
        if (!publicAuth.has(action)) {
          if (!user || req.headers['x-prism-account'] !== user.id) fail('登录状态已变化，请重新登录。', 401)
          bound('user:' + user.id, 1000)
        }
        const data = await readBody(req, action)
        if (!publicAuth.has(action) && auth.session(req)?.id !== user.id) fail('登录状态已变化。', 401)
        if (action.startsWith('auth-')) return send(await auth.handle(action, data, req, res, ip))
        const result = await api(action, data, user.id, c.signal)
        if (auth.session(req)?.id !== user.id) fail('登录已失效。', 401)
        return send(result)
      }
      if (req.method === 'GET' && pathname === '/ping') return send({ app: 'PrismWeb' })
      if (req.method === 'GET' && pathname === '/ready') {
        let ok = local
        if (!local)
          try {
            ok = await compilerHealthy()
          } catch {}
        return send({ ok: Boolean(ok) }, ok ? 200 : 503)
      }
      if (
        !['GET', 'HEAD'].includes(req.method) ||
        !/^\/[a-zA-Z0-9_./-]*$/.test(pathname) ||
        pathname.includes('..')
      )
        return send({}, 404)
      const file = path.join(dist, pathname === '/' ? 'index.html' : pathname)
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send({}, 404)
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' })
      fs.createReadStream(file)
        .on('error', () => res.destroy())
        .pipe(res)
    } catch (e) {
      if (res.headersSent || res.destroyed) return
      if (Number.isInteger(e.status) && e.status >= 400 && e.status <= 599)
        return send({ error: e.message }, e.status)
      console.error('Request failed', e.code || e.name)
      send({ error: '请求失败，请重试或联系管理员。' }, 500)
    } finally {
      requests--
    }
  },
)
server.maxConnections = 128
function open() {
  if (!local || !process.argv.includes('--open')) return
  const exe =
    process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
  spawn(exe, [origin], { detached: true, stdio: 'ignore', windowsHide: true })
    .on('error', () => console.log(origin))
    .unref()
}
server.on('error', async (err) => {
  if (local && err.code === 'EADDRINUSE') {
    try {
      if (
        (await (await fetch(origin + '/ping', { signal: AbortSignal.timeout(2000) })).json()).app ===
        'PrismWeb'
      ) {
        open()
        return
      }
    } catch {}
  }
  console.error(err.message)
  process.exitCode = 1
})
server.listen(port, local ? '127.0.0.1' : '0.0.0.0', () => {
  console.log('Cusp Web  ' + origin)
  open()
})
for (const sig of ['SIGTERM', 'SIGINT'])
  process.on(sig, () => {
    server.close(() => {
      auth.close()
      projects.close()
      process.exit(0)
    })
    setTimeout(() => process.exit(1), 20000).unref()
  })
