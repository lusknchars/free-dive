// Does FreeDive stay open when control stops by itself? Many fresh starts (temporary test).
// Only on a throwaway computer, with the patched main.mjs: node tools/lab-stop.mjs
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { _electron } from 'playwright-core'

if (!process.env.CI) throw Error('Only on a throwaway computer')
const exec = promisify(execFile)
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const work = mkdtempSync(join(tmpdir(), 'fd-stop-'))
const electron = createRequire(import.meta.url)('electron')
const FAULT = '无法监测本机输入，已停止控制'
const began = Date.now()
const LIMIT = Number(process.env.LAB_MINUTES ?? 10) * 60_000
const say = (text) => console.log(`${((Date.now() - began) / 1000).toFixed(1).padStart(6)} s  ${text}`)
const waits = [0, 0, 30, 120, 900]
const quiet = /dbus|Debugger|DevTools|nodejs\.org|safeStorage/
let all = 0
let gone = 0
let other = 0

function backtrace() {
  const folder = '/tmp/cores'
  let files = []
  try {
    files = readdirSync(folder).map((name) => join(folder, name)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  } catch {}
  say(`cores: ${files.length}`)
  for (const file of files.slice(0, 2)) {
    say(`core ${file} ${Math.round(statSync(file).size / 1e6)} MB`)
    try {
      const out = execFileSync('gdb', ['-batch', '-ex', 'bt 40', '-ex', 'info registers rip', '-ex', 'info files', electron, file], {
        encoding: 'utf8',
        maxBuffer: 1 << 28,
        timeout: 120_000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).split('\n')
      const kept = out.filter((line) => /^#|^rip|signal|Core was|electron$|is \.text( in .*(koffi|X11|xcb|libc\.|libgtk|libgdk))?/.test(line))
      console.log(kept.slice(0, 75).map((line) => '   ' + line.slice(0, 230)).join('\n'))
    } catch (error) {
      say('gdb: ' + error.message.slice(0, 200))
    }
  }
  for (const file of files) rmSync(file, { force: true })
}

// Playwright can put its call in the middle of FreeDive's own work. Which lines of FreeDive wait under it?
const APART = process.env.LAB_APART === '1'
let asked = 0
let within = 0
const under = (_, stop) => {
  Error.stackTraceLimit = 80
  const rows = Error()
    .stack.split('\n')
    .filter((row) => /\/(desktop|src)\//.test(row))
    .map((row) => row.trim().replace(/file:.*\/(desktop|src)\//, '').slice(0, 60))
  if (stop?.apart) setImmediate(() => globalThis.labRecover(stop.text))
  else if (stop) globalThis.labRecover(stop.text)
  return rows
}

while (Date.now() - began < LIMIT && gone < 4) {
  const wait = waits[all % waits.length]
  all++
  const lines = []
  let stage = 'launch'
  let ended = new Promise(() => {})
  let app
  try {
    app = await _electron.launch({
      executablePath: electron,
      args: ['--user-data-dir=' + join(work, String(all)), '.'],
      env: { ...process.env },
      timeout: 60_000,
    })
    const child = app.process()
    const out = (data) => {
      for (const line of String(data).split('\n'))
        if (line.trim() && !quiet.test(line)) lines.push(`${((Date.now() - began) / 1000).toFixed(2)} ${line}`)
    }
    child.stderr.on('data', out)
    child.stdout.on('data', out)
    ended = new Promise((done) => child.once('exit', (code, signal) => done(`code ${code}, signal ${signal}`)))
    const page = await app.firstWindow({ timeout: 60_000 })
    stage = 'start'
    await page.waitForSelector('#hub:not([hidden])', { timeout: 20_000 })
    await pause(1500)
    await exec('import', ['-window', 'root', join(work, 'shot.png')], { timeout: 20_000 }).catch(() => {})
    stage = 'close card'
    await page.evaluate(() => document.getElementById('hubClose').click())
    if (wait) await pause(wait)
    stage = 'control stops'
    for (let i = 0; i < 60; i++) {
      asked++
      const rows = await app.evaluate(under, null)
      if (rows.length) within++
    }
    const rows = await app.evaluate(under, { text: FAULT, apart: APART })
    if (rows.length) say(`TRY ${all} STOP INSIDE: ${rows.join(' < ')}`)
    stage = 'message'
    await page.waitForFunction(
      () => document.getElementById('status').innerText.includes('Desktop control stopped'),
      null,
      { timeout: 15_000 },
    )
    await pause(300)
    stage = 'close app'
    await app.close()
  } catch (error) {
    const how = await Promise.race([ended, pause(9000).then(() => 'still running')])
    if (how === 'still running') other++
    else gone++
    say(`TRY ${all} (wait ${wait}) ${how === 'still running' ? 'STUCK' : 'GONE'} at "${stage}": ${how}; ${error.message.split('\n')[0].slice(0, 160)}`)
    for (const line of lines.slice(-25)) console.log('      ' + line.slice(0, 260))
    backtrace()
    await app?.close().catch(() => {})
  }
  rmSync(join(work, String(all)), { recursive: true, force: true })
}
say(`CALLS ${asked} calls, ${within} of them in the middle of FreeDive's own work`)
say(`RESULT ${all} starts, ${gone} times gone, ${other} times stuck`)
