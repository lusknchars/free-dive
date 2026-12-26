// What a person sees when FreeDive cannot control the computer (temporary test).
// Only on a throwaway computer, with the patched main.mjs: node tools/lab-recover.mjs
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { _electron } from 'playwright-core'

if (!process.env.CI) throw Error('Only on a throwaway computer')
const mac = process.platform === 'darwin'
const windows = process.platform === 'win32'
const exec = promisify(execFile)
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const pictures = resolve('pictures')
mkdirSync(pictures, { recursive: true })
const work = mkdtempSync(join(tmpdir(), 'fd-recover-'))
const FAULT = '无法监测本机输入，已停止控制'
const SAID = 'Could not watch local input. Desktop control stopped.'
const BROKEN = 'Lab: it cannot start'
const SHOT = readFileSync('tools/check-installed.mjs', 'utf8').match(/const SHOT = `([\s\S]*?)`\r?\n/)[1]
const began = Date.now()
const say = (text) => console.log(`${((Date.now() - began) / 1000).toFixed(1).padStart(6)} s  ${text}`)
let failed = 0
function result(name, wrong, more = '') {
  if (wrong) failed++
  say(`RESULT ${name}: ${wrong ? 'FAILED, ' + wrong : 'passed'} ${more}`)
}

async function shoot(path) {
  if (mac) await exec('/usr/sbin/screencapture', ['-x', path], { timeout: 20_000 })
  else if (windows) {
    const script = join(work, 'shot.ps1')
    writeFileSync(script, SHOT)
    await exec('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, path], { timeout: 40_000 })
  } else await exec('import', ['-window', 'root', path], { timeout: 20_000 })
}
let count = 0

async function open(folder, { env, args = [], settings } = {}) {
  const profile = join(work, folder)
  mkdirSync(profile)
  if (settings) writeFileSync(join(profile, 'settings.env'), settings)
  const app = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: ['--user-data-dir=' + profile, ...(mac ? ['--use-mock-keychain'] : []), '.', ...args],
    env: { ...process.env, ...env },
    timeout: 170_000,
  })
  const page = await app.firstWindow({ timeout: 120_000 })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))

  const state = async () => {
    const shown = await page.evaluate(() => {
      const one = (id) => document.getElementById(id)
      // Right after a start the page is there only in parts.
      if (!document.body || !one('pill') || document.readyState === 'loading') return { ready: false }
      const on = (node) => !!node && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden'
      return {
        ready: document.body.dataset.ready === 'yes',
        pill: document.body.classList.contains('desktop'),
        drawn: !document.body.classList.contains('blank') && getComputedStyle(document.body).opacity === '1',
        setup: on(one('launch')),
        settings: on(one('settings')),
        card: on(one('hub')),
        poster: on(document.querySelector('.poster')),
        problem: on(one('launchError')) ? one('launchError').innerText : '',
        message: on(one('status')) ? one('status').innerText : '',
        view: one('pill').dataset.view,
      }
    })
    const window = await (
      await app.browserWindow(page)
    ).evaluate((win) => ({ visible: win.isVisible(), opacity: win.getOpacity(), bounds: win.getBounds() }))
    const dock = mac && (await app.evaluate(({ app }) => app.dock.isVisible()))
    return { ...shown, ...window, dock }
  }
  const differs = (wanted, now) =>
    Object.keys(wanted).filter((key) => (typeof wanted[key] === 'function' ? !wanted[key](now[key]) : now[key] !== wanted[key]))

  // How many points in a picture of the whole screen have the colour of the letters of an element.
  const letters = async (selector, path) => {
    const node = page.locator(selector)
    const box = await node.boundingBox()
    if (!box) return 0
    const colour = await node.evaluate((e) => getComputedStyle(e).color.match(/\d+/g).slice(0, 3).map(Number))
    const at = await (await app.browserWindow(page)).evaluate((win) => win.getContentBounds())
    const area = { x: at.x + box.x, y: at.y + box.y, width: box.width, height: box.height }
    return await app.evaluate(({ nativeImage, screen }, { path, area, colour }) => {
      const image = nativeImage.createFromPath(path)
      const size = image.getSize()
      const pixels = image.toBitmap()
      const factor = size.width / screen.getPrimaryDisplay().bounds.width
      const near = (at, order) => order.every((value, i) => Math.abs((pixels[at + i] ?? 0) - value) < 40)
      const orders = [colour, [...colour].reverse()]
      let found = 0
      for (let y = Math.round(area.y * factor); y < (area.y + area.height) * factor; y++)
        for (let x = Math.round(area.x * factor); x < (area.x + area.width) * factor; x++) {
          const start = (y * size.width + x) * 4
          if (orders.some((order) => near(start, order))) found++
        }
      return found
    }, { path, area, colour })
  }

  // Waits for a state, and then looks whether it stays. Text must also be on the screen.
  const expect = async (name, wanted, { ms = 12_000, quick = false, text } = {}) => {
    const from = performance.now()
    let now, wrong
    for (;;) {
      now = await state()
      wrong = differs(wanted, now)
      if (!wrong.length || performance.now() - from > ms) break
      await pause(40)
    }
    const took = Math.round(performance.now() - from)
    if (quick && !wrong.length) return result(name, '', `after ${took} ms`)
    if (!wrong.length) {
      await pause(1500)
      now = await state()
      wrong = differs(wanted, now).map((key) => key + ' (later)')
    }
    const path = join(pictures, `${String(++count).padStart(2, '0')}-${name.replaceAll(' ', '-')}.png`)
    let found = ''
    try {
      // The page can be ahead of the screen by seconds, above all on a fresh virtual Mac.
      const since = performance.now()
      for (;;) {
        await shoot(path)
        if (!text || wrong.length) break
        found = await letters(text, path)
        const late = Math.round(performance.now() - since)
        if (found >= 12) say(`${text} is on the screen after ${late} ms`)
        else if (late > 25_000) wrong.push(`${text} is not on the screen`)
        else {
          await pause(200)
          continue
        }
        break
      }
    } catch (error) {
      say('no picture: ' + error.message.slice(0, 200))
    }
    result(name, wrong.join(', '), `after ${took} ms, points ${found} ${wrong.length ? JSON.stringify(now) : ''}`)
  }
  const click = (id) => page.evaluate((id) => document.getElementById(id).click(), id)
  // The first click on a resting pill only opens it.
  const card = async () => {
    await click('config')
    await pause(700)
    if (!(await state()).card) await click('config')
  }
  const set = (value) => app.evaluate((_, value) => void (globalThis.labBreak = value), value)
  // Not right away: Playwright can put its call in the middle of FreeDive's own work, for example
  // between two questions to X11. FreeDive itself never stops control there.
  const fault = () => app.evaluate((_, text) => void setImmediate(() => globalThis.labRecover(text)), FAULT)
  const close = async () => {
    await app.close()
    result(folder + ' without page errors', errors.join(' | '))
  }
  return { app, page, state, expect, click, card, set, fault, close }
}

