import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes, createHmac } from 'node:crypto'
process.umask(0o077)
const env = process.env
const mode = env.PRISM_MODE || 'local'
if (!['local', 'production'].includes(mode)) throw Error('PRISM_MODE must be local or production')
export const local = mode === 'local'
if (local && (env.NODE_ENV === 'production' || env.PRISM_ORIGIN || env.PRISM_MASTER_KEY_FILE))
  throw Error('Public deployment requires PRISM_MODE=production')
export const port = Number(env.PRISM_PORT || (local ? 43731 : 8080))
export const origin = local ? 'http://127.0.0.1:' + port : env.PRISM_ORIGIN
const url = new URL(origin)
if (!local && (url.protocol !== 'https:' || url.origin !== origin))
  throw Error('Use a canonical https:// origin without a trailing slash')
export const host = url.host
export const root = path.resolve(
  env.PRISM_DATA || (local ? path.join(env.LOCALAPPDATA || os.homedir(), 'PrismWeb', 'data') : '/data'),
)
fs.mkdirSync(root, { recursive: true, mode: 0o700 })
function getMaster() {
  if (local) {
    const key = path.join(root, 'master.key')
    if (!fs.existsSync(key)) fs.writeFileSync(key, randomBytes(32), { flag: 'wx', mode: 0o600, flush: true })
    return fs.readFileSync(key)
  }
  const text = env.PRISM_MASTER_KEY_FILE
    ? fs.readFileSync(env.PRISM_MASTER_KEY_FILE, 'utf8').trim()
    : env.PRISM_MASTER_KEY
  if (!/^[a-f0-9]{64}$/i.test(text || '') || new Set(text).size < 8)
    throw Error('A fresh random 32-byte hex master key is required')
  if (env.PRISM_SETUP_TOKEN_FILE)
    env.PRISM_SETUP_TOKEN = fs.readFileSync(env.PRISM_SETUP_TOKEN_FILE, 'utf8').trim()
  return Buffer.from(text, 'hex')
}
export const secret = getMaster()
if (secret.length !== 32) throw Error('Invalid master key')
const seal = path.join(root, 'installation')
const value = createHmac('sha256', secret)
  .update('prism-web-v2:' + mode)
  .digest('hex')
if (!fs.existsSync(seal)) fs.writeFileSync(seal, value, { flag: 'wx', flush: true })
if (fs.readFileSync(seal, 'utf8') !== value)
  throw Error('Installation mode or key changed. Restore the original configuration before starting.')
