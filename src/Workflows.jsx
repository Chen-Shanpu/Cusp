import React, { useState } from 'react'
import {
  ArrowUpRight,
  ArrowRight,
  BookOpen,
  Globe2,
  ScanSearch,
  ListChecks,
  ClipboardCheck,
  Wrench,
  Download,
  BookPlus,
  Check,
  ChevronDown,
} from 'lucide-react'
import { api, bibtex, download, references } from './project'
import { Dialog, Icon } from './ui'
import './workflows.css'

export const workflows = {
  research: ['一键调研', ScanSearch, '并行检索论文和网页，比较证据与分歧', '正在检索论文和网页'],
  web: ['联网搜索', Globe2, '检索网页，附原始链接', '正在检索网页'],
  literature: ['文献综述', BookOpen, '筛选论文，梳理研究路线', '正在检索和合并论文'],
  audit: ['引用体检', ListChecks, '核对文献、DOI 和标签', '正在扫描引用和标签'],
  review: ['模拟审稿', ClipboardCheck, '查引用，评估方法与论证', '正在检查全文引用'],
  repair: ['编译修复', Wrench, '运行编译，定位首个错误', '正在重新编译项目'],
}
export function WorkflowPicker({ p, question, selection, agent, run, close }) {
  const title = p.files[p.main]?.match(/\\title\s*(?:\[[^\]]*\])?\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/)?.[1]
  const seed = question.trim() || selection.trim() || title?.replace(/\\[a-zA-Z]+|[{}$\\]/g, ' ') || p.name
  const [query, set] = useState(seed.replace(/\s+/g, ' ').trim().slice(0, 200))
  const launch = (mode) => run(mode, ['audit', 'repair', 'review'].includes(mode) ? '' : query.trim())
  function item(mode) {
    const [label, Symbol, hint] = workflows[mode]
    const online = ['research', 'web', 'literature'].includes(mode)
    return (
      <button
        key={mode}
        className={'flowOption ' + mode}
        disabled={online && !query.trim()}
        onClick={() => launch(mode)}
      >
        <Symbol />
        <span>
          <strong>{label}</strong>
          <small>{hint}</small>
        </span>
        <ArrowRight />
      </button>
    )
  }
  return (
    <Dialog title="助手工作流" close={close} wide>
      <div className="workflowPicker">
        <div className="flowHeading">
          <strong>联网调研</strong>
          <span>{agent?.available ? agent.label + ' · 自动整理报告' : '仅返回检索结果'}</span>
        </div>
        <div className="topic">
          <Globe2 />
          <input
            aria-label="检索词"
            placeholder="输入问题、关键词或 DOI"
            maxLength={200}
            value={query}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && query.trim()) launch('research')
            }}
          />
        </div>
        <div className="flowGrid">{['research', 'web', 'literature'].map(item)}</div>
        <p>
          只用上方检索词查询{agent?.available && agent.provider === 'codex' ? ' Codex 实时搜索、' : ''}
          学术索引和网页服务。
          {agent?.available ? '模型接收检索词与结果，不附带文稿。' : '连接模型后可自动生成报告。'}
        </p>
        <div className="flowHeading">
          <strong>检查当前项目</strong>
          <span>{p.main}</span>
        </div>
        <div className="flowGrid projectChecks">{['audit', 'review', 'repair'].map(item)}</div>
        <p>引用体检不调用外部服务。审稿与修复会向所选模型发送相关文稿、检查结果或编译日志。修改需你确认。</p>
      </div>
    </Dialog>
  )
}

