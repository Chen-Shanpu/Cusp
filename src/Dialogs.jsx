import { Gallery } from './Theme'
import React, { useState, useEffect, useRef } from 'react'
import {
  Plus,
  Upload,
  FolderOpen,
  History,
  RotateCcw,
  Download,
  PlusCircle,
  FileArchive,
  FileText,
  Check,
  LoaderCircle,
} from 'lucide-react'
import { Dialog, CheckRow, Icon } from './ui'
import { personal } from './project'
import { api, readFiles, inferMain, latexTemplate, date, exportZip } from './project'
export const engineLabels = { xelatex: 'XeLaTeX', pdflatex: 'pdfLaTeX', lualatex: 'LuaLaTeX' }
export function BuildSettings({ p, store }) {
  return (
    <>
      <label>
        编译引擎
        <select value={p.engine} onChange={(e) => store.change({ engine: e.target.value })}>
          {Object.entries(engineLabels)
            .filter(([id]) => personal || id !== 'lualatex')
            .map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
        </select>
      </label>
      <label>
        主文件
        <select value={p.main} onChange={(e) => store.change({ main: e.target.value })}>
          {Object.keys(p.files)
            .filter((n) => /\.tex$/i.test(n) && typeof p.files[n] === 'string')
            .map((n) => (
              <option key={n}>{n}</option>
            ))}
        </select>
      </label>
      <CheckRow value={p.auto} onChange={(auto) => store.change({ auto })}>
        自动编译
      </CheckRow>
    </>
  )
}
export function Settings({ d }) {
  const { p, store, agent, font, setFont, wrap, setWrap, close, root } = d
  return (
    <Dialog title="工作台设置" close={close}>
      <div className="settings">
        <h4>外观主题</h4>
        <Gallery />
        <h4>当前项目</h4>
        <BuildSettings p={p} store={store} />
        <h4>编辑器</h4>
        <label>
          代码字号
          <select value={font} onChange={(e) => setFont(+e.target.value)}>
            {[12, 13, 14, 15, 16, 17, 18, 20, 22, 24].map((s) => (
              <option value={s} key={s}>
                {s} px
              </option>
            ))}
          </select>
        </label>
        <CheckRow value={wrap} onChange={setWrap}>
          自动换行
        </CheckRow>
        <h4>快捷键</h4>
        <div className="shortcuts">
          {[
            ['编译项目', 'Ctrl Enter'],
            ['定位到 PDF', 'Ctrl Shift Enter'],
            ['定位到源码', '双击 PDF'],
            ['向 AI 提问', 'Ctrl K'],
            ['搜索与替换', 'Ctrl F'],
            ['切换注释', 'Ctrl /'],
          ].map(([name, k]) => (
            <div key={k}>
              {name}
              <kbd>{k}</kbd>
            </div>
          ))}
        </div>
        <h4>AI 助手</h4>
        <p>
          {agent?.label} · {agent?.detail || '正在检查登录状态…'}
          。提问会将项目相关源码、选区、近期对话、编译日志末尾和附加图片发送给所选服务。
        </p>
        <button className="secondary" onClick={() => d.setDialog('models')}>
          模型设置
        </button>
        {root && (
          <>
            <h4>本地数据目录</h4>
            <p className="path">{root}</p>
          </>
        )}
      </div>
    </Dialog>
  )
}
export function NewProject({ d, importing }) {
  const { close, switchTo, store } = d
  const [name, setName] = useState(''),
    [files, setFiles] = useState(),
    [main, setMain] = useState(),
    [kind, choose] = useState('zh'),
    [engine, setEngine] = useState('xelatex')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const zip = useRef(),
    folder = useRef()
  async function load(list) {
    if (!list.length) return
    setBusy(true)
    setError('')
    try {
      const data = await readFiles(list, true),
        root = inferMain(data)
      if (!root) throw Error('未找到 UTF-8 编码的 .tex 文件。请选择单个完整论文项目。')
      setFiles(data)
      setMain(root)
      setName(
        (list[0].webkitRelativePath?.split('/')[0] || list[0].name.replace(/\.(zip|tex)$/i, '')).slice(
          0,
          160,
        ),
      )
      if (/!\s*TeX program\s*=\s*pdflatex/i.test(data[root])) setEngine('pdflatex')
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  async function submit(e) {
    e.preventDefault()
    if (busy || (importing && !files)) return
    setBusy(true)
    setError('')
    try {
      await store.flush()
      let project
      if (importing) project = await api('create', { name: name.trim(), main, engine, files, auto: false })
      else if (kind === 'sample') project = await api('sample')
      else
        project = await api('create', {
          name: name.trim(),
          main: 'main.tex',
          engine: 'xelatex',
          auto: true,
          files: { 'main.tex': latexTemplate(name, kind === 'zh') },
        })
      await switchTo(project.id)
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }
  return (
    <Dialog title={importing ? '导入项目' : '新建项目'} close={close}>
      <form onSubmit={submit}>
        {importing ? (
          <>
            <div className="choices">
              <button type="button" onClick={() => zip.current.click()} disabled={busy}>
                <FileArchive />
                选择 ZIP 或 .tex
              </button>
              <button type="button" onClick={() => folder.current.click()} disabled={busy}>
                <FolderOpen />
                选择文件夹
              </button>
            </div>
            <input
              type="file"
              hidden
              ref={zip}
              accept=".zip,.tex"
              onChange={(e) => load(Array.from(e.target.files))}
            />
            <input
              type="file"
              hidden
              ref={folder}
              webkitdirectory=""
              multiple
              onChange={(e) => load(Array.from(e.target.files))}
            />
            <p>
              可导入单个 LaTeX 项目。{personal ? '导入会创建本地副本。' : '项目将上传至本站，最多 40 MB。'}
              请保留原始备份，只编译可信项目。
            </p>
          </>
        ) : (
          <div className="choices">
            {[
              ['zh', '中文论文'],
              ['en', '英文论文'],
              ['sample', '示例论文'],
            ].map(([k, label]) => (
              <button className={k === kind ? 'picked' : ''} key={k} type="button" onClick={() => choose(k)}>
                <FileText />
                {label}
              </button>
            ))}
          </div>
        )}
        {(files || (!importing && kind !== 'sample')) && (
          <label>
            项目名称
            <input
              autoFocus
              value={name}
              placeholder="输入论文或项目名称"
              required
              maxLength={160}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        {files && (
          <>
            <label>
              主文件 · 共 {Object.keys(files).length} 个文件
              <select value={main} onChange={(e) => setMain(e.target.value)}>
                {Object.keys(files)
                  .filter((n) => /\.tex$/i.test(n) && typeof files[n] === 'string')
                  .map((n) => (
                    <option key={n}>{n}</option>
                  ))}
              </select>
            </label>
            <label>
              编译引擎
              <select value={engine} onChange={(e) => setEngine(e.target.value)}>
                {Object.keys(engineLabels)
                  .filter((n) => personal || n !== 'lualatex')
                  .map((n) => (
                    <option value={n} key={n}>
                      {engineLabels[n]}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
        {error && <p className="red">{error}</p>}
        <footer>
          <button type="button" onClick={close}>
            取消
          </button>
          <button className="primary" disabled={busy || (importing && !files)}>
            {busy ? <LoaderCircle className="spin" /> : importing ? '导入' : '创建'}
          </button>
        </footer>
      </form>
    </Dialog>
  )
}
export function Versions({ d }) {
  const { p, store, close, prompt, run, snapshot, jump, notify } = d
  const [rows, setRows] = useState(),
    [title, setTitle] = useState('')
  const reload = () =>
    run(async () => {
      await store.flush()
      setRows(await api('history', { id: p.id }))
    })
  useEffect(() => {
    reload()
  }, [])
  function restore(row) {
    prompt({
      title: '恢复到这个版本？',
      details: row.title + ' · ' + date(row.time) + '。当前文件将先保存为新版本。对话记录保持不变。',
      action: '恢复',
      onSubmit: async () => {
        await snapshot('恢复前备份')
        const { files, main, engine, comments } = await api('version', { id: p.id, time: row.time })
        store.change({ files, main, engine, comments })
        jump(main, 1)
        notify('已恢复文稿和批注')
      },
    })
  }
  return (
    <Dialog title="版本历史" close={close}>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          run(async () => {
            await snapshot(title.trim() || '手动保存')
            setTitle('')
            reload()
          })
        }}
      >
        <input placeholder="为当前版本命名" value={title} onChange={(e) => setTitle(e.target.value)} />
        <button className="secondary">
          <Plus />
          保存版本
        </button>
      </form>
      <p>编辑期间约每 15 分钟保存一次历史版本，最多保留 40 个自动版本。采纳 AI 修改前另行保存。</p>
      {!rows ? (
        <LoaderCircle className="spin" />
      ) : !rows.length ? (
        <p>还没有保存的版本。</p>
      ) : (
        rows.map((row) => (
          <div className="version row" key={row.time}>
            <div>
              <strong>{row.title}</strong>
              <small>{date(row.time)}</small>
            </div>
            <Icon
              title="下载此版本"
              onClick={() => run(async () => exportZip(await api('version', { id: p.id, time: row.time })))}
            >
              <Download />
            </Icon>
            <button onClick={() => restore(row)}>
              <RotateCcw />
              恢复
            </button>
          </div>
        ))
      )}
    </Dialog>
  )
}
