import { chromium } from 'playwright-core'
import { start } from './demo.mjs'
import { checkIncrementalUI } from './check-incremental-ui.mjs'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const standalone = process.env.FREEDIVE_TEST_URL || pathToFileURL(resolve('out/free-dive.html')).href
const server = start(0)
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH })
const failures = []
try {
  for (const path of ['/.env', '/desktop/config.mjs', '/.git/config', '/package.json', '/%2e%2e/.env']) {
    assert.equal((await fetch(origin + path)).status, 404)
  }
  const checkPage = async (url, lang, width, height) => {
    if (url.startsWith('file:') && !existsSync('out/free-dive.html'))
      throw Error('Run npm run build:demo first')
    const page = await browser.newPage({ viewport: { width, height }, locale: lang })
    page.on('console', (m) => {
      if (m.type() === 'error') failures.push(m.text().slice(0, 150))
    })
    page.on('pageerror', (e) => failures.push(e.message))
    const $ = (selector) => page.locator(selector)
    const wait = async (phase) =>
      page.waitForFunction((p) => document.querySelector('#feedback').dataset.phase === p, phase, {
        timeout: 4000,
      })
    await page.goto(url + '?lang=' + lang)
    await page.waitForSelector('body[data-ready=yes]', { timeout: 5000 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert(await $('#launch').isHidden())
    assert(await $('#home').isHidden())
    assert(await $('#launchSettings').isHidden())
    if (process.env.FREEDIVE_SCREENSHOTS)
      await page.screenshot({ path: process.env.FREEDIVE_SCREENSHOTS + '/ui-' + lang + width + '.png' })
    await $('#prompt').fill('draft')
    await $('#runDemo').click()
    await wait('done')
    assert.equal(await $('#title').inputValue(), 'Golden Hour')
    assert.equal(await $('#ink ellipse').count(), 1)
    assert.equal(await $('#prompt').inputValue(), 'draft')
    await $('#prompt').fill('')
    await $('#dismiss').click()
    await $('#reset').click()
    assert.equal(await $('#ink ellipse').count(), 0)
    await $('#ideas button').first().click()
    await wait('done')
    assert.equal(await $('.poster').getAttribute('data-theme'), 'dusk')
    await $('#runSummary').click()
    assert.equal(await $('#workflow').isVisible(), true)
    assert.equal(
      await $('#runSummary')
        .innerText()
        .then((t) => t.includes('tokens')),
      false,
    )
    await $('#dismiss').click()
    await $('#ideas button').nth(1).click()
    await wait('done')
    assert.equal(await $('#title').inputValue(), 'Cloud Nine')
    await $('#dismiss').click()
    await $('#ideas button').last().click()
    await $('#ink ellipse').waitFor({ timeout: 2000 })
    await $('#prompt').fill('draw green arrow 200,450 720,280')
    await $('#prompt').press('Enter')
    await $('#ink polyline').waitFor({ timeout: 2000 })
    await $('#scene').hover()
    assert.equal(await $('#ink .dismiss').count(), 2)
    await $('#ink .annotation .dismiss').first().click()
    assert.equal(await $('#ink ellipse').count(), 0)
    assert.equal(await $('#ink polyline').count(), 1)
    await $('#clear').click()
    assert.equal(await $('#ink .annotation').count(), 0)
    // Auto-clicks should never target an annotation's close button.
    await $('#prompt').fill('arrow 500,500 to 700,700 then click 500,500')
    await $('#prompt').press('Enter')
    await page.waitForFunction(() =>
      ['error', 'done'].includes(document.querySelector('#feedback').dataset.phase),
    )
    assert.equal(await $('#ink polyline').count(), 1)
    await $('#clear').click()
    if (url !== standalone) {
      assert.equal(
        await page.evaluate(async () => {
          const { ink } = await import('/ui/ink.mjs')
          const overlay = document.createElement('div')
          const action = { name: 'mark', shape: 'circle', width: 100, height: 100, x: 500, y: 500 }
          ink(overlay, action)
          overlay.setAttribute('data-dismissible', '')
          ink(overlay, { ...action, preview: true })
          return overlay.querySelectorAll('button').length
        }),
        0,
      )
    }
    await $('#openStudio').click()
    await $('#studioPrompt').press('Escape')
    await $('#moonStudio').waitFor({ state: 'hidden', timeout: 2000 })
    await $('#prompt').fill('draft text')
    await $('#prompt').press('Escape')
    assert.equal(await $('#prompt').inputValue(), '')
    await $('#prompt').fill('wait 1200; use forest')
    await $('#prompt').press('Enter')
    await wait('running')
    await page.mouse.move(width * 0.42, 250)
    await wait('paused')
    await $('#prompt').focus()
    await $('#prompt').press('Enter')
    await wait('done')
    assert.equal(await $('.poster').getAttribute('data-theme'), 'forest')
    await $('#prompt').fill('wait 1200; use sunset')
    await $('#prompt').press('Enter')
    await wait('running')
    await $('#stop').click()
    await wait('idle')
    assert.equal(await $('.poster').getAttribute('data-theme'), 'forest')
    await $('#config').click()
    await $('#guide').check()
    await $('#apply').click()
    await $('#prompt').fill('use sunset')
    await $('#prompt').press('Enter')
    await wait('error')
    assert.equal(await $('.poster').getAttribute('data-theme'), 'forest')
    await $('#language').click()
    const otherLang = lang.startsWith('zh') ? 'en' : 'zh-CN'
    await page.waitForFunction(
      (l) => document.documentElement.lang === l && document.body.dataset.ready === 'yes',
      otherLang,
      { timeout: 5000 },
    )
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    console.log(lang, width, url === standalone ? 'standalone' : 'dev server', 'OK')
    await page.close()
  }
  // FreeDive is dark on every computer.
  const checkDark = async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'light' })
    page.on('pageerror', (e) => failures.push(e.message))
    await page.goto(standalone + '?lang=en')
    await page.waitForSelector('body[data-ready=yes]', { timeout: 5000 })
    const look = await page.evaluate(() => {
      const { backgroundColor, color, colorScheme } = getComputedStyle(document.querySelector('main'))
      return [backgroundColor, color, colorScheme]
    })
    assert.deepEqual(look, ['rgb(11, 17, 30)', 'rgb(238, 243, 252)', 'dark'])
    console.log('dark OK')
    await page.close()
  }
  // The window comes if the pill cannot open. It says why without scrolling.
  const checkReason = async () => {
    const page = await browser.newPage({ viewport: { width: 900, height: 640 } })
    page.on('pageerror', (e) => failures.push(e.message))
    await page.addInitScript(() => {
      const settings = { mode: 'local', desktop: false, speed: 'normal' }
      const caps = { settings, connection: { source: 'default' }, start: 'pill', pillFirst: true }
      window.sky = {
        listen() {},
        async call(op) {
          if (op === 'openPill') throw Error('无法连接 X11 显示器')
          if (op === 'boot') return caps
        },
      }
    })
    await page.goto(origin + '/ui/index.html?lang=en')
    const reason = page.locator('#launchError')
    await reason.waitFor()
    assert.equal(await reason.innerText(), 'Could not connect to the X11 display.')
    const seen = await reason.evaluate((e) => {
      const { x, y, width, height } = e.getBoundingClientRect()
      return document.elementFromPoint(x + width / 2, y + height / 2) === e
    })
    assert(seen, 'The reason is not in view')
    console.log('reason OK')
    await page.close()
  }
  // A click means the button it hits, also right after the pointer has come.
  const checkClicks = async () => {
    const viewport = { width: 448, height: 700 }
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce' })
    page.on('pageerror', (e) => failures.push(e.message))
    await page.addInitScript(() => {
      localStorage.setItem('met', 'yes')
      const settings = { mode: 'local', desktop: false, speed: 'normal' }
      const caps = { settings, connection: { source: 'default' }, start: 'pill', pillFirst: true }
      window.calls = []
      window.sky = {
        listen: (callback) => (window.receive = callback),
        async call(op, data) {
          if (op !== 'layout') window.calls.push(data ? { op, ...data } : { op })
          if (op === 'openPill') window.receive('configured', { ...settings, desktop: true })
          if (op === 'boot') return caps
        },
      }
    })
    await page.goto(origin + '/ui/index.html?lang=en')
    const pill = page.locator('#pill')
    const view = (name) => pill.and(page.locator(`[data-view=${name}]`)).waitFor({ timeout: 3000 })
    const emit = (op, data) => page.evaluate(([op, data]) => window.receive(op, data), [op, data])
    const come = async (selector) => {
      await emit('pill', { hover: false })
      await page.waitForTimeout(450)
      await page.locator(selector).hover()
      await emit('pill', { hover: true })
    }
    const press = async () => {
      await page.evaluate(() => (window.calls.length = 0))
      await page.mouse.down()
      await page.mouse.up()
      return page.evaluate(() => window.calls)
    }
    await view('rest')
    for (const accept of [true, false]) {
      await emit('state', { phase: 'review', id: 5, text: 'Press Control+S', review: 'Check the window.' })
      await page.locator('#allow:enabled').waitFor()
      await come(accept ? '#allow' : '#deny')
      await page.waitForTimeout(250)
      assert.deepEqual(await press(), [{ op: 'review', id: 5, accept }])
    }
    await emit('state', { phase: 'running', text: 'Pressing Control+S' })
    await come('#stop')
    await page.waitForTimeout(250)
    assert.deepEqual(await press(), [{ op: 'stop' }])
    // Only the resting pill opens under the pointer. That click is for the pill.
    await emit('state', { phase: 'idle' })
    await emit('pill', { hover: false })
    await view('rest')
    await come('#config')
    await view('bar')
    assert.deepEqual(await press(), [])
    assert.equal(await page.evaluate(() => document.activeElement.id), 'prompt')
    assert(await page.locator('#settings').isHidden())
    console.log('clicks OK')
    await page.close()
  }
  // Each check has a page of its own, so several can run side by side. Half of
  // the processor stays free, because the pages wait for real animations.
  const checks = [
    () => checkPage(origin + '/ui/index.html', 'zh-CN', 1100, 800),
    () => checkPage(standalone, 'en', 1120, 820),
    () => checkPage(standalone, 'zh', 390, 844),
    () => checkPage(standalone, 'en', 390, 844),
    checkDark,
    checkReason,
    checkClicks,
    () => checkIncrementalUI(browser, origin, 'en'),
    () => checkIncrementalUI(browser, origin, 'zh'),
  ]
  const worker = async () => {
    for (let next = checks.shift(); next; next = checks.shift()) await next()
  }
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() >> 1) }, worker))
  assert.deepEqual(failures, [])
} finally {
  await browser.close()
  server.close()
}