function safeLink(url) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !u.username && !u.password && u.hostname.includes('.') ? u.href : ''
  } catch {
    return ''
  }
}
export function validReport(report) {
  return (
    report &&
    typeof report.mode === 'string' &&
    Object.hasOwn(workflows, report.mode) &&
    typeof report.query === 'string' &&
    Array.isArray(report.sources) &&
    report.sources.length <= 12 &&
    report.sources.every(
      (s) =>
        s &&
        ['web', 'paper'].includes(s.kind) &&
        ['title', 'url', 'provider', 'summary'].every((k) => typeof s[k] === 'string') &&
        (s.doi === undefined || typeof s.doi === 'string') &&
        (s.kind !== 'web' || (!s.authors && !s.journal && !s.year)) &&
        safeLink(s.url) &&
        (s.kind === 'web' ||
          (Array.isArray(s.authors) &&
            s.authors.every((v) => typeof v === 'string') &&
            ['doi', 'volume', 'pages', 'type', 'journal'].every((k) => typeof s[k] === 'string') &&
            (s.year == null || Number.isInteger(s.year)))),
    ) &&
    Array.isArray(report.warnings) &&
    report.warnings.every((v) => typeof v === 'string')
  )
}

function describe(s) {
  return [s.authors?.slice(0, 2).join(' · '), s.year, s.journal, s.provider, new URL(s.url).hostname]
    .filter(Boolean)
    .join(' · ')
}
export function exportReport(m) {
  const { mode, query, sources, warnings } = m.report
  const title = workflows[mode][0]
  const quote = (s) => s.replace(/[\r\n]+/g, ' ').replace(/[<>\[\]\\`!*_]/g, '\\$&')
  // Preserve paragraphs and list/heading markers, with all external links
  // supplied by the validated source list rather than untrusted Markdown.
  const body = m.content
    .split('\n')
    .map((line) => quote(line))
    .join('\n')
  const text = [
    '# ' + title,
    query && '检索词　' + quote(query),
    body,
    ...warnings.map((w) => '> ' + quote(w)),
    sources.length && '## 来源',
    ...sources.map((s, i) =>
      [
        '### [' + (i + 1) + '] ' + quote(s.title),
        quote(describe(s)),
        '<' + safeLink(s.url) + '>',
        quote(s.summary),
      ]
        .filter(Boolean)
        .join('\n\n'),
    ),
  ]
    .filter(Boolean)
    .join('\n\n')
  download(new Blob([text + '\n'], { type: 'text/markdown;charset=utf-8' }), 'Cusp-' + title + '.md')
}

// Keep remote metadata inert even if a title includes TeX commands.
function forBib(s) {
  const clean = (v) =>
    v
      .replace(/[\\{}$^~\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  return {
    ...s,
    title: clean(s.title),
    authors: s.authors.map(clean),
    journal: clean(s.journal),
    volume: clean(s.volume),
    pages: clean(s.pages),
  }
}
function importable(s) {
  return s.kind === 'paper' && /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(s.doi)
}
function known(files) {
  const set = new Set()
  for (const [file, raw] of Object.entries(files)) {
    if (!/\.bib$/i.test(file) || typeof raw !== 'string') continue
    for (const m of raw.matchAll(
      /\bdoi\s*=\s*[\{"]?\s*(?:https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/[-._;()/:a-z0-9]+)/gi,
    ))
      set.add(m[1].toLowerCase())
  }
  return set
}
export function Sources({ report, store, notify, busy }) {
  const { sources, warnings } = report
  const files = store.get().files
  const targets = Object.keys(files).filter((f) => /\.bib$/i.test(f) && typeof files[f] === 'string')
  const [target, setTarget] = useState('')
  const [writing, setWriting] = useState(false)
  const file = targets.includes(target) ? target : targets[0] || 'references.bib'
  const saved = React.useMemo(() => known(files), [files])
  const available = sources.filter((s) => importable(s) && !saved.has(s.doi.toLowerCase()))
  async function append(items) {
    if (writing || busy) return
    setWriting(true)
    try {
      const before = await store.flush()
      if (before.files !== files) throw Error('项目已更新，请重试')
      if (
        (file in files && typeof files[file] !== 'string') ||
        Object.keys(files).some((k) => k.toLowerCase().startsWith(file.toLowerCase() + '/'))
      )
        throw Error('文献库文件名已占用')
      const refs = references(files),
        dois = known(files),
        entries = []
      for (const s of items) {
        if (!importable(s) || dois.has(s.doi.toLowerCase())) continue
        const entry = bibtex(forBib(s), refs)
        refs.push(entry)
        dois.add(s.doi.toLowerCase())
        entries.push(entry)
      }
      if (!entries.length) return notify('这些 DOI 已在文献库中')
      await api('checkpoint', { id: before.id, title: '导入文献前 · ' + file })
      if (store.get().files !== files) throw Error('项目已更新，请重试')
      const old = files[file] || ''
      store.change({
        files: { ...files, [file]: old + (old ? '\n\n' : '') + entries.map((e) => e.text).join('\n') },
      })
      await store.flush()
      notify('已加入 ' + file + ' · ' + entries.map((e) => e.key).join('，'))
    } catch (e) {
      notify(e.message)
    } finally {
      setWriting(false)
    }
  }
  return (
    <>
      {warnings.map((w, i) => (
        <p className="workflowNote" key={i}>
          {w}
        </p>
      ))}
      {!!sources.length && (
        <div className="sources">
          <div className="sourceHeading">
            <strong>来源 · {sources.length}</strong>
            <small>根据题录和摘要整理，请核对原文</small>
          </div>
          {!!available.length && (
            <div className="bibActions">
              {targets.length > 1 ? (
                <select aria-label="目标文献库" value={file} onChange={(e) => setTarget(e.target.value)}>
                  {targets.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              ) : (
                <small>
                  {targets.length ? '' : '新建 '}
                  {file}
                </small>
              )}
              <button disabled={busy || writing} onClick={() => append(available)}>
                <BookPlus />
                全部加入 ({available.length})
              </button>
            </div>
          )}
          {sources.map((s, i) => (
            <div className="sourceEntry" data-source={i + 1} key={i}>
              <span>{i + 1}</span>
              <div>
                <a href={safeLink(s.url)} target="_blank" rel="noreferrer noopener">
                  {s.title} <ArrowUpRight />
                </a>
                <small>{describe(s)}</small>
                {s.doi && <small>DOI {s.doi}</small>}
                <div className="sourceTools">
                  {importable(s) &&
                    (saved.has(s.doi.toLowerCase()) ? (
                      <small>
                        <Check />
                        已入库
                      </small>
                    ) : (
                      <button disabled={busy || writing} onClick={() => append([s])}>
                        <BookPlus />
                        加入文献库
                      </button>
                    ))}
                </div>
                {s.summary && (
                  <details>
                    <summary>
                      <ChevronDown />
                      查看摘要
                    </summary>
                    <p>{s.summary}</p>
                  </details>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}

// Link only numeric markers in plain Markdown text to our own source list.
// Code, links, fenced blocks and model-generated destinations are excluded.
export function sourceNumbers() {
  return function visit(node) {
    if (!node.children || ['link', 'linkReference', 'image', 'code', 'inlineCode'].includes(node.type)) return
    node.children = node.children.flatMap((child) => {
      if (child.type !== 'text') {
        visit(child)
        return [child]
      }
      return child.value
        .split(/(\[\d{1,2}\])/)
        .filter(Boolean)
        .map((value) =>
          /^\[\d{1,2}\]$/.test(value)
            ? { type: 'link', url: '#source-' + value.slice(1, -1), children: [{ type: 'text', value }] }
            : { type: 'text', value },
        )
    })
  }
}
export function SourceLink({ href, children }) {
  const n = href?.match(/^#source-(\d{1,2})$/)?.[1]
  if (!n) return <>{children}</>
  return (
    <button
      className="sourceMark"
      title={'查看来源 ' + n}
      onClick={(e) => {
        const el = e.currentTarget.closest('article').querySelector('[data-source="' + n + '"]')
        if (el) {
          el.scrollIntoView({ block: 'center' })
          el.querySelector('a')?.focus({ preventScroll: true })
        }
      }}
    >
      {children}
    </button>
  )
}
export function SaveReport({ message }) {
  return (
    <Icon title="导出 Markdown 报告" onClick={() => exportReport(message)}>
      <Download />
    </Icon>
  )
}
