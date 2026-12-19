const maxBytes = 2 * 1024 * 1024
const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—' }

// Indexes return untrusted metadata, including JATS and encoded HTML.
function plain(value, limit = 180) {
  if (typeof value !== 'string') return ''
  const text = value
    .slice(0, 12000)
    .replace(/&(#[0-9]{1,7}|#x[\da-f]{1,6}|[a-z]{2,6});/gi, (entity, name) => {
      if (!name.startsWith('#')) return entities[name] ?? entity
      const n = Number(name.slice(1).replace(/^x/i, '0x'))
      return n <= 0x10ffff ? String.fromCodePoint(n) : ''
    })
    .replace(/<\/?(?:jats:)?(?:sub|sup|i|b|em|strong)>/gi, '')
    .replace(/<\/?[a-z][^<>]*>/gi, ' ')
    .replace(/</g, '＜')
    .replace(/>/g, '＞')
    .replace(/[\\\p{Cc}\p{Cf}\p{Cs}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length <= limit ? text : text.slice(0, limit - 1).trimEnd() + '…'
}

function normalizeDoi(value) {
  if (typeof value !== 'string' || value.length > 400) return ''
  let doi = value.trim().replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, '')
  try {
    doi = decodeURIComponent(doi)
  } catch {
    return ''
  }
  return /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(doi) && !doi.split('/').some((p) => /^\.{1,2}$/.test(p))
    ? doi.toLowerCase()
    : ''
}

function arxivDoi(query) {
  const match =
    /^(?:arxiv:\s*|https?:\/\/arxiv\.org\/(?:abs|pdf)\/)(\d{4}\.\d{4,5}|[a-z.-]+\/\d{7})(?:v\d+)?(?:\.pdf)?$/i.exec(
      query,
    )
  return match ? '10.48550/arxiv.' + match[1].toLowerCase() : ''
}

async function request(url, signal, exact = false) {
  const response = await fetch(url, {
    signal,
    redirect: 'error',
    headers: { Accept: 'application/json', 'User-Agent': 'Cusp/2.2 (https://github.com/Chen-Shanpu/Cusp)' },
  })
  if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel()
    if (response.status === 404 && exact) return null
    throw Error()
  }
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    signal.throwIfAborted()
    size += chunk.length
    if (size > maxBytes) throw Error()
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function crossref({ query, doi, rows, signal }) {
  const path = doi
    ? '/' + encodeURIComponent(doi)
    : '?' +
      new URLSearchParams({
        'query.bibliographic': query,
        rows,
        select: 'DOI,title,author,published,container-title,volume,page,type,abstract',
      })
  const data = await request('https://api.crossref.org/works' + path, signal, !!doi)
  if (data === null && doi) return []
  const items = doi ? [data.message] : data.message.items
  return items.slice(0, rows).map((i) => ({
    doi: i.DOI,
    title: i.title?.[0],
    authors: i.author,
    year: i.published?.['date-parts']?.[0]?.[0],
    journal: i['container-title']?.[0],
    volume: i.volume,
    pages: i.page,
    type: i.type,
    summary: i.abstract,
  }))
}

async function europePmc({ doi, terms, rows, signal }) {
  // Do not let arbitrary input change the index's field filters or query operators.
  const params = new URLSearchParams({
    query: doi ? 'DOI:"' + doi + '"' : 'TITLE_ABS:(' + terms.map((t) => '"' + t + '"').join(' ') + ')',
    format: 'json',
    resultType: 'core',
    pageSize: doi ? 1 : rows,
  })
  const data = await request('https://www.ebi.ac.uk/europepmc/webservices/rest/search?' + params, signal)
  return data.resultList.result.slice(0, rows).map((i) => ({
    doi: i.doi,
    title: i.title,
    authors: i.authorList?.author,
    year: i.pubYear,
    journal: i.journalInfo?.journal?.title,
    volume: i.journalInfo?.volume,
    pages: i.pageInfo,
    type: i.pubTypeList?.pubType?.includes('Journal Article') ? 'journal-article' : '',
    summary: i.abstractText,
    url:
      /^[A-Z]{2,10}$/.test(i.source) && /^[a-z0-9_-]{1,60}$/i.test(i.id ?? '')
        ? 'https://europepmc.org/article/' + i.source + '/' + i.id
        : '',
  }))
}

// arXiv DOIs are registered with DataCite. Scope keyword search to this
// prefix so that datasets and other unrelated resource types stay out.
async function dataCite({ doi, terms, rows, signal }) {
  const path = doi
    ? '/' + doi
    : '?' +
      new URLSearchParams({
        prefix: '10.48550',
        query: 'titles.title:(' + terms.map((t) => '"' + t + '"').join(' AND ') + ')',
        sort: 'relevance',
        'page[size]': rows,
        'fields[dois]': 'titles,creators,publicationYear,descriptions',
      })
  const response = await request('https://api.datacite.org/dois' + path, signal, !!doi)
  if (response === null && doi) return []
  const items = doi ? [response.data] : response.data
  return items
    .slice(0, rows)
    .filter((i) => /^10\.48550\/arxiv\./i.test(i.id))
    .map(({ id, attributes: a }) => ({
      doi: id,
      title: a.titles?.[0]?.title,
      authors: a.creators,
      year: a.publicationYear,
      journal: 'arXiv',
      type: 'preprint',
      summary: a.descriptions?.find((d) => d.descriptionType === 'Abstract')?.description,
    }))
}

function paper(provider, item) {
  const doi = normalizeDoi(item.doi)
  const url = doi ? 'https://doi.org/' + doi : item.url
  const title = plain(item.title, 480)
  if (!title || !url) return
  const authors = (Array.isArray(item.authors) ? item.authors : [])
    .slice(0, 60)
    .map(
      (a) =>
        [plain(a?.family ?? a?.lastName ?? a?.familyName), plain(a?.given ?? a?.firstName ?? a?.givenName)]
          .filter(Boolean)
          .join(', ') || plain(a?.name ?? a?.fullName ?? a?.collectiveName),
    )
    .filter(Boolean)
  return {
    kind: 'paper',
    provider,
    title,
    url,
    doi,
    authors,
    year:
      ['number', 'string'].includes(typeof item.year) && /^[12]\d{3}$/.test(item.year)
        ? Number(item.year)
        : null,
    journal: plain(item.journal),
    summary: plain(item.summary, 1400),
    volume: plain(item.volume, 40),
    pages: plain(item.pages, 60),
    type: plain(item.type, 60),
  }
}

function rank(p, query, terms, index) {
  const title = p.title.toLowerCase()
  const other = [p.summary, p.journal, ...p.authors, p.year].join(' ').toLowerCase()
  const hits = terms.reduce((n, t) => n + (title.includes(t) ? 2 : other.includes(t) ? 1 : 0), 0)
  // A bare dictionary entry can have a title identical to a common search term.
  const exact =
    (p.authors.length || p.summary || p.year) &&
    title.replace(/\.$/, '') === query.toLowerCase().replace(/\.$/, '')
  return (
    (exact ? 2 : 0) + hits / terms.length + (p.summary ? 0.55 : 0) + (p.doi ? 0.1 : 0) + 0.35 / (index + 1)
  )
}

export async function literature({ query, signal, limit = 6 }) {
  signal?.throwIfAborted()
  if (typeof query !== 'string' || query.length > 400) throw Error('请提供 400 字以内的检索词或 DOI。')
  query = query.trim()
  const doi = normalizeDoi(query) || arxivDoi(query)
  const terms = [...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu))].slice(0, 28)
  if (!terms.length) throw Error('请输入题名、关键词或 DOI。')
  if (!doi && /^(?:doi:|https?:\/\/(?:dx\.)?doi\.org\/|10\.\d{4,9}\/)/i.test(query))
    throw Error('请检查 DOI 格式。')
  limit = Number.isInteger(limit) ? Math.max(1, Math.min(12, limit)) : 6
  const timeout = AbortSignal.timeout(12000)
  const options = {
    query,
    doi,
    terms,
    rows: doi ? 1 : limit + 3,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }
  const providers = []
  const arxiv = doi.startsWith('10.48550/arxiv.')
  if (!arxiv) providers.push(['Crossref', crossref], ['Europe PMC', europePmc])
  if (!doi || arxiv) providers.push(['DataCite', dataCite])
  const results = await Promise.allSettled(providers.map(([, search]) => search(options)))
  signal?.throwIfAborted()
  const warnings = []
  const matches = new Map()
  results.forEach((result, n) => {
    const [provider] = providers[n]
    if (result.status === 'rejected') {
      warnings.push(provider + ' 暂时无法检索，请稍后重试。')
      return
    }
    result.value.forEach((item, index) => {
      const source = paper(provider, item)
      if (!source || (doi && source.doi !== doi)) return
      const previous = matches.get(source.url)
      if (previous) {
        // Attribute merged records to the index supplying the abstract.
        if (!previous.source.summary && source.summary) previous.source.provider = provider
        for (const field of ['summary', 'year', 'journal', 'volume', 'pages', 'type'])
          previous.source[field] ||= source[field]
        if (!previous.source.authors.length) previous.source.authors = source.authors
        previous.index = Math.min(previous.index, index)
      } else matches.set(source.url, { source, index })
    })
  })
  const sources = [...matches.values()]
    .map(({ source, index }) => ({ source, score: rank(source, query, terms, index) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((r) => r.source)
  if (!sources.length && warnings.length < providers.length)
    warnings.push(doi ? '未查到该 DOI 对应的论文。' : '未检索到相关论文，请尝试其他关键词。')
  return { sources, warnings }
}
