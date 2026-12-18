import { createHash, createCipheriv, createDecipheriv, randomBytes, hkdfSync } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { agentStatus, askAgent, context, schema, validate } from './agent.mjs'

const invalid = '模型未返回有效的修改建议，请检查模型的 JSON 输出能力。'
const probe = '请只返回 JSON 对象 {"answer":"OK","edits":[]}。'
const hash = (text) => createHash('sha256').update(text).digest('hex')

function modelName(id, model) {
  const pattern = id === 'custom' ? /^[\w][\w.\/:-]{0,149}$/ : /^[\w][\w.-]{0,119}$/
  if (typeof model !== 'string' || !pattern.test(model) || model.includes('..') || /^(sk-|AIza)/.test(model))
    throw Error('请输入有效的模型 ID。')
  return model
}

function apiKey(key) {
  if (typeof key !== 'string' || !/^[\x21-\x7e]{4,4096}$/.test(key))
    throw Error('密钥格式无效，请检查空格或换行。')
  return key
}

// Construct a fixed destination list once, using only deployer configuration.
// Never append a browser-provided URL or accept redirects from a provider.
function catalog(local) {
  const rows = [
    ['openai', 'OpenAI', 'gpt-5.4-mini', 'https://api.openai.com/v1/responses'],
    ['deepseek', 'DeepSeek', 'deepseek-flash', 'https://api.deepseek.com/chat/completions'],
    ['anthropic', 'Claude', 'claude-sonnet-5-5', 'https://api.anthropic.com/v1/messages'],
    ['gemini', 'Gemini', 'gemini-3.6-flash', 'https://generativelanguage.googleapis.com/v1beta/models/'],
  ]
  if (process.env.PRISM_CUSTOM_BASE_URL) {
    let url
    try {
      url = new URL(process.env.PRISM_CUSTOM_BASE_URL)
    } catch {
      throw Error('PRISM_CUSTOM_BASE_URL 无效。')
    }
    const loopback =
      local && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if ((!loopback && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash)
      throw Error('PRISM_CUSTOM_BASE_URL 需为不含凭据或查询参数的 HTTPS 地址。')
    if (!process.env.PRISM_CUSTOM_MODEL) throw Error('请配置 PRISM_CUSTOM_MODEL。')
    rows.push(['custom', '兼容接口', '', url.href.replace(/\/+$/, '') + '/chat/completions'])
  }
  const providers = new Map()
  if (local === true) providers.set('codex', { id: 'codex', label: 'Codex', model: '', host: '本机 CLI' })
  for (const [id, label, fallback, url] of rows) {
    const prefix = 'PRISM_' + id.toUpperCase()
    const key = process.env[prefix + '_API_KEY'] || ''
    const model = modelName(id, process.env[prefix + '_MODEL'] || fallback)
    providers.set(id, { id, label, model, url, host: new URL(url).host, key: key && apiKey(key) })
  }
  return providers
}

// AAD and the derived key both bind the encrypted file to one account.
// Sync read/modify/rename keeps key updates atomic in the single Node process.
function vault(root, secret) {
  if (!Buffer.isBuffer(secret) || secret.length !== 32) throw Error('需要 32 字节的服务器主密钥。')
  const dir = join(root, 'providers')
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  return (uid) => {
    if (typeof uid !== 'string' || !uid.length) throw Error('请先登录。')
    const file = join(dir, hash(uid) + '.bin')
    const aad = Buffer.from('Prism/providers/v1/' + uid)
    const key = hkdfSync('sha256', secret, aad, 'provider-settings', 32)
    function read() {
      let bytes
      try {
        bytes = readFileSync(file)
      } catch (e) {
        if (e.code === 'ENOENT') return { settings: {} }
        throw Error('无法读取模型设置。')
      }
      try {
        const decrypt = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
        decrypt.setAAD(aad)
        decrypt.setAuthTag(bytes.subarray(12, 28))
        return JSON.parse(Buffer.concat([decrypt.update(bytes.subarray(28)), decrypt.final()]).toString())
      } catch {
        throw Error('模型设置解密失败，请联系管理员检查服务器主密钥。')
      }
    }
    function write(state) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      cipher.setAAD(aad)
      const bytes = Buffer.concat([cipher.update(JSON.stringify(state)), cipher.final()])
      const temp = file + '.' + iv.toString('hex')
      try {
        writeFileSync(temp, Buffer.concat([iv, cipher.getAuthTag(), bytes]), {
          flag: 'wx',
          mode: 0o600,
          flush: true,
        })
        renameSync(temp, file)
      } catch {
        rmSync(temp, { force: true })
        throw Error('无法保存模型设置。')
      }
    }
    return { read, write }
  }
}

