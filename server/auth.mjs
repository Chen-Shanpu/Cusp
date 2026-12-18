// One private database per instance. The HTTP layer verifies Origin, Host and
// content type and supplies the trusted client IP. No forwarded header is read here.
import { createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
const minute = 60_000
const hour = 60 * minute
const maxAge = 24 * hour
const idleAge = 2 * hour
const setupFormat = /^[0-9a-f]{64}$/i
const tokenFormat = /^[a-zA-Z0-9_-]{43}$/
const freshToken = () => randomBytes(32).toString('base64url')
const account = (row) => (row ? { id: row.id, email: row.email, admin: !!row.admin } : null)
const invalidLink = '链接无效、已过期或已使用。'
const badLogin = '邮箱或密码不正确，或账号不可用。'
const busy = '请求过于频繁，请稍后再试。'
function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

function address(raw) {
  if (typeof raw !== 'string' || raw.length > 254) fail(400, '请输入有效的邮箱地址。')
  const email = raw.trim().toLowerCase()
  const [name, domain, extra] = email.split('@')
  if (
    !name ||
    !domain ||
    extra !== undefined ||
    name.length > 64 ||
    name.startsWith('.') ||
    name.endsWith('.') ||
    name.includes('..') ||
    !/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+$/.test(name) ||
    !domain.includes('.') ||
    !domain.split('.').every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))
  )
    fail(400, '请输入有效的邮箱地址。')
  return email
}

function password(raw, creating = false) {
  if (typeof raw === 'string' && raw.length <= 512 && raw.isWellFormed()) {
    const text = raw.normalize('NFC')
    const length = [...text].length
    if (length >= 15 && length <= 128 && text.trim()) return text
  }
  if (creating) fail(400, '密码应包含 15 至 128 个字符，不能全为空格。')
  fail(401, badLogin)
}

