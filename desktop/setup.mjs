// Main process only. Keep the complete connection in one encrypted record so
// that an untrusted edit cannot redirect a previously saved key to a new host.
import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { devNull } from 'node:os'
import { join } from 'node:path'
import { endpoint, loadConfig } from './config.mjs'
import { isLoopbackUrl } from './chat-vision.mjs'

const invalidUrl = 'Use an HTTPS base URL or local HTTP.'
const unavailable = 'Secure storage is unavailable.'
const failed = 'Could not update the saved connection.'
const digest = (value) => createHash('sha256').update(value).digest('hex')

function proxyUrl(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (
    text.length > 2048 ||
    !/^https?:\/\/[^/\\?#@]+(?:\/|$)/i.test(text) ||
    /[?#\\\s\x00-\x1f\x7f]/.test(text)
  )
    throw Error(invalidUrl)
  const url = URL.parse(text)
  if (!url || url.username || url.password || url.port === '0') throw Error(invalidUrl)
  if (url.protocol !== 'https:' && !isLoopbackUrl(url)) throw Error(invalidUrl)
  return url.href
}

const PROVIDERS = ['openai', 'proxy', 'deepseek', 'anthropic', 'openrouter', 'gemini', 'ollama', 'lmstudio']
const LOCAL_DEFAULTS = { ollama: 'http://127.0.0.1:11434/v1', lmstudio: 'http://127.0.0.1:1234/v1' }
// Hosted services with one fixed OpenAI-compatible address.
const FIXED_BASES = {
  openrouter: 'https://openrouter.ai/api/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
}

function connection(input) {
  const provider = input?.provider
  if (!PROVIDERS.includes(provider)) throw Error('Choose a provider.')
  const localProvider = provider === 'ollama' || provider === 'lmstudio'
  const token = typeof input.token === 'string' ? input.token.trim() : ''
  if (token) {
    if (!/^[\x21-\x7e]{1,4096}$/.test(token)) throw Error('Enter a valid API key.')
  } else if (!localProvider) {
    throw Error('Enter a valid API key.')
  }
  if (provider === 'deepseek') return { provider, token }
  const modelId = (value) => {
    if (
      typeof value !== 'string' ||
      !/^[a-z0-9][a-z0-9._+/:@-]{0,159}$/i.test(value.trim()) ||
      (token && value.trim() === token)
    )
      throw Error('Enter a valid model ID.')
    return value.trim()
  }
  const model = modelId(input.model)
  if (provider === 'anthropic') return { provider, token, model, alternate: '', baseUrl: '' }
  if (FIXED_BASES[provider]) return { provider, token, model, alternate: '', baseUrl: FIXED_BASES[provider] }
  if (localProvider) {
    const url = proxyUrl(input.baseUrl || LOCAL_DEFAULTS[provider])
    if (!isLoopbackUrl(url)) throw Error(invalidUrl)
    return { provider, token, model, alternate: '', baseUrl: url }
  }
  const alternate =
    input.alternate == null || (typeof input.alternate === 'string' && !input.alternate.trim())
      ? ''
      : modelId(input.alternate)
  return { provider, token, model, alternate, baseUrl: provider === 'proxy' ? proxyUrl(input.baseUrl) : '' }
}

// The model list uses the same address and key rules as a saved connection,
// but it does not need a model yet.
export function catalogRequest(input) {
  const { provider, token, baseUrl } = connection({ ...input, model: 'catalog', alternate: '' })
  if (provider === 'anthropic')
    return {
      provider,
      token,
      url: new URL('https://api.anthropic.com/v1/models?limit=1000'),
      headers: { 'x-api-key': token, 'anthropic-version': '2023-06-01' },
    }
  const url =
    provider === 'deepseek'
      ? new URL('https://api.deepseek.com/models')
      : provider === 'openai'
        ? new URL('https://api.openai.com/v1/models')
        : endpoint(baseUrl, 'models')
  return { provider, token, url, headers: token ? { Authorization: 'Bearer ' + token } : {} }
}

export function draftConfig(input, base = {}) {
  const { provider, token, baseUrl, model, alternate } = connection(input)
  // Neither the project .env nor inherited variables may fill missing keys.
  const local = { FREEDIVE_ASR_DIR: base.voicePath, FREEDIVE_OCR_LANG: base.ocrLang, VALEN_DISABLED: '1' }
  if (provider === 'deepseek') return loadConfig(devNull, { ...local, DEEPSEEK_API_KEY: token })
  if (provider === 'anthropic')
    return loadConfig(devNull, { ...local, ANTHROPIC_API_KEY: token, ANTHROPIC_MODEL: model })
  if (FIXED_BASES[provider] || provider === 'ollama' || provider === 'lmstudio')
    return loadConfig(devNull, { ...local, CHAT_BASE_URL: baseUrl, CHAT_MODEL: model, CHAT_API_KEY: token })
  return loadConfig(devNull, {
    ...local,
    ...(provider === 'proxy' ? { BASE_URL: baseUrl, AUTH_TOKEN: token } : { OPENAI_API_KEY: token }),
    FREEDIVE_MODEL: model,
    FREEDIVE_ALTERNATE_MODEL: alternate,
  })
}

export function createSetup({ safeStorage, directory, base, platform = process.platform }) {
  const file = join(directory, 'connection.json')
  let config = base
  let source = 'default'
  let unreadable = false

  function canPersist() {
    try {
      if (
        !safeStorage.isEncryptionAvailable() ||
        typeof safeStorage.encryptString !== 'function' ||
        typeof safeStorage.decryptString !== 'function'
      )
        return false
      return (
        platform !== 'linux' ||
        ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(
          safeStorage.getSelectedStorageBackend(),
        )
      )
    } catch {
      return false
    }
  }
  // Even probing encryption can display a Keychain password dialog on macOS.
  // Advertise the option first. Check actual availability only on explicit use.
  const status = () => ({ canPersist: platform === 'darwin' || canPersist(), source, unreadable })

  function restore(explicit) {
    try {
      const stat = lstatSync(file, { throwIfNoEntry: false })
      if (!stat) {
        if (explicit) throw Error(unavailable)
        return
      }
      if (!stat.isFile() || stat.size > 65536) throw Error(unavailable)
      if (platform === 'darwin' && !explicit) {
        source = 'locked'
        return
      }
      if (!canPersist()) throw Error(unavailable)
      const record = JSON.parse(readFileSync(file, 'utf8'))
      if (record?.version !== 1 || typeof record.encrypted !== 'string' || !record.encrypted)
        throw Error(failed)
      const bytes = Buffer.from(record.encrypted, 'base64')
      if (bytes.toString('base64') !== record.encrypted) throw Error(failed)
      const { payload, checksum } = JSON.parse(safeStorage.decryptString(bytes))
      // Also catch damaged plaintext from backends without integrity checks.
      if (typeof payload !== 'string' || digest(payload) !== checksum) throw Error(failed)
      config = draftConfig(JSON.parse(payload), base)
      source = 'saved'
      unreadable = false
    } catch {
      if (explicit) throw Error(unavailable)
      unreadable = true
    }
  }
  restore(false)
  function unlock() {
    if (source !== 'locked') throw Error(unavailable)
    restore(true)
    return status()
  }

  function forgetFile() {
    try {
      unlinkSync(file)
    } catch (e) {
      if (e.code !== 'ENOENT') throw Error(failed)
    }
  }

  function store(settings) {
    if (!canPersist()) throw Error(unavailable)
    const temp = join(directory, '.connection-' + randomUUID() + '.tmp')
    try {
      const payload = JSON.stringify(settings)
      const sealed = safeStorage.encryptString(JSON.stringify({ payload, checksum: digest(payload) }))
      if (!Buffer.isBuffer(sealed) || !sealed.length) throw Error(failed)
      const record = JSON.stringify({ version: 1, encrypted: sealed.toString('base64') })
      if (record.length > 65536) throw Error(failed)
      mkdirSync(directory, { recursive: true, mode: 0o700 })
      writeFileSync(temp, record, { flag: 'wx', mode: 0o600, flush: true })
      renameSync(temp, file)
    } catch {
      try {
        unlinkSync(temp)
      } catch {}
      throw Error(failed)
    }
  }

  function save(input) {
    const settings = connection(input)
    const next = draftConfig(settings, base)
    const persist = input.persist === true
    if (persist) store(settings)
    else forgetFile()
    config = next
    source = persist ? 'saved' : 'session'
    unreadable = false
    return status()
  }

  function clear() {
    forgetFile()
    config = base
    source = 'default'
    unreadable = false
    return status()
  }

  // Non-enumerable so spreading or serializing the controller cannot leak secrets.
  return Object.defineProperty({ status, save, clear, unlock }, 'config', { get: () => config })
}