function prepare({ id, url, model, key }, text, image, test) {
  let mime, data
  if (image) {
    if (
      !['png', 'jpg', 'webp'].includes(image.ext) ||
      !Buffer.isBuffer(image.data) ||
      !image.data.length ||
      image.data.length > 10 * 1024 * 1024
    )
      throw Error('请上传不超过 10 MB 的 JPG、PNG 或 WebP 图片。')
    if (id === 'anthropic' && image.data.length > 5 * 1024 * 1024) throw Error('Claude 图片不能超过 5 MB。')
    mime = 'image/' + (image.ext === 'jpg' ? 'jpeg' : image.ext)
    data = image.data.toString('base64')
  }
  const max = test ? 1024 : 8192
  const dataUrl = image && 'data:' + mime + ';base64,' + data
  const auth = { Authorization: 'Bearer ' + key }
  if (id === 'openai') {
    const content = [{ type: 'input_text', text }]
    if (image) content.push({ type: 'input_image', image_url: dataUrl })
    return {
      url,
      headers: auth,
      body: {
        model,
        store: false,
        max_output_tokens: max,
        input: [{ role: 'user', content }],
        text: { format: { type: 'json_schema', name: 'manuscript', strict: true, schema } },
      },
    }
  }
  if (id === 'anthropic') {
    const content = [{ type: 'text', text }]
    if (image) content.push({ type: 'image', source: { type: 'base64', media_type: mime, data } })
    return {
      url,
      headers: { 'x-api-key': key, 'anthropic-version': '2026-10-21' },
      body: {
        model,
        max_tokens: max,
        messages: [{ role: 'user', content }],
        output_config: { format: { type: 'json_schema', schema } },
      },
    }
  }
  if (id === 'gemini') {
    const parts = [{ text }]
    if (image) parts.push({ inlineData: { mimeType: mime, data } })
    return {
      url: url + encodeURIComponent(model) + ':generateContent',
      headers: { 'x-goog-api-key': key },
      body: {
        contents: [{ role: 'user', parts }],
        generationConfig: {
          maxOutputTokens: max,
          responseMimeType: 'application/json',
          responseJsonSchema: schema,
        },
      },
    }
  }
  const content = image
    ? [
        { type: 'text', text },
        { type: 'image_url', image_url: { url: dataUrl } },
      ]
    : text
  const body = {
    model,
    max_tokens: max,
    messages: [{ role: 'user', content }],
    response_format: { type: 'json_object' },
  }
  if (id === 'deepseek') body.thinking = { type: 'disabled' }
  return { url, headers: auth, body }
}

function unpack(id, body) {
  if (id === 'openai') {
    if (body.status !== 'completed') return
    return body.output?.flatMap((item) => item.content || []).find((part) => part.type === 'output_text')
      ?.text
  }
  if (id === 'anthropic') {
    if (body.stop_reason !== 'end_turn') return
    return body.content?.find((part) => part.type === 'text')?.text
  }
  if (id === 'gemini') {
    const result = body.candidates?.[0]
    if (result?.finishReason !== 'STOP') return
    return result.content?.parts
      .filter((p) => !p.thought)
      .map((p) => p.text)
      .join('')
  }
  const choice = body.choices?.[0]
  if (choice?.finish_reason !== 'stop') return
  return choice.message?.content
}

async function generate(provider, text, image, signal, test = false) {
  if (!provider.key) throw Error('请先在模型设置中添加 API 密钥。')
  const { url, headers, body } = prepare(provider, text, image, test)
  const timeout = AbortSignal.timeout(test ? 60_000 : 180_000)
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
  combined.throwIfAborted()
  let code, bytes
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: combined,
      redirect: 'error',
    })
    code = r.status
    if (!r.ok) await r.body?.cancel()
    else {
      const chunks = []
      let length = 0
      for await (const chunk of r.body) {
        length += chunk.length
        if (length > 2_000_000) throw Error()
        chunks.push(chunk)
      }
      bytes = Buffer.concat(chunks).toString('utf8')
    }
  } catch {
    signal?.throwIfAborted()
    throw Error(
      timeout.aborted ? '模型请求超时，请稍后重试。' : '服务连接失败或回复过大，请检查服务地址和网络。',
    )
  }
  if (code === 401 || code === 403) throw Error('密钥无效或无权访问此模型。')
  if (code === 429 || code === 402) throw Error('调用频率超限或余额不足，请检查账户额度。')
  if (!bytes) throw Error('模型请求失败（HTTP ' + code + '），请检查模型 ID、图片和 JSON 格式支持。')
  // Upstream diagnostics may contain headers or manuscript data. Never forward them.
  try {
    const answer = unpack(provider.id, JSON.parse(bytes))
    if (typeof answer !== 'string' || answer.includes(provider.key)) throw Error()
    const parsed = JSON.parse(answer)
    if (JSON.stringify(parsed).includes(provider.key)) throw Error()
    return parsed
  } catch {
    throw Error(invalid)
  }
}

