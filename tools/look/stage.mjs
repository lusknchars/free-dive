// A stand-in for the desktop app, so that the real page shows one moment.
// It has no way to a screen, a microphone or the internet.
import { ALL, GUIDES, MODEL } from './states.mjs'

const id = window.LOOK || new URLSearchParams(location.search).get('state') || 'rest'
const { store = {}, caps: kind, play = [], tall, window: asWindow, novoice, cfg, added = { claudeDesktop: 1 } } = [...ALL, ...GUIDES].find((state) => state.id === id) ?? {}

const kept = new Map(Object.entries({ met: 'yes', language: 'en', lang: 'en', ...store }))
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, String(value)),
    removeItem: (key) => void kept.delete(key),
  },
})
const model = kind === MODEL
const settings = {
  mode: 'local',
  desktop: false,
  speed: 'normal',
  ...(model && { mode: 'vision', modelSlot: 'primary', brain: 'dual' }),
  ...cfg,
}
const caps = {
  settings,
  platform: 'darwin',
  connection: { source: model ? 'saved' : 'default', canPersist: true },
  start: asWindow ? 'window' : 'pill',
  pillFirst: !asWindow,
  voice: !novoice,
  canInstallVoice: true,
  defaultVisionSlot: null,
  hotkey: 'Alt+Space',
  ...(model && { vision: true, model: 'deepseek-flash', endpoint: 'https://api.deepseek.com', defaultVisionSlot: 'primary' }),
}
let receive = () => {}
window.sky = {
  listen: (callback) => (receive = callback),
  reply() {},
  audio() {},
  async call(op, data) {
    if (op === 'boot') return caps
    if (op === 'openPill') return start()
    if (op === 'approveList' || op === 'onlyRisky') return ''
    if (op === 'mic') return data ? 16000 : receive('endMic')
    if (op === 'configure') return receive('configured', { ...data, desktop: true })
    if (op === 'agents')
      return { enabled: true, apps: { claudeCode: 1, claudeDesktop: 1, cursor: 1, vscode: 1 }, added }
    if (op === 'doctor')
      return {
        checks: [
          { status: 'ok', label: 'Screen Recording', detail: 'Allowed' },
          { status: 'ok', label: 'Accessibility', detail: 'Allowed' },
          { status: 'warn', label: 'Microphone', detail: 'Not asked yet', settingsUrl: 'microphone' },
        ],
      }
  },
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const $ = (selector) => document.querySelector(selector)
export async function perform(steps) {
  for (const [ms, what, ...data] of steps) {
    await wait(ms)
    if (what === 'send') receive(...data)
    if (what === 'click') $(data[0]).click()
    if (what === 'mark') {
      const { ink } = await import(new URL('ink.mjs', location).href)
      const { anchors } = await import(new URL('lab.mjs', location).href)
      ink($('#ink'), { name: 'mark', shape: 'circle', color: 'blue', ...anchors().star, label: data[0] })
      ink($('#ink'), { name: 'mark', shape: 'box', color: 'red', ...anchors().title, label: 'The title' })
    }
    if (what === 'open') for (const el of document.querySelectorAll(data[0])) el.open = true
    if (what === 'type') {
      $('#prompt').value = data[0]
      $('#prompt').dispatchEvent(new Event('input', { bubbles: true }))
    }
    if (what === 'words') {
      const all = data[0].split(' ')
      for (let i = 1; i <= all.length; i++) {
        receive('transcript', { text: all.slice(0, i).join(' '), final: false })
        await wait(window.LOOK_FAST ? 20 : 260)
      }
    }
  }
}
if (asWindow)
  addEventListener('load', async () => {
    window.perform = perform
    await perform(play)
    await wait(150)
    document.documentElement.dataset.staged = 'yes'
  })
async function start() {
  receive('configured', { ...settings, desktop: true })
  receive('pill', { shown: true })
  if (tall) {
    document.documentElement.classList.add('tall')
    document.head.append(Object.assign(document.createElement('style'), { textContent: '.tall #settings{max-height:none!important}' }))
  }
  window.perform = perform
  await perform(play)
  await wait(150)
  document.documentElement.dataset.staged = 'yes'
}
