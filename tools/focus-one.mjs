// Does giving the keyboard to another window end the program? One way per run.
import { app, BrowserWindow, crashReporter } from 'electron'
import { spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const [kind, out, dumps, rounds] = process.argv.slice(-4)
const koffi = createRequire(import.meta.url)('koffi')
const user32 = koffi.load('user32.dll')
const activate = user32.func('int SetForegroundWindow(uintptr_t)')
const current = user32.func('uintptr_t GetForegroundWindow()')
const parameters = user32.func('int SystemParametersInfoW(uint32_t, uint32_t, uintptr_t, uint32_t)')
const say = (...all) => appendFileSync(out, `${kind} ${all.join(' ')}\n`)
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (test, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await pause(10)) if (test()) return true
  return false
}
app.setPath('crashDumps', dumps)
crashReporter.start({ uploadToServer: false })
process.on('uncaughtExceptionMonitor', (error) => say('uncaught', String(error.stack).slice(0, 400).replaceAll('\n', ' | ')))

app.whenReady().then(async () => {
  parameters(0x2001, 0, 0, 0) // any program may bring a window to the front
  const before = current()
  spawn('notepad.exe', { detached: true, stdio: 'ignore' }).unref()
  await until(() => current() && current() !== before, 10_000)
  await pause(800)
  const target = current()
  const win = new BrowserWindow({ width: 420, height: 90, frame: false, alwaysOnTop: true, transparent: true, show: false })
  await win.loadURL('data:text/html,<input autofocus>')
  win.show()
  let inside = false
  let nested = 0
  let kept = []
  win.on('blur', () => {
    if (inside) nested++
    if (/gc$/.test(kind)) globalThis.gc()
    if (/memory$/.test(kind)) {
      kept = []
      for (let i = 0; i < 40; i++) kept.push(new Uint8Array(2_000_000).fill(i), Array.from({ length: 20_000 }, () => ({ i })))
    }
  })
  let back = 0
  for (let i = 0; i < Number(rounds); i++) {
    win.focus()
    if (!(await until(() => win.isFocused() && current() !== target))) say(i, 'the small window did not get the keyboard')
    inside = true
    let sent
    if (/^async/.test(kind)) sent = new Promise((done, fail) => activate.async(target, (error, value) => (error ? fail(error) : done(value))))
    else if (/^blur/.test(kind)) win.blur()
    else sent = activate(target)
    inside = false
    await sent
    if (await until(() => !win.isFocused() && current() === target)) back++
    if (i % 25 === 0) say(i, 'nested', nested, 'back', back)
  }
  say('ENDED WELL', rounds, 'nested', nested, 'back', back)
  app.exit(0)
})
