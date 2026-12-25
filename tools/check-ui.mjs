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
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).opacity), '1')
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
    // Only the address can ask for the other language.
    const other = lang.startsWith('zh') ? 'en' : 'zh-CN'
    await page.goto(url + '?lang=' + other)
    await page.waitForSelector(`html[lang="${other}"] body[data-ready=yes]`)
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
    assert.deepEqual(look, ['rgb(3, 3, 3)', 'rgb(208, 208, 208)', 'dark'])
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
      const drawn = getComputedStyle(document.body).opacity === '1'
      return drawn && document.elementFromPoint(x + width / 2, y + height / 2) === e
    })
    assert(seen, 'The reason is not in view')
    console.log('reason OK')
    await page.close()
  }
  // A click means the button it hits, also right after the pointer has come.
  // The pill alone, with a main process that only writes down what it is asked.
  const openPill = async (lang = 'en', { stored, forcedColors = 'none', ...more } = {}) => {
    const viewport = { width: 448, height: 700 }
    const page = await browser.newPage({ viewport, reducedMotion: 'reduce', forcedColors })
    page.on('pageerror', (e) => failures.push(e.message))
    // No check opens a real microphone.
    await page.route('**/ui/media.mjs', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: 'export async function openMic(){if(window.noMic)throw Error(window.noMic);return true} export function endMic(){}',
      }),
    )
    await page.addInitScript(({ stored, more }) => {
      for (const [key, value] of Object.entries({ met: 'yes', ...stored })) localStorage.setItem(key, value)
      const settings = { mode: 'local', desktop: false, speed: 'normal' }
      const caps = { settings, connection: { source: 'default' }, start: 'pill', pillFirst: true, ...more }
      window.calls = []
      window.replies = {}
      window.sky = {
        listen: (callback) => (window.receive = callback),
        async call(op, data) {
          if (op !== 'layout')
            window.calls.push(data === undefined ? { op } : typeof data === 'object' ? { op, ...data } : { op, data })
          if (op === 'openPill' || op === 'openWindow') window.before = getComputedStyle(document.body).opacity
          if (op === 'openPill') window.receive('configured', { ...settings, desktop: true })
          if (op === 'openWindow') return caps
          if (op === 'configure' && window.broken) throw Error(window.broken)
          if (op === 'approveList' || op === 'onlyRisky') return data ? window.lacks : ''
          if (op === 'mic') return data ? 16000 : window.receive('endMic')
          if (op === 'installVoice') return { voice: window.download }
          if (op === 'boot') return caps
          return window.replies[op]?.(data, caps)
        },
      }
    }, { stored, more })
    await page.goto(origin + '/ui/index.html?lang=' + lang)
    const pill = page.locator('#pill')
    const view = (name) => pill.and(page.locator(`[data-view=${name}]`)).waitFor({ timeout: 3000 })
    const emit = (op, data) => page.evaluate(([op, data]) => window.receive(op, data), [op, data])
    // The calls since the last time.
    const calls = () => page.evaluate(() => window.calls.splice(0))
    await view('rest')
    return { page, view, emit, calls }
  }
  // The page and the pill share one window. While it changes its shape, nothing is drawn.
  const checkBlank = async () => {
    const { page, emit } = await openPill()
    const opacity = () => page.evaluate(() => getComputedStyle(document.body).opacity)
    const both = async () => [await page.evaluate(() => window.before), await opacity()]
    const pill = { mode: 'local', desktop: true, speed: 'normal' }
    assert.deepEqual(await both(), ['0', '1'], 'nothing before the first pill')
    await emit('veil')
    assert.equal(await opacity(), '0')
    await emit('configured', pill)
    assert.equal(await opacity(), '1')
    // It goes out of sight. Whatever comes next, the pill or a problem, can be seen.
    const hide = async () => {
      for (const [op, data] of [['veil'], ['configured', { ...pill, desktop: false }], ['veil']]) await emit(op, data)
      assert.equal(await opacity(), '0')
    }
    await hide()
    await emit('configured', pill)
    assert.equal(await opacity(), '1')
    await hide()
    await emit('error', '已紧急停止')
    assert.equal(await opacity(), '1')
    // The page asks for the large window itself.
    await emit('configured', pill)
    await page.evaluate(() => (window.before = ''))
    await emit('hub')
    await page.locator('#hubUse').click()
    await page.locator('#hubOther').click()
    await page.locator('#launch').waitFor()
    assert.deepEqual(await both(), ['0', '1'], 'nothing before the large window')
    console.log('nothing squeezed OK')
    await page.close()
  }
  // The large window of the app has the page for the setup, and nothing to practise on.
  const checkSetup = async () => {
    const { page, emit } = await openPill('en', { connection: { source: 'default', canPersist: true } })
    const $ = (selector) => page.locator(selector)
    const take = async (name) => {
      const folder = process.env.FREEDIVE_SCREENSHOTS
      if (folder) await page.screenshot({ path: folder + '/' + name + '.png' })
    }
    const seen = (selector) =>
      $(selector).evaluate((e) => {
        const { x, y, width, height } = e.getBoundingClientRect()
        return e.contains(document.elementFromPoint(x + width / 2, y + height / 2))
      })
    await emit('hub')
    await $('#hub').waitFor()
    assert.deepEqual(await $('.hubFoot button').allInnerTexts(), ['All settings', 'Quit FreeDive'])
    await take('setup-card')
    // The pill has the desktop already, so a change in its settings is only applied.
    await $('#hubMore').click()
    assert.equal(await $('#apply').innerText(), 'Apply')
    await page.keyboard.press('Escape')
    await emit('hub')
    await $('#hubUse').click()
    await $('#hubOther').click()
    // The app gives the page a window of this size.
    await page.setViewportSize({ width: 680, height: 920 })
    await emit('configured', { mode: 'local', desktop: false, speed: 'normal' })
    await $('#launch').waitFor()
    for (const gone of ['.poster', '#launchPractice', '#home', '#hub'])
      assert.equal(await $(gone).isVisible(), false, gone)
    await take('setup-page')
    // How much of the page is out of view, and how far its foot is from the text and from the edge.
    const room = () =>
      $('#launch').evaluate((e) => {
        const box = (selector) => document.querySelector(selector).getBoundingClientRect()
        const foot = box('.launchAction')
        return {
          hidden: e.scrollHeight - e.clientHeight,
          text: foot.top - box('#launchDisclosure').bottom,
          edge: innerHeight - foot.bottom,
        }
      })
    // The whole page fits, also with a service that needs a key and the name of a model.
    for (const service of ['openai', 'deepseek']) {
      await $('#launchProvider').selectOption(service)
      const { hidden, text } = await room()
      assert.equal(hidden, 0, `${service}: ${hidden} px of the page are out of view`)
      assert(text > 21, `${service}: the soft edge of the foot lies over the text`)
    }
    // In a small window the text scrolls. The button and the way for AI apps stay, and no cut
    // line of text shows below them.
    for (const height of [700, 620]) {
      await page.setViewportSize({ width: 680, height })
      for (const end of [false, true]) {
        await $('#launch').evaluate((e, end) => (e.scrollTop = end ? e.scrollHeight : 0), end)
        const { text, edge } = await room()
        assert(edge >= 0 && edge < 2, `The foot ends ${edge} px above the edge, ${height} px high`)
        assert(!end || text > 21, `The end of the text is ${text} px above the foot, ${height} px high`)
        for (const stays of ['#launchStart', '#launchAgents']) assert(await seen(stays), `${stays} is not in view`)
        if (!end) await take('setup-' + height)
      }
      // The keyboard brings out what lies behind the foot.
      await $('#launchPrelocate').blur()
      await $('#launch').evaluate((e) => (e.scrollTop = 0))
      assert.equal(await seen('#launchPrelocate'), false)
      await $('#launchPrelocate').focus()
      assert(await seen('#launchPrelocate'), `The switch stays behind the foot, ${height} px high`)
    }
    await page.setViewportSize({ width: 680, height: 920 })
    // What goes wrong is said here, in view.
    const reason = $('#launchError')
    await emit('error', '无法监测本机输入，已停止控制')
    await reason.waitFor()
    assert.equal(await reason.innerText(), 'Could not watch local input. Desktop control stopped.')
    assert(await seen('#launchError'), 'The problem is not in view')
    await take('setup-problem')
    await $('#launchSettings').click()
    await $('#settings').waitFor()
    assert.equal(await $('#targetBox').isVisible(), false)
    assert.equal(await $('#target').inputValue(), 'desktop')
    assert.equal(await $('#apply').innerText(), 'Enable desktop')
    await take('setup-settings')
    await page.evaluate(() => (window.broken = '无法连接 X11 显示器'))
    await $('#apply').click()
    await $('#settings').waitFor({ state: 'hidden' })
    assert.equal(await reason.innerText(), 'Could not connect to the X11 display.')
    assert(await seen('#launchError'), 'The problem is not in view')
    console.log('setup OK')
    await page.close()
  }
  const checkClicks = async () => {
    const { page, view, emit } = await openPill()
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
  // One yes for a whole list of steps: the question, and the switches for it.
  const checkList = async () => {
    const { page, view, emit, calls } = await openPill()
    const $ = (selector) => page.locator(selector)
    const switches = async () => (await calls()).filter((o) => o.op === 'approveList').map((o) => o.data)
    const before = await calls()
    const first = (op) => before.findIndex((o) => o.op === op)
    assert.deepEqual(before[first('approveList')], { op: 'approveList', data: false })
    assert(first('approveList') < first('openPill'), 'the pill has to start with the right setting')

    const long = 'A first line\nand ' + 'a long text '.repeat(40)
    const steps = [
      { text: '点击 “Name”', asks: false, x: 200, y: 300 },
      { text: '输入 “' + long + '”', asks: false },
      { text: '按下 enter', asks: true },
      ...Array.from({ length: 5 }, (_, i) => ({ text: `点击 (${i + 1}, 1)`, asks: i > 3, x: i + 1, y: 1 })),
    ]
    const question = { phase: 'review', text: '执行这 8 步？', review: '' }
    await emit('state', { ...question, id: 7, steps, agent: 'Claude' })
    await $('#allow:enabled').waitFor()
    assert.equal(await $('#status').innerText(), 'Claude  ·  Do these 8 steps?')
    assert.equal(await $('#allow').innerText(), 'Approve all')
    assert(await $('#why').isHidden())
    const lines = await $('#steps li').allInnerTexts()
    assert.equal(lines.length, 8)
    assert.equal(lines[0], 'Click “Name”')
    assert(lines[1].includes(long.trim()), 'typed text has to be there in full')
    assert.match(lines[2], /^Press (Enter|Return) asks again$/)
    assert.deepEqual(
      lines.map((line) => line.endsWith('asks again')),
      steps.map((step) => step.asks),
    )
    // A long list scrolls inside the card, and shows that there is more.
    const list = $('#steps')
    const box = await list.boundingBox()
    assert(box.height < 240)
    await $('#steps[data-below]:not([data-above])').waitFor()
    await list.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await $('#steps[data-above]:not([data-below])').waitFor()
    await calls()
    // A press there scrolls the list. It never picks up the pill.
    const drag = async (selector) => {
      await $(selector).hover({ position: { x: 100, y: 8 } })
      await page.mouse.down()
      await page.mouse.move(20, 20, { steps: 3 })
      await page.mouse.up()
      return (await calls()).filter((o) => o.op === 'drag').length
    }
    assert.equal(await drag('#steps'), 0)
    await $('#allow').click()
    assert.deepEqual(await calls(), [{ op: 'review', id: 7, accept: true }])

    // The next question can be an ordinary one again, and the next list a short one.
    await emit('state', { ...question, id: 8, text: '点击 (5, 5)', review: '可能会删除内容' })
    await $('#allow:enabled').waitFor()
    assert(await $('#steps').isHidden())
    assert.equal(await $('#why').innerText(), 'This can delete something.')
    assert.equal(await $('#allow').innerText(), 'Approve')
    await emit('state', { ...question, id: 9, text: '执行这 2 步？', steps: steps.slice(0, 1).concat(steps.slice(3, 4)) })
    await $('#allow:enabled').waitFor()
    assert.deepEqual(await $('#steps li').allInnerTexts(), ['Click “Name”', 'Click (1, 1)'])
    await $('#steps:not([data-above], [data-below])').waitFor()
    assert.equal(await drag('#steps'), 1, 'a short list has nothing to scroll, so a press moves the pill')
    await emit('state', { phase: 'idle' })

    // The switch is in the settings. There it only counts with Apply.
    const saved = () => page.evaluate(() => localStorage.getItem('approveList'))
    const apply = async (on) => {
      await emit('hub')
      assert.equal(await $('#hubLists').isVisible(), !on)
      await $('#hubMore').click()
      await $('#advanced summary').click()
      assert.equal(await $('#approveList').isChecked(), !on)
      assert(await $('#listNote').isVisible())
      await calls()
      await $('#approveList').setChecked(on)
      assert.deepEqual(await switches(), [])
      await $('#apply').click()
      const applied = await calls()
      assert.deepEqual(applied.map((o) => o.op).filter((op) => op !== 'pause'), ['approveList', 'configure'])
      assert.equal(applied.find((o) => o.op === 'approveList').data, on)
      assert.equal(await saved(), on ? 'yes' : 'no')
    }
    await apply(true)
    // Those who use it also have it in the small card. There it works at once, both ways.
    await emit('hub')
    assert(await $('#hubList').isChecked())
    await calls()
    await $('#hubList').uncheck()
    assert.deepEqual([await switches(), await saved()], [[false], 'no'])
    await $('#hubList').check()
    assert.deepEqual([await switches(), await saved()], [[true], 'yes'])
    // On a computer that lacks something for it, the note says so and leads to the guide.
    const plain = 'Sending, deleting, paying and passwords still ask every time.'
    const note = $('#hubListNote')
    assert.equal(await note.innerText(), plain)
    assert(await $('#hubListHelp').isHidden())
    await $('#hubClose').click()
    await page.evaluate(() => (window.lacks = 'reader'))
    await emit('hub')
    await $('#hubListHelp').waitFor()
    assert.match(await note.innerText(), /^This needs Tesseract, .+ FreeDive asks before each step\.$/)
    await calls()
    await $('#hubListHelp').click()
    assert.deepEqual(await calls(), [{ op: 'openHelp', data: 'lists' }])
    await $('#hubClose').click()
    await page.evaluate(() => (window.lacks = ''))
    await emit('hub')
    await $('#hubListHelp').waitFor({ state: 'hidden' })
    assert.equal(await note.innerText(), plain)
    await $('#hubClose').click()
    await apply(false)
    // Marks alone need no yes, so there is nothing to choose.
    await emit('hub')
    await $('#hubMore').click()
    await $('#advanced summary').click()
    await $('#guide').check()
    assert(await $('#listBox').isHidden())
    assert(await $('#listNote').isHidden())
    console.log('list of steps OK')
    await page.close()
  }
  // Without asking, except before risky steps: off until the user turns it on, and the
  // pill shows all the time that it is on.
  const checkAlone = async (lang) => {
    const en = lang === 'en'
    const { page, view, emit, calls } = await openPill(lang, { stored: { approveList: 'yes' }, voice: true })
    const $ = (selector) => page.locator(selector)
    const switches = async () =>
      (await calls()).filter((o) => ['approveList', 'onlyRisky'].includes(o.op)).map((o) => `${o.op} ${o.data}`)
    const saved = () => page.evaluate(() => localStorage.getItem('onlyRisky'))
    const sign = () => $('#config .alone').isVisible()
    const shot = async (name) => {
      if (!process.env.FREEDIVE_SCREENSHOTS) return
      await page.waitForTimeout(name === 'off' ? 2000 : 300)
      await page.screenshot({ path: process.env.FREEDIVE_SCREENSHOTS + '/alone-' + name + '-' + lang + '.png' })
    }
    const before = await calls()
    const first = (op) => before.findIndex((o) => o.op === op)
    assert.deepEqual(before[first('onlyRisky')], { op: 'onlyRisky', data: false })
    assert(first('onlyRisky') < first('openPill'), 'the pill has to start with the right setting')
    assert.equal(await sign(), false)

    // The switch in the small card works at once, and takes the place of the one for lists.
    const note = $('#hubAloneNote')
    const off = await (async () => {
      await emit('hub')
      return note.innerText()
    })()
    assert.match(off, en ? /^It then clicks and types by itself\. Sending, .+ still ask\./ : /仍会询问/)
    assert.equal(await $('#hubAlone').isChecked(), false)
    assert(await $('#hubLists').isVisible())
    await shot('off')
    await calls()
    await $('#hubAlone').check()
    assert.deepEqual([await switches(), await saved()], [['onlyRisky true'], 'yes'])
    assert.match(await note.innerText(), en ? /^The orange dot on the pill means this is on\./ : /橙色圆点/)
    assert(await $('#hubLists').isHidden())
    assert(await $('#hubAloneHelp').isHidden())
    assert.match(await $('#hubAppsRule').innerText(), en ? /asks before its first step, then only before risky ones/ : /第一步会先问你/)
    await shot('on')
    await $('#hubClose').click()

    // The sign is there at rest, while it is open, while it works and while it asks.
    await view('rest')
    assert(await sign())
    assert.match(await $('#config').getAttribute('title'), en ? /Ask only before risky steps$/ : /只在有风险的步骤前询问$/)
    await shot('rest')
    await emit('pill', { hover: true })
    await view('bar')
    assert(await sign())
    await shot('bar')
    await emit('pill', { hover: false })
    for (const state of [
      { phase: 'running', text: '点击 “Next”', kind: 'click', agent: 'Claude' },
      { phase: 'review', id: 5, text: '点击 “Send”', review: '可能会发送内容', agent: 'Claude' },
      { phase: 'paused', text: '已由你接管' },
      { phase: 'done', text: '已完成' },
    ]) {
      await emit('state', state)
      await page.waitForTimeout(350)
      assert(await sign(), `the sign is missing: ${state.phase}`)
      await shot(state.phase)
    }
    await emit('state', { phase: 'idle' })

    // The settings show the same. A change there counts with Apply.
    await emit('hub')
    await $('#hubMore').click()
    await $('#advanced summary').click()
    assert(await $('#onlyRisky').isChecked())
    assert(await $('#listBox').isHidden())
    const disclosure = en ? 'It clicks and types without asking, except before risky steps.' : '它会直接点击和输入，只在有风险的步骤前询问。'
    const words = () => $('#settings').innerText()
    assert((await words()).includes(disclosure))
    await $('#aloneBox').scrollIntoViewIfNeeded()
    await shot('settings')
    await calls()
    await $('#onlyRisky').uncheck()
    assert(await $('#listBox').isVisible())
    assert(!(await words()).includes(disclosure))
    assert.deepEqual([await switches(), await saved()], [[], 'yes'])
    await $('#apply').click()
    const applied = await calls()
    assert.deepEqual(applied.map((o) => o.op).filter((op) => op !== 'pause'), ['onlyRisky', 'configure'])
    assert.equal(applied.find((o) => o.op === 'onlyRisky').data, false)
    assert(!('onlyRisky' in applied.find((o) => o.op === 'configure')), 'only the switch itself may turn it on')
    assert.equal(await saved(), 'no')
    assert.equal(await sign(), false)

    // Where the screen cannot be checked, every step asks. The card says so, and no sign shows.
    await page.evaluate(() => (window.lacks = 'reader'))
    await emit('hub')
    await $('#hubAlone').check()
    await $('#hubAloneHelp').waitFor()
    assert.match(await note.innerText(), en ? /^This needs Tesseract, .+ FreeDive asks before each step\.$/ : /Tesseract/)
    assert.match(await $('#hubAppsRule').innerText(), en ? /It asks you first\.$/ : /操作前会先问你。$/)
    await shot('gap')
    await calls()
    await $('#hubAloneHelp').click()
    assert.deepEqual(await calls(), [{ op: 'openHelp', data: en ? 'lists' : 'listsZh' }])
    await $('#hubClose').click()
    assert.equal(await sign(), false)
    // What was missing is there by now, so it looks again when the card opens.
    await page.evaluate(() => (window.lacks = ''))
    await emit('hub')
    await $('#hubAloneHelp').waitFor({ state: 'hidden' })
    assert(await sign())
    // As a guide it only marks, and nothing asks.
    await $('#hubMore').click()
    await $('#advanced summary').click()
    await $('#guide').check()
    assert(await $('#aloneBox').isHidden())
    assert(await $('#aloneNote').isHidden())
    await page.keyboard.press('Escape')
    // Off works at once.
    await emit('hub')
    await calls()
    await $('#hubAlone').uncheck()
    assert.deepEqual([await switches(), await saved(), await sign()], [['onlyRisky false'], 'no', false])
    assert.equal(await note.innerText(), off)
    await page.close()

    // The next start remembers it.
    const next = await openPill(lang, { stored: { onlyRisky: 'yes' } })
    assert.deepEqual((await next.calls()).filter((o) => o.op === 'onlyRisky'), [{ op: 'onlyRisky', data: true }])
    assert(await next.page.locator('#config .alone').isVisible())
    if (en) console.log('without asking OK')
    await next.page.close()
  }
  // Hands-free: the microphone opens by itself, and only the user keeps it closed.
  const checkHandsFree = async (lang) => {
    const en = lang === 'en'
    const { page, view, emit, calls } = await openPill(lang, { stored: { handsFree: 'yes' }, voice: true })
    const $ = (selector) => page.locator(selector)
    const mics = async () => (await calls()).filter((o) => o.op === 'mic').map((o) => o.data)
    const waiting = () => $('#pill[data-view=rest][data-ear]').waitFor({ timeout: 3000 })
    const shot = async (name) => {
      if (process.env.FREEDIVE_SCREENSHOTS)
        await page.screenshot({ path: process.env.FREEDIVE_SCREENSHOTS + '/free-' + name + '-' + lang + '.png' })
    }
    await waiting()
    const before = await calls()
    const first = (op) => before.findIndex((o) => o.op === op)
    assert.deepEqual(before[first('handsFree')], { op: 'handsFree', data: true })
    assert(first('handsFree') < first('openPill'), 'the pill has to start with the right setting')
    assert.deepEqual(before.filter((o) => o.op === 'mic'), [{ op: 'mic', data: 'free' }])
    await shot('rest')

    // It opens for its name, and it rests again when nobody says more.
    await emit('pill', { awake: true })
    await view('talk')
    await emit('transcript', { text: 'scroll', final: false })
    await $('#caption').getByText('scroll').waitFor()
    await shot('awake')
    await emit('pill', { awake: false })
    await emit('transcript', { text: '', final: true })
    await waiting()
    // A click on it is as good as the name. It never closes the microphone.
    await $('#config').click()
    assert.deepEqual(await calls(), [{ op: 'wake' }])
    await emit('voiceToggle')
    assert.deepEqual(await calls(), [{ op: 'wake' }])

    // A question says how to answer it, in one line that is there in full.
    const question = { phase: 'review', review: '可能会发送内容' }
    const say = async (text) => {
      await $('#say').getByText(text, { exact: true }).waitFor()
      const fits = await $('#say').evaluate((el) => {
        const own = el.getBoundingClientRect()
        const others = ['deny', 'allow', 'why'].map((id) => document.getElementById(id).getBoundingClientRect())
        const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top + 3 || b.bottom <= a.top + 3
        return el.scrollWidth <= el.clientWidth && own.height > 10 && others.every((other) => apart(own, other))
      })
      assert(fits, `“${text}” does not fit`)
    }
    await emit('state', { ...question, id: 5, text: '点击 “Send”', word: en ? 'chocolate' : '老虎', agent: 'Claude' })
    await say(en ? 'Say “yes chocolate” or “no”.' : '说“是，老虎”或“不”。')
    await shot('word')
    await emit('state', { ...question, id: 6, text: '点击 “Next”' })
    await say(en ? 'Say “yes” or “no”.' : '说“是”或“不”。')
    await shot('question')
    // After a while a lone "yes" is for somebody else.
    await page.evaluate(() => {
      const now = performance.now.bind(performance)
      performance.now = () => now() + 15000
    })
    await emit('pill', { awake: false })
    await say(en ? 'Say “FreeDive, yes” or “no”.' : '说“FreeDive，是”或“不”。')
    await emit('state', { phase: 'paused', text: '已暂停' })
    await view('paused')
    assert.equal(await $('#prompt').getAttribute('placeholder'), en ? 'Say “FreeDive, continue”…' : '说“FreeDive，继续”…')
    await shot('paused')
    await emit('state', { phase: 'idle' })
    await waiting()

    // The microphone button closes it for good, the next click opens it.
    await emit('pill', { hover: true })
    await view('bar')
    await shot('bar')
    await calls()
    await $('#mic').click()
    await page.waitForTimeout(900)
    assert.deepEqual(await mics(), [false])
    assert.equal(await $('#pill[data-ear]').count(), 0)
    await $('#mic').click()
    await $('#pill[data-ear]').waitFor()
    assert.deepEqual(await mics(), [true])
    await emit('pill', { hover: false })
    await waiting()

    // Whatever else closes it, it opens again, but not while the settings are open.
    await emit('endMic')
    await waiting()
    assert.deepEqual(await mics(), ['free'])
    await emit('hub')
    assert(await $('#hubFree').isChecked())
    await shot('hub')
    await $('#hubMore').click()
    await page.waitForTimeout(900)
    assert.deepEqual(await mics(), [false])
    await $('#advanced summary').click()
    assert(await $('#handsFree').isChecked())
    await $('#freeBox').scrollIntoViewIfNeeded()
    await shot('settings')
    await page.keyboard.press('Escape')
    await waiting()
    assert.deepEqual(await mics(), ['free'])

    // Without a microphone it says so once, and tries again with the next one.
    await page.evaluate(() => (window.noMic = 'No microphone'))
    await emit('endMic')
    await $('#status').getByText('No microphone').waitFor()
    await page.waitForTimeout(900)
    assert.deepEqual(await mics(), ['free', false])
    await page.evaluate(() => {
      window.noMic = ''
      navigator.mediaDevices.dispatchEvent(new Event('devicechange'))
    })
    await $('#pill[data-ear]').waitFor()
    assert.deepEqual(await mics(), ['free'])

    // Off is off.
    await emit('state', { phase: 'idle' })
    await emit('hub')
    await $('#hubFree').uncheck()
    assert.deepEqual((await calls()).filter((o) => o.op === 'handsFree'), [{ op: 'handsFree', data: false }])
    assert.equal(await page.evaluate(() => localStorage.getItem('handsFree')), 'no')
    await emit('endMic')
    await page.waitForTimeout(900)
    assert.deepEqual(await mics(), [])
    await page.close()
  }
  // The switch gets the voice pack first. Without it the switch goes back.
  const checkFreeSwitch = async () => {
    const { page, emit, calls } = await openPill('en', { stored: { met: '' }, voice: false, canInstallVoice: true })
    const $ = (selector) => page.locator(selector)
    await emit('pill', { shown: true })
    await $('#hub').waitFor()
    if (process.env.FREEDIVE_SCREENSHOTS)
      await page.screenshot({ path: process.env.FREEDIVE_SCREENSHOTS + '/free-welcome.png' })
    const relevant = async () =>
      (await calls()).filter((o) => ['handsFree', 'installVoice', 'mic'].includes(o.op)).map((o) => `${o.op} ${o.data ?? ''}`.trim())
    assert.match(await $('#hubFreeNote').innerText(), /^Downloads the voice pack first \(134 MB\)/)
    await relevant()
    // `check()` would look at the switch right away, and by then it can be off again.
    await $('#hubFree').click()
    await $('#hubFree:not(:checked)').waitFor()
    assert.deepEqual(await relevant(), ['handsFree true', 'installVoice', 'handsFree false'])
    assert.match(await $('#hubVoiceNote').innerText(), /failed/i)
    await page.evaluate(() => (window.download = true))
    await $('#hubFree').click()
    await $('#pill[data-ear]').waitFor()
    assert(await $('#hubFree').isChecked())
    assert.deepEqual(await relevant(), ['handsFree true', 'installVoice', 'mic free'])
    assert.match(await $('#hubFreeNote').innerText(), /^The microphone stays open/)
    console.log('hands-free OK')
    await page.close()
  }
  // With the high contrast colours of the system, a switch is a plain box with a tick.
  const checkContrast = async () => {
    const { page, view, emit } = await openPill('en', { forcedColors: 'active', voice: true })
    const shot = async (name) => {
      if (!process.env.FREEDIVE_SCREENSHOTS) return
      await page.waitForTimeout(300)
      await page.screenshot({ path: process.env.FREEDIVE_SCREENSHOTS + '/contrast-' + name + '.png' })
    }
    const look = (selector) =>
      page.locator(selector).evaluate((box) => {
        const { width, height } = getComputedStyle(box)
        return [width, height, getComputedStyle(box, '::before').display]
      })
    await emit('hub')
    for (const on of [false, true]) {
      await page.locator('#hubAlone').setChecked(on)
      assert.deepEqual(await look('#hubAlone'), ['22px', '22px', 'none'])
      await shot(on ? 'on' : 'off')
    }
    await page.locator('#hubMore').click()
    await page.locator('#advanced summary').click()
    assert.deepEqual(await look('#onlyRisky'), ['22px', '22px', 'none'])
    await page.locator('#aloneBox').scrollIntoViewIfNeeded()
    await shot('settings')
    await page.keyboard.press('Escape')
    await emit('state', { phase: 'review', id: 5, text: '点击 “Send”', review: '可能会发送内容', agent: 'Claude' })
    await view('review')
    await shot('question')
    console.log('high contrast OK')
    await page.close()
  }

  // The free AI of this computer: its download, its start and the way back.
  const checkOwn = async (lang) => {
    const en = lang === 'en'
    const none = { name: 'Qwen3.5-4B', done: 0, total: 3.73e9, ready: false, loading: false, checking: false }
    const ready = { ...none, done: none.total, ready: true }
    // The main process of these pages: it switches the AI on and off, and forgets its files.
    const answer = (page) =>
      page.evaluate(() => {
        const settings = (on) => ({ mode: on ? 'vision' : 'local', modelSlot: on ? 'own' : 'primary', desktop: true })
        const change = (caps, more) => (window.now = { ...(window.now ?? caps), ...more })
        window.replies = {
          useOwn: (on, caps) => {
            if (window.refuse) throw Error(window.refuse)
            const own = { model: 'Qwen3.5-4B', textOnly: false, endpoint: '', local: true }
            return change(caps, { own, ownAi: window.ready, settings: settings(on) })
          },
          removeOwn: (_, caps) => change(caps, { own: undefined, ownAi: window.none, settings: settings(false) }),
          useModel: (_, caps) => change(caps, { settings: { ...settings(true), modelSlot: 'chat' } }),
        }
      })
    // What it says about the time depends on the computer.
    const platform = en ? 'darwin' : 'win32'
    const time = en ? /takes a few seconds/ : /没有较强的显卡时/
    const { page, view, emit, calls } = await openPill(lang, { ownAi: none, platform })
    const $ = (selector) => page.locator(selector)
    const own = async (status) => {
      if (status.ready) await page.evaluate((status) => (window.ready = status), status)
      await emit('own', status)
    }
    const stored = () => page.evaluate(() => ['own', 'launchPath', 'brain'].map((key) => localStorage.getItem(key)))
    const shows = async (button, note, wrong = 'no') => {
      assert.equal(await $('#hubOwnGet').innerText(), button)
      assert.match(await $('#hubOwnNote').innerText(), note)
      assert.equal(await $('#hubOwnNote').getAttribute('data-error'), wrong)
    }
    const shot = async (name, after = 0) => {
      if (!process.env.FREEDIVE_SCREENSHOTS) return
      await page.waitForTimeout(after)
      await page.screenshot({ path: process.env.FREEDIVE_SCREENSHOTS + '/own-' + name + '-' + lang + '.png' })
    }
    await answer(page)
    await page.evaluate((status) => (window.none = status), none)
    assert.equal((await calls()).find((o) => o.op === 'openPill').own, false)

    await emit('hub')
    await $('#hubOwn').scrollIntoViewIfNeeded()
    await shows(en ? 'Download · 3.7 GB' : '下载 · 3.7 GB', en ? /Free, no account/ : /免费、无需账号/)
    assert.match(await $('#hubOwnNote').innerText(), time)
    for (const id of ['Load', 'Error', 'Help', 'Remove']) assert(await $('#hubOwn' + id).isHidden(), id)
    await shot('new')
    await calls()
    await $('#hubOwnGet').click()
    assert.deepEqual(await calls(), [{ op: 'installOwn' }])

    // The download can stop and go on, and a problem names itself.
    await own({ ...none, loading: true, done: 1.2e9 })
    await shows(en ? 'Stop' : '停止下载', en ? /^It starts by itself when it is ready/ : /^准备好后会自动启用/)
    assert.equal(await $('#hubOwnDone').innerText(), '1.2 / 3.7 GB')
    assert(Math.abs((await $('#hubOwnBar').evaluate((bar) => bar.position)) - 1.2 / 3.73) < 0.001)
    assert(await $('#hubOwnRemove').isHidden())
    await shot('loading')
    await $('#hubOwnGet').click()
    assert.deepEqual(await calls(), [{ op: 'stopOwn' }])
    await own({ ...none, done: 1.2e9, problem: 'network' })
    await shows(en ? 'Continue' : '继续下载', en ? /^The download stopped/ : /^下载中断/, 'yes')
    await shot('problem')
    await own({ ...none, done: 1.2e9, problem: 'runtime' })
    await $('#hubOwnHelp').click()
    assert.deepEqual(await calls(), [{ op: 'openHelp', data: 'runtime' }])
    await own({ ...none, done: 2e7, problem: 'slow' })
    await shows(en ? 'Continue' : '继续下载', en ? /no graphics chip/ : /没有它能使用的显卡/, 'yes')
    await own({ ...none, loading: true, checking: true, done: none.total })
    assert.equal(await $('#hubOwnDone').innerText(), en ? 'Checking…' : '正在校验…')

    // It starts by itself, but never in the middle of something.
    await emit('state', { phase: 'running', text: '点击 “Save”' })
    await calls()
    await own(ready)
    await emit('state', { phase: 'idle' })
    await emit('hub')
    await shows(en ? 'Use it' : '使用', en ? /Free, no account/ : /免费、无需账号/)
    assert.deepEqual((await calls()).filter((o) => o.op === 'useOwn'), [])
    await own({ ...none, loading: true, checking: true, done: none.total })
    await $('#hubClose').click()
    await calls()
    await own(ready)
    await $('#status').getByText(en ? 'Your free AI is ready' : '本机 AI 已就绪').waitFor()
    await shot('ready', 500)
    assert.deepEqual((await calls()).filter((o) => o.op === 'useOwn'), [{ op: 'useOwn', data: true }])
    // No service has got a yes for pictures by that.
    assert.deepEqual(await stored(), ['yes', 'none', null])
    await emit('hub')
    await $('#hubOwn').scrollIntoViewIfNeeded()
    await shows(en ? 'Turn off' : '停用', en ? /check the result/ : /请检查结果/)
    assert.match(await $('#hubOwnNote').innerText(), time)
    assert.equal(await $('#hubKeyTitle').innerText(), en ? 'Or use your own AI model' : '或使用自己的 AI 模型')
    await shot('on')

    // All settings know it too. It has no Dual mode, and no click goes without a question.
    await $('#hubMore').click()
    await $('#advanced summary').click()
    assert.equal(await $('#mode').inputValue(), 'own')
    assert.match(await $('#notice').innerText(), en ? /Everything stays on this computer\./ : /所有内容都留在本机。/)
    assert.match(await $('#notice').innerText(), time)
    for (const id of ['#brainBox', '#incrementalBox']) assert(await $(id).isHidden(), id)
    await shot('settings')
    await calls()
    await $('#apply').click()
    const applied = (await calls()).find((o) => o.op === 'configure')
    assert.deepEqual([applied.mode, applied.modelSlot, applied.brain], ['vision', 'own', 'single'])
    assert.deepEqual(await stored(), ['yes', 'none', null])

    // Off again, and gone after a second click.
    await emit('hub')
    await calls()
    await $('#hubOwnGet').click()
    await shows(en ? 'Use it' : '使用', en ? /Free, no account/ : /免费、无需账号/)
    assert.deepEqual(await stored(), [null, 'none', null])
    await $('#hubOwnRemove').click()
    assert.equal(await $('#hubOwnRemove').innerText(), en ? 'Click again to remove it' : '再次点击即可删除')
    assert.deepEqual((await calls()).map((o) => o.op).filter((op) => op.endsWith('Own')), ['useOwn'])
    await $('#hubOwnRemove').click()
    await shows(en ? 'Download · 3.7 GB' : '下载 · 3.7 GB', en ? /Free, no account/ : /免费、无需账号/)
    assert.deepEqual((await calls()).map((o) => o.op).filter((op) => op.endsWith('Own')), ['removeOwn'])

    // It says why this computer cannot have it. Only the disk can change.
    await own({ ...none, gap: 'memory' })
    assert(await $('#hubOwnGet').isHidden())
    assert.match(await $('#hubOwnNote').innerText(), /12 GB/)
    await shot('memory')
    await own({ ...none, gap: 'disk' })
    await shows(en ? 'Download · 3.7 GB' : '下载 · 3.7 GB', /4\.8 GB/)
    await page.close()

    // At the next start it comes back, and a service of one's own takes its place.
    const next = await openPill(lang, { stored: { own: 'yes', launchPath: 'none' }, ownAi: ready, defaultVisionSlot: 'chat', chat: { model: 'a model', endpoint: 'https://example.com/v1' } })
    assert.equal((await next.calls()).find((o) => o.op === 'openPill').own, true)
    await answer(next.page)
    await next.emit('hub')
    await next.page.locator('#hubUse').click()
    assert.deepEqual(
      await next.page.evaluate(() => ['own', 'launchPath'].map((key) => localStorage.getItem(key))),
      [null, null],
    )
    if (en) console.log('free AI OK')
    await next.page.close()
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
    checkBlank,
    checkSetup,
    checkClicks,
    checkList,
    () => checkAlone('en'),
    () => checkAlone('zh'),
    () => checkHandsFree('en'),
    () => checkHandsFree('zh'),
    checkFreeSwitch,
    checkContrast,
    () => checkOwn('en'),
    () => checkOwn('zh'),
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
