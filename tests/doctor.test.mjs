import test from 'node:test'
import assert from 'node:assert/strict'
import { loadConfig } from '../desktop/config.mjs'
import { MAC_SETTINGS_URLS, runDoctor } from '../desktop/doctor.mjs'

test('runDoctor reports macOS permissions, Tesseract languages, voice pack and models without leaking secrets', async () => {
  const config = loadConfig('/missing', {
    ANTHROPIC_API_KEY: 'top-secret-anthropic-key',
    DEEPSEEK_API_KEY: 'top-secret-deepseek-key',
  })
  const report = await runDoctor({
    platform: 'darwin',
    arch: 'arm64',
    nodeVersion: '22.14.0',
    env: { PATH: '/usr/bin' },
    config,
    systemPreferences: {
      isTrustedAccessibilityClient: () => false,
      getMediaAccessStatus: (kind) => (kind === 'screen' ? 'granted' : 'denied'),
    },
    exec: async () => ({ stdout: 'List of available languages in "/usr/share/tessdata/" (2):\nchi_sim\neng\n' }),
    checkVoice: () => true,
  })

  assert.equal(report.ok, false)
  const byId = Object.fromEntries(report.checks.map((c) => [c.id, c]))
  assert.equal(byId.node.status, 'ok')
  assert.equal(byId.accessibility.status, 'missing')
  assert.equal(byId.accessibility.settingsUrl, MAC_SETTINGS_URLS.accessibility)
  assert.equal(byId.screen.status, 'ok')
  assert.equal(byId.microphone.status, 'warn')
  assert.equal(byId.tesseract.status, 'ok')
  assert.equal(byId.tesseract.detail, 'built into macOS')
  assert.equal(byId.speech.status, 'ok')
  assert.equal(byId.models.status, 'ok')
  assert.doesNotMatch(JSON.stringify(report), /top-secret/)
})

test('an Intel Mac uses Tesseract if it is there, and says that it would be faster if not', async () => {
  const reading = async (langs, env = {}) => {
    const exec = async () => {
      if (!langs) throw Error('ENOENT')
      return { stdout: 'List of available languages (1):\n' + langs + '\n' }
    }
    const report = await runDoctor({ platform: 'darwin', arch: 'x64', env, exec, checkVoice: () => false })
    const { label, status, detail } = report.checks.find((c) => c.id === 'tesseract')
    return [label, status, detail]
  }
  assert.deepEqual(await reading('eng'), ['Local OCR (Tesseract)', 'ok', 'langs: eng'])
  assert.deepEqual(await reading(null), [
    'Reading the screen',
    'ok',
    'built into macOS, faster with Tesseract on an Intel Mac',
  ])
  // Whoever names a Tesseract gets to know that it is not there.
  assert.deepEqual(await reading(null, { FREEDIVE_TESSERACT: '/no/tesseract' }), [
    'Local OCR (Tesseract)',
    'warn',
    'not found (optional)',
  ])
})

test('Windows reads the screen by itself in the languages that it has', async () => {
  const reading = async (reads, env = {}) => {
    const exec = async () => Promise.reject(Error('ENOENT'))
    const report = await runDoctor({ platform: 'win32', arch: 'x64', env, exec, checkVoice: () => false, reads })
    const { label, status, detail } = report.checks.find((c) => c.id === 'tesseract')
    return [label, status, detail]
  }
  const missing = ['Local OCR (Tesseract)', 'warn', 'not found (optional)']
  assert.deepEqual(await reading(async () => true), ['Reading the screen', 'ok', 'built into Windows'])
  assert.deepEqual(await reading(async () => false), missing)
  assert.deepEqual(await reading(undefined), missing)
  assert.deepEqual(await reading(async () => true, { FREEDIVE_TESSERACT: 'C:\\no\\tesseract.exe' }), missing)
})

test('runDoctor detects Linux Wayland-only sessions and missing Tesseract gracefully', async () => {
  const report = await runDoctor({
    platform: 'linux',
    nodeVersion: '22.12.0',
    env: { WAYLAND_DISPLAY: 'wayland-0' },
    config: loadConfig('/missing', {}),
    exec: async () => {
      throw Error('ENOENT')
    },
    checkVoice: () => false,
  })
  const byId = Object.fromEntries(report.checks.map((c) => [c.id, c]))
  assert.equal(byId.display.status, 'warn')
  assert.match(byId.display.detail, /Wayland/)
  assert.equal(byId.tesseract.status, 'warn')
  assert.equal(byId.speech.status, 'warn')
  assert.equal(report.ok, true)

  const xwayland = await runDoctor({
    platform: 'linux',
    nodeVersion: '22.12.0',
    env: { DISPLAY: ':0', XDG_SESSION_TYPE: 'wayland' },
    config: loadConfig('/missing', { FREEDIVE_MODEL: '   ' }),
    exec: async () => {
      throw Error('ENOENT')
    },
    checkVoice: () => false,
  })
  const xwDisplay = xwayland.checks.find((c) => c.id === 'display')
  assert.equal(xwDisplay.status, 'warn')
  assert.match(xwDisplay.detail, /XDG_SESSION_TYPE=wayland/)
  assert.equal(loadConfig('/missing', { FREEDIVE_MODEL: '   ' }).model, 'gpt-5-mini')
})
