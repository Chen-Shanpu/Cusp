import React, { useEffect, useState, useRef, useLayoutEffect } from 'react'
import {
  Plus,
  Minus,
  Download,
  ChevronUp,
  ChevronDown,
  LoaderCircle,
  FileText,
  Maximize,
  Minimize,
  Scan,
  AlertTriangle,
  Play,
  MoveHorizontal,
  FileX2,
} from 'lucide-react'
import { Icon } from './ui'
import { download } from './project'
let lib
function Page({ doc, num, base, scale, jump, highlight }) {
  const ref = useRef(),
    [view, set] = useState(null),
    [active, setActive] = useState(num === 1)
  useEffect(() => {
    const obs = new IntersectionObserver((entries) => setActive(entries[0].isIntersecting), {
      rootMargin: '680px',
    })
    obs.observe(ref.current)
    return () => obs.disconnect()
  }, [])
  useEffect(() => {
    if (!active) return
    let run = true,
      task,
      layer
    const node = ref.current.querySelector('.surface')
    doc
      .getPage(num)
      .then(async (page) => {
        if (!run) return
        const v = page.getViewport({ scale })
        set(v)
        const canvas = document.createElement('canvas'),
          ratio = Math.min(2.5, Math.max(1.6, devicePixelRatio), 4800 / Math.max(v.width, v.height))
        canvas.width = Math.ceil(v.width * ratio)
        canvas.height = Math.ceil(v.height * ratio)
        task = page.render({
          canvasContext: canvas.getContext('2d'),
          viewport: v,
          transform: [ratio, 0, 0, ratio, 0, 0],
        })
        await task.promise
        if (!run) return
        const text = document.createElement('div')
        text.className = 'textLayer'
        node.replaceChildren(canvas, text)
        layer = new lib.TextLayer({
          textContentSource: page.streamTextContent(),
          container: text,
          viewport: v,
        })
        await layer.render()
      })
      .catch((err) => {
        if (run) console.warn(err.message)
      })
    return () => {
      run = false
      task?.cancel()
      layer?.cancel()
      if (!active) node.replaceChildren()
    }
  }, [active, doc, scale, num])
  useEffect(() => {
    if (!active) ref.current.querySelector('.surface').replaceChildren()
  }, [active])
  return (
    <div
      ref={ref}
      className="pdfPage"
      data-page={num}
      style={{
        width: view?.width || base.width * scale,
        height: view?.height || base.height * scale,
        '--total-scale-factor': scale,
      }}
      onDoubleClick={(e) => {
        const box = e.currentTarget.getBoundingClientRect()
        jump(num, (e.clientX - box.left) / scale, (e.clientY - box.top) / scale)
      }}
    >
      <div className="surface" />
      {highlight?.page === num && (
        <div className="hilite" key={highlight.stamp} style={{ top: highlight.y * scale - 12 }} />
      )}
    </div>
  )
}
export default function Preview({
  pdf,
  status,
  compile,
  name,
  full,
  toggleFull,
  onJump,
  focus,
  showLog,
  hasError,
}) {
  const ref = useRef(),
    [width, setWidth] = useState(0),
    [file, setFile] = useState(null),
    [zoom, setZoom] = useState(0),
    [current, setCurrent] = useState(1),
    [error, setError] = useState('')
  const count = file?.doc.numPages || 0
  const scale = zoom || Math.max(0.2, (width - 40) / (file?.base.width || 612))
  const pct = Math.round(scale * 100)
  const scroll = (n, y = 0) => {
    const page = ref.current.querySelector('[data-page="' + n + '"]')
    if (page)
      ref.current.scrollTo({
        top: page.offsetTop - 16 + Math.max(0, y * scale - ref.current.clientHeight * 0.38),
        behavior: 'instant',
      })
  }
  useLayoutEffect(() => {
    const obs = new ResizeObserver(() => {
      if (ref.current?.clientWidth) setWidth(ref.current.clientWidth)
    })
    obs.observe(ref.current)
    return () => obs.disconnect()
  }, [])
  useEffect(() => {
    if (!pdf) {
      setFile(null)
      return
    }
    let run = true,
      task
    setError('')
    ;(async () => {
      lib = await import('pdfjs-dist/build/pdf.mjs')
      if (!run) return
      lib.GlobalWorkerOptions.workerSrc = '/worker.js'
      task = lib.getDocument({
        data: pdf.slice(),
        cMapUrl: '/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: '/standard_fonts/',
        wasmUrl: '/wasm/',
        isEvalSupported: false,
      })
      const doc = await task.promise,
        first = await doc.getPage(1)
      if (run) setFile({ doc, base: first.getViewport({ scale: 1 }) })
    })().catch((e) => {
      if (run) setError(e.message)
    })
    return () => {
      run = false
      task?.destroy().catch(() => {})
    }
  }, [pdf])
  useEffect(() => {
    if (focus) scroll(focus.page, focus.y)
  }, [focus])
  function update() {
    const node = ref.current
    const page = Array.from(node.children).find(
      (c) => c.offsetTop + c.offsetHeight > node.scrollTop + node.clientHeight * 0.34,
    )
    if (page?.dataset.page) setCurrent(+page.dataset.page)
  }
  function resize(val) {
    const top = ref.current.scrollTop,
      old = scale
    setZoom(val)
    requestAnimationFrame(() => {
      ref.current.scrollTop = top * ((val || (width - 40) / file.base.width) / old)
    })
  }
  return (
    <>
      <div className="bar pdfbar">
        <button className="pdfname" title="编译日志" onClick={showLog}>
          {status === 'busy' ? (
            <LoaderCircle className="spin" />
          ) : hasError ? (
            <AlertTriangle className="warn" />
          ) : (
            <FileText />
          )}
          <span>PDF</span>
        </button>
        <div className="row pdfnav">
          <Icon title="上一页" disabled={current <= 1} onClick={() => scroll(current - 1)}>
            <ChevronUp />
          </Icon>
          <input
            aria-label="页码"
            key={current}
            defaultValue={current}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.target.blur()
            }}
            onBlur={(e) => {
              scroll(Math.max(1, Math.min(count, Number(e.target.value) || 1)))
              e.target.value = current
            }}
          />
          <span>/</span>
          <span>{count || '–'}</span>
          <Icon title="下一页" disabled={current >= count} onClick={() => scroll(current + 1)}>
            <ChevronDown />
          </Icon>
          <i />
          <Icon
            title="缩小"
            disabled={!file || pct <= 25}
            onClick={() => resize(Math.max(0.25, (pct - 10) / 100))}
          >
            <Minus />
          </Icon>
          <button className="zoom" title="实际大小" disabled={!file} onClick={() => resize(1)}>
            {file ? pct + '%' : '–'}
          </button>
          <Icon
            title="放大"
            disabled={!file || pct >= 300}
            onClick={() => resize(Math.min(3, (pct + 10) / 100))}
          >
            <Plus />
          </Icon>
          <Icon title="适应宽度" disabled={!file} onClick={() => resize(0)}>
            <MoveHorizontal />
          </Icon>
        </div>
        <div className="row">
          <Icon
            title="下载 PDF"
            disabled={!pdf}
            onClick={() => download(new Blob([pdf], { type: 'application/pdf' }), name + '.pdf')}
          >
            <Download />
          </Icon>
          <Icon title={full ? '显示源码' : '展开 PDF'} onClick={toggleFull}>
            {full ? <Minimize /> : <Maximize />}
          </Icon>
        </div>
      </div>
      <div className="pages" ref={ref} onScroll={update}>
        {error ? (
          <div className="empty">{error}</div>
        ) : file ? (
          Array.from({ length: count }, (_, i) => (
            <Page
              key={i}
              doc={file.doc}
              num={i + 1}
              base={file.base}
              scale={scale}
              jump={onJump}
              highlight={focus}
            />
          ))
        ) : (
          <div className="empty">
            {hasError ? (
              <>
                <FileX2 />
                未能生成 PDF<button onClick={showLog}>检查编译日志</button>
              </>
            ) : status === 'busy' || pdf ? (
              <>
                <LoaderCircle className="spin" />
                {pdf ? '正在加载 PDF' : '正在排版文稿…'}
              </>
            ) : (
              <>
                <FileText />
                此项目还没有预览
                <button onClick={compile} className="primary">
                  <Play />
                  编译 PDF
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </>
  )
}
