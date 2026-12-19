import test from 'node:test'
import assert from 'node:assert/strict'
import { gather, collect, topic, hold, take, finish, workflowRequest } from '../server/workflows.mjs'
import { context } from '../server/agent.mjs'

const scope = { uid: 'alice', id: 'manuscript', revision: 17, provider: 'custom', model: 'm' }
const files = { 'main.tex': 'CLASSIFIED \\cite{key}' }
const source = {
  kind: 'web',
  title: 'Reference',
  summary: 'Example',
  url: 'https://example.org/research',
  provider: 'Example',
}

test('workflows have a closed list of modes and single-line search topics', () => {
  for (const mode of ['toString', '__proto__', null, ['web'], 'unknown'])
    assert.throws(() => topic(mode, 'query'))
  for (const q of ['', 1, '  ', 'x'.repeat(201), 'a\nb']) assert.throws(() => topic('web', q))
  assert.equal(topic('audit', 'private'), '')
  assert.equal(topic('research', '  optics  '), 'optics')
})

test('research runs separate tools with a minimal query, discards invalid and duplicate URLs and tolerates one failure', async () => {
  const signal = new AbortController().signal
  const seen = []
  const result = await gather(
    { mode: 'research', query: 'optics', signal, files, live: true },
    {
      literature: async (input) => {
        seen.push(input)
        throw Error('PRIVATE FAILURE')
      },
      liveSearch: async (q, s) => {
        assert.equal(s, signal)
        assert.equal(q, 'optics')
        return {
          sources: [source, { ...source, url: 'https://127.0.0.1/x' }, { ...source, url: 'javascript:bad' }],
        }
      },
      websearch: async (input) => {
        seen.push(input)
        return {
          sources: [
            { ...source, url: source.url + '?utm_source=test' },
            { ...source, url: 'https://user@example.com/' },
            { ...source, url: 'https://second.example.org/' },
          ],
        }
      },
    },
  )
  assert.equal(result.sources.length, 2)
  assert.equal(result.sources[0].provider, 'Codex 实时搜索')
  assert.match(result.warnings[0], /索引/)
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE FAILURE/)
  assert.equal(seen.length, 2)
  for (const input of seen) assert.deepEqual(Object.keys(input).sort(), ['limit', 'query', 'signal'])
})

test('web-only and papers-only paths do not call other services, cancellation propagates', async () => {
  let count = 0
  const blocked = () => {
    count++
    throw Error('unexpected')
  }
  const ok = async () => ({ sources: [source] })
  await gather(
    { mode: 'web', query: 'x', live: false },
    { literature: blocked, websearch: ok, liveSearch: blocked },
  )
  await gather(
    { mode: 'literature', query: 'x', live: true },
    { literature: ok, websearch: blocked, liveSearch: blocked },
  )
  assert.equal(count, 0)
  await assert.rejects(gather({ mode: 'web', query: 'x', signal: AbortSignal.abort() }, { websearch: ok }), {
    name: 'AbortError',
  })
})

test('evidence is scoped to one account, project, revision and model and consumed once', () => {
  const token = hold(scope, { mode: 'web' })
  for (const field of Object.keys(scope)) assert.throws(() => take({ ...scope, [field]: 'wrong' }, token))
  assert.throws(() => take(scope, 'forged'))
  assert.equal(take(scope, token).mode, 'web')
  assert.throws(() => take(scope, token))
})

test('full-size source lists keep all numbers, contain no manuscript, and cannot produce edits', () => {
  const sources = Array.from({ length: 12 }, () => ({
    ...source,
    title: 'a'.repeat(400),
    summary: '"'.repeat(1500),
    authors: Array(4).fill('b'.repeat(180)),
  }))
  const report = { mode: 'research', query: 'optics', sources }
  const request = workflowRequest(report, files, 'main.tex')
  const input = context(request).input
  assert.doesNotMatch(input, /CLASSIFIED/)
  const data = JSON.parse(input.split('\n').at(-1))
  assert.equal(data.active, '')
  assert.deepEqual(data.sources, [])
  assert.deepEqual(data.history, [])
  assert.equal(request.materials.evidence[11].id, 12)
  const r = finish(report, { answer: '[12] [13] [0]', edits: [{}] })
  assert.equal(r.edits.length, 0)
  assert.match(r.answer, /\[12\] 〔编号无效〕 〔编号无效〕/)
  assert.match(finish(report, { answer: 'No evidence' }).answer, /请核对来源/)
})

test('audit and review reuse static checks, without a model the checks still work', async () => {
  for (const mode of ['audit', 'review']) {
    const report = await collect({ scope, files, mode, summarize: false })
    assert.match(report.answer, /缺失文献键/)
    assert.equal(report.token, undefined)
  }
  const report = await collect({ scope, files, mode: 'review', summarize: true })
  const review = take(scope, report.token)
  const request = workflowRequest(review, files, 'main.tex')
  assert.equal(request.files, files)
  assert.match(request.materials.check, /缺失文献键/)
  assert.deepEqual(finish(review, { answer: 'review', edits: [{}] }).edits, [])
})

test('repair uses the real diagnostics, redacts local paths, only asks for edits after failure', async () => {
  const compile = async () => ({
    pdf: null,
    log: 'C:\\Users\\PrivateUser\\MiKTeX\\log',
    diagnostics: [{ severity: 'error', file: 'a.tex', line: 4, message: 'bad /Users/PrivateUser/tmp' }],
  })
  const report = await collect({ scope, files, mode: 'repair', summarize: true, compile })
  const repair = take(scope, report.token)
  assert.doesNotMatch(JSON.stringify(repair), /PrivateUser/)
  assert.match(repair.answer, /a.tex 第 4 行/)
  assert.equal(finish(repair, { answer: 'suggestion', edits: [{}] }).edits.length, 1)
  const ok = await collect({
    scope,
    mode: 'repair',
    summarize: true,
    compile: async () => ({
      pdf: 'pdf',
      log: '',
      diagnostics: [{ severity: 'warning', file: 'a', line: 1, message: 'warn' }],
    }),
  })
  assert.equal(ok.token, undefined)
  assert.match(ok.answer, /已生成 PDF，仍有/)
})
