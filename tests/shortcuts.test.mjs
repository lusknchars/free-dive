import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DEFAULT_SHORTCUTS,
  DEFAULT_VOICE_SHORTCUTS,
  adoptSettingsFile,
  loadConfig,
  registerShortcut,
  shortcutList,
} from '../desktop/config.mjs'
import { checkSettingsFile, checkShortcuts, runDoctor } from '../desktop/doctor.mjs'

const missing = '/nonexistent/free-dive/.env'

test('shortcuts keep the original keys unless changed', () => {
  const config = loadConfig(missing, {})
  assert.deepEqual(config.shortcuts, ['Control+Space', 'Control+Shift+Space'])
  assert.deepEqual(config.voiceShortcuts, ['Alt+Space', 'Alt+Shift+Space'])
  assert.deepEqual(shortcutList('  ', DEFAULT_SHORTCUTS), DEFAULT_SHORTCUTS)
})

test('shortcuts accept a list, tidy spaces and drop repeats', () => {
  const config = loadConfig(missing, {
    FREEDIVE_SHORTCUT: 'CommandOrControl + Shift + K, Alt+F1,,Alt+F1',
    FREEDIVE_VOICE_SHORTCUT: 'F9',
  })
  assert.deepEqual(config.shortcuts, ['CommandOrControl+Shift+K', 'Alt+F1'])
  assert.deepEqual(config.voiceShortcuts, ['F9'])
})

test('shortcuts can be turned off, including through the old SKYDIVE_ name', () => {
  for (const off of ['off', 'OFF', 'none', 'false', '0']) assert.deepEqual(shortcutList(off, DEFAULT_SHORTCUTS), [])
  const config = loadConfig(missing, { SKYDIVE_SHORTCUT: 'off' })
  assert.deepEqual(config.shortcuts, [])
  assert.deepEqual(config.voiceShortcuts, DEFAULT_VOICE_SHORTCUTS)
})

test('registerShortcut takes the first free key and survives a bad one', () => {
  const tried = []
  const warnings = []
  const fake = {
    register(key) {
      tried.push(key)
      if (key === 'Nonsense+Key') throw Error('conversion failure')
      return key !== 'Control+Space'
    },
  }
  const action = () => {}
  assert.equal(registerShortcut(fake, ['Nonsense+Key', 'Control+Space', 'F9', 'F10'], action, (m) => warnings.push(m)), 'F9')
  assert.deepEqual(tried, ['Nonsense+Key', 'Control+Space', 'F9'])
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /Nonsense\+Key/)
})

test('registerShortcut reports when every key is taken, and stays quiet when off', () => {
  const warnings = []
  const taken = { register: () => false }
  assert.equal(registerShortcut(taken, ['Control+Space'], () => {}, (m) => warnings.push(m)), '')
  assert.equal(warnings.length, 1)
  assert.equal(registerShortcut(taken, [], () => {}, (m) => warnings.push(m)), '')
  assert.equal(warnings.length, 1)
})

test('settings.env fills FREEDIVE_ settings without beating launch variables', () => {
  const dir = mkdtempSync(join(tmpdir(), 'freedive-settings-'))
  try {
    const file = join(dir, 'settings.env')
    writeFileSync(
      file,
      [
        '# comments are fine',
        'FREEDIVE_SHORTCUT=F8',
        'FREEDIVE_OCR_LANG=eng+chi_sim',
        'SKYDIVE_VOICE_SHORTCUT=F9',
        'FREEDIVE_START=window',
        'DEEPSEEK_API_KEY=not-read-from-here',
        'PATH=/tmp/evil',
      ].join('\n'),
    )
    const env = { FREEDIVE_OCR_LANG: 'deu', PATH: '/usr/bin' }
    const used = adoptSettingsFile(file, env)
    assert.deepEqual(used.sort(), ['FREEDIVE_SHORTCUT', 'FREEDIVE_VOICE_SHORTCUT'])
    assert.equal(env.FREEDIVE_OCR_LANG, 'deu')
    assert.equal(env.PATH, '/usr/bin')
    assert.equal(env.DEEPSEEK_API_KEY, undefined)
    const config = loadConfig(join(dir, 'missing.env'), env)
    assert.deepEqual(config.shortcuts, ['F8'])
    assert.deepEqual(config.voiceShortcuts, ['F9'])
    // Only the checks open the practice window, and they set it at launch.
    assert.equal(config.start, 'pill')
    for (const [word, start] of [[undefined, 'pill'], ['', 'pill'], ['big', 'pill'], ['window', 'window']]) {
      assert.equal(loadConfig(join(dir, 'missing.env'), { FREEDIVE_START: word }).start, start)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a missing or unreadable settings.env never stops the app', () => {
  const dir = mkdtempSync(join(tmpdir(), 'freedive-settings-'))
  try {
    const warnings = []
    assert.deepEqual(adoptSettingsFile(join(dir, 'settings.env'), {}, (m) => warnings.push(m)), [])
    assert.equal(warnings.length, 0)
    mkdirSync(join(dir, 'folder.env'))
    assert.deepEqual(adoptSettingsFile(join(dir, 'folder.env'), {}, (m) => warnings.push(m)), [])
    assert.equal(warnings.length, 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('diagnostics name the active shortcuts and the settings file', async () => {
  assert.deepEqual(checkShortcuts({ panel: 'Control+Space', voice: 'Alt+Space', wanted: { panel: ['Control+Space'], voice: ['Alt+Space'] } }), {
    id: 'shortcuts',
    label: 'Shortcuts',
    status: 'ok',
    detail: 'panel Control+Space · voice Alt+Space',
    fix: '',
  })
  const taken = checkShortcuts({ panel: '', voice: '', wanted: { panel: ['Control+Space'], voice: [] } })
  assert.equal(taken.status, 'warn')
  assert.equal(taken.detail, 'panel not available (key in use or not valid), set FREEDIVE_SHORTCUT · voice off')
  assert.equal(checkSettingsFile('/x/settings.env', () => true).detail, '/x/settings.env')
  assert.match(checkSettingsFile('/x/settings.env', () => false).detail, /not created, optional/)

  const report = await runDoctor({
    platform: 'linux',
    env: { DISPLAY: ':0' },
    exec: async () => ({ stdout: 'tesseract 5.3.0\n', stderr: '' }),
    checkVoice: () => null,
    exists: () => false,
    settingsFile: '/home/me/.config/FreeDive/settings.env',
    shortcuts: { panel: 'F8', voice: '', wanted: { panel: ['F8'], voice: [] } },
  })
  const ids = report.checks.map((c) => c.id)
  assert.deepEqual(ids.slice(-2), ['shortcuts', 'settings'])
  const plain = await runDoctor({ platform: 'linux', env: { DISPLAY: ':0' }, exec: async () => ({ stdout: '', stderr: '' }), checkVoice: () => null, exists: () => false })
  assert.ok(!plain.checks.some((c) => c.id === 'shortcuts' || c.id === 'settings'))
})