export function createProviders({ root, secret, local = false }) {
  const providers = catalog(local === true)
  const account = vault(root, secret)
  const defaultId = local === true ? 'codex' : [...providers.values()].find((p) => p.key)?.id || 'openai'

  function resolve(state, id, changes = {}) {
    const provider = providers.get(id)
    if (!provider) throw Error('当前服务不可用，请重新选择模型。')
    if (id === 'codex') return provider
    const saved = state.settings[id]
    // Never carry the user's token to an operator's replacement gateway.
    const old = saved?.endpoint === hash(provider.url) ? saved : undefined
    const personal = changes.removeKey ? '' : changes.apiKey || old?.key || ''
    const shared = !personal && !!provider.key
    const model = modelName(id, changes.model ?? (shared ? provider.model : old?.model || provider.model))
    if (personal && model === personal) throw Error('请将密钥填入个人 API 密钥栏。')
    if (shared && model !== provider.model) throw Error('共享密钥仅可使用管理员指定的模型。')
    return { ...provider, model, key: personal || provider.key, hasKey: !!personal }
  }
  function select(state, body) {
    if (!body || Object.keys(body).some((k) => !['provider', 'model', 'apiKey', 'removeKey'].includes(k)))
      throw Error('模型选项无效。')
    if (body.apiKey !== undefined && body.apiKey !== '') apiKey(body.apiKey)
    if (body.removeKey !== undefined && typeof body.removeKey !== 'boolean') throw Error('删除选项无效。')
    if (body.apiKey && (body.removeKey || body.provider === 'codex')) throw Error('请选择一种密钥操作。')
    return resolve(state, body.provider, body)
  }
  async function status(uid) {
    const state = account(uid).read()
    const provider = state.selected || defaultId
    const options = [...providers.values()].map((p) => {
      const option = resolve(state, p.id)
      return {
        id: p.id,
        label: p.label,
        model: option.model,
        defaultModel: p.model,
        hasKey: !!option.hasKey,
        shared: !!p.key,
        images: true,
        host: p.host,
      }
    })
    const active = options.find((p) => p.id === provider)
    if (!active)
      return {
        provider: '',
        model: '',
        label: '选择模型',
        available: false,
        detail: '原服务已停用，请选择其他模型。',
        providers: options,
      }
    const current =
      provider === 'codex'
        ? await agentStatus()
        : {
            available: active.hasKey || active.shared,
            detail: active.hasKey
              ? '使用个人 API 密钥'
              : active.shared
                ? '使用站点共享密钥'
                : '请在模型设置中添加 API 密钥',
          }
    if (
      provider === 'custom' &&
      state.settings.custom?.endpoint &&
      state.settings.custom.endpoint !== hash(providers.get('custom').url)
    ) {
      current.available = false
      current.detail = '兼容接口的地址已变更，请核实后重新保存。'
    }
    return { ...current, provider, model: active.model, label: active.label, providers: options }
  }
  async function save(uid, body) {
    const user = account(uid)
    const state = user.read()
    const p = select(state, body)
    if (p.id !== 'codex') {
      state.settings[p.id] = { model: p.model, endpoint: hash(p.url), key: p.hasKey ? p.key : '' }
    }
    state.selected = p.id
    user.write(state)
    return status(uid)
  }
  async function test(uid, body, signal) {
    const p = select(account(uid).read(), body)
    const result =
      p.id === 'codex'
        ? await askAgent({ files: {}, active: '', question: probe, signal })
        : await generate(p, probe, undefined, signal, true)
    if (result?.answer !== 'OK' || !Array.isArray(result.edits) || result.edits.length) throw Error(invalid)
    return { ok: true, detail: '连接成功，模型已返回有效的 JSON。' }
  }
  async function ask(uid, request) {
    const state = account(uid).read()
    const p = resolve(state, state.selected || defaultId)
    if (p.id === 'codex') return askAgent(request)
    if (
      p.id === 'custom' &&
      state.settings.custom?.endpoint &&
      state.settings.custom.endpoint !== hash(p.url)
    )
      throw Error('兼容接口的地址已变更，请在模型设置中核实后重新保存。')
    const { input, originals } = context(request)
    const result = await generate(p, input, request.image, request.signal)
    return validate(result, originals)
  }
  return { status, save, test, ask }
}
