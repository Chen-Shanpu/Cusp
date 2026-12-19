import { randomUUID } from 'node:crypto'
import { fail } from './store.mjs'
import { liveSearch } from './agent.mjs'
import { literature } from './literature.mjs'
import { websearch, citation as link } from './websearch.mjs'
import { auditCitations } from './citeaudit.mjs'

const online = new Set(['research', 'web', 'literature'])
const prompts = {
  research:
    '围绕检索主题写一份中文调研简报。先给出简短结论，再综合论文与网页，分点说明依据、不同来源的分歧、证据缺口和下一步可验证的问题。',
  web: '用中文直接回答检索问题。优先原始资料，标明时效、适用范围和仍需核对之处。百科线索不能代替论文或官方文件。',
  literature:
    '用中文写出连贯的文献综述草稿，按研究路线或方法比较，不要逐篇罗列。标出结论的局限和未解决的问题。只有题录时改列阅读顺序及理由，不要猜测论文内容。',
  review:
    '作为严谨的匿名审稿人审阅本稿。结合静态检查报告，先概括研究问题，再按严重程度列出最值得修改的论证、方法、可复现性与证据问题。每条注明文件、原文短语或章节位置，解释影响，给出可执行的检验或修改建议。只审阅，不改稿。请用中文。',
  repair:
    '根据刚刚运行的编译诊断和日志，分析首个真正错误及连锁错误。提供最小且可直接采纳的 LaTeX 修复补丁。若问题在环境、缺少外部文件或信息不足，请勿改稿，只给出排查步骤。不要改写论文内容或编造编译成功。请用中文。',
}
export function topic(mode, query) {
  if (typeof mode !== 'string' || (mode !== 'audit' && !Object.hasOwn(prompts, mode))) fail('未知工作流。')
  if (!online.has(mode)) return ''
  if (typeof query !== 'string' || !query.trim() || query.length > 200 || /[\0-\x1f]/.test(query))
    fail('请输入 1 到 200 个字符的单行检索词。')
  return query.trim()
}

const clean = (s, n) =>
  typeof s === 'string'
    ? s
        .replace(/[\s\0-\x1f]+/g, ' ')
        .trim()
        .slice(0, n)
    : ''

// Search adapters receive only the visible topic, never a project, log, or history.
export async function gather(
  { mode, query, live, signal },
  adapters = { literature, websearch, liveSearch },
) {
  const jobs = []
  if (mode !== 'web') jobs.push(['论文索引', () => adapters.literature({ query, signal, limit: 6 })])
  if (mode !== 'literature') {
    if (live)
      jobs.push([
        'Codex 实时搜索',
        async () => {
          const result = await adapters.liveSearch(query, signal)
          return {
            sources: result.sources
              .slice(0, 4)
              .map(({ title, url, summary }) => ({
                title,
                url,
                summary,
                provider: 'Codex 实时搜索',
                kind: 'web',
              })),
          }
        },
      ])
    jobs.push(['网页检索', () => adapters.websearch({ query, signal, limit: live ? 3 : 6 })])
  }
  const groups = await Promise.allSettled(jobs.map(async ([, call]) => call()))
  signal?.throwIfAborted()
  const sources = [],
    warnings = [],
    links = new Set()
  for (const [i, result] of groups.entries()) {
    const name = jobs[i][0]
    if (result.status === 'rejected') {
      warnings.push(name + '暂时不可用。')
      continue
    }
    const group = result.value
    warnings.push(...(group.warnings || []))
    let accepted = 0
    for (const it of group.sources) {
      const url = link(it.url),
        title = clean(it.title, 400)
      if (!url || !title || links.has(url)) continue
      links.add(url)
      sources.push({ ...it, title, url, summary: clean(it.summary, 1500) })
      accepted++
    }
    if (!accepted && !group.warnings?.length) warnings.push(name + '没有返回新的可用来源。')
  }
  return { sources: sources.slice(0, 12), warnings: [...new Set(warnings)].slice(0, 8) }
}

