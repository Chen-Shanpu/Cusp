import test from 'node:test'
import assert from 'node:assert/strict'
import { literature } from '../server/literature.mjs'

const crossref = (...items) => Response.json({ message: { items } })
const europe = (...result) => Response.json({ resultList: { result } })
const paper = {
  DOI: '10.1234/PAPER.1',
  title: ['<i>Fiber</i> &amp; dispersion'],
  author: [{ family: 'Zhou', given: 'Q.' }],
  published: { 'date-parts': [[2023]] },
  'container-title': ['Journal of Testing'],
  type: 'journal-article',
}
const abstract = {
  doi: '10.1234/paper.1',
  title: 'Fiber & dispersion.',
  abstractText: '<jats:p>A study of &#x3b1; particles.</jats:p>',
  pageInfo: '2-5',
}
const preprint = {
  id: '10.48550/arxiv.1706.03762',
  attributes: {
    titles: [{ title: 'Attention Is All You Need' }],
    publicationYear: 2017,
    creators: [{ familyName: 'Vaswani', givenName: 'Ashish' }],
    descriptions: [{ descriptionType: 'Abstract', description: 'A new model.' }],
  },
}

test('keyword search uses fixed origins once, merges by DOI and prioritizes relevant abstracts', async (t) => {
  const net = t.mock.method(globalThis, 'fetch', async (url) =>
    url.includes('datacite')
      ? Response.json({ data: [] })
      : url.includes('crossref')
        ? crossref({ DOI: '10.1234/other', title: ['Fiber dispersion'] }, paper)
        : europe({ ...abstract, doi: '10.1234/unrelated', title: 'Plant biology' }, abstract),
  )
  const { sources, warnings } = await literature({ query: 'fiber dispersion', limit: 2 })
  assert.deepEqual(warnings, [])
  assert.equal(sources.length, 2)
  assert.deepEqual(sources[0], {
    kind: 'paper',
    provider: 'Europe PMC',
    title: 'Fiber & dispersion',
    url: 'https://doi.org/10.1234/paper.1',
    doi: '10.1234/paper.1',
    authors: ['Zhou, Q.'],
    summary: 'A study of α particles.',
    journal: 'Journal of Testing',
    year: 2023,
    type: 'journal-article',
    volume: '',
    pages: '2-5',
  })
  assert.equal(sources[1].doi, '10.1234/other')
  const requests = net.mock.calls.map(({ arguments: [url, init] }) => {
    assert.equal(init.redirect, 'error')
    assert(init.signal instanceof AbortSignal)
    return new URL(url)
  })
  assert.deepEqual(
    requests.map((r) => r.origin),
    ['https://api.crossref.org', 'https://www.ebi.ac.uk', 'https://api.datacite.org'],
  )
  assert.equal(requests[0].searchParams.get('query.bibliographic'), 'fiber dispersion')
  assert.equal(requests[1].searchParams.get('resultType'), 'core')
  assert.equal(requests[2].searchParams.get('prefix'), '10.48550')
})

test('exact arXiv title ranks above similar titles, and arXiv identifiers query only DataCite', async (t) => {
  const net = t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('crossref'))
      return crossref({ ...paper, title: ['Attention Is All You Need for Testing'] })
    if (url.includes('ebi.ac.uk')) return europe()
    return Response.json({ data: url.includes('?') ? [preprint] : preprint })
  })
  for (const query of ['Attention Is All You Need', 'arXiv:1706.03762', '10.48550/arXiv.1706.03762']) {
    const { sources, warnings } = await literature({ query, limit: 1 })
    assert.deepEqual(warnings, [])
    assert.deepEqual(sources, [
      {
        kind: 'paper',
        provider: 'DataCite',
        title: 'Attention Is All You Need',
        doi: preprint.id,
        url: 'https://doi.org/' + preprint.id,
        authors: ['Vaswani, Ashish'],
        year: 2017,
        journal: 'arXiv',
        summary: 'A new model.',
        volume: '',
        pages: '',
        type: 'preprint',
      },
    ])
  }
  assert.equal(net.mock.callCount(), 5)
  assert.equal(net.mock.calls[4].arguments[0], 'https://api.datacite.org/dois/' + preprint.id)
})

