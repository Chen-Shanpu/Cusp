import { useEffect, useSyncExternalStore } from 'react'
import { unzipSync, zipSync } from 'fflate'
export const basename = (s) => s.split('/').pop()
export const date = (t) =>
  new Date(t).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
export const prefs = (k, f) => {
  try {
    return JSON.parse(localStorage['prism.' + k]) ?? f
  } catch {
    return f
  }
}
export const setPref = (k, v) => (localStorage['prism.' + k] = JSON.stringify(v))
export function download(blob, name) {
  const a = document.createElement('a')
  a.download = name
  a.href = URL.createObjectURL(blob)
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
let account = ''
export let personal = false
export function identity(id, local) {
  account = id
  personal = local
}
export async function api(action, body = {}, signal) {
  const r = await fetch('/api/' + action, {
    method: 'POST',
    headers: {
      'X-Prism': 'web2',
      'X-Prism-Account': account,
      'Content-Type': action === 'upload' ? 'application/octet-stream' : 'application/json',
    },
    body: action === 'upload' ? body : JSON.stringify(body),
    signal,
  })
  if (r.ok && action === 'asset') return new Uint8Array(await r.arrayBuffer())
  if (
    r.status === 401 &&
    account &&
    !['auth-login', 'auth-register', 'auth-reset', 'auth-change'].includes(action)
  )
    window.dispatchEvent(new Event('prism-expired'))
  const result = await r.json().catch(() => ({ error: '服务暂时不可用，请稍后重试。' }))
  if (!r.ok) throw Error(result.error || '服务连接失败')
  return result
}
export async function readFiles(items, project = false) {
  if (!items.length) throw Error('请选择文件')
  const limit = personal ? 200 : 40
  if (items[0].size > limit * 1024 * 1024) throw Error('项目不能超过 ' + limit + ' MB')
  let entries = [],
    size = 0
  if (items.length === 1 && /\.zip$/i.test(items[0].name) && project) {
    const data = new Uint8Array(await items[0].arrayBuffer())
    const obj = unzipSync(data, {
      filter: (f) => {
        size += f.originalSize
        if (size > limit * 1024 * 1024) throw Error('解压后超出 ' + limit + ' MB')
        return !f.name.endsWith('/')
      },
    })
    entries = Object.entries(obj)
  } else {
    for (const f of items) {
      size += f.size
      if (size > limit * 1024 * 1024) throw Error('所选文件超出 ' + limit + ' MB')
      entries.push([f.webkitRelativePath || f.name, new Uint8Array(await f.arrayBuffer())])
    }
  }
  entries = entries.filter(
    ([name]) => !/(^|\/)(__MACOSX|\.DS_Store|\.git|Thumbs\.db|node_modules|\.vscode)(\/|$)/i.test(name),
  )
  if (entries.length > 3000) throw Error('项目超过 3000 个文件')
  if (project)
    while (
      entries.length &&
      entries[0][0].includes('/') &&
      entries.every(([n]) => n.split('/')[0] === entries[0][0].split('/')[0])
    )
      entries = entries.map(([n, d]) => [n.slice(n.indexOf('/') + 1), d])
  const files = Object.create(null)
  const decoder = new TextDecoder('utf8', { fatal: true })
  for (const [name, data] of entries) {
    if (
      /\.(tex|bib|txt|sty|md|cls|cfg|tikz|bst|ltx|bbl|def|csv|tsv|dat|json|yaml|xml|log|py|r)$/i.test(name)
    ) {
      try {
        files[name] = decoder.decode(data)
        continue
      } catch {}
    }
    files[name] = await api('upload', data)
  }
  return files
}
export function inferMain(files) {
  return Object.keys(files)
    .filter((n) => /\.tex$/i.test(n) && typeof files[n] === 'string')
    .sort((a, b) => a.length - b.length)
    .sort((a, b) => score(b) - score(a))[0]
  function score(n) {
    return (/\\documentclass/.test(files[n]) ? 2 : 0) + (/(^|\/)main\.tex$/i.test(n) ? 1 : 0)
  }
}
export async function exportZip(p) {
  const data = Object.create(null)
  for (const [n, f] of Object.entries(p.files))
    data[n] = typeof f === 'string' ? new TextEncoder().encode(f) : await api('asset', f)
  download(new Blob([zipSync(data, { level: 5 })], { type: 'application/zip' }), p.name + '.zip')
}
export const latexTemplate = (name, zh) => String.raw`\documentclass[12pt]{${zh ? 'ctexart' : 'article'}}
\usepackage{amsmath,amssymb,graphicx}
\usepackage[margin=1in]{geometry}

\title{${name.replace(/[\\{}$#%&_~^]/g, ' ')}}
\author{}
\date{}

\begin{document}
\maketitle

\begin{abstract}
${zh ? '在这里撰写摘要。' : 'Write your abstract here.'}
\end{abstract}

\section{${zh ? '引言' : 'Introduction'}}
${zh ? '从这里开始写作。' : 'Start writing here.'}

\end{document}
`
export const toBytes = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
export function makeStore(initial) {
  let data = initial,
    dirty = 0,
    saved = 0,
    timer,
    pending,
    err = ''
  const listeners = new Set()
  function emit() {
    for (const l of listeners) l()
  }
  function change(patch) {
    data = { ...data, ...patch }
    dirty++
    err = ''
    emit()
    clearTimeout(timer)
    timer = setTimeout(() => flush().catch(() => {}), 520)
  }
  async function flush() {
    while (dirty !== saved) {
      if (!pending) {
        const v = dirty
        pending = api('save', data)
          .then((r) => {
            saved = v
            err = ''
            data = { ...data, ...r }
          })
          .catch((e) => {
            err = e.message
            data = { ...data }
            throw e
          })
          .finally(() => {
            pending = null
            emit()
          })
      }
      await pending
    }
    return data
  }
  return {
    get: () => data,
    change,
    flush,
    subscribe: (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    error: () => err,
    status: () => (err ? '保存失败' : dirty === saved ? '已保存' : '正在保存'),
  }
}
export function useProject(store) {
  const p = useSyncExternalStore(store.subscribe, store.get)
  useEffect(() => {
    const block = (e) => {
      if (store.status() !== '已保存') {
        e.preventDefault()
        e.returnValue = true
      }
    }
    const save = () => {
      if (document.hidden) store.flush().catch(() => {})
    }
    addEventListener('beforeunload', block)
    document.addEventListener('visibilitychange', save)
    return () => {
      removeEventListener('beforeunload', block)
      document.removeEventListener('visibilitychange', save)
    }
  }, [])
  return p
}
export function outline(p) {
  const rows = [],
    seen = new Set()
  function visit(file) {
    if (seen.has(file) || typeof p.files[file] !== 'string') return
    seen.add(file)
    const names = ['part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph']
    p.files[file].split('\n').forEach((s, i) => {
      for (const [, kind, val] of s
        .split(/(?<!\\)%/)[0]
        .matchAll(
          /\\(part|chapter|section|subsection|subsubsection|paragraph|input|include|begin|bibliography|printbibliography)\b\*?(?:\[[^\]]*\])?(?:\{([^}]+)\})?/g,
        )) {
        if (kind === 'input' || kind === 'include') {
          if (!val) continue
          const n = val.replace(/^\.\//, '').replace(/\.tex$/i, '') + '.tex'
          visit(Object.hasOwn(p.files, n) ? n : file.slice(0, file.lastIndexOf('/') + 1) + n)
        } else if (kind === 'begin' && val !== 'abstract') continue
        else {
          const title =
            kind === 'begin'
              ? 'Abstract'
              : kind.includes('bibliogra')
                ? 'References'
                : val?.replace(/\\[a-z]+\{?/gi, '')
          if (title) rows.push({ title, file, line: i + 1, depth: Math.max(0, names.indexOf(kind) - 2) })
        }
      }
    })
  }
  visit(p.main)
  return rows
}
export function references(files) {
  return Object.entries(files).flatMap(([file, text]) =>
    /\.bib$/i.test(file) && typeof text === 'string'
      ? [...text.matchAll(/@\w+\s*\{\s*([^,\s]+)\s*,([\s\S]*?)(?=\n\s*@|$)/g)].map((m) => ({
          key: m[1],
          title: m[2].match(/\btitle\s*=\s*[{"](.+?)[}"]\s*[,}\n]/i)?.[1]?.replace(/[{}]/g, '') || m[1],
          file,
          line: text.slice(0, m.index).split('\n').length,
        }))
      : [],
  )
}
export function bibtex(it, refs) {
  const clean = (s) =>
    String(s)
      .replace(/[{}]/g, '')
      .replace(/(?<!\\)([%#&_])/g, '\\$1')
  const id =
    (it.authors[0]?.split(',')[0] || 'ref').normalize('NFKD').replace(/[^A-Za-z]/g, '') + (it.year || '') ||
    'paper'
  let key = id,
    i = 1
  while (refs.some((r) => r.key === key)) key = id + i++
  const fields = {
    title: it.title,
    author: it.authors.join(' and '),
    year: it.year,
    journal: it.journal,
    volume: it.volume,
    pages: it.pages,
    doi: it.doi,
  }
  const text =
    '@' +
    (it.type === 'journal-article' ? 'article' : 'misc') +
    '{' +
    key +
    ',\n' +
    Object.entries(fields)
      .filter(([, v]) => v)
      .map(([k, v]) => '  ' + k + ' = {' + (k === 'doi' ? v : clean(v)) + '}')
      .join(',\n') +
    '\n}\n'
  return { text, key }
}
