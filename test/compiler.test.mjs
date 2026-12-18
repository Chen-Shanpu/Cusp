import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import http from 'node:http'
import path from 'node:path'
import { tmpdir } from 'node:os'
import {
  collect, compileIsolated, compilerHealthy, decodeProject, encodeProject,
  encodeResult, MAX_INPUT, MAX_SOURCE
} from '../server/isolated.mjs'

const project = {
  main: 'main.tex', engine: 'xelatex',
  files: { 'main.tex': Buffer.from('中文'), 'figures/a.png': Buffer.from([0, 255, 1, 127]) }
}

test('IPC preserves binary files without forwarding web metadata', () => {
  const frame = encodeProject({ ...project, projectId: 'private-id', cookies: 'private-cookie' })
  assert.equal(frame.includes('private-id'), false)
  assert.equal(frame.includes('private-cookie'), false)
  const output = decodeProject(frame)
  assert.deepEqual({ ...output, files: { ...output.files } }, project)
  assert.throws(() => decodeProject(frame.subarray(0, -1)))
  assert.throws(() => decodeProject(Buffer.concat([frame, Buffer.from([1])])))
  assert.throws(() => decodeProject(Buffer.from([255, 255, 255, 255])))
})

test('IPC rejects unsafe file paths, unsupported engines and oversized sources before transport', () => {
  for (const name of ['../a.tex', '/x.tex', 'c:\\x.tex', 'a/../b.tex', 'a/.', 'a//b', 'a\0b']) {
    assert.throws(() => encodeProject({ ...project, files: { ...project.files, [name]: Buffer.alloc(1) } }))
  }
  assert.throws(() => encodeProject({ ...project, engine: 'lualatex' }))
  assert.throws(() => encodeProject({ ...project, main: 'absent.tex' }))
  assert.throws(() => encodeProject({ ...project, files: { ...project.files, big: Buffer.alloc(MAX_SOURCE) } }))
})

test('web client uses the socket, handles cancellation and refuses malformed PDFs', async t => {
  const id = 'prism-test-' + randomUUID()
  const socket = process.platform === 'win32' ? '\\\\.\\pipe\\' + id : path.join(tmpdir(), id)
  const saved = process.env.PRISM_TEX_SOCKET
  process.env.PRISM_TEX_SOCKET = socket
  let mode = 'normal'
  const server = http.createServer(async (req, res) => {
    if (req.url === '/health') return res.end()
    const request = decodeProject(await collect(req, MAX_INPUT))
    assert.deepEqual(request.files['figures/a.png'], project.files['figures/a.png'])
    if (mode === 'busy') return res.writeHead(429).end()
    if (mode === 'abort') return
    res.end(encodeResult({
      pdf: Buffer.from(mode === 'normal' ? '%PDF-1.4' : 'broken'),
      log: 'ok', diagnostics: [], sync: [{file:'unknown.tex', line:1, page:1, x:10, y:10}]
    }))
  })
  t.after(() => {
    server.closeAllConnections()
    server.close()
    if (saved === undefined) delete process.env.PRISM_TEX_SOCKET
    else process.env.PRISM_TEX_SOCKET = saved
  })
  server.listen(socket)
  await once(server, 'listening')
  assert.equal(await compilerHealthy(), true)
  const result = await compileIsolated(project)
  assert.equal(result.pdf.toString(), '%PDF-1.4')
  assert.deepEqual(result.sync, [])
  mode = 'malformed'
  await assert.rejects(compileIsolated(project), /格式/)
  mode = 'busy'
  await assert.rejects(compileIsolated(project), /其他项目/)
  mode = 'abort'
  await assert.rejects(compileIsolated({ ...project, signal: AbortSignal.timeout(100) }), { name: 'TimeoutError' })
})

// Enable only inside a test deployment with the dedicated worker running.
test('isolated service compiles Chinese and BibTeX, and keeps successive projects separate',
  { skip: process.env.PRISM_TEST_TEX !== '1', timeout: 180000 }, async () => {
    assert.equal(await compilerHealthy(), true)
    const main = 'main.tex'
    const files = {
      [main]: Buffer.from([
        '\\documentclass{ctexart}', '\\begin{document}', '你好，棱镜。',
        '\\input{sections/note}', '\\bibliographystyle{plain}',
        '\\bibliography{references}', '\\end{document}'
      ].join('\n')),
      'sections/note.tex': Buffer.from('Test citation \\cite{sample}.'),
      'references.bib': Buffer.from('@book{sample, title={Light}, author={E. Chen}, publisher={Example}, year={2026}}')
    }
    const result = await compileIsolated({ main, files })
    assert.ok(result.pdf?.length, result.log.slice(-1500))
    assert.match(result.log, /── bibtex/)
    assert.equal(result.diagnostics.some(d => /undefined/i.test(d.message)), false)
    assert.ok(result.sync.some(p => p.file === 'sections/note.tex'))
    const missing = await compileIsolated({ main, files: { [main]: files[main] } })
    assert.equal(missing.pdf, null)
    assert.ok(missing.diagnostics.some(d => /sections\/note/.test(d.message)), missing.log.slice(-1500))
    const plain = await compileIsolated({ main, engine: 'pdflatex', files: {
      [main]: Buffer.from('\\documentclass{article}\\begin{document}Test.\\end{document}')
    } })
    assert.ok(plain.pdf?.length, plain.log.slice(-1500))
  })
