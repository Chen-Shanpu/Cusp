import { ThemePicker, MarginArt } from './Theme'
import React, { useState, useEffect, useMemo, useRef } from 'react'
import {
  FolderOpen,
  Folder,
  Files,
  FilePlus2,
  ChevronDown,
  ChevronRight,
  Upload,
  FileText,
  Ellipsis,
  BookOpen,
  Search,
  Trash2,
  Pencil,
  Check,
  MessageSquare,
  MessageSquarePlus,
  Settings2,
  Plus,
  History,
  ListTree,
  LoaderCircle,
  ExternalLink,
  FileCheck2,
  PanelLeftClose,
  PanelLeftOpen,
  Quote,
  BookPlus,
  FileSearch,
} from 'lucide-react'
import { Pop, Icon, FileIcon } from './ui'
import { outline, references, api, bibtex, basename, readFiles } from './project'

export function Sidebar({ d }) {
  const { p, setPanel, panel, setDialog } = d
  return (
    <aside className="sidebar">
      <div className="sideTabs">
        {[
          [Files, 'files', '项目文件'],
          [Search, 'search', '搜索项目'],
          [BookOpen, 'refs', '参考文献'],
          [MessageSquare, 'notes', '批注'],
        ].map(([I, id, label]) => (
          <Icon key={id} title={label} onClick={() => setPanel(id)} className={panel === id ? 'active' : ''}>
            <I />
            {id === 'notes' && p.comments.length > 0 && <span className="badge" />}
          </Icon>
        ))}
      </div>
      {panel === 'files' ? (
        <Explorer d={d} />
      ) : panel === 'search' ? (
        <SearchProject d={d} />
      ) : panel === 'notes' ? (
        <Comments d={d} />
      ) : (
        <Library d={d} />
      )}
      {panel === 'files' && <MarginArt />}
      <div className="sideBottom row">
        <button onClick={() => setDialog('settings')}>
          <Settings2 />
          设置
        </button>
        <span className="spacer" />
        <ThemePicker />
      </div>
    </aside>
  )
}
function Explorer({ d }) {
  const { p, store, active, jump, cursor, prompt, run, notify } = d
  const [collapsed, set] = useState({}),
    [tree, treeOpen] = useState(true),
    [ol, olOpen] = useState(true)
  const upload = useRef()
  const names = Object.keys(p.files)
  const rows = useMemo(() => outline(p), [p.main, p.files])
  const line = rows
    .filter((r) => r.file === active && r.line <= cursor.line)
    .sort((a, b) => b.line - a.line)[0]
  function setFile(old) {
    prompt({
      title: old ? '重命名文件' : '新建文件',
      label: '相对路径，可用 / 创建文件夹',
      value: old || 'section.tex',
      action: old ? '重命名' : '创建',
      onSubmit: (name) => {
        if (old === name) return
        const files = { ...store.get().files }
        if (
          !name ||
          names.some((n) => n !== old && n.toLowerCase() === name.toLowerCase()) ||
          !validName(name) ||
          names.some((n) => n !== old && (n.startsWith(name + '/') || name.startsWith(n + '/')))
        )
          throw Error('请检查文件路径或重名文件')
        if (old === p.main && !/\.tex$/i.test(name)) throw Error('主文件必须使用 .tex 扩展名')
        files[name] = old ? files[old] : ''
        if (old) delete files[old]
        store.change({
          files,
          main: old === p.main ? name : p.main,
          comments: p.comments.map((c) => (c.file === old ? { ...c, file: name } : c)),
        })
        set({})
        jump(name)
      },
    })
  }
  function remove(name) {
    prompt({
      title: '删除文件？',
      details: name + ' 将从项目移除，删除前会保存一个版本。',
      danger: true,
      action: '删除',
      onSubmit: async () => {
        await d.snapshot('删除前 · ' + basename(name))
        const files = { ...store.get().files }
        delete files[name]
        store.change({ files, comments: p.comments.filter((c) => c.file !== name) })
        if (name === active) jump(p.main)
      },
    })
  }
  async function add(list) {
    const input = await readFiles(list)
    const files = store.get().files
    for (const n of Object.keys(input))
      if (
        !validName(n) ||
        Object.keys(files).some(
          (a) => a.toLowerCase() === n.toLowerCase() || n.startsWith(a + '/') || a.startsWith(n + '/'),
        )
      )
        throw Error('无效路径或已存在同名文件 ' + n)
    store.change({ files: { ...files, ...input } })
    notify('已添加 ' + Object.keys(input).length + ' 个文件')
  }
  function dir(path = '') {
    const children = [
      ...new Set(
        names.filter((n) => n.startsWith(path)).map((n) => path + n.slice(path.length).split('/')[0]),
      ),
    ]
    const rank = (n) => (!names.includes(n) ? 0 : n === p.main ? 1 : /\.tex$/i.test(n) ? 2 : 3)
    return children
      .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
      .map((n) => {
        if (!names.includes(n))
          return (
            <div key={n} className="folder">
              <button onClick={() => set({ ...collapsed, [n]: !collapsed[n] })}>
                {collapsed[n] ? <ChevronRight /> : <ChevronDown />}
                {collapsed[n] ? <Folder /> : <FolderOpen />}
                <span>{basename(n)}</span>
              </button>
              {!collapsed[n] && <div>{dir(n + '/')}</div>}
            </div>
          )
        return (
          <div key={n} className={'filerow row ' + (n === active ? 'chosen' : '')}>
            <button title={n + (n === p.main ? ' · 主文件' : '')} onClick={() => jump(n)}>
              <FileIcon name={n} />
              <span>{basename(n)}</span>
            </button>
            <Pop title={n + ' 更多操作'} align="right" buttonClass="icon" label={<Ellipsis />}>
              <button onClick={() => setFile(n)}>
                <Pencil />
                重命名
              </button>
              {n !== p.main && typeof p.files[n] === 'string' && /\.tex$/i.test(n) && (
                <button onClick={() => store.change({ main: n })}>
                  <FileCheck2 />
                  设为主文件
                </button>
              )}
              <button disabled={n === p.main} onClick={() => remove(n)} className="red">
                <Trash2 />
                删除文件
              </button>
            </Pop>
          </div>
        )
      })
  }
  return (
    <div className="explorer">
      <div className={'files ' + (tree ? 'unfold' : '')}>
        <div className="row sectionHead">
          <button onClick={() => treeOpen(!tree)}>{tree ? <ChevronDown /> : <ChevronRight />}项目文件</button>
          <span className="spacer" />
          <Icon title="新建文件" onClick={() => setFile()}>
            <FilePlus2 />
          </Icon>
          <Icon title="上传文件" onClick={() => upload.current.click()}>
            <Upload />
          </Icon>
          <input
            ref={upload}
            hidden
            type="file"
            multiple
            onChange={(e) => {
              const items = Array.from(e.target.files)
              if (items.length) run(() => add(items))
              e.target.value = ''
            }}
          />
        </div>
        {tree && <div className="tree">{dir()}</div>}
      </div>
      <div className={'outline ' + (ol ? 'unfold' : '')}>
        <div className="row sectionHead">
          <button onClick={() => olOpen(!ol)}>{ol ? <ChevronDown /> : <ChevronRight />}文档大纲</button>
        </div>
        {ol && (
          <div className="chapters">
            {rows.map((r, i) => (
              <button
                className={r === line ? 'current' : ''}
                key={i}
                style={{ paddingLeft: 17 + r.depth * 15 }}
                onClick={() => jump(r.file, r.line)}
                title={r.title}
              >
                <span>{r.title}</span>
              </button>
            ))}
            {!rows.length && <p className="hint">添加 \section 后可从这里跳转。</p>}
          </div>
        )}
      </div>
    </div>
  )
}
export function validName(n) {
  return (
    n.length <= 220 &&
    n
      .split('/')
      .every(
        (s) =>
          s &&
          !/[. ]$|[\\:*?"<>|\x00-\x1f]|^(?:con|nul|aux|prn|com\d|lpt\d)(?:\.|$)/i.test(s) &&
          !['__proto__', 'constructor', 'prototype', '.git'].includes(s.toLowerCase()),
      )
  )
}
function SearchProject({ d: { p, jump } }) {
  const [query, set] = useState('')
  const hits = useMemo(() => {
    const list = []
    if (query.trim())
      for (const [file, s] of Object.entries(p.files)) {
        if (typeof s !== 'string') continue
        const lines = s.split('\n')
        for (let i = 0; i < lines.length && list.length < 150; i++) {
          const pos = lines[i].toLowerCase().indexOf(query.toLowerCase())
          if (pos !== -1) list.push({ file, n: i + 1, text: lines[i].slice(Math.max(pos - 25, 0), pos + 90) })
        }
      }
    return list
  }, [p.files, query])
  return (
    <div className="sideView">
      <h3>搜索项目</h3>
      <input autoFocus placeholder="查找文本或命令" value={query} onChange={(e) => set(e.target.value)} />
      {query && <small>{hits.length === 150 ? '前 150' : hits.length} 个结果</small>}
      {hits.map(({ file, n, text }, i) => (
        <button className="match" key={i} onClick={() => jump(file, n)}>
          <small>
            {file} · {n}
          </small>
          {text}
        </button>
      ))}
    </div>
  )
}
function Library({ d }) {
  const { p, active, jump, editor, store, notify } = d
  const [query, set] = useState(''),
    [busy, loading] = useState(false),
    [items, list] = useState(),
    [error, err] = useState('')
  const refs = useMemo(() => references(p.files), [p.files])
  async function lookup(e) {
    e.preventDefault()
    loading(true)
    err('')
    list()
    try {
      list(await api('search', { query }))
    } catch (e) {
      err(e.message)
    } finally {
      loading(false)
    }
  }
  function cite(key) {
    const text = '\\cite{' + key + '}'
    if (/\.tex$/i.test(active) && editor.current) editor.current.insert(text)
    else {
      navigator.clipboard.writeText(text)
      notify('已复制 ' + text)
    }
  }
  function add(it) {
    const file =
      Object.keys(p.files).find((s) => /\.bib$/i.test(s) && typeof p.files[s] === 'string') ||
      'references.bib'
    if (p.files[file] && typeof p.files[file] !== 'string') return notify('请先将文献库转为 UTF-8')
    const { text, key } = bibtex(it, refs)
    let main = p.files[p.main]
    if (!/\\(?:bibliography|addbibresource)\{/.test(main) && main.includes('\\end{document}')) {
      const footer = '\\bibliographystyle{plain}\n\\bibliography{' + file.slice(0, -4) + '}\n'
      main = main.replace('\\end{document}', () => footer + '\\end{document}')
    }
    store.change({
      files: {
        ...p.files,
        [p.main]: main,
        [file]: ((p.files[file] || '').trimEnd() + '\n\n' + text).trimStart(),
      },
    })
    notify('已加入 ' + file + ' · ' + key)
  }
  return (
    <div className="sideView">
      <h3>参考文献</h3>
      <form onSubmit={lookup} className="lookup row">
        <input
          required
          autoFocus
          value={query}
          placeholder="题名、作者或 DOI"
          onChange={(e) => {
            set(e.target.value)
            if (!e.target.value) list()
          }}
        />
        <button disabled={busy} title="检索 Crossref">
          {busy ? <LoaderCircle className="spin" /> : <Search />}
        </button>
      </form>
      <small>按回车在 Crossref 检索</small>
      {error && <p>{error}</p>}
      {items && (
        <>
          <h4>检索结果 · {items.length}</h4>
          {items.map((it, i) => {
            const added =
              it.doi &&
              Object.entries(p.files).some(
                ([n, t]) =>
                  /\.bib$/i.test(n) &&
                  typeof t === 'string' &&
                  t
                    .replace(/\\([%#&_])/g, '$1')
                    .toLowerCase()
                    .includes(it.doi.toLowerCase()),
              )
            return (
              <div className="entry" key={i}>
                {it.title}
                <small>
                  {it.authors.slice(0, 2).join(' · ')} {it.year}
                </small>
                <div className="row">
                  <button disabled={added} onClick={() => add(it)}>
                    {added ? <Check /> : <Plus />}
                    {added ? '已加入' : '加入文献库'}
                  </button>
                  {it.doi && (
                    <a href={'https://doi.org/' + it.doi} target="_blank" rel="noreferrer">
                      <ExternalLink />
                    </a>
                  )}
                </div>
              </div>
            )
          })}
        </>
      )}
      <h4>项目文献 · {refs.length}</h4>
      {refs.map(({ key, title, file, line }, i) => (
        <div key={i} className="entry">
          <button className="link" onClick={() => jump(file, line)}>
            {title}
          </button>
          <small>{key}</small>
          <button onClick={() => cite(key)}>
            <Quote />
            插入引用
          </button>
        </div>
      ))}
    </div>
  )
}
function Comments({ d: { p, store, jump, cursor, prompt } }) {
  return (
    <div className="sideView">
      <h3>文稿批注</h3>
      <button
        className="secondary"
        onClick={() =>
          prompt({
            title: '添加批注',
            label: cursor.file + ' · 第 ' + cursor.line + ' 行',
            action: '添加',
            onSubmit: (text) =>
              store.change({ comments: [...p.comments, { ...cursor, text, time: Date.now() }] }),
          })
        }
      >
        <MessageSquarePlus />
        添加批注
      </button>
      {!p.comments.length && <p>选中文字或将光标移到文中，在这里记录待办和想法。</p>}
      {p.comments.map((c, i) => (
        <div key={i} className="entry">
          <small>
            {c.file} · {c.line}
          </small>
          {c.selection && <blockquote>{c.selection.slice(0, 180)}</blockquote>}
          {c.text}
          <div className="row">
            <button
              onClick={() => {
                const s = p.files[c.file],
                  pos = c.selection ? s?.indexOf(c.selection) : -1
                jump(c.file, pos >= 0 ? s.slice(0, pos).split('\n').length : c.line)
              }}
            >
              定位
            </button>
            <button onClick={() => store.change({ comments: p.comments.filter((_, j) => i !== j) })}>
              <Check />
              解决
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
