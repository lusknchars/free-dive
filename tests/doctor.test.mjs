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
