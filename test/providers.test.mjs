import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { createProviders } from '../server/providers.mjs'

const manuscript = {
  files: { 'note.tex': Buffer.from('Original text.\r\nabc abc') },
  active: 'note.tex',
  question: '润色',
}
const change = { file: 'note.tex', before: 'Original text.', after: 'Improved text.' }
const key = 'personal-fake-key'

function fixture(t, config = {}) {
  const root = mkdtempSync(join(tmpdir(), 'prism-provider-test-'))
  const secret = randomBytes(32)
  const original = { ...process.env }
  for (const k of Object.keys(process.env)) if (/^PRISM_/.test(k)) delete process.env[k]
  Object.assign(process.env, config)
  t.after(() => {
    for (const k of Object.keys(process.env)) if (/^PRISM_/.test(k)) delete process.env[k]
    Object.assign(process.env, original)
    rmSync(root, { recursive: true, force: true })
  })
  return { root, secret }
}

test('per-user encrypted settings, no automatic requests, no shared model overrides', async (t) => {
  const config = fixture(t, { PRISM_OPENAI_API_KEY: 'shared-test-key', PRISM_OPENAI_MODEL: 'operator-model' })
  const p = createProviders(config)
  const net = t.mock.method(globalThis, 'fetch', () => {
    throw Error('unexpected request')
  })
  const a = await p.save('alice', { provider: 'openai', model: 'my-model', apiKey: key })
  const b = await p.status('bob')
  assert(a.available && b.available)
  assert.equal(a.model, 'my-model')
  assert.equal(b.model, 'operator-model')
  assert(!JSON.stringify([a, b]).includes(key))
  assert(!JSON.stringify([a, b]).includes('shared-test-key'))
  await assert.rejects(p.save('bob', { provider: 'openai', model: 'expensive' }), /共享/)
  await assert.rejects(p.save('bob', { provider: 'codex' }))
  await assert.rejects(p.test('bob', { provider: 'openai', url: 'http://localhost/' }))
  await assert.rejects(p.test('bob', { provider: 'gemini', model: '../foo', apiKey: key }))
  assert.equal(net.mock.callCount(), 0)
  const dir = join(config.root, 'providers')
  const first = join(dir, readdirSync(dir)[0])
  const bytes = readFileSync(first)
  assert(!bytes.includes(key) && !bytes.includes('my-model'))
  assert.equal((await createProviders(config).status('alice')).model, 'my-model')
  await p.save('bob', { provider: 'openai' })
  const second = join(
    dir,
    readdirSync(dir).find((n) => join(dir, n) !== first),
  )
  writeFileSync(second, bytes)
  await assert.rejects(p.status('bob'), /解密/)
  bytes[25] ^= 1
  writeFileSync(first, bytes)
  await assert.rejects(p.status('alice'), /解密/)
})

test('all five API adapters transmit only on explicit test or ask and validate edits', async (t) => {
  const config = fixture(t, {
    PRISM_CUSTOM_BASE_URL: 'https://gateway.example/v1',
    PRISM_CUSTOM_MODEL: 'vendor/test',
  })
  const p = createProviders(config)
  let sent, result, extra
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    sent = { url, ...init }
    const text = JSON.stringify(result)
    if (extra) return extra()
    return Response.json({
      status: 'completed',
      output: [{ content: [{ type: 'output_text', text }] }],
      stop_reason: 'end_turn',
      content: [{ type: 'text', text }],
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text }] } }],
      choices: [{ finish_reason: 'stop', message: { content: text } }],
    })
  })
  for (const [provider, host] of Object.entries({
    openai: 'api.openai.com',
    deepseek: 'api.deepseek.com',
    anthropic: 'api.anthropic.com',
    gemini: 'generativelanguage.googleapis.com',
    custom: 'gateway.example',
  })) {
    result = { answer: 'OK', edits: [] }
    assert((await p.test('bob', { provider, apiKey: key })).ok)
    assert(!sent.body.includes('Original text'))
    assert(!(await p.status('bob')).available)
    await p.save('alice', { provider, apiKey: key })
    result = { answer: 'Edited', edits: [change] }
    assert.deepEqual(
      await p.ask('alice', { ...manuscript, image: { data: Buffer.from('test'), ext: 'png' } }),
      result,
    )
    assert.equal(new URL(sent.url).host, host)
    assert.equal(sent.redirect, 'error')
    assert(sent.body.includes('Original text') && sent.body.includes('dGVzdA=='))
    assert(JSON.stringify(sent.headers).includes(key))
    assert(!sent.url.includes(key) && !sent.body.includes(key))
    result = { answer: 'Ambiguous', edits: [change, { ...change, before: 'abc' }] }
    assert.deepEqual((await p.ask('alice', manuscript)).edits, [])
  }
  result = { answer: key, edits: [] }
  await assert.rejects(p.ask('alice', manuscript), (e) => !e.message.includes(key))
  extra = () => new Response(key, { status: 401 })
  await assert.rejects(p.ask('alice', manuscript), /无效/)
  extra = () => new Response('not JSON')
  await assert.rejects(p.ask('alice', manuscript), /JSON/)
  extra = () =>
    new Promise((_, reject) => sent.signal.addEventListener('abort', () => reject(Error('cancel'))))
  const controller = new AbortController()
  const pending = p.ask('alice', { ...manuscript, signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  process.env.PRISM_CUSTOM_BASE_URL = 'https://other.example/v1'
  assert(!(await createProviders(config).status('alice')).available)
  assert(!(await p.save('alice', { provider: 'custom', removeKey: true })).available)
})

test('rejects unsafe gateway configuration and invalid secret sizes', (t) => {
  const config = fixture(t, { PRISM_CUSTOM_MODEL: 'test', PRISM_CUSTOM_BASE_URL: 'http://127.0.0.1/v1' })
  assert.throws(() => createProviders(config), /HTTPS/)
  delete process.env.PRISM_CUSTOM_BASE_URL
  assert.throws(() => createProviders({ ...config, secret: randomBytes(1) }), /32/)
})
