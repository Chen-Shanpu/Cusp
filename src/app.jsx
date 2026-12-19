import React, { useEffect, useMemo, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  PanelLeft,
  Columns2,
  Play,
  Square,
  ChevronDown,
  CloudCheck,
  Check,
  History,
  Upload,
  Download,
  Plus,
  Archive,
  FileArchive,
  FileText,
  FilePlus2,
  Copy,
  Pencil,
  Undo2,
  Redo2,
  Search,
  ArrowRightToLine,
  ChevronsRight,
  ChevronRight,
  ChevronUp,
  X,
  LoaderCircle,
  PanelRight,
  BookOpen,
  Italic,
  Bold,
  Sigma,
  Image,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Terminal,
  Settings2,
  ClipboardCheck,
  Save,
  HardDrive,
  FileCode2,
  TextCursorInput,
  ArrowRight,
  Ellipsis,
  FolderOpen,
  SquareTerminal,
  CheckCheck,
  CircleCheck,
  PanelRightOpen,
  PanelRightClose,
  Maximize2,
  Minimize2,
  Bracket,
  SquarePen,
  Keyboard,
} from 'lucide-react'
import { Sidebar } from './Sidebar'
import { Access, AccountButton, AccountPanel } from './Account'
import ArchivePanel from './Archive'
import { identity } from './project'
import Editor from './Editor'
import Assistant from './Assistant'
import Preview from './Preview'
import { api, makeStore, useProject, basename, download, exportZip, prefs, setPref, toBytes } from './project'
import { BuildSettings, Settings, NewProject, Versions, engineLabels } from './Dialogs'
import { Dialog, Icon, Pop, Prompt, FileIcon } from './ui'
import './style.css'
import './panels.css'
import { Gallery, Wordmark } from './Theme'
import './themes.css'

