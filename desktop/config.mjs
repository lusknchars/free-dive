import { parseEnv } from 'node:util'
import { readFileSync } from 'node:fs'
import { DEFAULT_VALEN_MODEL, DEFAULT_VALEN_URL } from './valen-decision.mjs'
import { DEFAULT_ANTHROPIC_MODEL } from './anthropic.mjs'
import { isLoopbackUrl } from './chat-vision.mjs'
import { isDeepSeekTextModel } from './text-model.mjs'

function endpoint(base, suffix) {
  const url = new URL(String(base).trim())
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw Error('模型地址必须为 HTTP(S) 基础地址')
  }
  const path = url.pathname.replace(/\/+$/, '')
  const operation = path.replace(new RegExp(`/${suffix}$`), '')
  // Some compatible services, such as Gemini (/v1beta/openai), carry their own
  // version segment. Append only the operation there.
  url.pathname = /\/v\d+(?:alpha|beta)\d*\/openai$/i.test(operation)
    ? operation + '/' + suffix
    : path.replace(new RegExp(`/v1(?:/${suffix})?$`), '') + '/v1/' + suffix
  return url
}

export { endpoint }

// FreeDive began as a fork of Open Skydive. Accept its SKYDIVE_* names so an
// existing .env or launcher keeps working. A FREEDIVE_* value always wins.
export function adoptLegacyEnv(env) {
  for (const key of Object.keys(env)) {
    if (!key.startsWith('SKYDIVE_')) continue
    const current = 'FREEDIVE_' + key.slice('SKYDIVE_'.length)
    if (env[current] == null) env[current] = env[key]
  }
  return env
}

// An installed app has no project folder for a .env, and an app opened from
// the Dock does not see shell variables. So FreeDive also reads
// FREEDIVE_* settings from settings.env in its user data folder. Variables set
// at launch still win. Model keys belong in the app's Model connection form.
export function adoptSettingsFile(file, env = process.env, warn = console.warn) {
  let values
  try {
    values = adoptLegacyEnv(parseEnv(readFileSync(file, 'utf8')))
  } catch (e) {
    if (e.code !== 'ENOENT') warn(`FreeDive: ignoring ${file}: ${e.message}`)
    return []
  }
  const used = []
  for (const [key, value] of Object.entries(values)) {
    // Earlier versions could start with the practice window. Only the checks still do.
    if (!key.startsWith('FREEDIVE_') || key === 'FREEDIVE_START' || env[key] != null) continue
    env[key] = value
    used.push(key)
  }
  return used
}

export const DEFAULT_SHORTCUTS = ['Control+Space', 'Control+Shift+Space']
export const DEFAULT_VOICE_SHORTCUTS = ['Alt+Space', 'Alt+Shift+Space']

// Global shortcuts are Electron accelerators such as CommandOrControl+Shift+K.
// A comma-separated list is tried in order until one is free. "off" turns the
// shortcut off, which helps when an input method already uses Ctrl+Space.
export function shortcutList(value, fallback) {
  const text = String(value ?? '').trim()
  if (!text) return [...fallback]
  if (/^(off|none|false|0)$/i.test(text)) return []
  return [...new Set(text.split(',').map((key) => key.trim().replace(/\s*\+\s*/g, '+')).filter(Boolean))]
}

// Register the first free shortcut and return it, or '' when none is free.
// Another app may own a key, and a mistyped accelerator makes Electron throw;
// neither should stop FreeDive from starting.
export function registerShortcut(globalShortcut, keys, action, warn = console.warn) {
  for (const key of keys) {
    try {
      if (globalShortcut.register(key, action)) return key
    } catch (e) {
      warn(`FreeDive: ignoring shortcut "${key}": ${e.message}`)
    }
  }
  if (keys.length) warn(`FreeDive: no free shortcut among ${keys.join(', ')}`)
  return ''
}

