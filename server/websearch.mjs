const maxBytes = 1024 * 1024
const entities = { amp: '&', apos: "'", quot: '"', lt: '<', gt: '>', nbsp: ' ', ndash: '–', mdash: '—' }

function plain(value, limit) {
  if (typeof value !== 'string') return ''
  return value
    .slice(0, 8000)
    .replace(/&(#[0-9]{1,7}|#x[\da-f]{1,6}|[a-z]{2,6});/gi, (entity, name) => {
      if (!name.startsWith('#')) return entities[name] ?? entity
      const code = Number(name.slice(1).replace(/^x/i, '0x'))
      return code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/<[^<>]*>/g, '')
    .replace(/[<>\p{Cc}\p{Cf}\p{Cs}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit)
    .toWellFormed()
}

// Result URLs are citations only. Never issue requests to a URL supplied by a user or search result.
export function citation(value) {
  if (typeof value !== 'string' || value.length > 2048 || !/^https:\/\//i.test(value)) return ''
  const url = URL.parse(value)
  if (
    !url ||
    url.username ||
    url.password ||
    url.port ||
    !/^(?:[\w-]+\.)+[a-z][a-z0-9-]*$/i.test(url.hostname) ||
    /\.(?:localhost|local|internal|lan|home\.arpa)$/i.test(url.hostname)
  )
    return ''
  url.hash = ''
  for (const key of [...url.searchParams.keys()])
    if (/^(?:utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key)
  return url.href
}

async function request(url, signal, body, key) {
  const timeout = AbortSignal.timeout(6000)
  const headers = {
    Accept: 'application/json',
    'User-Agent': 'Cusp/2.2 (https://github.com/Chen-Shanpu/Cusp)',
  }
  const options = {
    headers,
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }
  if (body) {
    headers.Authorization = 'Bearer ' + key
    headers['Content-Type'] = 'application/json'
    options.method = 'POST'
    options.body = JSON.stringify(body)
  }
  const response = await fetch(url, options)
  if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel()
    throw Error()
  }
  let size = 0
  const chunks = []
  for await (const chunk of response.body) {
    options.signal.throwIfAborted()
    size += chunk.length
    if (size > maxBytes) throw Error()
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function wikipedia({ query, language, limit, signal }) {
  const params = new URLSearchParams({ q: query, limit })
  const data = await request(
    'https://api.wikimedia.org/core/v1/wikipedia/' + language + '/search/page?' + params,
    signal,
  )
  return data.pages.slice(0, limit).map((page) => ({
    title: page?.title,
    summary: page?.excerpt || page?.description,
    url:
      typeof page?.key === 'string' && page.key && !/^\.{1,2}$/.test(page.key)
        ? 'https://' + language + '.wikipedia.org/wiki/' + encodeURIComponent(page.key.toWellFormed())
        : '',
  }))
}

async function wikidata({ query, language, limit, signal }) {
  const params = new URLSearchParams({
    action: 'wbsearchentities',
    search: query,
    language,
    uselang: language,
    format: 'json',
    limit,
  })
  const data = await request('https://www.wikidata.org/w/api.php?' + params, signal)
  return data.search.slice(0, limit).map((item) => ({
    title: item?.label || item?.display?.label?.value,
    summary: item?.description || item?.display?.description?.value,
    url: /^Q\d+$/.test(item?.id) ? 'https://www.wikidata.org/wiki/' + item.id : '',
  }))
}

async function tavily({ query, limit, signal }, key) {
  const data = await request(
    'https://api.tavily.com/search',
    signal,
    {
      query,
      search_depth: 'basic',
      max_results: limit,
      include_raw_content: false,
    },
    key,
  )
  return data.results.slice(0, limit).map((item) => ({
    title: item?.title,
    summary: item?.content,
    url: item?.url,
  }))
}

export async function websearch({ query, signal, limit = 6 }) {
  signal?.throwIfAborted()
  if (typeof query !== 'string' || query.length > 400 || !/[\p{L}\p{N}]/u.test(query))
    throw Error('请输入 400 字以内的检索词。')
  query = query.trim()
  limit = Number.isInteger(limit) ? Math.max(1, Math.min(12, limit)) : 6
  const options = { query, signal, limit, language: /\p{Script=Han}/u.test(query) ? 'zh' : 'en' }
  const key = process.env.PRISM_TAVILY_API_KEY?.trim()
  const warnings = []
  const sources = []
  const urls = new Set()
  const titles = new Set()
  function add(provider, item) {
    const title = plain(item.title, 220)
    const summary = plain(item.summary, 1000)
    const url = citation(item.url)
    const normalized = title.normalize('NFKC').toLowerCase()
    if (!title || !summary || !url || urls.has(url) || titles.has(normalized)) return
    if (key && [title, summary, url].some((field) => field.includes(key))) return
    urls.add(url)
    titles.add(normalized)
    sources.push({ kind: 'web', provider, title, url, summary })
  }

  if (key) {
    try {
      const results = await tavily(options, key)
      signal?.throwIfAborted()
      for (const item of results) add('Tavily', item)
      if (sources.length) return { sources, warnings }
      warnings.push('Tavily 未返回有效结果，已改查维基百科和维基数据。')
    } catch {
      signal?.throwIfAborted()
      warnings.push('Tavily 暂时无法检索，已改查维基百科和维基数据。')
    }
  }
  const results = await Promise.allSettled([wikipedia(options), wikidata(options)])
  signal?.throwIfAborted()
  const providers = ['Wikipedia', 'Wikidata']
  results.forEach((result, index) => {
    if (result.status === 'rejected') warnings.push(providers[index] + ' 暂时无法检索，请稍后重试。')
  })
  // Interleave the two indexes so a broad Wikipedia match doesn't hide a precise entity.
  for (let i = 0; i < limit && sources.length < limit; i++) {
    results.forEach((result, index) => {
      const item = result.value?.[i]
      if (item && sources.length < limit) add(providers[index], item)
    })
  }
  if (!sources.length && results.some((r) => r.status === 'fulfilled'))
    warnings.push('未检索到有效网页摘要，请尝试其他关键词。')
  return { sources, warnings }
}