test('exact DOI accepts a resolver URL and discards nonmatching suggestions', async (t) => {
  const net = t.mock.method(globalThis, 'fetch', async (url) =>
    url.includes('crossref')
      ? Response.json({ message: paper })
      : europe({ ...abstract, doi: '10.1234/other' }),
  )
  const { sources, warnings } = await literature({ query: 'https://doi.org/10.1234%2FPAPER.1' })
  assert.deepEqual(warnings, [])
  assert.equal(sources.length, 1)
  assert.equal(sources[0].doi, '10.1234/paper.1')
  assert.equal(sources[0].summary, '')
  assert.equal(net.mock.calls[0].arguments[0], 'https://api.crossref.org/works/10.1234%2Fpaper.1')
  assert.equal(new URL(net.mock.calls[1].arguments[0]).searchParams.get('query'), 'DOI:"10.1234/paper.1"')
})

test('a DOI with no exact hit reports no match instead of a network failure', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) =>
    url.includes('crossref') ? new Response(null, { status: 404 }) : europe(abstract),
  )
  const { sources, warnings } = await literature({ query: 'doi:10.1234/other' })
  assert.deepEqual(sources, [])
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /未查到该 DOI/)
})

test('one offline index leaves safe, bounded records from the other, including papers without DOI', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.includes('crossref')) throw Error('private network details')
    if (url.includes('datacite')) return Response.json({ data: [] })
    return europe(
      {
        source: 'MED',
        id: '123',
        title: '&lt;b&gt;Fiber&lt;/b&gt;\u202etest',
        abstractText: 'x'.repeat(5000),
        authorList: { author: [{ lastName: 'Foo', firstName: 'A' }] },
        journalInfo: { journal: { title: 'Optics' } },
        pubYear: '2024',
        url: 'javascript:alert(1)',
      },
      { title: 'Hostile', source: '../xyz', id: '/foo' },
      { title: 'Unsafe DOI', doi: '10.1234/../../bad' },
    )
  })
  const { sources, warnings } = await literature({ query: 'fiber' })
  assert.equal(sources.length, 1)
  assert.equal(sources[0].title, 'Fiber test')
  assert.equal(sources[0].url, 'https://europepmc.org/article/MED/123')
  assert.equal(sources[0].summary.length, 1400)
  assert.equal(sources[0].year, 2024)
  assert.equal(sources[0].journal, 'Optics')
  assert.deepEqual(sources[0].authors, ['Foo, A'])
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /Crossref/)
  assert.doesNotMatch(warnings[0], /private/)
})

test('oversize streams without Content-Length and failed responses yield only public warnings', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) =>
    url.includes('crossref')
      ? crossref({ ...paper, abstract: 'x'.repeat(2 * 1024 * 1024) })
      : new Response('private details', { status: 429 }),
  )
  const { sources, warnings } = await literature({ query: 'fiber' })
  assert.deepEqual(sources, [])
  assert.equal(warnings.length, 3)
  assert.doesNotMatch(warnings.join(''), /private/)
})

test('malformed queries and pre-cancelled requests never contact an index', async (t) => {
  const net = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('unexpected network')
  })
  for (const query of ['', '  ', null, 'x'.repeat(401), '10.1234/../../bad'])
    await assert.rejects(literature({ query }))
  await assert.rejects(literature({ query: 'fiber', signal: AbortSignal.abort() }), { name: 'AbortError' })
  assert.equal(net.mock.callCount(), 0)
})

test('abort cancels all in-flight requests and propagates to the caller', async (t) => {
  const controller = new AbortController()
  const net = t.mock.method(
    globalThis,
    'fetch',
    (_, { signal }) =>
      new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
      ),
  )
  const pending = literature({ query: 'fiber', signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(net.mock.callCount(), 3)
  assert(net.mock.calls.every((call) => call.arguments[1].signal.aborted))
})