export function createAuth({ root, secret, local = false }) {
  if (!Buffer.isBuffer(secret) || secret.length !== 32 || typeof local !== 'boolean')
    throw new Error('Invalid authentication configuration')
  const hash = (purpose, value) =>
    createHmac('sha256', secret)
      .update(purpose + '\0')
      .update(value)
      .digest('hex')
  const cookieName = local ? 'prism_local_' + hash('cookie', 'local').slice(0, 12) : '__Host-prism'
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(root, 'auth.sqlite'))
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    PRAGMA trusted_schema = OFF;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, admin INTEGER NOT NULL,
      disabled INTEGER NOT NULL DEFAULT 0, salt BLOB NOT NULL, digest BLOB NOT NULL
    ) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS sole_admin ON users(admin) WHERE admin = 1;
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      issued INTEGER NOT NULL, seen INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user);
    CREATE TABLE IF NOT EXISTS links (
      token TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('reset','invite')),
      user TEXT UNIQUE REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS throttle (
      key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
  `)
  // All queries are static; never use client data as a statement cache key.
  const statements = new Map()
  function sql(query) {
    if (!statements.has(query)) statements.set(query, db.prepare(query))
    return statements.get(query)
  }
  const empty = () => !sql('SELECT 1 FROM users LIMIT 1').get()
  const getUser = (id) => sql('SELECT * FROM users WHERE id=?').get(id)
  const getEmail = (email) => sql('SELECT * FROM users WHERE email=?').get(email)
  let setupHash
  if (!local && empty()) {
    const raw = process.env.PRISM_SETUP_TOKEN
    if (
      !setupFormat.test(raw ?? '') ||
      new Set(raw.toLowerCase()).size < 8 ||
      Buffer.from(raw, 'hex').equals(secret)
    ) {
      db.close()
      throw new Error('First run requires an independent random 64-hex PRISM_SETUP_TOKEN')
    }
    setupHash = Buffer.from(hash('setup', raw), 'hex')
  }

  // Never hold a SQLite write lock during a password hash. Recheck every
  // authorization predicate inside the transaction after asynchronous work.
  function atomic(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  let nextSweep = 0
  function spend(key, limit, duration) {
    const now = Date.now()
    if (now >= nextSweep) {
      sql('DELETE FROM throttle WHERE expires <= ?').run(now)
      sql('DELETE FROM links WHERE expires <= ?').run(now)
      sql('DELETE FROM sessions WHERE issued <= ? OR seen <= ?').run(now - maxAge, now - idleAge)
      nextSweep = now + minute
    }
    const result = sql(`INSERT INTO throttle VALUES (?,1,?)
      ON CONFLICT(key) DO UPDATE SET
        attempts=CASE WHEN expires<=? THEN 1 ELSE attempts+1 END,
        expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END
      RETURNING attempts`).get(key, now + duration, now, now)
    if (result.attempts > limit) fail(429, busy)
  }

  let activeHashes = 0
  async function kdf(text, salt) {
    // scrypt v1. Bound memory even when many clients arrive simultaneously.
    if (activeHashes >= 2) fail(429, busy)
    activeHashes++
    try {
      return await derive(text, salt, 32, { N: 65536, r: 8, p: 2, maxmem: 80 * 1024 * 1024 })
    } finally {
      activeHashes--
    }
  }
  async function makePassword(text) {
    const salt = randomBytes(16)
    return { salt, digest: await kdf(text, salt) }
  }
  async function authenticate(row, raw) {
    const digest = await kdf(password(raw), row?.salt ?? Buffer.alloc(16))
    const valid = timingSafeEqual(digest, row?.digest ?? Buffer.alloc(32))
    if (!valid || !row || row.disabled || (local && !row.admin)) fail(401, badLogin)
  }

  function readCookie(req) {
    const prefix = cookieName + '='
    const fields = (req.headers?.cookie ?? '')
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.startsWith(prefix))
    const raw = fields.length === 1 ? fields[0].slice(prefix.length) : ''
    return tokenFormat.test(raw) ? hash('session', raw) : ''
  }
  function writeCookie(res, raw) {
    res.setHeader(
      'Set-Cookie',
      cookieName +
        '=' +
        raw +
        '; Path=/; HttpOnly; SameSite=Strict' +
        (local ? '' : '; Secure') +
        '; Max-Age=' +
        (raw ? maxAge / 1000 : 0),
    )
  }
  function session(req) {
    const token = readCookie(req)
    if (!token) return null
    const now = Date.now()
    const row = sql(`SELECT u.id,u.email,u.admin,s.seen FROM sessions AS s
      JOIN users AS u ON s.user=u.id
      WHERE s.token=? AND u.disabled=0 AND s.issued>? AND s.seen>?`).get(token, now - maxAge, now - idleAge)
    if (!row || (local && !row.admin)) return null
    // Background session checks and the member list must not defeat idle expiry.
    const passive = ['/api/auth-status', '/api/auth-users'].includes(req.url?.split('?')[0])
    if (!passive && row.seen < now - minute) sql('UPDATE sessions SET seen=? WHERE token=?').run(now, token)
    return account(row)
  }
  function signIn(user, req, res) {
    const token = freshToken(),
      now = Date.now()
    sql('DELETE FROM sessions WHERE token=?').run(readCookie(req))
    sql('INSERT INTO sessions VALUES (?,?,?,?)').run(hash('session', token), user.id, now, now)
    writeCookie(res, token)
    return { user: account(user) }
  }
  function revoke(id) {
    sql('DELETE FROM sessions WHERE user=?').run(id)
    sql('DELETE FROM links WHERE user=?').run(id)
  }
  function issue(kind, id = null) {
    const token = freshToken()
    const expiresAt = Date.now() + (kind === 'reset' ? 30 * minute : 48 * hour)
    if (id) sql('DELETE FROM links WHERE user=?').run(id)
    sql('INSERT INTO links VALUES (?,?,?,?)').run(hash(kind, token), kind, id, expiresAt)
    return { token, expiresAt }
  }
  function link(kind, raw, consume = false) {
    if (typeof raw !== 'string' || !tokenFormat.test(raw)) fail(403, invalidLink)
    const token = hash(kind, raw)
    const row = sql('SELECT user FROM links WHERE token=? AND kind=? AND expires>?').get(
      token,
      kind,
      Date.now(),
    )
    if (!row) fail(403, invalidLink)
    if (consume) sql('DELETE FROM links WHERE token=?').run(token)
    return row.user
  }
  function registration(raw, consume = false) {
    if (empty()) {
      if (
        local ||
        (setupHash &&
          typeof raw === 'string' &&
          setupFormat.test(raw) &&
          timingSafeEqual(setupHash, Buffer.from(hash('setup', raw), 'hex')))
      )
        return true
      fail(403, '初始化令牌无效。')
    }
    if (local) fail(403, '本机模式仅允许一个账号。')
    link('invite', raw, consume)
    return false
  }
  function replacePassword(row, credentials) {
    revoke(row.id)
    sql('UPDATE users SET salt=?,digest=? WHERE id=?').run(credentials.salt, credentials.digest, row.id)
    sql('DELETE FROM throttle WHERE key=?').run(hash('login', row.email))
  }

  async function handle(action, body, req, res, ip) {
    res.setHeader('Cache-Control', 'no-store')
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, '请求格式有误。')
    if (action === 'auth-status') return { user: session(req), setup: empty(), local }
    if (action === 'auth-logout') {
      sql('DELETE FROM sessions WHERE token=?').run(readCookie(req))
      writeCookie(res, '')
      return { ok: true }
    }
    if (['auth-login', 'auth-register', 'auth-reset', 'auth-change'].includes(action))
      spend(hash('ip', String(ip)), 40, 5 * minute)

    if (action === 'auth-register') {
      const email = address(body.email)
      registration(body.token)
      const { salt, digest } = await makePassword(password(body.password, true))
      return atomic(() => {
        const admin = registration(body.token, true)
        if (getEmail(email)) fail(409, '此邮箱已注册，请登录。')
        const id = randomUUID()
        sql('INSERT INTO users(id,email,admin,salt,digest) VALUES (?,?,?,?,?)').run(
          id,
          email,
          +admin,
          salt,
          digest,
        )
        return signIn({ id, email, admin }, req, res)
      })
    }
    if (action === 'auth-login') {
      const email = address(body.email),
        key = hash('login', email)
      spend(key, 8, 5 * minute)
      const row = getEmail(email)
      await authenticate(row, body.password)
      return atomic(() => {
        const current = getUser(row.id)
        if (!current || current.disabled || !timingSafeEqual(current.digest, row.digest)) fail(401, badLogin)
        sql('DELETE FROM throttle WHERE key=?').run(key)
        return signIn(current, req, res)
      })
    }
    if (action === 'auth-reset') {
      link('reset', body.token)
      const next = await makePassword(password(body.password, true))
      return atomic(() => {
        const row = getUser(link('reset', body.token, true))
        if (!row || row.disabled || (local && !row.admin)) fail(403, invalidLink)
        replacePassword(row, next)
        return { ok: true }
      })
    }
    const user = session(req)
    if (!user) fail(401, '请先登录。')
    if (action === 'auth-change') {
      const key = hash('change', user.id)
      spend(key, 8, 5 * minute)
      await authenticate(getUser(user.id), body.oldPassword)
      const text = password(body.password, true)
      if (text === password(body.oldPassword)) fail(400, '新密码与原密码相同。')
      const next = await makePassword(text)
      return atomic(() => {
        if (session(req)?.id !== user.id) fail(401, '请重新登录。')
        replacePassword(user, next)
        sql('DELETE FROM throttle WHERE key=?').run(key)
        return signIn(user, req, res)
      })
    }
    if (!user.admin || local) fail(403, '没有管理权限。')
    if (action === 'auth-users') {
      const users = sql('SELECT id,email,admin,disabled FROM users ORDER BY admin DESC,email').all()
      return { users: users.map((row) => ({ ...account(row), disabled: !!row.disabled })) }
    }
    spend(hash('manage', user.id), 60, 5 * minute)
    return atomic(() => {
      if (session(req)?.id !== user.id) fail(401, '请重新登录。')
      if (action === 'auth-invite') return issue('invite')
      if (action !== 'auth-recover' && action !== 'auth-disable') fail(404, '未知操作。')
      const target = typeof body.id === 'string' && getUser(body.id)
      if (!target) fail(404, '账号不存在。')
      if (target.admin) fail(403, '此操作不适用于管理员。')
      if (action === 'auth-recover') {
        if (target.disabled) fail(409, '请先启用账号。')
        return issue('reset', target.id)
      }
      if (typeof body.disabled !== 'boolean') fail(400, '账号状态无效。')
      if (body.disabled) revoke(target.id)
      sql('UPDATE users SET disabled=? WHERE id=?').run(+body.disabled, target.id)
      return { ok: true }
    })
  }

  // Recovery is available to the server operator only, never an HTTP action.
  function recoverAdmin() {
    return atomic(() => {
      const row = sql('SELECT id FROM users WHERE admin=1 AND disabled=0').get()
      if (!row) throw new Error('No administrator found')
      return issue('reset', row.id)
    })
  }
  return { session, handle, recoverAdmin, close: () => db.close() }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv[2] !== 'recover' || process.argv.length !== 4)
    throw new Error('Usage: node server/auth.mjs recover <data-root>')
  const root = resolve(process.argv[3])
  if (!existsSync(join(root, 'auth.sqlite'))) throw new Error('Account database not found')
  // Match config.mjs. Explicit local mode uses the on-disk key even if the
  // operator's shell also happens to export a production master key.
  const env = process.env
  const mode = env.PRISM_MODE || (env.PRISM_MASTER_KEY_FILE || env.PRISM_MASTER_KEY ? 'production' : 'local')
  if (!['local', 'production'].includes(mode)) throw new Error('Invalid PRISM_MODE')
  const local = mode === 'local'
  let secret
  if (local) {
    secret = readFileSync(join(root, 'master.key'))
  } else {
    const key = env.PRISM_MASTER_KEY_FILE
      ? readFileSync(env.PRISM_MASTER_KEY_FILE, 'utf8').trim()
      : env.PRISM_MASTER_KEY
    if (!setupFormat.test(key || '') || new Set(key).size < 8) throw new Error('Invalid master key')
    secret = Buffer.from(key, 'hex')
  }
  if (secret.length !== 32) throw new Error('Invalid master key')
  const seal = join(root, 'installation')
  if (existsSync(seal)) {
    const check = createHmac('sha256', secret)
      .update('prism-web-v2:' + mode)
      .digest('hex')
    if (readFileSync(seal, 'utf8') !== check) throw new Error('Installation key does not match the data root')
  }
  const auth = createAuth({ root, secret, local })
  try {
    console.log('#reset=' + auth.recoverAdmin().token)
  } finally {
    auth.close()
  }
}
