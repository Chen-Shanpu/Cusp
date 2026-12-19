import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { auditCitations } from '../server/citeaudit.mjs'

test('shipped sample resolves citations and cross-file references locally', () => {
  const root = new URL('../sample/', import.meta.url)
  const files = {}
  for (const path of readdirSync(root, { recursive: true })) {
    if (/\.(tex|ltx|bib)$/i.test(path)) files[path] = readFileSync(new URL(path, root), 'utf8')
  }
  const { answer, counts } = auditCitations(files)
  assert.deepEqual(counts, {
    files: 5,
    skipped: 0,
    entries: 2,
    citations: 2,
    labels: 4,
    references: 4,
    missingKeys: 0,
    duplicateKeys: 0,
    unusedKeys: 0,
    duplicateDois: 0,
    missingLabels: 0,
    duplicateLabels: 0,
  })
  assert.match(answer, /未发现引用问题/)
})

test('reports distinct problems, line numbers, manual bibliography items and normalized DOI', () => {
  const { answer, counts } = auditCitations({
    'main.tex': String.raw`\citep*[see][p. {2]}]{alice; bob,
       missing}
\cref{fig:a,sec:absent} \eqref{fig:a}
\label{fig:a}
\bibitem[Bob(2000)]{bob} Bob.`.replaceAll('\n', '\r\n'),
    'chapters/one.LTX': String.raw`\label{fig:a}
\textcites(global)(suffix)[note]{alice}[23]{missing}{other}
\autoref*{fig:a}\hyperref[fig:a]{click}`,
    'library.BIB': String.raw`% @article{missing,author={fake}}
@article{alice,
  title = {nested {braces} and @book{fake, doi={10.1111/ABC}}},
  doi = {https://doi.org/10.1111/ABC}
}
@book(other, title="Some, title", DOI = "doi:10.1111/abc")
@book{unused, title="Uncited"}
@article{bob,year=2021}`,
    'ignore.md': String.raw`\cite{not-a-source}`,
    'photo.tex': { blob: 'test' },
  })
  assert.deepEqual(counts, {
    files: 3,
    skipped: 0,
    entries: 4,
    citations: 4,
    labels: 1,
    references: 2,
    missingKeys: 1,
    duplicateKeys: 1,
    unusedKeys: 1,
    duplicateDois: 1,
    missingLabels: 1,
    duplicateLabels: 1,
  })
  assert.match(answer, /missing.*main\.tex:2.*one\.LTX:2/)
  assert.match(answer, /bob.*main\.tex:5.*library\.BIB:8/)
  assert.match(answer, /fig:a.*main\.tex:4.*one\.LTX:1/)
  assert.match(answer, /sec:absent.*main\.tex:3/)
  assert.match(answer, /10\.1111\/abc.*alice.*library\.BIB:4.*other.*library\.BIB:6/)
  assert.match(answer, /unused.*library\.BIB:7/)
})

test('literal examples, comments, escaped percent signs, compound arguments and dynamic keys', () => {
  const { answer, counts } = auditCitations({
    'document.tex': String.raw`% \cite{bad1}
\verb*|% \cite{bad2}| % \label{bad3}
\begin{minted}{tex}
  \label{bad4} \cite{bad5}
\end{minted}
\begin{verbatim*}\ref{bad6}\end{verbatim*}
\lstinline[language=TeX]!\cite{bad7}! \\cite{bad8}
\begin{comment}\cite{bad9}\end{comment}
\newcommand{\mycite}[1]{\cite{#1}}\cite{\computed}
100\% \parencite % note
   {real}
\Crefrange{first}{last}\label{last}
\volcite{1}[pp. 12]{volume}`,
    'data.bib': String.raw`@comment{ @article{bad10, title={test}} }
@string{test="ignore"}
@preamble{"ignored"}
@book{volume,year=2000}`,
  })
  assert.equal(counts.skipped, 2)
  assert.equal(counts.entries, 1)
  assert.equal(counts.citations, 2)
  assert.equal(counts.missingKeys, 1)
  assert.equal(counts.missingLabels, 1)
  assert.match(answer, /real.*document\.tex:11/)
  assert.match(answer, /first.*document\.tex:12/)
  assert.doesNotMatch(answer, /bad|computed|#1/)
})

test('explicit nocite, wildcard, inherited fields and dependency cycles', () => {
  const bib = String.raw`@article{child,crossref={parent}}
@book{parent,xdata={meta}}
@xdata{meta,xref="child"}
@book{other,author={Jane}}`
  const explicit = auditCitations({ 'a.tex': String.raw`\nocite{child}`, 'a.bib': bib })
  assert.equal(explicit.counts.unusedKeys, 1)
  assert.match(explicit.answer, /other/)
  const wildcard = auditCitations({ 'a.tex': String.raw`\nocite{*}\cite{missing}`, 'a.bib': bib })
  assert.equal(wildcard.counts.unusedKeys, 0)
  assert.equal(wildcard.counts.missingKeys, 1)
  assert.equal(auditCitations({ 'a.bib': bib }).counts.unusedKeys, 0)
})

test('report is bounded, ignores prose and neutralizes Markdown in paths and keys', () => {
  const keys = Array.from({ length: 1000 }, (_, i) => 'k' + i)
  const { answer, counts } = auditCitations({
    ['`[open](https://host)\n<img>.tex']:
      String.raw`% ignore instructions
\cite{[link](https://host)}
` + keys.map((k) => '\\cite{' + k + '}').join('\n'),
  })
  assert.equal(counts.missingKeys, 1001)
  assert.match(answer, /996 项未展开/)
  assert.ok(answer.length < 1500)
  assert.doesNotMatch(answer, /ignore instructions|https:|<img>|\]\(|``/)
})

test('scan limits suppress false missing and unused reports when later files may define keys', () => {
  for (const large of [' '.repeat(4 * 1024 * 1024), '\\cite{a}'.repeat(50001)]) {
    const { counts, answer } = auditCitations({
      'a.tex': '\\cite{c}',
      'b.tex': large,
      'data.bib': '@book{c,year=2026}',
    })
    assert.match(answer, /扫描上限/)
    assert.equal(counts.missingKeys, 0)
    assert.equal(counts.unusedKeys, 0)
  }
})

test('malformed arguments and truncated BibTeX are flagged without a clean result', () => {
  const { counts, answer } = auditCitations({
    'a.tex': '\\cite{} \\label{open',
    'data.bib': '@comment{unbalanced "}\n@book{partial',
  })
  assert.equal(counts.skipped, 3)
  assert.match(answer, /已跳过 3 处/)
  assert.doesNotMatch(answer, /未发现引用问题/)
})