// The client can request synthesis of its own recent result, never supply
// arbitrary search evidence or reuse a result with a different account or draft.
const pending = new Map()
export function hold(scope, result) {
  const token = randomUUID()
  while (pending.size >= 60) pending.delete(pending.keys().next().value)
  pending.set(token, { ...scope, result, until: Date.now() + 5 * 60_000 })
  setTimeout(() => pending.delete(token), 5 * 60_000).unref()
  return token
}
export function take({ uid, id, revision, provider, model }, token) {
  const row = pending.get(token)
  if (
    !row ||
    row.until <= Date.now() ||
    row.uid !== uid ||
    row.id !== id ||
    row.revision !== revision ||
    row.provider !== provider ||
    row.model !== model
  )
    fail('工作流已失效，请重新运行。', 409)
  pending.delete(token)
  return row.result
}

const redact = (text) =>
  text
    .replace(/(?:[a-z]:[\\/](?:Users|Documents and Settings)|\/(?:home|Users))[\\/][^\\/\r\n]+/gi, '~')
    .replace(/(?:~[\\/]AppData[\\/]Local[\\/]Temp|\/(?:var\/)?tmp)[\\/][^\\/\s]+/gi, '<temp>')

export async function collect({ scope, mode, query, files, compile, live, signal, summarize }) {
  query = topic(mode, query)
  let sources = [],
    warnings = [],
    answer = '',
    log = '',
    needsModel = mode !== 'audit'
  if (online.has(mode)) {
    ;({ sources, warnings } = await gather({ mode, query, live, signal }))
    needsModel = !!sources.length
    answer = sources.length
      ? '检索到 ' + sources.length + ' 条来源。可在下方展开摘要，打开原文核对。'
      : '没有找到可用来源。请缩短检索词，尝试英文关键词或 DOI。'
  } else if (mode === 'repair') {
    const r = await compile()
    needsModel = !r.pdf || r.diagnostics.some((x) => x.severity === 'error')
    log = redact(r.log).slice(-8000)
    const lines = r.diagnostics
      .slice(0, 12)
      .map((d) => '• ' + d.file + ' 第 ' + d.line + ' 行 · ' + redact(d.message).slice(0, 400))
    answer =
      (needsModel
        ? '编译未通过。'
        : r.diagnostics.length
          ? '已生成 PDF，仍有 ' + r.diagnostics.length + ' 条诊断，请核对。'
          : '编译通过，无需修复。') + (lines.length ? '\n\n' + lines.join('\n\n') : '')
  } else {
    answer = auditCitations(files).answer
  }
  signal?.throwIfAborted()
  const report = { mode, query, sources, warnings, answer }
  if (needsModel && summarize) report.token = hold(scope, { ...report, log })
  else if (needsModel) warnings.push('当前没有可用模型，已保留工具结果。可在模型设置中连接服务后重试。')
  return report
}

export function workflowRequest(report, files, active, signal) {
  const { mode, query, sources, answer, log } = report
  const net = online.has(mode)
  const evidence = sources.map(({ title, provider, kind, summary, authors, year, journal }, i) => ({
    id: i + 1,
    title: clean(title, 300),
    provider,
    kind,
    summary: clean(summary, 1200),
    authors: authors?.slice(0, 3).map((a) => clean(a, 70)),
    year,
    journal: clean(journal, 120),
  }))
  const materials = net ? { topic: query, evidence } : { check: answer.slice(0, 8500) }
  const question =
    prompts[mode] +
    '\n' +
    (net
      ? '围绕 materials.topic 作答，仅依据 materials.evidence，摘要和题录并非全文。每个有依据的论点后附独立的数字编号，如 [1] [2]。不得虚构文献、网址或编号。资料无关或缺乏证据就直说。不要提供链接、参考文献列表或补丁。'
      : '检查结果见 materials.check。')
  return { files: net ? {} : files, active: net ? '' : active, question, materials, log, signal }
}
export function finish(report, result) {
  if (report.mode === 'repair') return result
  let answer = result.answer
  if (online.has(report.mode)) {
    let invalid = false,
      used = false
    answer = answer.replace(/\[([0-9]+)\]/g, (all, n) => {
      if (+n > 0 && +n <= report.sources.length) {
        used = true
        return '[' + Number(n) + ']'
      }
      invalid = true
      return '〔编号无效〕'
    })
    if (invalid || !used) answer += '\n\n**请核对来源**　部分结论缺少有效的来源编号。'
  }
  return { answer, edits: [] }
}
