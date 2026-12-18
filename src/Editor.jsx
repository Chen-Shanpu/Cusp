import React, { useLayoutEffect, useRef } from 'react'
import {
  EditorView,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  hoverTooltip,
  drawSelection,
} from '@codemirror/view'
import { EditorState, Compartment } from '@codemirror/state'
import {
  indentWithTab,
  defaultKeymap,
  history,
  historyKeymap,
  undo,
  redo,
  toggleLineComment,
} from '@codemirror/commands'
import { searchKeymap, openSearchPanel, highlightSelectionMatches } from '@codemirror/search'
import {
  autocompletion,
  completionKeymap,
  closeBrackets,
  closeBracketsKeymap,
} from '@codemirror/autocomplete'
import { bracketMatching, StreamLanguage, syntaxHighlighting, HighlightStyle } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { setDiagnostics } from '@codemirror/lint'
import { references } from './project'
import katex from 'katex'
import 'katex/dist/katex.min.css'

const mode = StreamLanguage.define({
  startState: () => ({ math: false, arg: false, brace: 0 }),
  token(s, st) {
    if (s.eatSpace()) return null
    if (s.match(/^%.*/)) return 'comment'
    if (s.match(/^\\(?:begin|end)\b/)) {
      st.arg = true
      if (s.match(/^\{(?:equation|align|gather|multline|displaymath)\*?\}/, false))
        st.math = s.current() === '\\begin'
      return 'keyword'
    }
    if (
      s.match(
        /^\\(?:documentclass|usepackage|bibliography|input|include|bibliographystyle|cite\w*|label|ref|eqref|includegraphics)\b/,
      )
    ) {
      st.arg = true
      return 'tag'
    }
    if (s.match(/^\\(?:section|chapter|subsection|subsubsection|title|author|date|maketitle|caption)\*?/))
      return 'def'
    if (s.match(/^(?:\$\$?|\\[\[\]()])/)) {
      st.math = !st.math
      return 'operator'
    }
    if (s.match(/^\\(?:[A-Za-z@]+|.)/)) return st.math ? 'operator' : 'tag'
    if (s.eat('{')) {
      st.brace++
      return 'bracket'
    }
    if (s.eat('}')) {
      st.brace--
      st.arg = false
      return 'bracket'
    }
    if (s.eat(/[\[\]]/)) return 'bracket'
    if (s.match(/^@\w+/)) return 'keyword'
    if (s.match(/^\d+(?:\.\d+)?/)) return 'number'
    s.next()
    s.eatWhile(/[A-Za-z\u4e00-\u9fa5]/)
    return st.math ? 'string' : st.arg ? 'atom' : null
  },
  languageData: { commentTokens: { line: '%' } },
})
const style = HighlightStyle.define([
  { tag: tags.comment, color: 'var(--cm-c)', fontStyle: 'italic' },
  { tag: tags.tagName, color: 'var(--cm-b)' },
  { tag: tags.keyword, color: 'var(--cm-p)' },
  { tag: tags.definition(tags.variableName), color: 'var(--cm-b)' },
  { tag: tags.operator, color: 'var(--cm-p)' },
  { tag: [tags.number, tags.atom], color: 'var(--cm-y)' },
  { tag: tags.bracket, color: 'var(--cm-a)' },
  { tag: tags.string, color: 'var(--cm-g)' },
])
const commands =
  'documentclass usepackage title author date maketitle begin end section subsection subsubsection chapter textbf textit emph frac sqrt sum lim alpha beta gamma delta theta lambda pi mathbf mathrm mathcal text left right cdot times infty integral int underline includegraphics input include caption label ref eqref cite citep citet bibliography bibliographystyle footnote href url noindent newpage item centering hline vspace'.split(
    ' ',
  )
