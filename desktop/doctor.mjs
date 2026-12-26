import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import { isLoopbackUrl } from './chat-vision.mjs'
import { findTesseract, tesseractEnv } from './ocr.mjs'
import { modelFiles } from './speech.mjs'

const execFileAsync = promisify(execFile)

export const MAC_SETTINGS_URLS = Object.freeze({
  accessibility: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
  screen: 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture',
  microphone: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
})

function checkNode(version = process.versions.node) {
  const [major, minor] = String(version).split('.').map(Number)
  const ok = major > 22 || (major === 22 && minor >= 12)
  return {
    id: 'node',
    label: 'Node.js',
    status: ok ? 'ok' : 'missing',
    detail: `v${version}`,
    fix: ok ? '' : 'Install Node.js 22.12 or newer.',
  }
}

// The languages that the installed Tesseract can read. Throws if there is none.
export async function tesseractLanguages({
  exec = execFileAsync,
  env = process.env,
  platform = process.platform,
  exists,
} = {}) {
  const { stdout } = await exec(findTesseract({ env, platform, exists }), ['--list-langs'], {
    timeout: 10000, // Its first start can be slow, while a virus scanner looks at it.
    windowsHide: true,
    env: tesseractEnv(env),
  })
  return String(stdout)
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('List of available'))
}

async function checkTesseract(exec, env, platform, arch, exists, reads) {
  // A Mac reads the screen by itself, unless the settings name a Tesseract. That
  // is slow on an Intel Mac, so a Tesseract that is installed goes first there.
  // Windows does it too, in the languages of its user.
  const system = platform === 'darwin' ? 'macOS' : platform === 'win32' && (await reads?.()) ? 'Windows' : ''
  const builtIn = !!system &&
    !env.FREEDIVE_TESSERACT && {
      id: 'tesseract',
      label: 'Reading the screen',
      status: 'ok',
      detail: 'built into ' + system,
      fix: '',
    }
  if (builtIn && !(platform === 'darwin' && arch === 'x64')) return builtIn
  try {
    const langs = await tesseractLanguages({ exec, env, platform, exists })
    const hasEng = langs.includes('eng')
    const hasZh = langs.includes('chi_sim')
    return {
      id: 'tesseract',
      label: 'Local OCR (Tesseract)',
      status: hasEng ? 'ok' : 'warn',
      detail: langs.length ? `langs: ${langs.slice(0, 6).join(', ')}${langs.length > 6 ? '…' : ''}` : 'installed',
      fix: hasEng
        ? hasZh
          ? ''
          : 'Optional: install chi_sim and set FREEDIVE_OCR_LANG=eng+chi_sim for Chinese OCR.'
        : 'Install the English Tesseract language pack (eng).',
    }
  } catch {
    if (builtIn)
      return {
        ...builtIn,
        detail: 'built into macOS, faster with Tesseract on an Intel Mac',
        fix: 'Optional: install Tesseract. FreeDive uses it first on an Intel Mac.',
      }
    return {
      id: 'tesseract',
      label: 'Local OCR (Tesseract)',
      status: 'warn',
      detail: 'not found (optional)',
      fix: 'Install Tesseract for quoted label clicks and text-only OCR mode, or set FREEDIVE_TESSERACT to its path.',
    }
  }
}

function checkPlatformPermissions(platform, env, systemPreferences) {
  if (platform === 'darwin') {
    if (systemPreferences) {
      const trusted = Boolean(systemPreferences.isTrustedAccessibilityClient?.(false))
      const screen = systemPreferences.getMediaAccessStatus?.('screen') || 'unknown'
      const mic = systemPreferences.getMediaAccessStatus?.('microphone') || 'unknown'
      return [
        {
          id: 'accessibility',
          label: 'macOS Accessibility',
          status: trusted ? 'ok' : 'missing',
          detail: trusted ? 'granted' : 'not granted',
          fix: trusted ? '' : 'Enable FreeDive in System Settings → Privacy & Security → Accessibility.',
          settingsUrl: MAC_SETTINGS_URLS.accessibility,
        },
        {
          id: 'screen',
          label: 'macOS Screen Recording',
          status: screen === 'granted' ? 'ok' : 'missing',
          detail: screen,
          fix: screen === 'granted' ? '' : 'Enable FreeDive in System Settings → Privacy & Security → Screen Recording.',
          settingsUrl: MAC_SETTINGS_URLS.screen,
        },
        {
          id: 'microphone',
          label: 'macOS Microphone',
          status: mic === 'granted' ? 'ok' : 'warn',
          detail: mic,
          fix: mic === 'granted' ? '' : 'Optional: allow Microphone access for voice input.',
          settingsUrl: MAC_SETTINGS_URLS.microphone,
        },
      ]
    }
    return [
      {
        id: 'macos',
        label: 'macOS Permissions',
        status: 'warn',
        detail: 'check inside the desktop app',
        fix: 'Grant Accessibility & Screen Recording (and Microphone for voice) in System Settings → Privacy & Security.',
        settingsUrl: MAC_SETTINGS_URLS.accessibility,
      },
    ]
  }
  if (platform === 'linux') {
    const xwayland = Boolean(env.DISPLAY) && env.XDG_SESSION_TYPE === 'wayland'
    const wayland = Boolean(env.WAYLAND_DISPLAY || env.XDG_SESSION_TYPE === 'wayland') && !env.DISPLAY
    const ok = Boolean(env.DISPLAY) && !xwayland
    return [
      {
        id: 'display',
        label: 'Linux Display',
        status: ok ? 'ok' : 'warn',
        detail: ok
          ? `X11 (${env.DISPLAY})`
          : xwayland
            ? `Wayland session (XDG_SESSION_TYPE=wayland, DISPLAY=${env.DISPLAY})`
            : wayland
              ? 'Wayland only (no X11 DISPLAY)'
              : 'no DISPLAY set',
        fix: ok ? '' : 'Desktop control requires an X11 session.',
      },
    ]
  }
  return [
    {
      id: 'display',
      label: 'Desktop Driver',
      status: platform === 'win32' ? 'ok' : 'warn',
      detail: platform === 'win32' ? 'Windows Win32 driver' : `unsupported (${platform})`,
      fix: '',
    },
  ]
}

