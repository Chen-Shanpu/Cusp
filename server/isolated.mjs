// The web process never starts a TeX binary. The only transport is a local
// Unix socket. A project consists of a JSON file index followed by raw bytes.
import http from 'node:http'

const MiB = 1024 * 1024
export const SOCKET = '/ipc/compile.sock'
export const MAX_SOURCE = 40 * MiB
export const MAX_INPUT = MAX_SOURCE + 2 * MiB + 4
export const MAX_PDF = 32 * MiB
export const MAX_OUTPUT = MAX_PDF + 16 * MiB + 4

function check(condition, message = '编译数据格式错误。') {
  if (!condition) throw new Error(message)
}

function pack(metadata, bytes, limit) {
  const json = Buffer.from(JSON.stringify(metadata))
  check(json.length <= limit, '编译元数据过大。')
  const prefix = Buffer.alloc(4)
  prefix.writeUInt32BE(json.length)
  return Buffer.concat([prefix, json, ...bytes])
}

function unpack(frame, limit) {
  check(frame.length >= 4)
  const size = frame.readUInt32BE()
  check(size <= limit && size <= frame.length - 4)
  return [JSON.parse(frame.toString('utf8', 4, size + 4)), frame.subarray(size + 4)]
}

function validate({ engine, main, entries }) {
  check(['xelatex', 'pdflatex'].includes(engine), '在线编译仅支持 XeLaTeX 和 pdfLaTeX。')
  check(Array.isArray(entries) && entries.length && entries.length <= 3000)
  const names = new Set()
  let total = 0
  for (const [file, size] of entries) {
    check(typeof file === 'string' && file.length <= 220 && file.split('/').every(
      part => part && !/[. ]$|[\\:*?"<>|\x00-\x1f]/.test(part)
    ), '项目中存在无效路径。')
    check(!names.has(file) && Number.isSafeInteger(size) && size >= 0)
    names.add(file)
    total += size
    check(total <= MAX_SOURCE, '在线编译的源文件总大小不能超过 40 MiB。')
  }
  check(names.has(main) && /\.tex$/i.test(main), '请选择有效的 .tex 主文件。')
  return total
}

export function encodeProject({ files, main, engine = 'xelatex' }) {
  const items = Object.entries(files)
  const entries = items.map(([name, data]) => {
    check(Buffer.isBuffer(data))
    return [name, data.length]
  })
  const index = { engine, main, entries }
  validate(index)
  return pack(index, items.map(([, data]) => data), 2 * MiB)
}

export function decodeProject(frame) {
  const [index, bytes] = unpack(frame, 2 * MiB)
  check(validate(index) === bytes.length)
  const files = Object.create(null)
  let offset = 0
  for (const [name, size] of index.entries) {
    files[name] = bytes.subarray(offset, offset + size)
    offset += size
  }
  // Never pass request-controlled process options or cache keys to compile().
  return { files, main: index.main, engine: index.engine }
}

export function encodeResult({ pdf, log, diagnostics, sync = [] }) {
  check(!pdf || pdf.length <= MAX_PDF, '在线编译生成的 PDF 不能超过 32 MiB。')
  return pack({ log, diagnostics, sync }, pdf ? [pdf] : [], 16 * MiB)
}

function decodeResult(frame, files, main) {
  const [{ log, diagnostics, sync }, pdf] = unpack(frame, 16 * MiB)
  check(!pdf.length || (pdf.length <= MAX_PDF && pdf.toString('ascii', 0, 5) === '%PDF-'))
  check(typeof log === 'string' && Array.isArray(diagnostics) && Array.isArray(sync))
  const filename = name => typeof name === 'string' && Object.hasOwn(files, name)
  const positive = n => Number.isSafeInteger(n) && n > 0
  return {
    pdf: pdf.length ? pdf : null,
    log: log.slice(-400000),
    diagnostics: diagnostics.slice(0, 110).map(({ file, line, severity, message }) => ({
      file: filename(file) ? file : main, line: positive(line) ? line : 1,
      severity: severity === 'warning' ? 'warning' : 'error',
      message: typeof message === 'string' ? message.slice(0, 3000) : '编译失败。'
    })),
    sync: sync.slice(0, 40000).filter(({file, line, page, x, y}) =>
      filename(file) && positive(line) && positive(page) && positive(x) && positive(y)
    ).map(({file, line, page, x, y}) => ({file, line, page, x, y}))
  }
}

export async function collect(stream, limit) {
  let length = 0
  const chunks = []
  for await (const chunk of stream) {
    length += chunk.length
    check(length <= limit, '编译数据过大。')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, length)
}

async function request(body, signal) {
  const timeout = AbortSignal.timeout(body ? 105000 : 3000)
  const cancel = signal ? AbortSignal.any([signal, timeout]) : timeout
  try {
    const res = await new Promise((resolve, reject) => {
      const req = http.request({
        socketPath: process.env.PRISM_TEX_SOCKET || SOCKET,
        path: body ? '/compile' : '/health', method: body ? 'POST' : 'GET',
        agent: false, signal: cancel,
        headers: body ? { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length } : {}
      }, resolve)
      req.on('error', reject)
      req.end(body)
    })
    const data = await collect(res, body ? MAX_OUTPUT : 128)
    return { code: res.statusCode, data }
  } catch {
    signal?.throwIfAborted()
    throw new Error(timeout.aborted ? '等待编译超时。' : '隔离编译服务暂不可用。')
  }
}

export async function compilerHealthy() {
  try { return (await request(null)).code === 200 } catch { return false }
}

export async function compileIsolated(options) {
  options.signal?.throwIfAborted()
  const { code, data } = await request(encodeProject(options), options.signal)
  if (code === 429) throw Object.assign(Error('编译器正在处理其他项目，请稍后再试。'), { status: 429 })
  if (code === 504) {
    const message = '编译超过 90 秒，已停止。'
    return { pdf: null, log: message, sync: [], diagnostics: [{ file: options.main, line: 1, severity: 'error', message }] }
  }
  check(code === 200, '隔离编译未完成，请检查项目大小或联系管理员。')
  return decodeResult(data, options.files, options.main)
}
