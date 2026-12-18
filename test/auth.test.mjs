import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { createAuth } from '../server/auth.mjs'

const password = 'a long and local passphrase'
const changed = '换一个更长且独一无二的测试专用密码'
const email = 'owner@example.org'
const member = 'guest@example.org'
const cli = fileURLToPath(new URL('../server/auth.mjs', import.meta.url))
const setupToken = () => randomBytes(32).toString('hex')
function fixture(t, local = false) {
  const root = mkdtempSync(join(tmpdir(), 'prism-auth-'))
  const secret = randomBytes(32)
  const previous = process.env.PRISM_SETUP_TOKEN
  const token = setupToken()
  process.env.PRISM_SETUP_TOKEN = token
  const auth = createAuth({ root, secret, local })
  t.after(() => {
    auth.close()
    if (previous === undefined) delete process.env.PRISM_SETUP_TOKEN
    else process.env.PRISM_SETUP_TOKEN = previous
    rmSync(root, { recursive: true, force: true })
  })
  async function call(action, body = {}, cookie = '', ip = '127.0.0.1') {
    const headers = {}
    const data = await auth.handle(
      'auth-' + action,
      body,
      { headers: { cookie } },
      {
        setHeader: (key, value) => {
          headers[key] = value
        },
      },
      ip,
    )
    assert.equal(headers['Cache-Control'], 'no-store')
    return { data, raw: headers['Set-Cookie'], cookie: headers['Set-Cookie']?.split(';')[0] }
  }
  return { call, token, root, secret, auth }
}

