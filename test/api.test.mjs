import test from 'node:test'
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test(
  'loopback HTTP: closed data routes, origin, session, model selection, revisions and logout',
  { timeout: 45000 },
  async (t) => {
    const tmp = await mkdtemp(join(tmpdir(), 'prism-web-check-'))
    const probe = createServer()
    probe.listen(0, '127.0.0.1')
    await once(probe, 'listening')
    const port = probe.address().port
    const origin = 'http://127.0.0.1:' + port
    await new Promise((resolve) => probe.close(resolve))
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !/^(?:PRISM_|NODE_ENV)/i.test(k)),
    )
    const app = spawn(process.execPath, [fileURLToPath(new URL('../server/main.mjs', import.meta.url))], {
      windowsHide: true,
      env: { ...env, PRISM_PORT: String(port), PRISM_DATA: tmp, PRISM_MODE: 'local' },
    })
    t.after(async () => {
      if (app.exitCode === null) {
        const exit = once(app, 'exit')
        app.kill()
        await exit
      }
      await rm(tmp, { recursive: true, force: true, maxRetries: 3 })
    })
    await once(app.stdout, 'data')
    let cookie = '',
      uid = ''
    async function call(action, body = {}, status = 200, headers = {}) {
      const res = await fetch(origin + '/api/' + action, {
        method: 'POST',
        headers: {
          Origin: origin,
          'X-Prism': 'web2',
          'X-Prism-Account': uid,
          Cookie: cookie,
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      assert.equal(res.status, status, action + ' HTTP ' + res.status + ' ' + (data.error || ''))
      if (res.headers.has('set-cookie')) {
        assert.match(res.headers.get('set-cookie'), /HttpOnly/i)
        assert.match(res.headers.get('set-cookie'), /SameSite=Strict/i)
        cookie = res.headers.get('set-cookie').split(';')[0]
      }
      return data
    }
    await call('init', {}, 401)
    await call('auth-status', {}, 403, { Origin: 'https://example.org' })
    await call('auth-status', {}, 403, { 'X-Prism': '' })
    const credential = { email: 'writer@example.org', password: randomBytes(24).toString('hex') }
    const { user } = await call('auth-register', credential)
    assert.ok(user.admin)
    uid = user.id
    await call('init', {}, 401, { 'X-Prism-Account': 'another' })
    const { current: p } = await call('init')
    const build = await call('compile', { id: p.id })
    assert.equal(Buffer.from(build.pdf, 'base64').subarray(0, 5).toString(), '%PDF-')
    const audit = await call('research', { id: p.id, revision: p.rev, mode: 'audit' })
    assert.match(audit.answer, /引用体检/)
    assert.equal(audit.token, undefined)
    await call('research', { id: p.id, revision: p.rev, mode: 'web', query: '   ' }, 400)
    await call('research', { id: p.id, revision: p.rev, mode: 'unknown' }, 400)
    await call('save', { ...p, name: 'Saved' })
    await call('research', { id: p.id, revision: p.rev, mode: 'audit' }, 409)
    await call('compile', { id: p.id, revision: p.rev, force: true }, 409)
    await call('save', p, 409)
    const fake = randomBytes(16).toString('hex')
    const result = await call('model-save', { provider: 'deepseek', model: 'test-model', apiKey: fake })
    assert.equal(result.provider, 'deepseek')
    assert.ok(!JSON.stringify(result).includes(fake))
    await call(
      'agent',
      {
        id: p.id,
        revision: p.rev + 1,
        active: 'main.tex',
        question: 'test',
        provider: 'openai',
        model: 'old',
      },
      409,
    )
    await call('auth-invite', {}, 403)
    const first = cookie
    await call('auth-logout')
    await call('init', {}, 401, { Cookie: first })
    await call('auth-login', credential)
    assert.notEqual(first, cookie)
    assert.equal((await call('init')).current.name, 'Saved')
  },
)
