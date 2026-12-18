export async function search(query, signal) {
  if (!query.trim() || query.length > 400) throw Error('请输入题名、作者或 DOI')
  const params = new URLSearchParams({
    'query.bibliographic': query,
    rows: '9',
    select: 'DOI,title,author,published,container-title,volume,page,type',
  })
  const r = await fetch('https://api.crossref.org/works?' + params, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
    headers: { 'User-Agent': 'PrismLocal/1.0 (local LaTeX editor)' },
  })
  if (!r.ok) throw Error('Crossref 暂时无法访问，请稍后再试')
  return (await r.json()).message.items
    .filter((i) => i.title?.length)
    .map((i) => ({
      title: i.title[0].replace(/<[^>]+>/g, ''),
      authors: (i.author || [])
        .map((a) => [a.family, a.given].filter(Boolean).join(', ') || a.name)
        .filter(Boolean),
      year: i.published?.['date-parts']?.[0]?.[0],
      doi: i.DOI,
      journal: i['container-title']?.[0],
      volume: i.volume,
      pages: i.page,
      type: i.type,
    }))
}