function checkModels(config) {
  const ready = []
  if (config?.deepseekKey) ready.push('DeepSeek Vision')
  if (config?.anthropicKey) ready.push(`Anthropic (${config.anthropicModel || 'claude-sonnet-4-5'})`)
  if (config?.chatUrl && (config.chatKey || isLoopbackUrl(config.chatUrl)))
    ready.push(`Chat (${config.chatModel || 'local'} @ ${config.chatUrl.origin})`)
  if (config?.token) ready.push(`Responses (${config.model})`)
  if (config?.valenUrl) ready.push(`Valen (${config.valenModel || 'valen-2b'})`)
  return {
    id: 'models',
    label: 'Configured Models',
    status: ready.length ? 'ok' : 'warn',
    detail: ready.length ? ready.join(', ') : 'local commands only',
    fix: ready.length ? '' : 'Use built-in Valen-Decision or connect a provider in Settings.',
  }
}

// Global shortcuts fail quietly when another app owns the keys, so say which
// keys are active and how to change them.
export function checkShortcuts({ panel = '', voice = '', wanted = {} } = {}) {
  const part = (name, key, keys = [], setting) =>
    key ? `${name} ${key}` : keys.length ? `${name} not available (key in use or not valid), set ${setting}` : `${name} off`
  const blocked = Boolean((!panel && wanted.panel?.length) || (!voice && wanted.voice?.length))
  return {
    id: 'shortcuts',
    label: 'Shortcuts',
    status: blocked ? 'warn' : 'ok',
    detail: [
      part('panel', panel, wanted.panel, 'FREEDIVE_SHORTCUT'),
      part('voice', voice, wanted.voice, 'FREEDIVE_VOICE_SHORTCUT'),
    ].join(' · '),
    fix: blocked ? 'Choose free keys in settings.env, then restart FreeDive.' : '',
  }
}

export function checkSettingsFile(file, exists = existsSync) {
  return {
    id: 'settings',
    label: 'Settings file',
    status: 'ok',
    detail: exists(file) ? file : `${file} (not created, optional)`,
    fix: '',
  }
}

export async function runDoctor({
  platform = process.platform,
  arch = process.arch,
  nodeVersion = process.versions.node,
  env = process.env,
  systemPreferences = null,
  config = null,
  exec = execFileAsync,
  checkVoice = modelFiles,
  exists = existsSync,
  settingsFile = '',
  shortcuts = null,
  reads = null, // Does the computer itself know the language of the text on the screen?
} = {}) {
  const voiceReady = Boolean(checkVoice(config?.voicePath || env.FREEDIVE_ASR_DIR))
  const checks = [
    checkNode(nodeVersion),
    ...checkPlatformPermissions(platform, env, systemPreferences),
    await checkTesseract(exec, env, platform, arch, exists, reads),
    {
      id: 'speech',
      label: 'Offline Speech Pack',
      status: voiceReady ? 'ok' : 'warn',
      detail: voiceReady ? 'Sherpa-ONNX (Mandarin & English) ready' : 'not installed (optional)',
      fix: voiceReady ? '' : 'Run `npm run voice:install` or click Settings → Download speech pack.',
    },
    checkModels(config),
  ]
  if (shortcuts) checks.push(checkShortcuts(shortcuts))
  if (settingsFile) checks.push(checkSettingsFile(settingsFile, exists))
  const ok = checks.every((c) => c.status !== 'missing')
  return { ok, platform, checks }
}
