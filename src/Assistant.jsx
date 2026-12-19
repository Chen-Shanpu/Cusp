import React, { useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react'
import {
  ArrowUp,
  Plus,
  ChevronDown,
  ChevronUp,
  X,
  Square,
  LoaderCircle,
  History,
  PenLine,
  BookOpen,
  Check,
  Undo2,
  Trash2,
  FileText,
  ScanLine,
  Globe2,
  Workflow,
  Expand,
  Shrink,
  Lightbulb,
  SlidersHorizontal,
} from 'lucide-react'
import Markdown from 'react-markdown'
import {
  WorkflowPicker,
  Sources,
  SaveReport,
  SourceLink,
  sourceNumbers,
  validReport,
  workflows,
} from './Workflows'
import { diffWordsWithSpace } from 'diff'
import { api, basename } from './project'
import { Icon, Prompt, Copied } from './ui'

function Logo() {
  return (
    <svg
      className="codex"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d="M8.1 4.3a7 7 0 0 1 11 4.2 6.1 6.1 0 0 1-.8 10.9c-2.4 1.1-10.6 1-13.4-.2C.6 17.1.3 11.1 3.6 8.6A6.9 6.9 0 0 1 8.1 4.3Z" />
      <path d="m7 9.6 3 2.6-3 2.7m5.8 0h3.5" />
    </svg>
  )
}
function Patch({ edit, update }) {
  const { file, before, after, state } = edit
  const [fold, hide] = useState(false)
  const diff = useMemo(
    () => (!state && !fold ? diffWordsWithSpace(before, after, { timeout: 65 }) : null),
    [before, after, state, fold],
  )
  return (
    <div className="patch">
      <div className="row">
        <button onClick={() => hide(!fold)}>
          <FileText />
          {file}
          {fold ? <ChevronDown /> : <ChevronUp />}
        </button>
        {!state ? (
          <>
            <button onClick={() => update('skip')}>忽略</button>
            <button className="yes" onClick={() => update('use')}>
              <Check />
              采纳
            </button>
          </>
        ) : state === 'skip' ? (
          <button onClick={() => update('')}>重新查看</button>
        ) : (
          <button onClick={() => update('undo')}>
            <Undo2 />
            撤销修改
          </button>
        )}
      </div>
      {!fold && !state && (
        <div className="compare">
          {before && (
            <pre className="oldText">
              {diff?.map(({ added, removed, value }, i) =>
                added ? null : removed ? <del key={i}>{value}</del> : value,
              ) ?? before}
            </pre>
          )}
          {after && (
            <pre className="newText">
              {diff?.map(({ added, removed, value }, i) =>
                removed ? null : added ? <ins key={i}>{value}</ins> : value,
              ) ?? after}
            </pre>
          )}
        </div>
      )}
    </div>
  )
}
export default function Assistant({
  store,
  p,
  active,
  cursor,
  agent,
  configure,
  assistant,
  notify,
  jump,
  log,
  library,
  pausePreview,
}) {
  const [question, setQ] = useState(''),
    [busy, setBusy] = useState(false),
    [open, expand] = useState(false),
    [large, enlarge] = useState(false),
    [image, setImage] = useState(),
    [picker, showPicker] = useState(false),
    [progress, setProgress] = useState(''),
    [clear, askClear] = useState(false)
  const box = useRef(),
    scroll = useRef(),
    controller = useRef(),
    upload = useRef()
  const selection = cursor.file === active ? cursor.selection : ''
  const { chat } = p
  useEffect(() => {
    const el = scroll.current
    if (el) {
      const last = el.lastElementChild
      el.scrollTop =
        last && last.offsetHeight > el.clientHeight
          ? el.scrollTop + last.getBoundingClientRect().top - el.getBoundingClientRect().top - 8
          : el.scrollHeight
    }
  }, [open, busy, chat.length])
  useLayoutEffect(() => {
    box.current.style.height = 'auto'
    box.current.style.height = Math.min(120, box.current.scrollHeight) + 'px'
  }, [question])
  useEffect(() => () => controller.current?.abort(), [])
  function push(m) {
    store.change({ chat: [...store.get().chat, m] })
  }
  function prepare(q) {
    if (q !== undefined) setQ(q)
    box.current.focus()
  }
  assistant.current = {
    prepare,
    diagnose: () => send('请检查最新编译日志，定位首个错误的原因并提出能直接采纳的最小修复。'),
  }
  const modelLabel = agent?.label || 'AI 助手'
  async function run(mode, query) {
    if (busy || controller.current) return
    showPicker(false)
    if (mode === 'repair') pausePreview()
    const c = (controller.current = new AbortController())
    const [name, , , stage] = workflows[mode]
    const summarize = !!agent?.available && mode !== 'audit'
    setBusy(true)
    setProgress(stage + '…')
    expand(true)
    enlarge(true)
    if (query && !image && question.trim() === query) setQ('')
    push({ role: 'user', content: query || name, context: query ? name : '当前项目' })
    let report, toolResult
    const output = (content, edits = [], label = name) =>
      push({ role: 'assistant', label, content, edits, report })
    try {
      const current = await store.flush()
      const scope = { id: p.id, revision: current.rev, provider: agent?.provider, model: agent?.model }
      const { token, ...data } = await api('research', { ...scope, mode, query, summarize }, c.signal)
      toolResult = data.answer
      report = { mode, query, sources: data.sources, warnings: data.warnings }
      if (!token) return output(data.answer)
      setProgress(
        (query ? '已取得 ' + report.sources.length + ' 条来源，' : '检查完成，') +
          modelLabel +
          ' 正在' +
          (mode === 'repair' ? '分析编译错误' : mode === 'review' ? '审阅文稿' : '整理证据') +
          '…',
      )
      const r = await api('agent', { ...scope, workflow: token, active, question: name }, c.signal)
      const content = query ? r.answer : r.answer + '\n\n---\n\n' + data.answer
      output(content, r.edits, name + ' · ' + modelLabel)
    } catch (e) {
      const reason = c.signal.aborted ? '已停止工作流。' : e.message
      if (report) {
        report.warnings.push(reason)
        output(toolResult)
      } else push({ role: 'assistant', label: name, error: true, content: reason })
    } finally {
      setBusy(false)
      setProgress('')
      controller.current = null
    }
  }
  async function send(q) {
    if (busy || (!q.trim() && !image)) return
    if (!agent?.available) {
      configure()
      return
    }
    q = q.trim() || '请将图片中的公式或内容转写为 LaTeX。'
    const c = (controller.current = new AbortController())
    const img = image && { ext: image.ext, data: image.url.split(',')[1] }
    setBusy(true)
    expand(true)
    setQ('')
    setImage()
    push({
      role: 'user',
      content: q,
      context: selection ? basename(active) + ' · ' + selection.length + ' 字符' : image?.name,
    })
    try {
      const current = await store.flush()
      const r = await api(
        'agent',
        {
          id: p.id,
          revision: current.rev,
          provider: agent.provider,
          model: agent.model,
          question: q,
          active,
          selection,
          log: log.slice(-12000),
          history: chat
            .filter((m) => !m.error)
            .slice(-10)
            .map(({ role, content, report }) => ({
              role,
              content:
                validReport(report) && report.sources.length
                  ? report.sources.map((s, i) => '[' + (i + 1) + '] ' + s.title.slice(0, 100)).join('\n') +
                    '\n' +
                    content
                  : content,
            })),
          image: img,
        },
        c.signal,
      )
      push({ role: 'assistant', label: modelLabel, content: r.answer, edits: r.edits })
    } catch (e) {
      push({ role: 'assistant', error: true, content: c.signal.aborted ? '已停止生成。' : e.message })
    } finally {
      setBusy(false)
      controller.current = null
    }
  }
  async function apply(i, j, action) {
    try {
      const current = store.get(),
        edit = current.chat[i].edits[j]
      let files = current.files
      const undo = action === 'undo',
        changing = undo || action === 'use'
      if (changing) {
        const { file, before, after } = edit
        const source = files[file],
          from = undo ? after : before,
          to = undo ? before : after
        if (typeof source !== 'string') throw Error('文件已移除，请重新提问')
        const pos =
          undo && source.slice(edit.offset, edit.offset + from.length) === from
            ? edit.offset
            : source.indexOf(from)
        if (
          pos < 0 ||
          (!undo && (source.lastIndexOf(from) !== pos || (!from && source))) ||
          (undo &&
            ((!from && source.length !== edit.size) ||
              (pos !== edit.offset && source.lastIndexOf(from) !== pos)))
        )
          throw Error('原文已改动或无法唯一定位。请重新选中这一段，让助手再改一次。')
        const next = source.slice(0, pos) + to + source.slice(pos + from.length)
        await store.flush()
        await api('checkpoint', {
          id: p.id,
          title: undo ? '撤销前 · ' + basename(file) : 'AI 修改前 · ' + basename(file),
        })
        if (store.get().files[file] !== source || store.get().chat !== current.chat)
          throw Error('文稿发生变化，请再试一次')
        files = { ...store.get().files, [file]: next }
        edit.offset = pos
        edit.size = next.length
      }
      const nextChat = current.chat.map((m, k) =>
        i !== k
          ? m
          : { ...m, edits: m.edits.map((v, t) => (t !== j ? v : { ...v, state: undo ? '' : action })) },
      )
      store.change({ chat: nextChat, ...(changing ? { files } : {}) })
      if (changing) {
        jump(edit.file, files[edit.file].slice(0, edit.offset).split('\n').length)
        notify(undo ? '已撤销修改' : '已采纳修改')
      }
    } catch (e) {
      notify(e.message)
    }
  }
  function attach(f) {
    if (!f) return
    if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size > 10 * 1024 * 1024)
      return notify('请选择不超过 10 MB 的 JPG、PNG 或 WebP 图片')
    const reader = new FileReader()
    reader.onload = () =>
      setImage({ name: f.name, url: reader.result, ext: f.type.slice(6).replace('jpeg', 'jpg') })
    reader.readAsDataURL(f)
  }
  return (
    <div className={'assistant ' + (open ? 'expanded ' : '') + (large && open ? 'tall' : '')}>
      <div className="assistantBar row">
        <button className="agent" title={agent?.detail || '正在读取设置'} onClick={() => expand(!open)}>
          <Logo />
          {modelLabel}
          <span className={'dot ' + (agent?.available ? 'online' : '')} />
          {open ? <ChevronDown /> : <ChevronUp />}
        </button>
        <Icon title="模型设置" onClick={configure} disabled={busy}>
          <SlidersHorizontal />
        </Icon>
        <button
          className="workflowButton"
          disabled={busy}
          onClick={() => showPicker(true)}
          title="助手工作流"
        >
          <Workflow />
          工作流
        </button>
        <span className="spacer" />
        {!open ? (
          <>
            {busy && <LoaderCircle className="spin" />}
            <button
              className="quick"
              onClick={() =>
                prepare(
                  '请润色' +
                    (selection ? '选中段落' : '当前文稿的摘要') +
                    '，保留原意、公式和引用，直接给出修改建议。',
                )
              }
            >
              <PenLine />
              润色
            </button>
            <button
              className="quick"
              onClick={() =>
                prepare(
                  '请检查' +
                    (selection ? '选中段落' : '当前论文') +
                    '的论证逻辑，指出需要补充的假设、证据或推导。',
                )
              }
            >
              <Lightbulb />
              检查逻辑
            </button>
            <button className="quick" onClick={library}>
              <BookOpen />
              找文献
            </button>
            <Icon title="对话记录" onClick={() => expand(true)}>
              <History />
            </Icon>
          </>
        ) : (
          <>
            <Icon title="清空对话" disabled={busy || !chat.length} onClick={() => askClear(true)}>
              <Trash2 />
            </Icon>
            <Icon title="调整对话高度" onClick={() => enlarge(!large)}>
              {large ? <Shrink /> : <Expand />}
            </Icon>
            <Icon title="收起对话" onClick={() => expand(false)}>
              <ChevronDown />
            </Icon>
          </>
        )}
      </div>
      {open && (
        <div className="chat" ref={scroll}>
          {!chat.length && (
            <div className="chatInfo">
              <Logo />
              <strong>关于这篇论文，想聊点什么？</strong>
              <p>
                可以选中一段文字，或粘贴公式截图。发送时会把相关项目文本、选区、图片和近期对话交给
                {modelLabel}。修改由你逐项采纳。
              </p>
              <small>{agent?.detail}</small>
            </div>
          )}
          {chat.map((m, i) => (
            <article key={i} className={m.role + (m.error ? ' problem' : '')}>
              {m.context && <small>{m.context}</small>}
              {m.role === 'user' ? (
                m.content
              ) : (
                <>
                  <div className="row">
                    <Logo />
                    {m.label || modelLabel}
                    <span className="spacer" />
                    {validReport(m.report) && <SaveReport message={m} />}
                    <Copied text={m.content} />
                  </div>
                  <Markdown
                    skipHtml
                    remarkPlugins={validReport(m.report) && m.report.sources.length ? [sourceNumbers] : []}
                    components={{
                      a: validReport(m.report)
                        ? SourceLink
                        : ({ href, children }) => (
                            <a href={href} target="_blank" rel="noopener noreferrer">
                              {children}
                            </a>
                          ),
                      code: ({ children, className }) => {
                        const pos =
                          ['review', 'audit'].includes(m.report?.mode) && typeof children === 'string'
                            ? children.match(/^(.+):(\d+)$/)
                            : null
                        if (pos && typeof p.files[pos[1]] === 'string')
                          return (
                            <button className="auditJump" onClick={() => jump(pos[1], Number(pos[2]))}>
                              {children}
                            </button>
                          )
                        return <code className={className}>{children}</code>
                      },
                      img: () => null,
                    }}
                  >
                    {m.content}
                  </Markdown>
                  {validReport(m.report) && (
                    <Sources report={m.report} store={store} notify={notify} busy={busy} />
                  )}
                  {m.edits?.map((e, j) => (
                    <Patch key={j} edit={e} update={(a) => apply(i, j, a)} />
                  ))}
                </>
              )}
            </article>
          ))}
          {busy && (
            <div className="thinking row">
              <LoaderCircle className="spin" />
              <span role="status">{progress || modelLabel + ' 正在阅读项目…'}</span>
            </div>
          )}
        </div>
      )}
      <div className="composer">
        {image && (
          <button className="attachment" onClick={() => setImage()}>
            <img src={image.url} />
            {image.name}
            <X />
          </button>
        )}
        <textarea
          rows={1}
          aria-label="向助手提问"
          ref={box}
          value={question}
          onChange={(e) => setQ(e.target.value)}
          onPaste={(e) => {
            if (e.clipboardData.files[0]) attach(e.clipboardData.files[0])
          }}
          placeholder={
            !agent?.available
              ? '先选择 AI 服务，配置模型后开始提问…'
              : selection
                ? '让助手修改选中的文字…'
                : '向 ' + modelLabel + ' 提问，或描述你想做的修改…'
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send(question)
            }
            if (e.key === 'Escape') expand(false)
          }}
        />
        <div className="row">
          <input
            type="file"
            hidden
            accept="image/png,image/jpeg,image/webp"
            ref={upload}
            onChange={(e) => {
              attach(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <Icon title="附加图片或公式截图" onClick={() => upload.current.click()}>
            <Plus />
          </Icon>
          <button
            className="webQuick"
            disabled={busy || !!image}
            title="联网搜索 · 仅发送输入框中的检索词"
            onClick={() => {
              const query = question.replace(/\s+/g, ' ').trim()
              if (!query || query.length > 200) showPicker(true)
              else run('web', query)
            }}
          >
            <Globe2 />
            联网搜索
          </button>
          <span
            className={'attn ' + (selection ? 'selected' : '')}
            title="发送时包含项目文本、当前选区与近期对话"
          >
            {selection ? <ScanLine /> : <FileText />}
            {selection ? '已选 ' + selection.length + ' 字符' : basename(active)}
          </span>
          <span className="spacer" />
          {!question && !image && !busy && <kbd>Ctrl K</kbd>}
          <Icon
            className="send"
            title={busy ? '停止' : '发送'}
            disabled={!busy && !question.trim() && !image}
            onClick={() => (busy ? controller.current?.abort() : send(question))}
          >
            {busy ? <Square fill="currentColor" /> : <ArrowUp />}
          </Icon>
        </div>
      </div>
      {picker && (
        <WorkflowPicker
          p={p}
          question={question}
          selection={selection}
          agent={agent}
          close={() => showPicker(false)}
          run={run}
        />
      )}
      {clear && (
        <Prompt
          title="清空项目对话？"
          details="当前项目的对话和未采纳的建议将被移除。已经写入的修改会保留。"
          close={() => askClear(false)}
          action="清空"
          danger
          onSubmit={() => {
            store.change({ chat: [] })
            askClear(false)
          }}
        />
      )}
    </div>
  )
}