function complete(c, files) {
  const m = c.matchBefore(/\\(cite\w*|eqref|ref|begin|end|input|include)\{[^}]*$/)
  if (m) {
    const cmd = m.text.split('{')[0].slice(1)
    const list = cmd.startsWith('cite')
      ? references(files).map((r) => r.key)
      : cmd.endsWith('ref')
        ? Object.values(files).flatMap((v) =>
            typeof v === 'string' ? [...v.matchAll(/\\label\{([^}]+)\}/g)].map((m) => m[1]) : [],
          )
        : ['begin', 'end'].includes(cmd)
          ? 'document abstract figure table equation equation* align align* tabular itemize enumerate proof theorem center matrix pmatrix'.split(
              ' ',
            )
          : Object.keys(files).filter((f) => /\.tex$/i.test(f))
    return { from: m.from + cmd.length + 2, options: list.map((label) => ({ label, type: 'constant' })) }
  }
  const prefix = c.matchBefore(/\\\w*/)
  if (!prefix || (!c.explicit && prefix.text.length < 2)) return null
  return {
    from: prefix.from + 1,
    options: commands.map((label) => ({ label, type: 'function' })),
    validFor: /^\w*$/,
  }
}
const mathHover = hoverTooltip((view, pos) => {
  const l = view.state.doc.lineAt(pos)
  for (const m of l.text.matchAll(/\$([^$\n]+)\$|\\\((.+?)\\\)/g)) {
    const start = l.from + m.index
    if (start <= pos && pos <= start + m[0].length)
      return {
        pos: start,
        end: start + m[0].length,
        above: true,
        create() {
          const dom = document.createElement('div')
          dom.className = 'eqpop'
          katex.render(m[1] || m[2], dom, { throwOnError: false, trust: false, maxSize: 20 })
          return { dom }
        },
      }
  }
})
export default function Editor({ active, store, editor, onCursor, errors, wrap, font, ask, onSync }) {
  const el = useRef(),
    states = useRef(new Map()),
    wr = useRef(new Compartment()),
    callbacks = useRef()
  callbacks.current = { ask, onSync, onCursor }
  const text = store.get().files[active]
  useLayoutEffect(() => {
    const cursor = (v) => {
      const r = v.state.selection.main,
        l = v.state.doc.lineAt(r.head)
      callbacks.current.onCursor({
        line: l.number,
        col: r.head - l.from + 1,
        selection: v.state.sliceDoc(r.from, r.to),
        file: active,
      })
    }
    const fmt = (v, start, end) => {
      const { from, to } = v.state.selection.main,
        s = v.state.sliceDoc(from, to)
      v.dispatch({
        changes: { from, to, insert: start + s + end },
        selection: { anchor: from + start.length, head: to + start.length },
        scrollIntoView: true,
      })
      v.focus()
      return true
    }
    const saved = states.current.get(active)
    const state =
      saved?.state.doc.toString() === text
        ? saved.state
        : EditorState.create({
            doc: text,
            extensions: [
              lineNumbers(),
              highlightSpecialChars(),
              history(),
              drawSelection(),
              highlightActiveLine(),
              highlightActiveLineGutter(),
              highlightSelectionMatches(),
              mode,
              syntaxHighlighting(style),
              bracketMatching(),
              closeBrackets(),
              mathHover,
              autocompletion({ override: [(c) => complete(c, store.get().files)] }),
              wr.current.of([]),
              EditorState.tabSize.of(2),
              EditorView.contentAttributes.of({ 'aria-label': 'LaTeX 源码', spellcheck: 'false' }),
              keymap.of([
                { key: 'Mod-b', run: (v) => fmt(v, '\\textbf{', '}') },
                { key: 'Mod-i', run: (v) => fmt(v, '\\textit{', '}') },
                { key: 'Mod-/', run: toggleLineComment },
                {
                  key: 'Mod-k',
                  run: () => {
                    callbacks.current.ask()
                    return true
                  },
                },
                {
                  key: 'Mod-Shift-Enter',
                  run: () => {
                    callbacks.current.onSync()
                    return true
                  },
                },
                ...closeBracketsKeymap,
                ...completionKeymap,
                ...defaultKeymap,
                ...historyKeymap,
                ...searchKeymap,
                indentWithTab,
              ]),
              EditorView.updateListener.of((update) => {
                if (update.docChanged) {
                  store.change({ files: { ...store.get().files, [active]: update.state.doc.toString() } })
                }
                if (update.selectionSet || update.docChanged) cursor(update.view)
              }),
            ],
          })
    const view = new EditorView({ parent: el.current, state })
    editor.current = {
      view,
      active,
      insert: (a, b = '') => fmt(view, a, b),
      undo: () => undo(view),
      redo: () => redo(view),
      find: () => openSearchPanel(view),
      go(line) {
        const at = view.state.doc.line(Math.min(view.state.doc.lines, Math.max(1, +line || 1)))
        view.dispatch({
          selection: { anchor: at.from },
          effects: EditorView.scrollIntoView(at.from, { y: 'center' }),
        })
        view.focus()
      },
    }
    let height = 0
    const observer = new ResizeObserver(() => {
      const next = view.dom.clientHeight
      if (height > next + 60 && next > 0 && view.state.selection.main.empty === false) {
        view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main, { y: 'center' }) })
      }
      height = next
    })
    observer.observe(view.dom)
    if (saved) view.scrollDOM.scrollTop = saved.top
    cursor(view)
    return () => {
      states.current.set(active, { state: view.state, top: view.scrollDOM.scrollTop })
      observer.disconnect()
      editor.current = null
      view.destroy()
    }
  }, [active])
  useLayoutEffect(() => {
    const v = editor.current.view,
      old = v.state.doc.toString()
    if (old !== text) {
      let start = 0,
        end = 0
      while (start < Math.min(text.length, old.length) && text[start] === old[start]) start++
      while (end < Math.min(text.length, old.length) - start && text.at(-1 - end) === old.at(-1 - end)) end++
      v.dispatch({
        changes: { from: start, to: old.length - end, insert: text.slice(start, text.length - end) },
        selection: { anchor: start, head: text.length - end },
        scrollIntoView: true,
      })
    }
  }, [text, active])
  useLayoutEffect(() => {
    editor.current.view.dispatch({ effects: wr.current.reconfigure(wrap ? EditorView.lineWrapping : []) })
  }, [active, wrap])
  useLayoutEffect(() => {
    const v = editor.current.view
    v.dispatch(
      setDiagnostics(
        v.state,
        errors
          .filter((e) => e.file === active && e.line > 0 && e.line <= v.state.doc.lines)
          .map((e) => {
            const { from, to } = v.state.doc.line(e.line)
            return { from, to, message: e.message, severity: e.severity }
          }),
      ),
    )
  }, [errors, active])
  return <div className="code" ref={el} style={{ '--font': font + 'px' }} />
}