const pill = { ready: true, pill: true, drawn: true, visible: true, opacity: 1, setup: false, settings: false, poster: false, dock: false }
const setup = { ready: true, pill: false, drawn: true, visible: true, opacity: 1, setup: true, settings: false, poster: false, dock: mac }
const says = (part) => (text) => text.includes(part)

try {
  const one = await open('first')
  await one.expect('start', pill, { ms: 120_000 })
  await one.page.waitForSelector('#hub:not([hidden])', { timeout: 20_000 }).catch(() => say('the card did not open'))
  await one.click('hubClose')
  await one.expect('card closed', { ...pill, card: false }, { quick: true })

  // Control stops by itself, once. The pill comes back and says why.
  await one.fault()
  await one.expect('one fault', { ...pill, message: says(SAID) }, { text: '#status' })
  await one.click('dismiss')
  await one.expect('message away', { ...pill, message: '' }, { quick: true })
  await pause(10_500)

  // The same through a system that no longer answers.
  await one.app.evaluate(() => {
    const { driver } = globalThis.labControl
    const sample = () => {
      throw Error('Lab: no answer')
    }
    globalThis.labControl.driver = new Proxy(driver, { get: (target, name) => (name === 'sample' ? sample : target[name]) })
  })
  await one.expect('real fault', { ...pill, message: says(SAID) }, { quick: true })

  // And again right after that. Then it cannot work here.
  await one.fault()
  await one.expect('second fault', { ...setup, problem: says(SAID) }, { text: '#launchError' })
  await one.click('quit')
  await one.expect('back from the second fault', { ...pill, message: '' })

  // Control cannot start from the page for the setup.
  await one.set(BROKEN)
  await one.card()
  await one.expect('card', { ...pill, card: true }, { quick: true })
  await one.click('hubUse')
  await one.click('hubOther')
  await one.expect('setup page', { ...setup, problem: '' }, { text: '#launchTitle' })
  await one.click('pathNone')
  await one.click('launchStart')
  await one.expect('start fails', { ...setup, problem: says(BROKEN) }, { text: '#launchError' })
  await one.set('')
  await one.click('launchStart')
  await one.expect('start works', pill)

  // Control cannot start after a change in the settings.
  await one.set(BROKEN)
  await one.card()
  await one.expect('card again', { ...pill, card: true }, { quick: true })
  await one.click('hubMore')
  await one.expect('settings', { ...pill, settings: true }, { text: '#settings h2' })
  await one.click('apply')
  await one.expect('apply fails', { ...setup, problem: says(BROKEN) }, { text: '#launchError' })
  await one.set('')
  await one.click('quit')
  await one.expect('back from the settings', { ...pill, message: '' })
  await one.close()

  // Control cannot start at all, from the first start on.
  const two = await open('second', { env: { LAB_BREAK: BROKEN } })
  await two.expect('first start fails', { ...setup, problem: says(BROKEN) }, { ms: 60_000, text: '#launchError' })
  await two.set('')
  await two.click('quit')
  await two.expect('back from the first start', pill)
  await two.close()

  // Older guides told people to start with the practice window.
  const three = await open('third', { args: ['--window'], settings: 'FREEDIVE_START=window\nSKYDIVE_START=window\n' })
  await three.expect('old setting', pill, { ms: 60_000 })
  await three.close()
} catch (error) {
  result('the whole way', error.stack)
}
say(failed ? `RESULT all: FAILED (${failed})` : 'RESULT all: passed')
process.exit(failed ? 1 : 0)
