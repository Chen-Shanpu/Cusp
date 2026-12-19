// A bounded, project-wide static check. No TeX execution, file reads or provider calls.
const maxChars = 4 * 1024 * 1024
const maxKeys = 50_000
const maxRows = 5
const cite =
  /^(?:auto|full|foot|footfull|smart|super|text|paren|side|short|long|mask|page|no|vol|parenvol|footvol|textvol)?cite(?:s|p|t|alp|alt|num|author|year|yearpar|title|url|date|field|name|list|authorfull)?$/i
const ref =
  /^(?:(?:auto|autopage|page|name|eq|sub|v|vpage|c|cpage|labelc|lc|f|pretty|full|hyper)?ref|(?:c|cpage|v|vpage)refrange)$/i

function lineLocator(text) {
  let at = 0,
    line = 1
  return (pos) => {
    while (at < pos) if (text[at++] === '\n') line++
    return line
  }
}

// Mask literal text before parsing arguments, preserving the number of lines.
function cleanTeX(text) {
  const tokens =
    /%[^\n]*|\\(?:begin\s*\{(verbatim\*?|Verbatim\*?|BVerbatim|LVerbatim|lstlisting|minted|comment|filecontents\*?)\}|(?:verb|Verb|lstinline)(?![A-Za-z])\*?(?:\[[^\]\n]*\])?([^\s])|[A-Za-z@]+|.)/g
  let start = 0,
    out = ''
  let token
  while ((token = tokens.exec(text))) {
    let end = token.index + token[0].length
    if (token[1]) {
      const close = '\\end{' + token[1] + '}'
      const found = text.indexOf(close, end)
      end = found === -1 ? text.length : found + close.length
    } else if (token[2]) {
      while (end < text.length && text[end] !== '\n') {
        if (text[end++] === token[2]) break
      }
    } else if (token[0][0] !== '%') continue
    out += text.slice(start, token.index) + text.slice(token.index, end).replace(/[^\n]+/g, ' ')
    start = tokens.lastIndex = end
  }
  return out + text.slice(start)
}

function space(text, pos) {
  while (pos < text.length && /\s/.test(text[pos])) pos++
  return pos
}

// A bracket or parenthesis inside a braced argument cannot close the outer option.
function argument(text, pos) {
  const close = { '{': '}', '[': ']', '(': ')' }[text[pos]]
  if (!close) return
  let depth = 0
  for (let i = pos + 1; i < Math.min(text.length, pos + 4096); i++) {
    const c = text[i]
    if (c === '\\') i++
    else if (!depth && c === close) return { value: text.slice(pos + 1, i), end: i + 1 }
    else if (c === '{') depth++
    else if (c === '}' && --depth < 0) break
  }
}

function commandKind(name) {
  if (name === 'label') return 'labels'
  if (name === 'bibitem') return 'entries'
  if (cite.test(name)) return 'citations'
  if (ref.test(name)) return 'references'
}

function scanTeX(source, record, skip) {
  const text = cleanTeX(source)
  const line = lineLocator(text)
  const command = /\\([A-Za-z@]+|.)/g
  let match
  while ((match = command.exec(text))) {
    const name = match[1]
    const kind = commandKind(name)
    if (!kind) continue
    const multiple = /cites$/i.test(name)
    const range = /range$/i.test(name)
    const hyper = name === 'hyperref'
    let pos = space(text, command.lastIndex)
    if (text[pos] === '*') pos = space(text, pos + 1)
    for (let n = 0; ; n++) {
      while (!hyper && (text[pos] === '[' || (multiple && text[pos] === '('))) {
        const option = argument(text, pos)
        if (!option) break
        pos = space(text, option.end)
      }
      if (kind === 'citations' && /volcite/i.test(name) && text[pos] === '{') {
        const volume = argument(text, pos)
        if (!volume) {
          skip()
          break
        }
        pos = space(text, volume.end)
        const page = text[pos] === '[' && argument(text, pos)
        if (page) pos = space(text, page.end)
      }
      const arg = text[pos] === (hyper ? '[' : '{') && argument(text, pos)
      if (!arg) {
        if (!n && !hyper) skip()
        break
      }
      if (!arg.value.trim()) skip()
      for (const item of arg.value.matchAll(/[^,;]+/g)) {
        const key = item[0].trim()
        if (key) record(kind, key, line(pos + 1 + item.index + item[0].indexOf(key)), name)
      }
      command.lastIndex = arg.end
      if (!multiple && !(range && n === 0)) break
      pos = space(text, arg.end)
    }
  }
}

