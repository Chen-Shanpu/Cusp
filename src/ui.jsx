import React, { useEffect, useRef, useState } from 'react'
import { X, BookOpen, FileText, FileCode2, Image, File, Check } from 'lucide-react'
export function Icon({ title, children, className = '', ...props }) {
  return (
    <button type="button" title={title} aria-label={title} className={'icon ' + className} {...props}>
      {children}
    </button>
  )
}
export function FileIcon({ name }) {
  return /\.bib$/i.test(name) ? (
    <BookOpen className="bib" />
  ) : /\.(png|jpg|jpeg|webp|svg|eps|gif)$/i.test(name) ? (
    <Image className="pic" />
  ) : /\.tex$/i.test(name) ? (
    <FileText className="tex" />
  ) : /\.(cls|sty|bst)$/i.test(name) ? (
    <FileCode2 />
  ) : (
    <File />
  )
}
export function Pop({ label, title, children, align = '', className = '', buttonClass = '', onOpen }) {
  const el = useRef(),
    [show, set] = useState(false)
  useEffect(() => {
    if (!show) return
    const hide = (e) => {
      if (!el.current?.contains(e.target) || e.key === 'Escape') set(false)
    }
    document.addEventListener('pointerdown', hide, true)
    document.addEventListener('keydown', hide, true)
    return () => {
      document.removeEventListener('pointerdown', hide, true)
      document.removeEventListener('keydown', hide, true)
    }
  }, [show])
  return (
    <div ref={el} className={'pop ' + className}>
      <button
        type="button"
        aria-label={title}
        aria-expanded={show}
        title={title}
        className={buttonClass}
        onClick={() => {
          if (!show) onOpen?.()
          set(!show)
        }}
      >
        {label}
      </button>
      {show && (
        <div
          className={'menu ' + align}
          onClick={(e) => {
            if (e.target.closest('button') && !e.target.closest('[data-keep]')) set(false)
          }}
        >
          {children}
        </div>
      )}
    </div>
  )
}
export function Dialog({ title, children, close, wide }) {
  const el = useRef()
  useEffect(() => {
    el.current.showModal()
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      ref={el}
      onCancel={close}
      onMouseDown={(e) => {
        if (e.target === el.current) close()
      }}
    >
      <section>
        <div className="row dialogHead">
          <h2>{title}</h2>
          <Icon title="关闭" onClick={close}>
            <X />
          </Icon>
        </div>
        {children}
      </section>
    </dialog>
  )
}
export function Prompt({ title, label, value = '', action = '确定', onSubmit, close, danger, details }) {
  const [s, set] = useState(value)
  return (
    <Dialog title={title} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (label && !s.trim()) return
          onSubmit(s.trim())
        }}
      >
        {details && <p>{details}</p>}
        {label && (
          <label>
            {label}
            <input
              ref={(e) => {
                if (e && !e.dataset.started) {
                  e.dataset.started = '1'
                  requestAnimationFrame(() => {
                    e.focus()
                    e.select()
                  })
                }
              }}
              value={s}
              required
              onChange={(e) => set(e.target.value)}
            />
          </label>
        )}
        <footer>
          <button type="button" onClick={close}>
            取消
          </button>
          <button className={danger ? 'danger' : 'primary'}>{action}</button>
        </footer>
      </form>
    </Dialog>
  )
}
export function CheckRow({ value, onChange, children }) {
  return (
    <button type="button" className="checkrow" data-keep="1" onClick={() => onChange(!value)}>
      {children}
      <span className={'switch ' + (value ? 'on' : '')} />
    </button>
  )
}
export function Copied({ text }) {
  const [ok, set] = useState(false)
  return (
    <button
      onClick={async () => {
        await navigator.clipboard.writeText(text)
        set(true)
        setTimeout(() => set(false), 1200)
      }}
    >
      {ok ? <Check /> : '复制'}
    </button>
  )
}
