import { strict as assert } from 'node:assert'
import test from 'node:test'
import { websearch } from '../server/websearch.mjs'

const secret = 'tvly-example-secret'
const article = { key: 'Solar_power', title: 'Solar power', excerpt: 'Harnesses <b>sunlight</b> &amp; heat.' }
const entity = { id: 'Q123', label: '太阳能', description: '能量&#x6765;源' }

function mockProviders(t, responder, useKey = false) {
  const stored = process.env.PRISM_TAVILY_API_KEY
  if (useKey) process.env.PRISM_TAVILY_API_KEY = secret
  else delete process.env.PRISM_TAVILY_API_KEY
  t.after(() => {
    if (stored === undefined) delete process.env.PRISM_TAVILY_API_KEY
    else process.env.PRISM_TAVILY_API_KEY = stored
  })
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const parsed = new URL(url)
    calls.push({ parsed, options })
    return responder(parsed.hostname, options)
  })
  return calls
}

test('public searches use fixed origins, literal query parameters, bounded and clean citations', async (t) => {
  const calls = mockProviders(t, (host) =>
    Response.json(
      host === 'api.wikimedia.org'
        ? { pages: [article, { ...article, title: 'Duplicate URL' }, { ...article, key: '..' }] }
        : { search: [{ ...entity, label: 'SOLAR POWER' }, entity, { ...entity, id: 'Q2/abc' }] },
    ),
  )
  const query = '太阳 & limit=999 https://untrusted.example.com'
  const result = await websearch({ query, limit: 99 })
  assert.deepEqual(result, {
    sources: [
      {
        kind: 'web',
        provider: 'Wikipedia',
        title: 'Solar power',
        summary: 'Harnesses sunlight & heat.',
        url: 'https://zh.wikipedia.org/wiki/Solar_power',
      },
      {
        kind: 'web',
        provider: 'Wikidata',
        title: '太阳能',
        summary: '能量来源',
        url: 'https://www.wikidata.org/wiki/Q123',
      },
    ],
    warnings: [],
  })
  assert.deepEqual(
    calls.map((c) => c.parsed.origin),
    ['https://api.wikimedia.org', 'https://www.wikidata.org'],
  )
  for (const { parsed, options } of calls) {
    assert.equal(parsed.searchParams.get('limit'), '12')
    assert.equal(parsed.searchParams.get('q') || parsed.searchParams.get('search'), query)
    assert.equal(options.redirect, 'error')
    assert.ok(options.signal instanceof AbortSignal)
    assert.equal(options.headers.Authorization, undefined)
  }
})

test('Tavily uses bearer POST and drops unsafe links, tracking duplicates, and echoed secrets', async (t) => {
  const results = [
    'https://example.org/p?utm_medium=alias#section',
    'https://example.org/p',
    'javascript:bad',
    'https://localhost/',
    'https://internal.local/',
    'https://127.1/',
    'https://[::1]/',
    'https://guest:password@example.org/',
    'http://example.org/',
    'https://example.org/private',
  ].map((url, i) => ({ url, title: 'Page ' + i, content: i === 9 ? secret : 'x'.repeat(3000) }))
  const calls = mockProviders(t, () => Response.json({ results }), true)
  const result = await websearch({ query: 'solar power', limit: 10 })
  assert.equal(calls.length, 1)
  const { parsed, options } = calls[0]
  assert.equal(parsed.href, 'https://api.tavily.com/search')
  assert.equal(options.method, 'POST')
  assert.equal(options.redirect, 'error')
  assert.equal(options.headers.Authorization, 'Bearer ' + secret)
  assert.deepEqual(JSON.parse(options.body), {
    query: 'solar power',
    search_depth: 'basic',
    max_results: 10,
    include_raw_content: false,
  })
  assert.deepEqual(result.warnings, [])
  assert.equal(result.sources.length, 1)
  assert.deepEqual(result.sources[0], {
    kind: 'web',
    title: 'Page 0',
    provider: 'Tavily',
    url: 'https://example.org/p',
    summary: 'x'.repeat(1000),
  })
})

test('Tavily errors or empty responses fall back to public search without forwarding credentials', async (t) => {
  let fail = true
  const calls = mockProviders(
    t,
    (host) => {
      if (host === 'api.tavily.com') {
        if (fail) throw Error(secret)
        return Response.json({ results: [] })
      }
      return host === 'api.wikimedia.org'
        ? Response.json({ pages: [article] })
        : new Response(secret, { status: 429 })
    },
    true,
  )
  for (const broken of [true, false]) {
    fail = broken
    const result = await websearch({ query: 'solar power' })
    assert.equal(result.sources[0].url, 'https://en.wikipedia.org/wiki/Solar_power')
    assert.deepEqual(
      result.warnings.map((w) => w.split(' ')[0]),
      ['Tavily', 'Wikidata'],
    )
    assert.ok(!JSON.stringify(result).includes(secret))
  }
  assert.equal(calls.length, 6)
  for (const { parsed, options } of calls.filter((c) => c.parsed.hostname !== 'api.tavily.com')) {
    assert.equal(options.headers.Authorization, undefined)
    assert.ok(!JSON.stringify([parsed.href, options.body]).includes(secret))
  }
})

test('both declared and streamed oversized responses are rejected', async (t) => {
  mockProviders(t, (host) =>
    host === 'api.wikimedia.org'
      ? Response.json({ pages: [article] }, { headers: { 'Content-Length': '9000000' } })
      : Response.json({ search: [entity], padding: 'x'.repeat(1024 * 1024) }),
  )
  const { sources, warnings } = await websearch({ query: 'solar' })
  assert.deepEqual(sources, [])
  assert.equal(warnings.length, 2)
})

test('no hits, provider timeouts and invalid responses produce actionable warnings', async (t) => {
  let empty = true
  mockProviders(t, (host, { signal }) => {
    if (empty) return Response.json({ pages: [], search: [] })
    if (host === 'api.wikimedia.org') signal.throwIfAborted()
    return new Response('not JSON')
  })
  const noHits = await websearch({ query: 'solar' })
  assert.deepEqual(noHits.sources, [])
  assert.match(noHits.warnings[0], /关键词/)
  empty = false
  t.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort())
  const failures = await websearch({ query: 'solar' })
  assert.deepEqual(failures.sources, [])
  assert.equal(failures.warnings.length, 2)
})

test('invalid terms and cancellation never trigger retries or leak to fallback providers', async (t) => {
  const controller = new AbortController()
  const calls = mockProviders(
    t,
    (host, { signal }) => {
      controller.abort()
      signal.throwIfAborted()
    },
    true,
  )
  for (const query of [null, '    ', 'x'.repeat(401)]) await assert.rejects(websearch({ query }), /400/)
  await assert.rejects(websearch({ query: 'solar', signal: AbortSignal.abort() }), { name: 'AbortError' })
  assert.equal(calls.length, 0)
  await assert.rejects(websearch({ query: 'solar', signal: controller.signal }), { name: 'AbortError' })
  assert.equal(calls.length, 1)
})