const empty = { pdf: null, log: '', diagnostics: [], sync: [] }
function usePref(k, initial) {
  const [value, set] = useState(() => prefs(k, initial))
  return [
    value,
    (v) => {
      setPref(k, v)
      set(v)
    },
  ]
}
function Asset({ name, file, notify }) {
  const [url, set] = useState()
  const img = /\.(png|gif|jpe?g|webp)$/i.test(name)
  useEffect(() => {
    let run = true,
      src
    if (img)
      api('asset', file)
        .then((data) => {
          if (run) {
            src = URL.createObjectURL(new Blob([data]))
            set(src)
          }
        })
        .catch((e) => notify(e.message))
    return () => {
      run = false
      if (src) URL.revokeObjectURL(src)
    }
  }, [file])
  return (
    <div className="empty">
      {img && url ? <img src={url} /> : <FileIcon name={name} />}
      {name}
      <button onClick={async () => download(new Blob([await api('asset', file)]), basename(name))}>
        <Download />
        下载原文件
      </button>
    </div>
  )
}
function Header({ d }) {
  const {
    p,
    store,
    projects,
    prompt,
    run,
    switchTo,
    setDialog,
    side,
    setSide,
    status,
    compile,
    cancel,
    layout,
    setLayout,
    result,
    notify,
  } = d
  return (
    <header>
      <button
        className="brand"
        title="项目列表"
        onClick={() => document.querySelector('.projectMenu > button').click()}
      >
        <Wordmark />
      </button>
      <i />
      <Pop
        className="projectMenu"
        title="项目菜单"
        label={
          <>
            <span>{p.name}</span>
            <ChevronDown />
          </>
        }
      >
        <button onClick={() => setDialog('new')}>
          <Plus />
          新建项目
        </button>
        <button onClick={() => setDialog('import')}>
          <Upload />
          导入项目
        </button>
        <hr />
        <h5>我的项目</h5>
        <div className="projectList">
          {projects.map((t) => (
            <button key={t.id} onClick={() => run(() => switchTo(t.id))}>
              <FolderOpen />
              <span>{t.id === p.id ? p.name : t.name}</span>
              {p.id === t.id && <Check />}
            </button>
          ))}
        </div>
        <hr />
        <button
          onClick={() =>
            prompt({
              title: '重命名项目',
              value: p.name,
              label: '项目名称',
              onSubmit: (name) => {
                if (name.length > 160) throw Error('名称过长')
                store.change({ name })
              },
            })
          }
        >
          <Pencil />
          重命名
        </button>
        <button
          onClick={() =>
            prompt({
              title: '复制项目',
              value: p.name + ' 副本',
              label: '副本名称',
              onSubmit: async (name) => {
                const copy = await api('create', { ...store.get(), name })
                await switchTo(copy.id)
              },
            })
          }
        >
          <Copy />
          创建副本
        </button>
        <button onClick={() => run(() => exportZip(store.get()))}>
          <FileArchive />
          导出 ZIP
        </button>
        <button onClick={() => setDialog('archive')}>
          <Archive />
          已归档项目
        </button>
        <button
          className="red"
          onClick={() =>
            prompt({
              title: '归档此项目？',
              details: '项目将移出列表。可在“已归档项目”中恢复。',
              danger: true,
              action: '归档',
              onSubmit: async () => {
                const data = await store.flush()
                await api('archive', { id: p.id, rev: data.rev })
                await switchTo('')
              },
            })
          }
        >
          <Archive />
          归档项目
        </button>
      </Pop>
      <span className={'saved ' + (store.error() ? 'red' : '')} title={store.error() || '文稿已开启自动保存'}>
        {store.error() ? (
          <AlertCircle />
        ) : store.status() === '已保存' ? (
          <CheckCheck />
        ) : (
          <LoaderCircle className="spin" />
        )}
        {store.status()}
      </span>
      <div className="spacer" />
      <Icon title="版本历史" onClick={() => setDialog('history')}>
        <History />
      </Icon>
      <Icon title="切换文件面板" className={side ? 'on' : ''} onClick={() => setSide(!side)}>
        <PanelLeft />
      </Icon>
      <Icon
        title="切换 PDF 面板"
        className={layout !== 'source' ? 'on' : ''}
        onClick={() =>
          setLayout(
            innerWidth < 760
              ? layout === 'pdf'
                ? 'source'
                : 'pdf'
              : layout === 'split'
                ? 'source'
                : 'split',
          )
        }
      >
        <PanelRight />
      </Icon>
      <i />
      <Pop
        align="right"
        title="导出"
        buttonClass="export"
        label={
          <>
            <Download />
            <span>导出</span>
          </>
        }
      >
        <button
          disabled={!result.pdf}
          onClick={() => download(new Blob([result.pdf], { type: 'application/pdf' }), p.name + '.pdf')}
        >
          <FileText />
          下载 PDF
        </button>
        <button onClick={() => run(() => exportZip(store.get()))}>
          <FileArchive />
          导出项目 ZIP
        </button>
      </Pop>
      <div className="build row">
        <button
          onClick={status === 'busy' ? cancel : () => compile(true)}
          title={status === 'busy' ? '停止编译' : '编译项目  Ctrl + Enter'}
        >
          {status === 'busy' ? (
            <>
              <Square fill="currentColor" />
              停止
            </>
          ) : (
            <>
              <Play fill="currentColor" />
              编译
            </>
          )}
        </button>
        <Pop align="right settings" title="编译设置" label={<ChevronDown />}>
          <BuildSettings p={p} store={store} />
        </Pop>
      </div>
      <AccountButton d={d} />
    </header>
  )
}
function Logs({ d }) {
  const { result, setLogs, jump, assistant, setLayout } = d
  return (
    <div className="logs">
      <div className="row">
        <strong>编译日志</strong>
        <span className="spacer" />
        {result.log && (
          <button
            className="yes"
            onClick={() => {
              d.setDisplay(true)
              setLayout(innerWidth < 760 ? 'source' : 'split')
              assistant.current?.diagnose()
            }}
          >
            让助手诊断
          </button>
        )}
        <Icon title="关闭日志" onClick={() => setLogs(false)}>
          <X />
        </Icon>
      </div>
      <div className="logbody">
        {result.diagnostics.map((e, i) => (
          <button
            className={e.severity === 'error' ? 'red' : 'warn'}
            key={i}
            onClick={() => jump(e.file, e.line)}
          >
            <span>
              {e.file} · {e.line}
            </span>
            {e.message}
          </button>
        ))}
        <pre>{result.log || '尚无编译记录'}</pre>
      </div>
    </div>
  )
}
function App({ session, load }) {
  const { store, projects, root, user, local } = session
  const p = useProject(store)
  const [side, setSide] = useState(innerWidth > 990),
    [panel, setPanel] = useState('files'),
    [active, setActive] = useState(p.main),
    [tabs, setTabs] = useState([p.main]),
    [cursor, setCursor] = useState({ file: p.main, line: 1, col: 1, selection: '' })
  const [agent, setAgent] = useState(),
    [dialog, setDialog] = useState(),
    [toast, setToast] = useState(''),
    [w, setW] = usePref('w', 211),
    [split, setSplit] = usePref('split', 48)
  const [font, setFont] = usePref('font', 14),
    [wrap, setWrap] = usePref('wrap', true)
  const [layout, setLayout] = useState(innerWidth < 760 ? 'source' : 'split'),
    [status, setStatus] = useState('idle'),
    [result, put] = useState(empty),
    [focus, highlight] = useState(),
    [logs, setLogs] = useState(false),
    [stale, mark] = useState(false),
    [display, setDisplay] = useState(true)
  const editor = useRef(),
    assistant = useRef(),
    controller = useRef(),
    timer = useRef(),
    workspace = useRef(),
    pending = useRef(),
    recent = useRef()
  const autoTimer = useRef()
  useEffect(() => {
    const adapt = () => {
      if (innerWidth < 990) setSide(false)
      if (innerWidth < 760) setLayout((l) => (l === 'split' ? 'source' : l))
    }
    addEventListener('resize', adapt)
    return () => removeEventListener('resize', adapt)
  }, [])
  const notify = (s) => {
    clearTimeout(timer.current)
    setToast(s)
    timer.current = setTimeout(() => setToast(''), 4000)
  }
  const run = async (fn) => {
    try {
      return await fn()
    } catch (e) {
      notify(e.message)
    }
  }
  const cancel = () => controller.current?.abort()
  const switchTo = async (id) => {
    await store.flush()
    await load(id)
  }
  const snapshot = async (title) => {
    await store.flush()
    await api('checkpoint', { id: p.id, title })
  }
  const close = () => setDialog()
  const prompt = (opts) =>
    setDialog({
      ...opts,
      onSubmit: (value) =>
        run(async () => {
          await opts.onSubmit(value)
          close()
        }),
    })
  const src = Object.hasOwn(p.files, active) ? active : p.main
  function jump(file, line) {
    if (!Object.hasOwn(store.get().files, file)) return notify('项目里没有这个文件')
    if (innerWidth < 990) setSide(false)
    if (line) pending.current = { file, line }
    setLayout((old) => (old === 'pdf' ? (innerWidth < 760 ? 'source' : 'split') : old))
    setActive(file)
    setTabs((old) => (old.includes(file) ? old : [...old, file]))
    if (editor.current?.active === file && line)
      requestAnimationFrame(() => {
        if (editor.current?.active === file) editor.current.go(line)
        pending.current = null
      })
    if (typeof store.get().files[file] !== 'string') setCursor({ file, line: 1, col: 1, selection: '' })
  }
  useLayoutEffect(() => {
    if (pending.current?.file === src && editor.current) {
      editor.current.go(pending.current.line)
      pending.current = null
    }
    document.querySelector('.tab.here')?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [src])
  useEffect(() => {
    document.title = p.name + ' · Cusp'
  }, [p.name])
  useEffect(() => {
    api('status')
      .then(setAgent)
      .catch((e) => setAgent({ available: false, detail: e.message }))
    return () => {
      cancel()
      clearTimeout(timer.current)
    }
  }, [])
  const hadErrors = !stale && result.diagnostics.some((e) => e.severity === 'error')
  const warnings = result.diagnostics.filter((e) => e.severity === 'warning').length
  const compile = async (force = false) => {
    clearTimeout(autoTimer.current)
    cancel()
    const c = (controller.current = new AbortController())
    setStatus('busy')
    try {
      const data = await store.flush()
      const r = await api('compile', { id: p.id, force }, c.signal)
      if (c.signal.aborted) return
      const updated = store.get()
      const changed =
        data.files !== updated.files || data.main !== updated.main || data.engine !== updated.engine
      mark(changed)
      put((old) => ({ ...r, pdf: r.pdf ? toBytes(r.pdf) : old.pdf, sync: r.pdf ? r.sync : old.sync }))
      setLogs(!r.pdf && !changed)
      if (!r.pdf && !changed && layout === 'source') setLayout(innerWidth < 760 ? 'pdf' : 'split')
      setStatus(r.pdf ? 'ok' : 'error')
    } catch (e) {
      if (c.signal.aborted) {
        if (controller.current === c) setStatus('idle')
        return
      }
      notify(e.message)
      setStatus('error')
    }
  }
  useEffect(() => {
    const prev = recent.current,
      initial = !prev
    recent.current = { files: p.files, main: p.main, engine: p.engine }
    if (!initial && (prev.files !== p.files || prev.main !== p.main || prev.engine !== p.engine)) {
      mark(true)
      setStatus((s) => (s === 'error' ? 'idle' : s))
    }
    if (!p.auto) return
    const timer = (autoTimer.current = setTimeout(() => compile(false), initial ? 0 : 1800))
    return () => clearTimeout(timer)
  }, [p.files, p.main, p.engine, p.auto])
  const showAssistant = () => {
    if (layout === 'pdf') setLayout(innerWidth < 760 ? 'source' : 'split')
    setDisplay(true)
    if (display && layout !== 'pdf') assistant.current?.prepare()
    else requestAnimationFrame(() => assistant.current?.prepare())
  }
  const forward = () => {
    const matches = (result.sync || []).filter((a) => a.file === src)
    const target = matches.sort((a, b) => Math.abs(a.line - cursor.line) - Math.abs(b.line - cursor.line))[0]
    if (!target) return notify('暂无对应的排版位置，请先编译文稿')
    if (layout === 'source') setLayout(innerWidth < 760 ? 'pdf' : 'split')
    highlight({ ...target, stamp: Date.now() })
  }
  const inverse = (page, x, y) => {
    const cost = (a) => Math.abs(a.y - y) + Math.abs(a.x - x) * 0.025
    const target = result.sync?.filter((a) => a.page === page).sort((a, b) => cost(a) - cost(b))[0]
    if (target) jump(target.file, target.line)
    else notify('在这一页没有找到对应的源代码')
  }
  useEffect(() => {
    const keys = (e) => {
      if (dialog) return
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'Enter') {
          e.preventDefault()
          if (e.shiftKey) forward()
          else compile(true)
        }
        if (e.key.toLowerCase() === 's') {
          e.preventDefault()
          run(async () => {
            await store.flush()
            notify('已保存')
          })
        }
        if (e.key.toLowerCase() === 'k') {
          e.preventDefault()
          showAssistant()
        }
        if (e.key.toLowerCase() === 'f' && editor.current && layout !== 'pdf') {
          e.preventDefault()
          editor.current.find()
        }
      }
      if (e.key === 'Escape' && logs) setLogs(false)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  })
  function resize(e, sidebar) {
    const bounds = workspace.current.getBoundingClientRect()
    e.preventDefault()
    const move = (e) =>
      sidebar
        ? setW(Math.min(380, Math.max(170, e.clientX)))
        : setSplit(Math.min(72, Math.max(28, (100 * (e.clientX - bounds.left)) / bounds.width)))
    document.body.classList.add('resizing')
    const end = () => {
      document.body.classList.remove('resizing')
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
  }
  const d = {
    p,
    projects,
    store,
    prompt,
    run,
    notify,
    jump,
    switchTo,
    snapshot,
    setPanel,
    panel,
    setDialog,
    close,
    side,
    setSide,
    status,
    compile,
    cancel,
    result,
    setDisplay,
    layout,
    setLayout,
    cursor,
    editor,
    assistant,
    agent,
    setAgent,
    user,
    local,
    root,
    font,
    setFont,
    wrap,
    setWrap,
    setLogs,
    active: src,
  }
  const visibleTabs = [...new Set([...tabs.filter((t) => Object.hasOwn(p.files, t)), src])]
  const library = () => {
    setSide(true)
    setPanel('refs')
  }
  const words = useMemo(
    () =>
      Object.entries(p.files).reduce(
        (cnt, [k, t]) =>
          cnt +
          (typeof t === 'string' && k.endsWith('.tex')
            ? (
                t
                  .replace(/%.*/g, '')
                  .replace(
                    /\\(?:begin|end|documentclass|usepackage|input|label|ref|cite)(?:\[[^\]]*\])?\{[^}]+\}|\\[A-Za-z]+/g,
                    ' ',
                  )
                  .match(/[a-zA-Z]+(?:[-'][a-z]+)*|[\u3400-\u9fff]/g) || []
              ).length
            : 0),
        0,
      ),
    [p.files],
  )
  return (
    <div className="app desk" style={{ '--side': w + 'px', '--split': split + '%' }}>
      <Header d={d} />
      <main>
        {side && (
          <div className="sideWrap">
            <Sidebar d={d} />
            <div className="handle" onPointerDown={(e) => resize(e, true)} onDoubleClick={() => setW(211)} />
          </div>
        )}
        <div className={'workspace ' + layout} ref={workspace}>
          <section className="sourcePane">
            <div className="bar codebar">
              <div className="tabs">
                {visibleTabs.map((t) => (
                  <div key={t} className={'tab ' + (t === src ? 'here' : '')}>
                    <button title={t} onClick={() => jump(t)}>
                      <FileIcon name={t} />
                      <span>{basename(t)}</span>
                    </button>
                    {(visibleTabs.length > 1 || t !== p.main) && (
                      <Icon
                        title={'关闭 ' + t}
                        onClick={() => {
                          const others = visibleTabs.filter((n) => n !== t)
                          setTabs(others)
                          if (t === src) jump(others.at(-1) || p.main)
                        }}
                      >
                        <X />
                      </Icon>
                    )}
                  </div>
                ))}
              </div>
              <div className="spacer" />
              <div className="row codeTools">
                <Icon title="撤销" onClick={() => editor.current?.undo()}>
                  <Undo2 />
                </Icon>
                <Icon title="重做" onClick={() => editor.current?.redo()}>
                  <Redo2 />
                </Icon>
                <i />
                <Pop title="插入 LaTeX" buttonClass="icon" label={<Plus />} align="right">
                  {[
                    [Bold, '粗体', '\\textbf{', '}'],
                    [Italic, '斜体', '\\textit{', '}'],
                    [Sigma, '行间公式', '\n\\begin{equation}\n  ', '\n\\end{equation}\n'],
                    [FileText, '章节', '\\section{', '}\n'],
                    [
                      Image,
                      '插入图片',
                      '\n\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=.8\\linewidth]{',
                      '}\n  \\caption{}\n\\end{figure}\n',
                    ],
                  ].map(([I, n, a, b]) => (
                    <button key={n} onClick={() => editor.current?.insert(a, b)}>
                      <I />
                      {n}
                    </button>
                  ))}
                  <button onClick={library}>
                    <BookOpen />
                    插入引用
                  </button>
                </Pop>
                <Icon title="搜索与替换  Ctrl + F" onClick={() => editor.current?.find()}>
                  <Search />
                </Icon>
                <Icon title="定位到 PDF  Ctrl + Shift + Enter" onClick={forward}>
                  <ArrowRightToLine />
                </Icon>
              </div>
            </div>
            {typeof p.files[src] === 'string' ? (
              <Editor
                active={src}
                store={store}
                editor={editor}
                onCursor={setCursor}
                errors={stale ? empty.diagnostics : result.diagnostics}
                font={font}
                wrap={wrap}
                ask={showAssistant}
                onSync={forward}
              />
            ) : (
              <Asset name={src} file={p.files[src]} notify={notify} key={src} />
            )}
            <div className="aiWrap" hidden={!display}>
              <Assistant
                pausePreview={() => clearTimeout(autoTimer.current)}
                store={store}
                p={p}
                active={src}
                cursor={cursor}
                agent={agent}
                configure={() => setDialog('models')}
                assistant={assistant}
                notify={notify}
                jump={jump}
                log={result.log}
                library={library}
              />
            </div>
            <div
              className="handle divider"
              onPointerDown={(e) => resize(e, false)}
              onDoubleClick={() => setSplit(48)}
            />
          </section>
          <section className="previewPane">
            <Preview
              pdf={result.pdf}
              status={status}
              compile={() => compile(true)}
              name={p.name}
              full={layout === 'pdf'}
              toggleFull={() => setLayout(layout === 'pdf' ? (innerWidth < 760 ? 'source' : 'split') : 'pdf')}
              onJump={inverse}
              focus={focus}
              showLog={() => setLogs(!logs)}
              hasError={hadErrors}
            />
            {logs && <Logs d={d} />}
          </section>
        </div>
      </main>
      <div className="bottom row">
        <button
          onClick={() => {
            if (layout === 'pdf') setLayout('split')
            setDisplay(!display)
          }}
          title="显示或隐藏助手"
        >
          <SquareTerminal />
          AI 助手
        </button>
        <i />
        <span>
          行 {cursor.line}，列 {cursor.col}
        </span>
        <span title="项目内 .tex 的估算词数">{words.toLocaleString()} 词</span>
        <span className="spacer" />
        <button onClick={() => setDialog('settings')}>{engineLabels[p.engine]}</button>
        <i />
        <button
          className="compileState"
          onClick={() => {
            if (layout === 'source') setLayout(innerWidth < 760 ? 'pdf' : 'split')
            setLogs(!logs)
          }}
        >
          {status === 'busy' ? (
            <>
              <LoaderCircle className="spin" />
              正在编译
            </>
          ) : status === 'error' ? (
            <>
              <AlertCircle className="red" />
              编译失败{result.pdf ? ' · 上次预览' : ''}
            </>
          ) : stale ? (
            '待编译'
          ) : result.pdf ? (
            <>
              <CircleCheck className="green" />
              编译成功
            </>
          ) : (
            '尚未编译'
          )}
          <AlertTriangle className={warnings ? 'warn' : ''} />
          {warnings}
          <ChevronUp />
        </button>
      </div>
      {['account', 'models', 'members'].includes(dialog) ? (
        <AccountPanel d={d} type={dialog} />
      ) : dialog === 'appearance' ? (
        <Dialog title="外观主题" close={close}>
          <Gallery />
        </Dialog>
      ) : dialog === 'archive' ? (
        <ArchivePanel d={d} />
      ) : dialog === 'settings' ? (
        <Settings d={d} />
      ) : dialog === 'history' ? (
        <Versions d={d} />
      ) : ['import', 'new'].includes(dialog) ? (
        <NewProject importing={dialog === 'import'} d={d} />
      ) : dialog ? (
        <Prompt {...dialog} close={close} />
      ) : null}
      {(toast || store.error()) && (
        <div className="toast" role="status">
          {toast || store.error()}
        </div>
      )}
    </div>
  )
}
const root = createRoot(document.getElementById('root'))
let owner,
  local,
  store,
  locked = false
async function load(id) {
  const { current, ...meta } = await api('init', { id })
  setPref('project:' + owner.id, current.id)
  store = makeStore(current)
  root.render(<App key={current.id} session={{ store, user: owner, local, ...meta }} load={load} />)
}
async function enter(user) {
  owner = user
  identity(user.id, local)
  await load(prefs('project:' + user.id, ''))
}
function lock() {
  if (locked || !owner) return
  locked = true
  document.querySelectorAll('dialog[open]').forEach((d) => d.close())
  const el = document.getElementById('root')
  const cover = document.createElement('div')
  cover.className = 'lock'
  document.body.append(cover)
  el.hidden = true
  const gate = createRoot(cover)
  gate.render(
    <Access
      reauth={owner}
      status={{ local }}
      after={async (user) => {
        if (user.id !== owner.id) throw Error('请使用原账号登录。')
        locked = false
        gate.unmount()
        cover.remove()
        el.hidden = false
        await store?.flush().catch(() => {})
        if (store?.status() === '已保存') location.reload()
      }}
    />,
  )
}
window.addEventListener('prism-expired', lock)
async function checkSession() {
  if (owner && !locked && document.visibilityState === 'visible') {
    const s = await api('auth-status').catch(() => null)
    if (s && s.user?.id !== owner.id) lock()
  }
}
document.addEventListener('visibilitychange', checkSession)
setInterval(checkSession, 60000)
async function boot() {
  const status = await api('auth-status')
  local = status.local
  if (status.user && !location.hash.match(/^#(invite|reset)=/)) await enter(status.user)
  else root.render(<Access status={status} after={enter} />)
}
boot().catch((e) =>
  root.render(
    <div className="fatal">
      <h2>无法打开 Cusp</h2>
      <p>{e.message}</p>
      <button onClick={() => location.reload()}>重试</button>
    </div>,
  ),
)
