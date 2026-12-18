// Local compiler for trusted projects. In the web edition only an isolated
// job may call this module. The web server uses isolated.mjs exclusively.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'

const unzip = promisify(gunzip)
const win = process.platform === 'win32'
const sandboxed = !win && process.env.PRISM_TEX_JOB === '1'
const MiB = 1024 * 1024
const programs = { xelatex: 'xetex', pdflatex: 'pdftex', lualatex: 'luahbtex' }
const formats = new Set()
const references = new Map()

function safePath(name) {
  if (
    typeof name !== 'string' ||
    name
      .split('/')
      .some(
        (part) =>
          !part ||
          /[. ]$|[\\:<>*?"|\x00-\x1f]/.test(part) ||
          /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
      )
  ) {
    throw new Error('项目中存在无效路径，请检查文件名。')
  }
  return name
}

// Resolve executables from absolute PATH entries before entering the project.
function executable(name) {
  const file = win ? name + '.exe' : name
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (path.isAbsolute(dir) && existsSync(path.join(dir, file))) return path.join(dir, file)
  }
  throw new Error('找不到 ' + file + '，请检查本机 TeX 发行版及 PATH 设置。')
}

function run(program, args, cwd, signal) {
  signal.throwIfAborted()
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(PATH|SystemRoot|WINDIR|SystemDrive|ProgramData|ProgramFiles(?:\(x86\))?|ComSpec|USERPROFILE|HOMEDRIVE|HOMEPATH|USERNAME|HOME|TEMP|TMP|TMPDIR|APPDATA|LOCALAPPDATA|PATHEXT|PROCESSOR_ARCHITECTURE|LANG)$/i.test(
        key,
      ),
    ),
  )
  Object.assign(env, {
    MIKTEX_CORE_ALLOWUNSAFEINPUTFILES: 'false',
    MIKTEX_CORE_ALLOWUNSAFEOUTPUTFILES: 'false',
    MIKTEX_CORE_SHELLCOMMANDMODE: 'Forbidden',
    MIKTEX_MPM_AUTOINSTALL: '0',
    openin_any: 'p',
    openout_any: 'p',
    shell_escape: 'f',
    NoDefaultCurrentDirectoryInExePath: '1',
  })
  if (sandboxed) {
    Object.assign(env, {
      MKTEXPK: '0', MKTEXMF: '0', MKTEXTFM: '0', MKTEXFMT: '0', MKTEXTEX: '0',
      parse_first_line: 'f', TEXMFHOME: path.join(process.env.HOME, 'texmf'),
      TEXMFCONFIG: path.join(process.env.HOME, '.texconfig'),
      TEXMFVAR: path.join(process.env.HOME, '.texvar'),
    })
  }
  return new Promise((resolve, reject) => {
    const proc = spawn(program, args, {
      cwd,
      env,
      windowsHide: true,
      detached: !win && !sandboxed,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    function stop() {
      if (!proc.pid || proc.exitCode !== null) return
      if (win) {
        const kill = spawn(
          path.join(process.env.SystemRoot, 'System32', 'taskkill.exe'),
          ['/T', '/F', '/PID', String(proc.pid)],
          { windowsHide: true, stdio: 'ignore' },
        )
        kill.on('error', () => proc.kill())
        kill.on('close', (code) => {
          if (code) proc.kill()
        })
      } else {
        if (sandboxed) return proc.kill('SIGKILL')
        try {
          process.kill(-proc.pid, 'SIGKILL')
        } catch {
          proc.kill()
        }
      }
    }
    signal.addEventListener('abort', stop, { once: true })
    let output = ''
    for (const pipe of [proc.stdout, proc.stderr]) {
      pipe.setEncoding('utf8')
      pipe.on('data', (data) => {
        output += data
        if (output.length > 2 * MiB) output = '…\n' + output.slice(-MiB)
      })
    }
    proc.once('error', reject)
    proc.once('close', (code) => {
      signal.removeEventListener('abort', stop)
      if (signal.aborted) reject(signal.reason)
      else resolve({ code, output: output.replace(/\r/g, '') })
    })
  })
}

async function artifact(filename, limit) {
  const info = await lstat(filename).catch(() => null)
  if (!info?.isFile() || !info.size) return null
  if (info.size > limit) throw new Error(path.basename(filename) + ' 超过大小限制。')
  return readFile(filename)
}

function parseLog(output, main, lookup, files) {
  const result = []
  const lines = output.split('\n')
  const stack = []
  let current = main
  for (let i = 0; i < lines.length && result.length < 110; i++) {
    const t = lines[i].slice(0, 8192).trim()
    if (/==> Fatal error/.test(t) || (/Emergency stop/.test(t) && result[0]?.severity === 'error')) continue
    // TeX encloses each included file in parentheses in its terminal output.
    for (const hit of t.matchAll(/\((?:"?([^()"]+?\.(?:tex|ltx|cls|sty))\b)?|\)/gi)) {
      if (hit[0] === ')') current = stack.pop() || main
      else {
        stack.push(current)
        if (hit[1]) current = lookup(hit[1]) || current
      }
    }
    const err = t.match(/^(.+?):(\d+):\s*(.+)$/)
    if (err) {
      const context = lines.slice(i + 1, i + 7).find((s) => /^l\.\d+ /.test(s)) || ''
      const detail = /Undefined control sequence/.test(err[3]) ? context.match(/\\[a-zA-Z@]+\s*$/)?.[0] : ''
      result.unshift({
        file: lookup(err[1]) || current,
        line: +err[2] || 1,
        severity: 'error',
        message: err[3] + (detail ? ' ' + detail.trim() : ''),
      })
    } else if (/^! /.test(t)) {
      let line =
        +lines
          .slice(i + 1, i + 12)
          .join('\n')
          .match(/^l\.(\d+)/m)?.[1] || 1
      let message = t.slice(2)
      const missing = message.match(/File .([^']+)\.(sty|cls|tex)' not found/)
      if (missing) {
        const source = files[current].toString().split('\n')
        const pos = source
          .slice(0, line)
          .findLastIndex((s) => s.includes(missing[1]) && !s.trimStart().startsWith('%'))
        if (pos >= 0) line = pos + 1
        message +=
          missing[2] === 'tex' ? ' 请检查引用路径和文件名。' : ' 请检查项目文件或在本机安装对应的 TeX 宏包。'
      } else if (message === 'Emergency stop.' && !files[main].includes('\\end{document}')) {
        message += ' 请检查是否缺少 \\end{document}。'
        line = files[current].toString().trimEnd().split('\n').length
      }
      result.unshift({ file: current, line, message, severity: 'error' })
    } else if (
      result.length < 100 &&
      /^(?:LaTeX(?: Font)?|Package [\w.-]+|Class [\w.-]+) Warning: |^(?:Over|Under)full \\[hv]box |^Missing character: /.test(
        t,
      )
    ) {
      let message = t
      while (/^\([\w.-]+\)\s+/.test(lines[i + 1])) message += ' ' + lines[++i].replace(/^\([\w.-]+\)\s+/, '')
      const line = message.match(/(?:input line|at lines?)\s+(\d+)/)?.[1]
      result.push({ file: current, line: +line || 1, message, severity: 'warning' })
    }
  }
  return result
}

// Keep only project anchors. SyncTeX records use scaled TeX points, while
// PDF.js uses 72 units per inch at viewport scale 1, measured from top left.
async function anchors(compressed, lookup) {
  if (!compressed) return []
  const data = (await unzip(compressed, { maxOutputLength: 40 * MiB })).toString()
  const get = (key, fallback) => Number(data.match(new RegExp('^' + key + ':(-?\\d+)', 'm'))?.[1] ?? fallback)
  const factor = ((((get('Magnification', 1000) / 1000) * get('Unit', 1)) / 65536) * 72) / 72.27
  const ox = get('X Offset', 0),
    oy = get('Y Offset', 0)
  const tags = new Map(),
    rows = new Map()
  let page = 0,
    previous = 0
  for (const [s] of data.matchAll(/[^\r\n]+/g)) {
    if (s.startsWith('Input:')) {
      const hit = s.match(/^Input:(\d+):(.+)$/)
      const file = hit && lookup(hit[2])
      if (file && /\.(?:tex|ltx|sty|cls)$/i.test(file)) tags.set(hit[1], file)
    } else if (s[0] === '{') page = Number(s.slice(1))
    else if (s[0] === '}') page = 0
    else if (page) {
      const hit = s.match(/^(.)(\d+),(\d+)(?:,\d+)?:(-?\d+),(-?\d+|=)/)
      if (!hit) continue
      const [, type, tag, line, sx, sy] = hit
      if (sy !== '=') previous = Number(sy)
      const file = tags.get(tag)
      if (!file || !+line || !'xg$hk'.includes(type)) continue
      const x = Math.round((+sx + ox) * factor),
        y = Math.round((previous + oy) * factor)
      if (x <= 0 || y <= 0) continue
      const key = [page, tag, line, y].join(',')
      const old = rows.get(key)
      if (!old || x < old.x) rows.set(key, { file, line: +line, page, x, y })
      if (rows.size >= 40000) break
    }
  }
  return Array.from(rows.values())
}

// Reuse only an isolated project's last successful AUX/BBL. Any change to
// dependencies, file names, engine, main file or preamble starts a clean build.
// For body edits the newly emitted citation instructions are checked below.
function dependencies(files, main, engine) {
  const hash = createHash('sha256').update(JSON.stringify([engine, main]))
  for (const name of Object.keys(files).sort()) {
    const bytes = files[name]
    hash.update(JSON.stringify(name))
    if (name === main) hash.update(bytes.toString().split(/\\begin\s*\{document\}/, 1)[0])
    else if (!/\.tex$/i.test(name)) hash.update(String(bytes.length) + ':').update(bytes)
  }
  return hash.digest('hex')
}

function bibSignature(aux, bcf) {
  if (bcf?.includes('datasource')) return createHash('sha256').update(bcf).digest('hex')
  if (!aux?.includes('\\bibdata{')) return ''
  return aux
    .toString()
    .split('\n')
    .filter((line) => /^\\(?:citation|bibdata|bibstyle)\{/.test(line))
    .join('\n')
}

export async function compile({ files, main, engine = 'xelatex', signal, projectId, force = false }) {
  const timeout = AbortSignal.timeout(180000)
  const cancel = signal ? AbortSignal.any([signal, timeout]) : timeout
  const logs = []
  let root, temp
  try {
    cancel.throwIfAborted()
    if (!Object.hasOwn(programs, engine) || (sandboxed && engine === 'lualatex')) throw new Error('不支持此编译引擎。')
    if (!/\.tex$/i.test(safePath(main)) || !Object.hasOwn(files, main))
      throw new Error('请选择一个存在的 .tex 主文件。')
    const binary = executable(engine)
    const mik = existsSync(path.join(path.dirname(binary), win ? 'findtexmf.exe' : 'findtexmf'))
    temp = await realpath(tmpdir())
    root = await mkdtemp(path.join(temp, 'prism-tex-'))
    // Some MiKTeX builds bootstrap missing formats with the package installer
    // even when --disable-installer was set on the parent engine.
    if (mik && !formats.has(binary)) {
      const check = await run(
        executable('findtexmf'),
        ['--the-name-of-the-game=' + programs[engine], engine + '.fmt'],
        root,
        cancel,
      )
      if (check.code || !check.output.includes(engine + '.fmt')) {
        throw new Error(
          'MiKTeX 缺少 ' + engine + '.fmt，请在 MiKTeX Console 中生成格式文件，或切换编译引擎。',
        )
      }
      formats.add(binary)
    }
    const cwd = path.dirname(path.join(root, main))
    const stem = path.parse(main).name
    const job = /^[a-z0-9_\u4e00-\u9fff][\w.\-\u4e00-\u9fff]*$/i.test(stem) ? stem : 'prism-output'
    const output = (ext) => path.join(cwd, job + ext)
    const names = new Map()
    for (const [name, bytes] of Object.entries(files)) {
      cancel.throwIfAborted()
      const target = path.join(root, safePath(name))
      if (target.toLowerCase() === output('.pdf').toLowerCase()) continue
      if (
        /\.(?:exe|com|dll|lnk|bat|cmd|ps1|vbs|msi|scr|fmt|aux|log|bcf|toc|lof|lot|synctex(?:\.gz)?)$|(?:^|\/)(?:biber\.conf|miktex\.ini|texmf\.cnf)$/i.test(
          name,
        )
      )
        continue
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, bytes, { flag: 'wx' })
      names.set(target.toLowerCase(), name)
    }
    const lookup = (file) => names.get(path.resolve(cwd, file.replaceAll('"', '')).toLowerCase())
    const key = !sandboxed && projectId && !existsSync(output('.bbl')) && dependencies(files, main, engine)
    const old = !force && key && references.get(projectId)
    const cached = old?.key === key && old
    if (cached) {
      await writeFile(output('.aux'), cached.aux, { flag: 'wx' })
      if (cached.bbl) await writeFile(output('.bbl'), cached.bbl, { flag: 'wx' })
    }
    const retryClean = () => compile({ files, main, engine, signal, projectId, force: true })
    const args = [
      '--interaction=nonstopmode',
      '--halt-on-error',
      '--file-line-error',
      '--synctex=1',
      '--jobname=' + job,
    ]
    if (mik) args.push('--disable-installer', '--disable-write18')
    else args.push('--no-shell-escape')
    if (engine === 'lualatex') args.push('--safer', '--nosocket')
    else if (mik) args.push('--dont-parse-first-line', '--max-print-line=1024')
    else args.push('--no-parse-first-line')
    args.push('./' + path.basename(main))
    let diagnostics = []
    const extra = []
    let bib = false
    let signature = ''
    for (let pass = 1; pass <= 4; pass++) {
      const { code, output: text } = await run(binary, args, cwd, cancel)
      logs.push('── ' + engine + '  ·  ' + pass + ' ──\n' + text)
      diagnostics = parseLog(text, main, lookup, files)
      if (code !== 0) {
        if (cached) return retryClean()
        if (!diagnostics.some((d) => d.severity === 'error')) {
          const message =
            text.split('\n').find((s) => /error|failed|not found|missing|not succeed/i.test(s)) ||
            '编译失败，请检查编译日志。'
          diagnostics.unshift({ file: main, line: 1, message, severity: 'error' })
        }
        return {
          pdf: null,
          diagnostics: [...diagnostics, ...extra],
          log: logs.join('\n').slice(-400000),
          sync: [],
        }
      }
      if (pass === 1) {
        const aux = await artifact(output('.aux'), 8 * MiB)
        const bcf = await artifact(output('.bcf'), 16 * MiB)
        signature = bibSignature(aux, bcf)
        if (cached && (cached.signature !== signature || aux?.includes('\\@input{'))) return retryClean()
        const backend = bcf?.includes('datasource') ? 'biber' : aux?.includes('\\bibdata{') ? 'bibtex' : null
        if (
          !cached &&
          backend &&
          (Object.keys(files).some((s) => /\.bib$/i.test(s)) || !existsSync(output('.bbl')))
        ) {
          try {
            const opts = backend === 'bibtex' && mik ? ['--disable-installer', job] : [job]
            const result = await run(executable(backend), opts, cwd, cancel)
            logs.push('── ' + backend + ' ──\n' + result.output)
            if (result.code !== 0) throw new Error(backend + ' 运行失败，请检查文献库文件和编译日志。')
            bib = true
          } catch (e) {
            cancel.throwIfAborted()
            extra.push({ file: main, line: 1, severity: 'warning', message: e.message })
          }
        }
        if (cached && !aux?.equals(cached.aux)) continue
      }
      if (bib && pass < 3) continue
      if (
        pass === 1 &&
        /\.(?:toc|lof|lot|nav|out)\b|undefined references|undefined citations|on page .* undefined/i.test(
          text,
        )
      )
        continue
      if (
        !/Rerun to get|Rerun (?:LaTeX|to ensure)|Label\(s\) may have changed|Please rerun LaTeX/i.test(text)
      )
        break
    }
    const pdf = await artifact(output('.pdf'), (sandboxed ? 32 : 128) * MiB)
    if (!pdf?.subarray(0, 5).equals(Buffer.from('%PDF-')))
      throw new Error('没有生成 PDF，请检查正文和编译日志。')
    let sync = []
    try {
      sync = await anchors(await artifact(output('.synctex.gz'), 12 * MiB), lookup)
    } catch {
      logs.push('SyncTeX 信息不可用。')
    }
    cancel.throwIfAborted()
    if (key && !extra.length) {
      const aux = await artifact(output('.aux'), 4 * MiB).catch(() => null)
      const bbl = signature && (await artifact(output('.bbl'), 4 * MiB).catch(() => null))
      if (aux && !aux.includes('\\@input{') && (!signature || bbl)) {
        references.set(projectId, { key, signature, aux, bbl })
        if (references.size > 4) references.delete(references.keys().next().value)
      }
    }
    return { pdf, diagnostics: [...diagnostics, ...extra], log: logs.join('\n').slice(-400000), sync }
  } catch (e) {
    signal?.throwIfAborted()
    const message = timeout.aborted ? '编译超过 180 秒，已停止。' : e.message
    return {
      pdf: null,
      log: [...logs, message].join('\n').slice(-400000),
      sync: [],
      diagnostics: [{ file: main, line: 1, message, severity: 'error' }],
    }
  } finally {
    if (
      root &&
      path.dirname(root) === temp &&
      /^prism-tex-[a-z0-9]{6}$/i.test(path.basename(root)) &&
      (await realpath(root).catch(() => null)) === root
    ) {
      await rm(root, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
    }
  }
}
