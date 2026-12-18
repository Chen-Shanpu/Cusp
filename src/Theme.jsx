import React, { useState, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { Check, ChevronDown, SwatchBook, ArrowLeft, ArrowRight, X } from 'lucide-react'

// The last choice is available before sign-in. All views in this origin share it.
const themes = [
  {
    id: 'siping',
    label: '四平路',
    caption: '同济 · 四平路',
    en: 'SIPING CAMPUS',
    number: '01',
    title: '同济大学图书馆',
    mode: 'light',
    chrome: '#f8fafd',
    swatches: ['#eef4fa', '#15508e', '#cf8790'],
  },
  {
    id: 'pine',
    label: '松间',
    caption: '松间',
    en: 'PINE & INK',
    number: '02',
    title: '山色入纸',
    mode: 'light',
    chrome: '#f8f6ed',
    swatches: ['#f4f0e4', '#326355', '#bd6143'],
  },
  {
    id: 'passage',
    label: '夜航',
    caption: '夜航',
    en: 'NIGHT PASSAGE',
    number: '03',
    title: '海岸灯塔',
    mode: 'dark',
    chrome: '#131b2b',
    swatches: ['#172137', '#9fbcfa', '#f5cc8d'],
  },
  {
    id: 'clay',
    label: '赤陶',
    caption: '赤陶',
    en: 'TERRA ROSSA',
    number: '04',
    title: '红岩落日',
    mode: 'dark',
    chrome: '#231f1f',
    swatches: ['#292323', '#f3a584', '#d0b087'],
  },
]
const key = 'cusp.theme'
const find = (id) => themes.find((t) => t.id === id)
function read() {
  try {
    const selected = find(localStorage.getItem(key))
    if (selected) return selected
    return localStorage.getItem('prism.theme') === '"dark"' ? themes[2] : themes[0]
  } catch {
    return themes[0]
  }
}
let current = read()
const subscribers = new Set()
const subscribe = (f) => {
  subscribers.add(f)
  return () => subscribers.delete(f)
}
const snapshot = () => current
export const useTheme = () => useSyncExternalStore(subscribe, snapshot)
function apply(t) {
  current = t
  const r = document.documentElement
  r.dataset.theme = t.id
  r.dataset.mode = t.mode
  r.dataset.chrome = t.chrome
  r.style.colorScheme = t.mode
  r.style.backgroundColor = t.chrome
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.chrome)
  subscribers.forEach((f) => f())
}
apply(current)
function choose(t) {
  try {
    localStorage.setItem(key, t.id)
  } catch {}
  apply(t)
}
addEventListener('storage', (e) => {
  if (e.key === key || e.key === null) apply(read())
})
export function Mark() {
  return (
    <svg aria-hidden="true" className="cuspMark" viewBox="0 0 40 40" fill="none">
      <g stroke="currentColor" strokeWidth="3.5" transform="rotate(-24 20 20)">
        <path d="M34 4H19a16 16 0 0 0 0 32h15" />
        <path d="M34 10.5H19a9.5 9.5 0 0 0 0 19h15" />
        <path d="M34 17H19a3 3 0 0 0 0 6h15" />
      </g>
    </svg>
  )
}
export function Wordmark() {
  return (
    <>
      <Mark />
      <span className="wordmark">Cusp</span>
    </>
  )
}
export function Gallery({ dismiss }) {
  const active = useTheme()
  return (
    <div className="editions" role="group" aria-label="主题">
      {themes.map((t) => (
        <button
          type="button"
          className="edition"
          key={t.id}
          aria-label={t.caption}
          aria-pressed={t === active}
          data-name={t.id}
          onClick={() => {
            choose(t)
            dismiss?.()
          }}
        >
          <span className="plate" style={{ backgroundImage: 'url(/art/' + t.id + '-small.webp)' }} />
          {t === active && (
            <span className="editionCheck">
              <Check />
            </span>
          )}
          <span className="editionMeta">
            <strong>{t.caption}</strong>
            <span className="pigment">
              {t.swatches.map((c) => (
                <i key={c} style={{ backgroundColor: c }} />
              ))}
            </span>
          </span>
        </button>
      ))}
    </div>
  )
}
export function ThemePicker({ login = false }) {
  const t = useTheme(),
    [show, set] = useState(false)
  const root = useRef(),
    trigger = useRef()
  const hide = () => {
    set(false)
    trigger.current?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (!show) return
    const inside = (e) => root.current?.contains(e.target)
    const out = (e) => {
      if (!inside(e)) set(false)
    }
    const esc = (e) => {
      if (e.key === 'Escape') {
        hide()
        e.preventDefault()
      }
      if (!inside(e) || !['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) return
      const list = [...root.current.querySelectorAll('.edition')]
      const i = list.indexOf(document.activeElement)
      const offset = { ArrowUp: -2, ArrowDown: 2, ArrowRight: 1, ArrowLeft: -1 }[e.key]
      list[(i + offset + list.length) % list.length]?.focus()
      e.preventDefault()
    }
    document.addEventListener('pointerdown', out, true)
    document.addEventListener('focusin', out, true)
    document.addEventListener('keydown', esc, true)
    root.current.querySelector('.edition[aria-pressed=true]')?.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('pointerdown', out, true)
      document.removeEventListener('focusin', out, true)
      document.removeEventListener('keydown', esc, true)
    }
  }, [show])
  return (
    <div ref={root} className={'appearance ' + (login ? 'onLogin' : 'onSide')}>
      <button
        type="button"
        title="切换主题"
        aria-label="切换主题"
        className="appearanceBtn"
        aria-haspopup="dialog"
        aria-expanded={show}
        ref={trigger}
        onClick={() => set(!show)}
      >
        <SwatchBook />
        <span>{login ? t.caption : t.label}</span>
        {login && <ChevronDown />}
      </button>
      {show && (
        <div className="appearancePopup" role="dialog" aria-label="外观主题">
          <div className="galleryTitle">
            <strong>外观主题</strong>
            <button type="button" className="icon" aria-label="关闭主题选择" onClick={hide}>
              <X />
            </button>
          </div>
          <Gallery dismiss={hide} />
        </div>
      )}
    </div>
  )
}
export function Print() {
  const t = useTheme()
  const cycle = (n) => choose(themes[(themes.indexOf(t) + n + themes.length) % themes.length])
  return (
    <section className="printArt" aria-label={t.title}>
      <img className="printFrame" alt={t.title} src={'/art/' + t.id + '.webp'} />
      <div className="printHead">
        <div className="lockup">
          <Wordmark />
        </div>
        <em>by cspuuu</em>
      </div>
      <div className="colophon">
        <div>
          <b>{t.caption}</b>
          <small>{t.en}</small>
        </div>
        <div className="turnPrint">
          <button type="button" title="上一主题" aria-label="上一主题" onClick={() => cycle(-1)}>
            <ArrowLeft />
          </button>
          <span>{t.number} / 04</span>
          <button type="button" title="下一主题" aria-label="下一主题" onClick={() => cycle(1)}>
            <ArrowRight />
          </button>
        </div>
      </div>
    </section>
  )
}
export function MarginArt() {
  const t = useTheme()
  return (
    <div
      className="marginArt"
      aria-hidden="true"
      style={{ backgroundImage: 'url(/art/' + t.id + '-small.webp)' }}
    />
  )
}
