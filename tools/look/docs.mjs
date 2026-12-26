// The pictures in the guides: node tools/look/docs.mjs [folder] [names]
// They show the real pill page with made-up requests, never a real screen.
import { chromium } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { start } from './serve.mjs'

const [folder = 'docs/media', only = ''] = process.argv.slice(2)
const wanted = (name) => !only || only.split(',').includes(name)
await mkdir(folder, { recursive: true })
const server = await start()
const origin = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const problems = []

async function open(state, width, height, scale = 2, from = browser) {
  const page = await from.newPage({ viewport: { width, height }, deviceScaleFactor: scale })
  page.on('pageerror', (e) => problems.push(state + ': ' + e.message))
  await page.addInitScript(() => (window.LOOK_LEVEL = undefined))
  await page.goto(`${origin}/new/ui/index.html?lang=${state.endsWith('zh') ? 'zh' : 'en'}&state=${state}`)
  await page.addStyleTag({ content: 'body{background:#030303!important}' })
  await page.waitForSelector('html[data-staged]', { timeout: 15000 })
  return page
}

const cards = ['ask', 'free', 'list', 'card'].flatMap((name) => [[name + '-en', 'doc' + name], [name + '-zh', 'doc' + name + 'zh']])
for (const [name, state] of cards) {
  if (!wanted(name.slice(0, -3)) && !wanted(name)) continue
  const page = await open(state, 448, 1000)
  await page.waitForTimeout(1500)
  // As much air above as at the sides.
  const top = await page.evaluate(() =>
    Math.min(...['#hub', '#pill'].map((s) => document.querySelector(s).getBoundingClientRect()).filter((r) => r.height).map((r) => r.top)),
  )
  const y = Math.floor(top - 24)
  await page.screenshot({ path: `${folder}/${name}.png`, clip: { x: 0, y, width: 448, height: 1000 - y } })
  console.log(name, 896, (1000 - y) * 2)
  await page.close()
}

if (wanted('dark')) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1.5 })
  await page.setContent(`<style>body{margin:0;height:100vh;display:grid;place-items:center;background:#1c1c1c}
    iframe{width:1120px;height:820px;border:0;border-radius:18px;box-shadow:0 0 0 1px #343434,0 24px 60px #0008}</style>
    <iframe src="${origin}/new/ui/index.html?lang=en&state=sea"></iframe>`)
  await page.frameLocator('iframe').locator('html[data-staged]').waitFor({ timeout: 15000 })
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${folder}/dark.jpg`, type: 'jpeg', quality: 90 })
  await page.close()
}

if (wanted('pill')) {
  // Its own browser: the film only gets sharp pictures from a screen that is sharp itself.
  const sharp = await chromium.launch({ channel: 'chrome', headless: true, args: ['--force-device-scale-factor=2'] })
  const page = await open('docpill', 720, 270, 2, sharp)
  await page.evaluate(() => {
    const arrow = document.createElement('div')
    arrow.id = 'arrow'
    arrow.innerHTML = '<svg width="20" height="26" viewBox="0 0 20 26"><path d="M2 2v18l4.6-4.2 3 7 3.2-1.4-3-6.8H16z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'
    arrow.style.cssText = 'position:fixed;left:0;top:0;z-index:99;pointer-events:none;translate:560px 40px'
    document.body.append(arrow)
    document.activeElement?.blur()
    window.point = (x, y, ms) =>
      arrow.animate([{}, { translate: `${x}px ${y}px` }], { duration: ms, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }).finished
    window.pointAt = (selector, ms) => {
      const r = document.querySelector(selector).getBoundingClientRect()
      return point(r.x + r.width / 2 - 2, r.y + r.height / 2 - 2, ms)
    }
  })
  await page.waitForTimeout(700)
  console.log(await page.evaluate(async () => {
    await perform([[0, 'send', 'pill', { hover: true }]])
    await new Promise((r) => setTimeout(r, 700))
    const { scrollWidth, clientWidth } = document.querySelector('#scope')
    await perform([[0, 'send', 'pill', { hover: false }]])
    await new Promise((r) => setTimeout(r, 1500))
    return `scope ${scrollWidth} in ${clientWidth}`
  }))
  const cdp = await page.context().newCDPSession(page)
  const frames = []
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    frames.push([metadata.timestamp, Buffer.from(data, 'base64')])
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', { format: 'png', maxWidth: 1440, maxHeight: 540 })
  const from = Date.now() / 1000
  await page.evaluate(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const say = (state) => perform([[0, 'send', 'state', state]])
    await wait(500)
    await pointAt('#pill', 800)
    await perform([[60, 'send', 'pill', { hover: true }]])
    await wait(1000)
    await pointAt('#mic', 650)
    await wait(150)
    await perform([[0, 'send', 'voiceToggle']])
    await wait(200)
    point(590, 70, 900)
    await perform([[400, 'send', 'pill', { hover: false }]])
    await wait(700)
    await perform([[0, 'words', 'open the budget sheet and add a total']])
    await wait(300)
    await perform([[0, 'send', 'transcript', { text: 'open the budget sheet and add a total', final: true }]])
    await say({ phase: 'thinking', text: 'open the budget sheet and add a total', compactVoice: true })
    await wait(1700)
    await say({ phase: 'running', text: '点击 “Budget 2027”' })
    await wait(1700)
    await say({ phase: 'review', id: 5, text: '点击 “Send”', review: 'This sends the sheet to Finance.' })
    await wait(1100)
    await pointAt('#allow', 800)
    await wait(450)
    await say({ phase: 'running', text: '点击 “Send”' })
    await wait(200)
    point(590, 70, 900)
    await wait(1300)
    await perform([[0, 'send', 'endMic']])
    await say({ phase: 'done', text: 'Added a total of 4,280 and sent the sheet.' })
    await wait(2400)
    await say({ phase: 'idle' })
    await wait(1200)
  })
  const to = Date.now() / 1000
  await cdp.send('Page.stopScreencast')
  const dir = '/tmp/fd/frames'
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
  // Even steps of 1/25 s, each with the newest picture of that moment.
  const count = Math.round((to - from) * 25)
  for (let i = 0, at = 0; i < count; i++) {
    while (at + 1 < frames.length && frames[at + 1][0] <= from + i / 25) at++
    await writeFile(`${dir}/${String(i).padStart(4, '0')}.png`, frames[at][1])
  }
  console.log('pill', frames.length, 'pictures,', (count / 25).toFixed(1), 's')
  await sharp.close()
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '25', '-i', `${dir}/%04d.png`, '-filter_complex',
    '[0:v]split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-loop', '0', `${folder}/pill.gif`])
}
if (problems.length) console.log('PROBLEMS', problems)
await browser.close()
server.close()