// Read only top-level fields. A title containing "@article" or "doi = ..." is data.
function scanBib(text, record, skip) {
  const entry = /%[^\n]*|@([A-Za-z][\w-]*)\s*([({])/g
  const line = lineLocator(text)
  let match
  while ((match = entry.exec(text))) {
    if (!match[1]) continue
    const ignore = /^(?:comment|preamble|string)$/i.test(match[1])
    const comment = /^comment$/i.test(match[1])
    const close = match[2] === '(' ? ')' : '}'
    let start = space(text, entry.lastIndex),
      depth = 0,
      quote = false,
      key,
      done = false
    for (let i = start; i < text.length; i++) {
      const c = text[i]
      if (c === '\\') i++
      else if (c === '{') depth++
      else if (depth) {
        if (c === '}') depth--
      } else if (c === '"' && !comment) quote = !quote
      else if (quote) continue
      else if (c === '%') {
        const end = text.indexOf('\n', i)
        if (end === -1) break
        if (start === i) start = space(text, end + 1)
        i = end
      } else if (c === ',' || c === close) {
        if (!ignore) {
          const field = text.slice(start, i).trim()
          if (key === undefined) {
            key = field
            record('entries', key, line(match.index))
          } else {
            const pair = /^(doi|crossref|xdata|xref)\s*=\s*([\s\S]*)$/i.exec(field)
            if (pair) {
              const value = pair[2].replace(/^[{"]|[}"]$/g, '').trim()
              const location = line(start)
              if (pair[1].toLowerCase() === 'doi') {
                const doi = value.toLowerCase().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/, '')
                if (/^10\.\d{4,9}\/\S+$/.test(doi)) record('dois', doi, location, key)
              } else {
                for (const [parent] of value.matchAll(/[^,;]+/g))
                  record('parents', parent.trim(), location, key)
              }
            }
          }
        }
        start = space(text, i + 1)
        if (c === close) {
          done = true
          break
        }
      }
    }
    if (!done) {
      skip()
      return
    }
    entry.lastIndex = start
  }
}

// Keep untrusted file names and keys inside a single inert Markdown code span.
function literal(value) {
  const short = value.length > 68 ? value.slice(0, 32) + '…' + value.slice(-35) : value
  return '`' + short.replace(/[\p{C}\p{Zl}\p{Zp}`<>\[\]\\]/gu, '?').replaceAll('://', '∶//') + '`'
}

export function auditCitations(files) {
  const index = Object.fromEntries(
    ['entries', 'citations', 'dois', 'labels', 'references', 'parents'].map((k) => [k, new Map()]),
  )
  const counts = { files: 0, skipped: 0 }
  let chars = 0,
    keys = 0,
    all = false,
    limited = false,
    hasTex = false
  const stop = Symbol('limit')
  const skip = () => {
    if (++counts.skipped > 1000) throw stop
  }
  for (const [path, source] of Object.entries(files)) {
    if (typeof source !== 'string' || !/\.(tex|ltx|bib)$/i.test(path)) continue
    if ((chars += source.length) > maxChars || counts.files === 3000) {
      limited = true
      break
    }
    const bib = /\.bib$/i.test(path)
    if (!bib) hasTex = true
    function record(kind, key, line, owner) {
      if (++keys > maxKeys) throw stop
      if (kind === 'citations' && owner === 'nocite' && key === '*') {
        all = true
        return
      }
      if (!key || key.length > 512 || /[\\{}#`<>\p{C}]/u.test(key)) {
        skip()
        return
      }
      const map = index[kind]
      const id = kind === 'parents' ? owner : key
      if (!map.has(id)) map.set(id, [])
      map.get(id).push({ path, line, key, owner })
    }
    try {
      const scan = bib ? scanBib : scanTeX
      scan(source.replace(/\r\n?/g, '\n'), record, skip)
      counts.files++
    } catch (e) {
      if (e !== stop) throw e
      limited = true
      break
    }
  }
  const { entries, citations, labels, references, dois, parents } = index
  // Set iteration visits newly added dependency keys once, even for cyclic crossrefs.
  const used = new Set(citations.keys())
  for (const key of used) for (const parent of parents.get(key) ?? []) used.add(parent.key)
  for (const field of ['entries', 'citations', 'labels', 'references']) counts[field] = index[field].size
  const sections = []
  function section(id, title, map, include, hint) {
    let total = 0
    const rows = []
    for (const [key, locations] of map) {
      if (!include(key, locations)) continue
      if (++total > maxRows) continue
      const examples = locations
        .slice(0, 2)
        .map(
          ({ path, line, owner }) => (map === dois ? literal(owner) + ' ' : '') + literal(path + ':' + line),
        )
      rows.push(
        '- ' +
          literal(key) +
          ' · ' +
          examples.join('、') +
          (locations.length > 2 ? ' 等 ' + locations.length + ' 处' : ''),
      )
    }
    counts[id] = total
    if (!total) return
    if (total > maxRows) rows.push('- 另有 ' + (total - maxRows) + ' 项未展开。')
    sections.push('### ' + title + '（' + total + '）\n\n' + hint + '\n\n' + rows.join('\n'))
  }
  const duplicate = (_, locations) => locations.length > 1
  section(
    'missingKeys',
    '缺失文献键',
    citations,
    (k) => !limited && !entries.has(k),
    '核对引用键的拼写和大小写，或在文献库补齐条目。',
  )
  section('duplicateKeys', '重复文献键', entries, duplicate, '合并同一条文献。不同文献请分别命名并更新引用。')
  section(
    'missingLabels',
    '缺失标签',
    references,
    (k) => !limited && !labels.has(k),
    '核对交叉引用，或在目标位置补上 `\\label`。',
  )
  section('duplicateLabels', '重复标签', labels, duplicate, '为各处定义指定唯一标签，再更新对应的交叉引用。')
  section(
    'duplicateDois',
    '重复 DOI',
    dois,
    (_, locations) => locations.some((v) => v.owner !== locations[0].owner),
    '核对不同键是否指向同一篇文献。',
  )
  section(
    'unusedKeys',
    '未使用条目',
    entries,
    (k) => !limited && hasTex && !all && !used.has(k),
    '共享文献库可以保留未引用的条目，删除前请确认用途。',
  )
  const summary = [
    '## 引用体检',
    `已扫描 ${counts.files} 个文件，识别到 ${counts.entries} 个文献键、${counts.citations} 个引用键、${counts.labels} 个标签和 ${counts.references} 个交叉引用目标。`,
  ]
  if (limited) summary.push('已达到扫描上限，仅展示已发现的重复项。请缩小项目范围后重试。')
  if (!hasTex) summary.push('没有可检查的 TeX 源文件，无法判断条目使用情况。')
  if (counts.skipped) summary.push('已跳过 ' + counts.skipped + ' 处动态键、异常参数或无法解析的内容。')
  if (all) summary.push('检测到 `\\nocite{*}`，全部文献条目视为已使用。')
  if (!sections.length && !limited && hasTex && !counts.skipped)
    summary.push('在可识别的内容中未发现引用问题。')
  summary.push(
    ...sections,
    '本地静态检查覆盖项目中的 .tex、.ltx 和 .bib 文件。未展开宏、判断文件是否参与编译或联网核实文献。',
  )
  return { answer: summary.join('\n\n'), counts }
}