test('first public account is closed and the setup grant cannot be replayed', async (t) => {
  const { call, token, root, secret } = fixture(t)
  assert.deepEqual((await call('status')).data, { local: false, setup: true, user: null })
  const register = (raw = token, pass = password) => call('register', { email, password: pass, token: raw })
  await assert.rejects(register(''), { status: 403 })
  await assert.rejects(register(setupToken()), { status: 403 })
  await assert.rejects(register(token, 'short'), { status: 400 })
  const pair = await Promise.allSettled([register(), register()])
  assert.equal(pair.filter((entry) => entry.status === 'fulfilled').length, 1)
  const admin = pair.find((entry) => entry.status === 'fulfilled').value
  assert.match(admin.raw, /^__Host-prism=[a-zA-Z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Secure;/)
  assert.deepEqual((await call('status', {}, admin.cookie)).data, {
    local: false,
    setup: false,
    user: admin.data.user,
  })
  await assert.rejects(call('register', { email: member, password, token }), { status: 403 })
  assert.equal((await call('status', {}, admin.cookie + '; ' + admin.cookie)).data.user, null)
  assert.equal((await call('status', {}, admin.cookie + 'x')).data.user, null)
  const reopened = createAuth({ root, secret, local: false })
  try {
    assert.deepEqual(reopened.session({ headers: { cookie: admin.cookie } }), admin.data.user)
  } finally {
    reopened.close()
  }
  const out = await call('logout', {}, admin.cookie)
  assert.match(out.raw, /Max-Age=0/)
  assert.equal((await call('status', {}, admin.cookie)).data.user, null)
  await assert.rejects(call('invite'), { status: 401 })
})

test('invite, separation of roles, password rotation, recovery and account revocation', async (t) => {
  const { call, token, root } = fixture(t)
  const a = await call('register', { email, password, token })
  const admin = (action, body) => call(action, body, a.cookie)
  assert.equal(a.data.user.admin, true)
  const invite = (await admin('invite')).data
  const signup = { email: member, password, token: invite.token }
  await assert.rejects(call('register', { ...signup, email }), { status: 409 })
  const b = await call('register', signup)
  const id = b.data.user.id
  assert.equal(b.data.user.admin, false)
  assert.equal((await admin('users')).data.users.length, 2)
  await assert.rejects(call('register', { ...signup, email: 'extra@example.org' }), { status: 403 })
  for (const action of ['invite', 'users', 'disable', 'recover'])
    await assert.rejects(call(action, { id, disabled: true }, b.cookie), { status: 403 })
  await assert.rejects(admin('disable', { id: a.data.user.id, disabled: true }), { status: 403 })
  await assert.rejects(admin('recover', { id: a.data.user.id }), { status: 403 })
  const login = (pass = password) => call('login', { email: member.toUpperCase(), password: pass })
  const session = await login()
  await assert.rejects(call('change', { oldPassword: changed, password: changed }, b.cookie), { status: 401 })
  const newSession = await call('change', { oldPassword: password, password: changed }, b.cookie)
  for (const cookie of [session.cookie, b.cookie])
    assert.equal((await call('status', {}, cookie)).data.user, null)
  await assert.rejects(login(), { status: 401 })
  const stale = (await admin('recover', { id })).data
  const valid = (await admin('recover', { id })).data
  await assert.rejects(call('reset', { ...stale, password }), { status: 403 })
  const reset = await call('reset', { ...valid, password })
  assert.equal(reset.cookie, undefined)
  assert.equal((await call('status', {}, newSession.cookie)).data.user, null)
  await assert.rejects(call('reset', { ...valid, password }), { status: 403 })
  const signed = await login()
  const link = (await admin('recover', { id })).data
  await admin('disable', { id, disabled: true })
  await assert.rejects(login(), { status: 401 })
  await admin('disable', { id, disabled: false })
  await assert.rejects(call('reset', { ...link, password }), { status: 403 })
  assert.equal((await call('status', {}, signed.cookie)).data.user, null)
  assert.equal((await login()).data.user.id, id)
  const db = new DatabaseSync(join(root, 'auth.sqlite'), { readOnly: true })
  try {
    const rows = db.prepare('SELECT digest,salt FROM users').all()
    assert.notDeepEqual(rows[0].salt, rows[1].salt)
    assert.notDeepEqual(rows[0].digest, rows[1].digest)
    assert.equal(db.prepare('SELECT 1 FROM sessions WHERE token=?').get(a.cookie.split('=')[1]), undefined)
  } finally {
    db.close()
  }
})

test('local mode allows only one account and supports offline administrator recovery', async (t) => {
  const { call, root, secret } = fixture(t, true)
  const a = await call('register', { email, password })
  assert.doesNotMatch(a.raw, /; Secure/)
  await assert.rejects(call('invite', {}, a.cookie), { status: 403 })
  await assert.rejects(call('register', { email: member, password }), { status: 403 })
  writeFileSync(join(root, 'master.key'), secret)
  const env = { ...process.env }
  delete env.PRISM_MASTER_KEY
  delete env.PRISM_MASTER_KEY_FILE
  const result = execFileSync(process.execPath, [cli, 'recover', root], { env, encoding: 'utf8' }).trim()
  assert.match(result, /^#reset=[A-Za-z0-9_-]{43}$/)
  await call('reset', { token: result.slice(7), password: changed })
  assert.equal((await call('status', {}, a.cookie)).data.user, null)
  assert.equal((await call('login', { email, password: changed })).data.user.id, a.data.user.id)
})

test('rate limits persist across IP changes and expired links and sessions are rejected', async (t) => {
  const { call, token } = fixture(t)
  const a = await call('register', { email, password, token })
  const grant = (await call('invite', {}, a.cookie)).data
  for (let i = 0; i < 8; i++)
    await assert.rejects(call('login', { email, password: 'wrong' }, '', '192.0.2.' + i), { status: 401 })
  await assert.rejects(call('login', { email, password }), { status: 429 })
  const now = Date.now()
  t.mock.method(Date, 'now', () => now + 3 * 3600000)
  assert.equal((await call('status', {}, a.cookie)).data.user, null)
  assert.equal((await call('login', { email, password })).data.user.id, a.data.user.id)
  Date.now.mock.mockImplementation(() => grant.expiresAt + 1)
  await assert.rejects(call('register', { email: member, password, token: grant.token }), { status: 403 })
})

test('production requires separate configuration and CLI recovery works with a mounted key', async (t) => {
  const { call, root, secret, token } = fixture(t)
  for (const invalid of ['', 'wrong', secret.toString('hex')]) {
    process.env.PRISM_SETUP_TOKEN = invalid
    assert.throws(() => createAuth({ root, secret, local: false }), /PRISM_SETUP_TOKEN/)
  }
  const a = await call('register', { email, password, token })
  const file = join(root, 'key.txt')
  writeFileSync(file, secret.toString('hex') + '\n')
  const env = { ...process.env, PRISM_MASTER_KEY_FILE: file, PRISM_MASTER_KEY: 'ignored' }
  const result = execFileSync(process.execPath, [cli, 'recover', root], { env, encoding: 'utf8' }).trim()
  const reset = () => call('reset', { token: result.slice(7), password: changed })
  const attempts = await Promise.allSettled([reset(), reset()])
  assert.equal(attempts.filter((item) => item.status === 'fulfilled').length, 1)
  assert.equal(attempts.find((item) => item.status === 'rejected').reason.status, 403)
  assert.equal((await call('status', {}, a.cookie)).data.user, null)
  assert.equal((await call('login', { email, password: changed })).data.user.id, a.data.user.id)
})