export function loadConfig(file, env = process.env) {
  let dot = {}
  try {
    dot = parseEnv(readFileSync(file, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  const opts = { ...adoptLegacyEnv({ ...dot }), ...adoptLegacyEnv({ ...env }) }
  // Keep the two providers' credentials isolated, even if both are configured.
  const proxy = Boolean(opts.BASE_URL)
  const responses = endpoint(opts.BASE_URL || opts.OPENAI_BASE_URL || 'https://api.openai.com', 'responses')
  const token = (proxy ? opts.AUTH_TOKEN : opts.OPENAI_API_KEY)?.trim()
  const model = opts.FREEDIVE_MODEL?.trim() || (proxy ? 'deepseek-v4.1-flash' : 'gpt-5-mini')
  const alternate = opts.FREEDIVE_ALTERNATE_MODEL?.trim()
  const profile = (name) => ({
    model: name,
    textOnly: isDeepSeekTextModel(name),
    effort: opts.FREEDIVE_EFFORT ?? (name === 'gpt-6-luna' ? 'low' : undefined),
  })
  const valenEnabled = opts.VALEN_DISABLED !== '1'
  const valenUrl = valenEnabled
    ? endpoint(opts.VALEN_API_URL?.trim() || DEFAULT_VALEN_URL, 'decisions')
    : null
  const valenModel = opts.VALEN_MODEL?.trim() || DEFAULT_VALEN_MODEL
  const anthropicKey = opts.ANTHROPIC_API_KEY?.trim() || ''
  const anthropicModel = opts.ANTHROPIC_MODEL?.trim() || DEFAULT_ANTHROPIC_MODEL
  const customChat = Boolean(opts.CHAT_BASE_URL?.trim())
  const openrouterKey = opts.OPENROUTER_API_KEY?.trim() || ''
  const chatBase = customChat
    ? opts.CHAT_BASE_URL.trim()
    : openrouterKey
      ? 'https://openrouter.ai/api/v1'
      : ''
  const chatUrl = chatBase ? endpoint(chatBase, 'chat/completions') : null
  const chatKey = customChat ? opts.CHAT_API_KEY?.trim() || '' : openrouterKey
  const chatModel = customChat
    ? opts.CHAT_MODEL?.trim() || 'qwen2.5vl'
    : opts.OPENROUTER_MODEL?.trim() || 'anthropic/claude-sonnet-4.5'
  return {
    responses,
    ...profile(model),
    alternate: alternate && alternate !== model ? profile(alternate) : null,
    ocrLang: opts.FREEDIVE_OCR_LANG || 'eng',
    token,
    deepseekKey: opts.DEEPSEEK_API_KEY?.trim(),
    anthropicKey,
    anthropicModel,
    chatUrl,
    chatKey,
    chatModel,
    valenUrl,
    valenModel,
    valenKey: opts.VALEN_API_KEY?.trim() || '',
    goalDecider: opts.FREEDIVE_GOAL_DECIDER?.trim() || 'valen',
    dualDecider: opts.FREEDIVE_DUAL_DECIDER?.trim() || 'valen',
    valenDualModel: opts.VALEN_MODEL?.trim() || 'valen-4b',
    // Distinguish an explicit BASE_URL from a direct OpenAI planner.
    usesProxy: proxy,
    decisionUrl: opts.FREEDIVE_DUAL_DECIDER?.trim() === 'decisions' && opts.DECISION_BASE_URL?.trim()
      ? endpoint(opts.DECISION_BASE_URL, 'decisions') : null,
    decisionKey: opts.DECISION_API_KEY?.trim() || '',
    decisionModel: opts.DECISION_MODEL?.trim() || '',
    jevModel: opts.JEV_MODEL?.trim() || 'jev-latest',
    typesafeKey: opts.TYPESAFE_API_KEY?.trim() || opts.JEV_API_KEY?.trim() || '',
    voicePath: opts.FREEDIVE_ASR_DIR,
    shortcuts: shortcutList(opts.FREEDIVE_SHORTCUT, DEFAULT_SHORTCUTS),
    voiceShortcuts: shortcutList(opts.FREEDIVE_VOICE_SHORTCUT, DEFAULT_VOICE_SHORTCUTS),
    // The floating pill, or the practice window of the checks.
    start: opts.FREEDIVE_START?.trim().toLowerCase() === 'window' ? 'window' : 'pill',
  }
}

const chatReady = (config) => Boolean(config.chatUrl && (config.chatKey || isLoopbackUrl(config.chatUrl)))

// Choose a configured image model for the launch form. An available public
// endpoint alone is not consent to share a screenshot.
export function defaultVisionSlot(config) {
  if (config.deepseekKey) return 'deepseek'
  if (config.token && !config.textOnly) return 'primary'
  if (config.token && config.alternate && !config.alternate.textOnly) return 'alternate'
  if (config.anthropicKey) return 'anthropic'
  if (chatReady(config)) return 'chat'
  return null
}

// Primary and alternate share one endpoint. Native profiles have their own
// isolated credential and never inherit a proxy token. Only a settings change
// can select another model. A failed text request must never trigger a screenshot.
export function selectModel(config, slot = 'primary') {
  if (slot === 'primary' || (slot === 'alternate' && config.alternate)) {
    const { model, textOnly, effort } = slot === 'primary' ? config : config.alternate
    return { model, textOnly, effort, responses: config.responses, token: config.token }
  }
  if (slot === 'valen' && config.valenUrl)
    return {
      model: config.valenModel || DEFAULT_VALEN_MODEL,
      textOnly: false,
      valenUrl: config.valenUrl,
      valenKey: config.valenKey || '',
    }
  if (slot === 'anthropic' && config.anthropicKey)
    return {
      model: config.anthropicModel || DEFAULT_ANTHROPIC_MODEL,
      textOnly: false,
      anthropicKey: config.anthropicKey,
    }
  if (slot === 'chat' && chatReady(config))
    return {
      model: config.chatModel,
      textOnly: false,
      chatUrl: config.chatUrl,
      chatKey: config.chatKey || '',
    }
  if (slot === 'deepseek' && config.deepseekKey)
    return {
      model: 'deepseek-flash',
      textOnly: false,
      deepseekKey: config.deepseekKey,
    }
  // Only while its files are on this computer. It needs no key and no network.
  if (slot === 'own' && config.own) return { model: config.own.model, textOnly: false, own: config.own }
  throw Error('所选模型未配置，请检查设置')
}

// Explicit allowlist for renderer IPC. Do not forward a config or URL object.
export function modelMenu(config) {
  const describe = ({ model, textOnly }) => ({ model, textOnly })
  return {
    ...describe(config),
    alternate: config.alternate ? describe(config.alternate) : null,
    vision: !!config.token,
    ...(config.valenUrl && {
      valen: { ...describe(selectModel(config, 'valen')), endpoint: config.valenUrl.origin },
    }),
    ...(config.anthropicKey && {
      anthropic: { ...describe(selectModel(config, 'anthropic')), endpoint: 'https://api.anthropic.com' },
    }),
    ...(chatReady(config) && {
      chat: {
        ...describe(selectModel(config, 'chat')),
        endpoint: config.chatUrl.origin,
        local: isLoopbackUrl(config.chatUrl),
      },
    }),
    ...(config.deepseekKey && {
      deepseek: { ...describe(selectModel(config, 'deepseek')), endpoint: 'https://api.deepseek.com' },
    }),
    ...(config.own && { own: { ...describe(selectModel(config, 'own')), endpoint: '', local: true } }),
    endpoint: config.responses.origin,
  }
}
