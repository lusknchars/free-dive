// Usage: node tools/check-installed.mjs <folder with the built files> <folder for pictures>
// Installs FreeDive as an AI app does, lets an AI app open it, presses the
// buttons in the pill with the real pointer, types into a real editor and saves
// pictures of the screen. All of that changes the computer, so it only runs on a
// throwaway one, such as a CI runner.
import assert from 'node:assert/strict'
import { execFile, fork, spawn } from 'node:child_process'
import { appendFileSync, createReadStream, existsSync, mkdirSync, mkdtempSync } from 'node:fs'
import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { _electron } from 'playwright-core'
import { answerFile, bridgeFile, readAnswer } from '../desktop/agents.mjs'
import { tesseractLanguages } from '../desktop/doctor.mjs'
import { createLauncher, pause, userData } from '../desktop/launcher.mjs'
import { openMac } from '../desktop/macos.mjs'
import { matchingLabels, readBoxes, recognize } from '../desktop/ocr.mjs'
import { SystemOcr } from '../desktop/system-ocr.mjs'
import { openWindows } from '../desktop/windows.mjs'
import { openX11 } from '../desktop/x11.mjs'
import { toPoint } from '../src/actions.mjs'
import { english } from '../ui/words.mjs'
import { mcpFiles, unpack } from './build-mcp.mjs'
import { manifest, sha256 } from './stage-app.mjs'

if (!process.env.CI)
  throw Error('This installs FreeDive and moves the pointer. Only run it on a throwaway computer, with CI=1.')
const [files, pictures] = process.argv.slice(2).map((path) => resolve(path))
if (!pictures) throw Error('Expected the folder with the built files and a folder for the pictures')
mkdirSync(pictures, { recursive: true })
const mac = process.platform === 'darwin'
const windows = process.platform === 'win32'
const exec = promisify(execFile)
if (windows) {
  const user = createRequire(import.meta.url)('koffi').load('user32.dll')
  const told = user.func('int SetProcessDpiAwarenessContext(intptr_t)')(-4) // for each display, version 2
  const size = user.func('int GetSystemMetrics(int)')
  console.log(`RESULT real pixels ${told ? 'yes' : 'no'}: ${size(0)} x ${size(1)}`)
}
const { version } = manifest
const installer = mac
  ? `FreeDive-${version}-mac-${process.arch}.dmg`
  : windows
    ? `FreeDive-${version}-windows-${process.arch}.exe`
    : `free-dive_${version}_${{ x64: 'amd64', arm64: 'arm64' }[process.arch]}.deb`
const work = mkdtempSync(join(tmpdir(), 'free-dive-check-'))
const began = Date.now()
const say = (text) => console.log(`${((Date.now() - began) / 1000).toFixed(1).padStart(6)} s  ${text}`)

async function until(what, test, ms = 20_000) {
  for (const end = Date.now() + ms; ; await pause(100)) {
    const value = await test()
    if (value) return value
    if (Date.now() > end) throw Error('Timed out: ' + what)
  }
}

// The whole screen, with see-through windows such as the pill.
const SHOT = `param($path)
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System; using System.Drawing; using System.Runtime.InteropServices;
public static class Shot {
  [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr window);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
  [DllImport("gdi32.dll")] static extern bool BitBlt(IntPtr to, int x, int y, int w, int h, IntPtr from, int fx, int fy, int how);
  public static void Save(string path) {
    int w = GetSystemMetrics(0), h = GetSystemMetrics(1);
    using (var image = new Bitmap(w, h)) {
      using (var g = Graphics.FromImage(image)) {
        IntPtr to = g.GetHdc();
        BitBlt(to, 0, 0, w, h, GetDC(IntPtr.Zero), 0, 0, 0x40CC0020);
        g.ReleaseHdc(to);
      }
      image.Save(path);
    }
  }
}
"@
[Shot]::Save($path)
`
async function shoot(path) {
  const script = join(work, 'shot.ps1')
  if (mac) await exec('/usr/sbin/screencapture', ['-x', path])
  else if (windows) {
    writeFileSync(script, SHOT)
    await exec('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, path])
  } else await exec('import', ['-window', 'root', path])
}
let count = 0
async function picture(name) {
  const path = join(pictures, `${String(++count).padStart(2, '0')}-${name}.png`)
  try {
    await shoot(path)
    say(`picture ${name}`)
  } catch (error) {
    say(`no picture ${name}: ${error.message}`) // Only for people to look at.
  }
}

// Moves and presses with the code FreeDive uses for its own clicks. The pill
// takes them for the user's, because they come from another program.
let scale = 1
function pointer() {
  const physical = ({ x, y }) => ({ x: Math.round(x * scale), y: Math.round(y * scale) })
  if (windows) return openWindows({ screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), dipToScreenPoint: physical } })
  if (mac) return openMac({ systemPreferences: { isTrustedAccessibilityClient: () => true }, screen: null })
  return openX11({ clipboard: null }, { scaleFactor: scale })
}
async function point({ x, y }, press = false) {
  const hand = pointer()
  try {
    hand.move({ x: x - 30, y })
    await pause(150)
    hand.move({ x, y })
    // People press sooner than they look around.
    await pause(press ? 250 : 500)
    if (!press) return
    hand.button('left', true, { x, y })
    await pause(70)
    hand.button('left', false, { x, y })
  } finally {
    hand.close()
  }
}

// The program whose window is at this point of a Windows screen.
function ownerOf({ x, y }) {
  const koffi = createRequire(import.meta.url)('koffi')
  const user = koffi.load('user32.dll')
  const at = user.func('uintptr_t WindowFromPoint(int64_t)')
  const pid = [0]
  const [left, top] = [x, y].map((value) => BigInt(Math.round(value * scale)))
  user.func('uint32_t GetWindowThreadProcessId(uintptr_t, _Out_ uint32_t *)')(at((top << 32n) | left), pid)
  return pid[0]
}

async function open(program, folder, args = [], more = {}) {
  const options = [`--user-data-dir=${folder}`, ...(mac ? ['--use-mock-keychain'] : []), ...args]
  const env = { ...process.env, ...more }
  const app = await _electron.launch({ executablePath: program, args: options, env, timeout: 60_000 })
  const page = await app.firstWindow()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  scale = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().scaleFactor)
  // Where something of the page is on the screen.
  const area = async (selector) => {
    const box = await page.locator(selector).boundingBox()
    const { x, y } = await (await app.browserWindow(page)).evaluate((win) => win.getBounds())
    return { ...box, x: x + box.x, y: y + box.y }
  }
  const place = async (selector, inset) => {
    const { x, y, width, height } = await area(selector)
    return { x: Math.round(x + (inset ?? width / 2)), y: Math.round(y + height / 2) }
  }
  // The page can be ahead of the screen, above all at the first start. People click what they see,
  // so this waits until a card has its grey at the free edge and its title in light letters.
  const seen = async (card, title) => {
    const from = performance.now()
    const look = ({ nativeImage, screen }, { path, edge, title }) => {
      const image = nativeImage.createFromPath(path)
      const { width } = image.getSize()
      const pixels = image.toBitmap()
      const factor = width / screen.getPrimaryDisplay().bounds.width
      const colour = (x, y) => {
        const start = (Math.round(y * factor) * width + Math.round(x * factor)) * 4
        return [0, 1, 2].map((i) => pixels[start + i] ?? 0)
      }
      let lightest = 0
      for (let y = title.y; y < title.y + title.height; y++)
        for (let x = title.x; x < title.x + title.width; x++)
          lightest = Math.max(lightest, Math.min(...colour(x, y)))
      return { edge: colour(edge.x, edge.y), lightest }
    }
    const drawn = async () => {
      const at = { path: join(work, 'now.png'), edge: await place(card, 10), title: await area(title) }
      await shoot(at.path)
      const { edge, lightest } = await app.evaluate(look, at)
      return edge.every((value) => Math.abs(value - 0x1c) < 10) && lightest > 0xa0
    }
    await until(card + ' on the screen', drawn, 30_000)
    say(`${card} is on the screen, ${Math.round(performance.now() - from)} ms after the page has opened it`)
  }
  const press = async (selector) => {
    await page.locator(selector).scrollIntoViewIfNeeded()
    await point(await place(selector), true)
  }
  const openCard = async () => {
    // Next to a message, a click on the logo starts to listen.
    if (await page.locator('#dismiss').isVisible()) await press('#dismiss')
    await point(await place('#config')) // The first click on a resting pill only opens it.
    await pause(800)
    await press('#config')
    await page.waitForSelector('#hub:not([hidden])')
    await pause(800)
  }
  // While FreeDive has a symbol in the Dock, macOS keeps the pill behind an app in full screen.
  const inDock = async (wanted) => {
    if (!mac) return
    const now = () => app.evaluate(({ app }) => app.dock.isVisible())
    await until(`the Dock ${wanted ? 'with' : 'without'} its symbol`, async () => (await now()) === wanted, 5000)
    say(`the Dock has ${wanted ? 'its' : 'no'} symbol`)
  }
  const middle = await app.evaluate(({ screen }) => {
    const { x, y, width, height } = screen.getPrimaryDisplay().workArea
    return { x: x + Math.round(width / 2), y: y + Math.round(height / 4) }
  })
  // During a question, FreeDive has a ring where each click will go, also on a screen with a taskbar.
  const ringed = async (steps) => {
    const layer = app.windows().find((one) => one.url().endsWith('/overlay.html'))
    const whole = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().bounds)
    const at = await (await app.browserWindow(layer)).evaluate((win) => win.getContentBounds())
    const boxes = (all) => all.map((ring) => ring.getBoundingClientRect().toJSON())
    const rings = (await layer.locator('.preview ellipse').evaluateAll(boxes)).map((box) => ({
      x: at.x + box.x + box.width / 2,
      y: at.y + box.y + box.height / 2,
    }))
    const places = steps.filter((step) => step.x != null).map((step) => toPoint(step, whole))
    const right = (p, i) => Math.abs(rings[i].x - p.x) < 2 && Math.abs(rings[i].y - p.y) < 2
    assert.ok(rings.length === places.length && places.every(right), JSON.stringify({ rings, places, at, whole }))
    if (places.length) say(`${places.length} of ${places.length} rings are where the clicks will go`)
  }
  // And its question is above all other windows. Windows can put it behind them.
  const above = async () => {
    if (!windows) return
    const pill = await place('#pill')
    await point(pill) // The pill lets clicks through until the pointer is on it.
    const own = await app.evaluate(() => process.pid) // app.process() is only the shell that starts it.
    assert.equal(ownerOf(pill), own, 'Another window covers the pill')
  }
  const close = async () => {
    await app.close()
    assert.deepEqual(errors, [])
  }
  return { app, page, place, seen, press, openCard, inDock, middle, ringed, above, close }
}

async function clearScreen() {
  const end = (name) => exec('taskkill', ['/F', '/IM', name]).then(Boolean, () => false)
  // GitHub's Windows 11 machines start wsl.exe again and again, and its question
  // about an update takes the front. systray.exe does nothing and ends at once.
  // https://github.com/actions/runner-images/issues/14264
  const options = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options\\wsl.exe'
  for (const view of ['/reg:64', '/reg:32'])
    await exec('reg', ['add', options, '/v', 'Debugger', '/d', 'systray.exe', '/f', view])
  // Its window closes with it. Never end Windows Terminal itself: on Windows Server the
  // machine's own agent runs in one, and the whole job would end with it.
  await end('wsl.exe')
  // A fresh Windows 11 also asks its own questions over every other window. Without
  // them it opens the Start menu, once, which covers the pill as well.
  if (!(await end('WWAHost.exe'))) return
  await pause(5000)
  for (const name of ['StartMenuExperienceHost.exe', 'SearchHost.exe']) await end(name)
  await pause(3000)
  await picture('empty-screen')
}

// --- Install it from a copy of the release page ---

async function install() {
  const path = join(files, installer)
  if (!mac && !windows) {
    await exec('sudo', ['apt-get', 'install', '-y', path], { maxBuffer: 1e8 })
  } else {
    const sums = `${await sha256(path)}  ${installer}\n`
    const server = createServer((req, res) => {
      const name = req.url.split('/').at(-1)
      if (name === 'SHA256SUMS.txt') return res.end(sums)
      if (name !== installer) return res.writeHead(404).end()
      res.writeHead(200, { 'content-length': statSync(path).size })
      createReadStream(path).pipe(res)
    })
    await new Promise((done) => server.listen(0, '127.0.0.1', done))
    const releases = `http://127.0.0.1:${server.address().port}/releases/latest`
    const launcher = createLauncher({ bridge: null, file: bridgeFile(userData()), releases })
    try {
      assert.equal(launcher.find(), null, 'FreeDive is already on this computer')
      let last
      const notify = (text) => text !== last && say((last = text))
      await until('the installation', async () => (await launcher.install({ notify })).installed, 300_000)
    } finally {
      server.close()
      server.closeAllConnections()
    }
  }
  const found = createLauncher({ bridge: null, file: bridgeFile(userData()) }).find()
  assert.equal(found?.version, version)
  say(`installed ${found.app}`)
  const program = mac ? join(found.app, 'Contents', 'MacOS', 'Electron') : found.app
  // The other checks of this job also use the installed app.
  if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `FREEDIVE_TEST_EXECUTABLE=${program}\n`)
  return program
}

// --- The first start of a new user ---

async function firstStart(program) {
  const { page, place, seen, inDock, middle, close } = await open(program, join(work, 'first'))
  await page.waitForSelector('body.desktop #hub:not([hidden])')
  await point(middle)
  await seen('#hub', '#hubTitle')
  await picture('first-start')
  await point(await place('#hubClose'), true)
  await page.waitForSelector('#hub', { state: 'hidden' })
  say('a real click closes the card')
  await point(middle)
  await pause(800)
  await inDock(false)
  await picture('pill')
  await point(await place('#config'))
  await pause(800)
  await picture('pill-under-the-pointer')
  if (mac) {
    // Opened once more, as from the Dock or with Spotlight, the pill waits for what the user types,
    // and the symbol that macOS brings back for that has to go again.
    await exec('open', [resolve(program, '../../..')], { timeout: 60_000 })
    await page.waitForSelector('#pill:not([data-view=rest])')
    await pause(1000)
    const hand = pointer()
    await hand.type('hello', AbortSignal.timeout(5000)).finally(() => hand.close())
    await until('the typed word in the pill', async () => (await page.inputValue('#prompt')) === 'hello')
    say('opened once more, the pill takes what the user types')
    await inDock(false)
    await picture('opened-once-more')
  }
  await close()
}

// --- The page for the setup: the only large window, and one click back to the pill ---

// On a Mac, the app from before has to get the keyboard back. macOS likes to give it to the Finder.
async function textEdit() {
  if (!mac) return
  const note = join(work, 'behind.txt')
  // A busy Mac can show TextEdit's menu long before its window, and FreeDive looks for windows.
  const script = `ObjC.import("AppKit"); ObjC.import("CoreGraphics")
    const front = $.NSWorkspace.sharedWorkspace.frontmostApplication
    const windows = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(17, 0)))
    const open = windows.some((w) => w.kCGWindowOwnerPID === front.processIdentifier && w.kCGWindowLayer === 0)
    ObjC.unwrap(front.bundleIdentifier) + (open ? "" : " without a window")`
  const ask = () => exec('osascript', ['-l', 'JavaScript', '-e', script], { timeout: 20_000 })
  const inFront = async () => (await ask()).stdout.trim() === 'com.apple.TextEdit'
  writeFileSync(note, 'Behind the page for the setup\n')
  try {
    await exec('open', ['-a', 'TextEdit', note], { timeout: 60_000 })
    await until('TextEdit', inFront, 30_000)
    return inFront
  } catch (error) {
    say(`TextEdit has not opened on this Mac: ${error.message}`) // No fault of FreeDive.
    await endTextEdit()
  }
}
const endTextEdit = () => exec('pkill', ['-x', 'TextEdit']).catch(() => {})

async function setupPage(program) {
  const before = await textEdit()
  const { page, seen, press, inDock, close } = await open(program, join(work, 'setup'))
  await page.waitForSelector('body.desktop #hub:not([hidden])')
  await seen('#hub', '#hubTitle')
  assert.deepEqual(await page.locator('.hubFoot button').allInnerTexts(), ['All settings', 'Quit FreeDive'])
  await press('#hubUse')
  await pause(300)
  await press('#hubOther')
  await page.waitForSelector('#launch:not([hidden])')
  await seen('#launch', '#launchTitle')
  await pause(800)
  for (const gone of ['.poster', '#launchPractice']) assert.equal(await page.locator(gone).isVisible(), false, gone)
  // The button and the way for AI apps stay in view, also on a small screen.
  const seenAt = (e) => {
    const { x, y, width, height } = e.getBoundingClientRect()
    return e.contains(document.elementFromPoint(x + width / 2, y + height / 2))
  }
  for (const stays of ['#launchStart', '#launchAgents'])
    assert(await page.locator(stays).evaluate(seenAt), stays + ' is not in view')
  await inDock(true)
  await picture('setup-page')
  await press('#quit')
  await page.waitForSelector('body.desktop')
  await pause(800)
  await inDock(false)
  await picture('back-to-the-pill')
  say('the page for the setup has no practice in it, and closing it brings the pill back')
  if (before) {
    await until('the keyboard for the app from before', before, 5000)
    say('the app from before has the keyboard again')
  }
  await close()
  if (before) await endTextEdit()
}

// --- An AI app opens it and the user says no ---

async function refuse(program) {
  const folder = join(work, 'refuse')
  const { page, place, close } = await open(program, folder, ['--agent=Claude Code'])
  await page.waitForSelector('#pill[data-view=review]')
  await pause(800)
  const allow = await place('#allow')
  await point(await place('#deny'), true)
  const answer = await until('the answer', () => readAnswer(answerFile(folder)))
  assert.equal(answer.allowed, false)
  assert.equal(existsSync(bridgeFile(folder)), false)
  say('a real click on "Not now" keeps AI apps out')
  await close()
  return allow
}

// --- An AI app opens it and the user says yes ---

// The packed MCP server behind a web address, as on the release page.
let address
const release = createServer((req, res) => createReadStream(join(work, `free-dive-mcp-${version}.tgz`)).pipe(res))
async function publish() {
  const folder = join(work, 'mcp')
  unpack((await mcpFiles()).npm, folder)
  await exec('npm', ['pack', folder, '--pack-destination', work], { shell: windows })
  await new Promise((done) => release.listen(0, '127.0.0.1', done))
  address = `http://127.0.0.1:${release.address().port}/free-dive-mcp.tgz`
}

// Starts it with the one line of the README, as an AI app does. AI apps pass on
// only a few variables.
async function connect(more = {}) {
  const names = windows
    ? ['APPDATA', 'HOMEDRIVE', 'HOMEPATH', 'LOCALAPPDATA', 'PATH', 'PROCESSOR_ARCHITECTURE', 'SYSTEMDRIVE', 'SYSTEMROOT']
        .concat(['TEMP', 'USERNAME', 'USERPROFILE'])
    : ['HOME', 'LOGNAME', 'PATH', 'SHELL', 'TERM', 'USER']
  const env = Object.fromEntries(names.filter((name) => process.env[name]).map((name) => [name, process.env[name]]))
  const child = spawn('npx', ['-y', '--allow-remote=all', address], {
    env: { ...env, ...more },
    stdio: ['pipe', 'pipe', 'inherit'],
    shell: windows,
  })
  const waiting = new Map()
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message = JSON.parse(line)
    waiting.get(message.id)?.(message)
  })
  let id = 0
  const ask = (method, params) =>
    new Promise((done) => {
      waiting.set(++id, done)
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  const call = async (name, args = {}) => {
    const { result } = await ask('tools/call', { name, arguments: args })
    const text = result.content.find((c) => c.type === 'text')?.text ?? ''
    const image = result.content.find((c) => c.type === 'image')
    return { error: result.isError ? text : null, data: result.isError ? null : JSON.parse(text), image }
  }
  const leave = () =>
    new Promise((done) => {
      child.once('close', done)
      child.stdin.end()
    })
  const clientInfo = { name: 'claude-code', version: '1' }
  const { result } = await ask('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo })
  assert.equal(result.serverInfo.version, version)
  say('npx has started the MCP server')
  return { call, leave }
}

async function allow(place) {
  const record = bridgeFile(userData())
  const { call, leave } = await connect()
  const before = await call('freedive_status')
  assert.deepEqual([before.error, before.data.installed, before.data.connected], [null, true, false])
  let started
  const answer = call('freedive_start').then((result) => (started = result))
  await pause(9000)
  await picture('an-ai-app-asks')
  assert.equal(existsSync(record), false, 'AI apps must stay out before a yes')
  for (let press = 1; press < 6 && !started; press++) {
    say(`press Allow${press > 1 ? ' again' : ''}`)
    await point(place, true)
    await Promise.race([answer, pause(4000)])
  }
  await answer
  assert.equal(started.error, null)
  assert.equal(started.data.ready, true)
  say('a real click on "Allow" lets the AI app in')
  await picture('allowed')
  const { data } = await call('freedive_status')
  assert.deepEqual([data.connected, data.desktop], [true, true])
  const seen = await call('freedive_observe')
  if (seen.image) {
    writeFileSync(join(pictures, 'what-the-ai-app-sees.png'), Buffer.from(seen.image.data, 'base64'))
    say('the AI app has a picture of the screen')
  } else {
    // Only a person can turn on Screen Recording on a Mac.
    assert.ok(mac, seen.error)
    assert.match(seen.error, /screen recording permission/)
    await pause(800)
    await picture('a-missing-permission')
    say('the AI app and the pill say which permission is missing')
  }
  assert.equal((await call('freedive_stop')).error, null)
  assert.equal(await leave(), 0)
}

// --- A Mac reads the text on the screen by itself, without another program ---

async function readText(program) {
  const helper = join(program, '..', '..', 'Resources', 'app', 'desktop', 'system-ocr-helper.mjs')
  const reader = new SystemOcr(
    () => {
      const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
      const child = fork(helper, [], { execPath: program, env })
      child.postMessage = (message) => child.connected && child.send(message)
      return child
    },
    { timeout: 60_000, firstTimeout: 60_000 },
  )
  try {
    const picture = readFileSync(new URL('../tests/note.jpg', import.meta.url))
    const times = []
    let table
    for (let i = 0; i < 4; i++) {
      const start = performance.now()
      table = await reader.read(picture, undefined, 'eng')
      // These Macs are virtual and can lack the chip that this needs.
      if (!table) return say('this virtual Mac cannot read text')
      times.push(Math.round(performance.now() - start))
    }
    assert.equal(matchingLabels('Save note', readBoxes(table)).length, 1, table)
    say(`the installed app reads the text in a picture (${times.join(', ')} ms)`)
  } finally {
    reader.close()
  }
}

// --- The AI app writes and saves a note, and the user approves each step ---

// FreeDive in a folder of its own, and an AI app that the user lets in.
async function letIn(program, folder) {
  const app = await open(program, folder, ['--agent=Claude Code'])
  await app.page.waitForSelector('#pill[data-view=review]')
  await pause(800)
  await app.press('#allow')
  await until('the yes', () => existsSync(bridgeFile(folder)))
  return { ...app, ...(await connect({ FREEDIVE_BRIDGE_FILE: bridgeFile(folder) })) }
}

// Larger letters are for Tesseract: it misses words in the small ones that editors start with.
async function edit(file, larger = 1) {
  const name = basename(file)
  if (mac) {
    const sizes = { WidthInChars: 100, HeightInChars: 28, NSFixedPitchFontSize: Math.round(14 * larger) }
    const set = (...more) => exec('defaults', ['write', 'com.apple.TextEdit', ...more])
    for (const [key, value] of Object.entries(sizes)) await set(key, '-int', String(value))
    await set('ApplePersistenceIgnoreState', '-bool', 'YES')
    await set('NSQuitAlwaysKeepsWindows', '-bool', 'false')
    await exec('open', ['-a', 'TextEdit', file], { timeout: 60_000 })
    await pause(4000)
    return { kill: () => exec('pkill', ['-x', 'TextEdit']).then(() => pause(1200)).catch(() => {}) }
  }
  if (windows) {
    const size = ['/v', 'iPointSize', '/t', 'REG_DWORD', '/d', String(Math.round(110 * larger)), '/f']
    await exec('reg', ['add', 'HKCU\\Software\\Microsoft\\Notepad', ...size])
  }
  if (!windows) rmSync(join(homedir(), '.local/share/Mousepad'), { recursive: true, force: true })
  const env = { ...process.env, GDK_DPI_SCALE: String(larger) }
  const editor = spawn(windows ? 'notepad.exe' : 'mousepad', [file], { env, stdio: 'ignore' })
  const title = () =>
    windows
      ? exec('powershell', ['-NoProfile', '-Command', '(Get-Process notepad).MainWindowTitle'])
      : exec('sh', ['-c', 'xdotool getwindowname $(xdotool getactivewindow)'])
  const ready = async () => (await title().catch(() => ({ stdout: '' }))).stdout.includes(name)
  await until('the editor', ready, 60_000)
  await pause(1500)
  return editor
}

async function write(program) {
  const note = join(work, 'note.txt')
  const text = 'Written by an AI app through FreeDive: 3 cafés (100 %) ✓'
  const copied = 'Copied by a person before that: 2 cafés ✓'
  writeFileSync(note, '')
  const { page, press, call, leave, ringed, above, close } = await letIn(program, join(work, 'write'))
  const editor = await edit(note)
  async function step(goal, action) {
    let ended = null
    const result = call('freedive_act', { live: true, goal, actions: [action] }).then((value) => (ended = value))
    await until(goal, async () => ended || (await page.locator('#pill[data-view=review]').count()))
    if (!ended) {
      await pause(900)
      await picture(goal.toLowerCase().replaceAll(' ', '-'))
      await above()
      await ringed([action])
      await press('#allow')
    }
    const { error, data } = await result
    if (data?.outcome !== 'done') throw Error(`${goal}: ${error ?? `${data.outcome}, ${data.text}`}`)
  }
  try {
    // On Linux, FreeDive types through the clipboard. What was copied has to be there afterwards.
    if (!windows) spawn('xclip', ['-selection', 'clipboard'], { stdio: ['pipe', 'ignore', 'ignore'] }).stdin.end(copied)
    await step('Write a note', { name: 'type', text })
    if (!windows) assert.equal((await exec('xclip', ['-o', '-selection', 'clipboard'])).stdout, copied)
    await step('Save the note', { name: 'key', key: 'primary+s' })
    await until('the saved note', () => readFileSync(note, 'utf8').trim())
    assert.equal(readFileSync(note, 'utf8').trim(), text)
    await picture('written')
    say('an AI app has written and saved a note without a wrong letter, with a real click for each step')
    await step('Click into the note', { name: 'click', x: 500, y: 300 })
    say('a click of FreeDive has reached its place')
    assert.equal(await leave(), 0)
  } finally {
    editor.kill()
  }
  await close()
}

// --- With fewer questions, there is still one before something is sent ---

// Runs in the page of the app: the same picture, twice as large.
async function enlarge({ data, mimeType }) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
  const image = await createImageBitmap(new Blob([bytes], { type: mimeType }))
  const canvas = Object.assign(document.createElement('canvas'), { width: image.width * 2, height: image.height * 2 })
  const pen = canvas.getContext('2d')
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

// The places of these words. They stand below each other in equal distances and in letters of
// equal width, so two give the third.
function placesOf(names, seen) {
  const boxes = names.map((name) => seen.find((o) => o.text.toLowerCase() === name.toLowerCase()))
  const found = boxes.flatMap((box, i) => (box ? [i] : []))
  assert.ok(found.length > 1, `Only ${found.length} of ${names.join(', ')} in: ${seen.map((o) => o.text).join(' | ')}`)
  const [a, b] = found
  const step = (boxes[b].y - boxes[a].y) / (b - a)
  const middle = (name) => boxes[a].x + (boxes[a].width / 2) * (name.length / names[a].length - 1)
  return names.map((name, i) => {
    if (boxes[i]) return { name: 'click', x: boxes[i].x, y: boxes[i].y }
    say(`"${name}" was not read, so its place comes from the other words`)
    return { name: 'click', x: Math.round(middle(name)), y: Math.round(boxes[a].y + (i - a) * step) }
  })
}

// Both switches are off at first. The first one takes the place of the second.
async function turnOn(program, folder, reads) {
  const { page, press, openCard, close } = await open(program, folder)
  await page.waitForSelector('body.desktop #hub:not([hidden])')
  await pause(800)
  for (const [on, note] of [
    [true, reads ? /^The orange dot on the pill means this is on/ : /^This needs Tesseract/],
    [false, /^It then clicks and types by itself/],
  ]) {
    await press('#hubAlone')
    await pause(3000)
    if (on) await picture('the-switch-for-fewer-questions')
    assert.equal(await page.locator('#hubAlone').isChecked(), on)
    const says = await page.locator('#hubAloneNote').innerText()
    assert.match(says, note)
    assert.equal(await page.locator('#config .alone').isVisible(), on && reads)
    say(`the switch says: ${says}`)
  }
  await press('#hubMore')
  await page.waitForSelector('#settings:not([hidden])')
  await pause(500)
  await press('#advanced summary')
  await press('#approveList')
  await pause(300)
  await picture('the-option-for-lists')
  await press('#apply')
  await page.waitForSelector('#settings', { state: 'hidden' })
  await pause(3000)
  // The card has it too, for those who use it.
  await openCard()
  await picture('the-switch-for-lists')
  assert.ok(await page.locator('#hubList').isChecked())
  const says = await page.locator('#hubListNote').innerText()
  assert.match(says, reads ? /^Sending, deleting, paying and passwords still ask/ : /^This needs Tesseract/)
  say(`the switch for lists says: ${says}`)
  await close()
}

async function fewerQuestions(program) {
  const folder = join(work, 'fewer')
  // Only a Mac with Apple silicon needs no Tesseract for this.
  const reads = (mac && process.arch === 'arm64') || (await tesseractLanguages().catch(() => [])).includes('eng')
  await turnOn(program, folder, reads)
  // Only a person can turn on Accessibility on a Mac.
  if (mac) return

  // The switch for lists stays on after a restart.
  const { page, press, openCard, call, leave, ringed, above, close } = await letIn(program, folder)
  const file = join(work, 'list.txt')
  const typed = 'one yes for four steps'
  const typedLater = 'no more questions'
  const names = ['Preview', 'Rename', 'Send']
  const text = names.map((name) => `\n    ${name}\n`).join('\n').replaceAll('\n', windows ? '\r\n' : '\n')
  writeFileSync(file, text)
  const editor = await edit(file, 1.6)
  let ended
  function act(goal, actions) {
    ended = null
    return call('freedive_act', { live: true, goal, actions }).then((value) => (ended = value))
  }
  // Waits for a question with these words, for as long as a person takes to read it.
  async function asked(words) {
    let says = ''
    const there = async () => {
      if (ended) throw Error('It has ended')
      says = (await page.locator('#pill[data-view=review] #feedback').allInnerTexts()).join()
      return says.includes(words)
    }
    await until('the question', there).catch((error) => {
      throw Error(`Expected "${words}", but ${error.message}. The pill: ${says}. The answer: ${JSON.stringify(ended)}`)
    })
    const at = performance.now()
    await pause(900)
    return at
  }
  const again = async () => (await page.locator('#steps li').allInnerTexts()).map((line) => line.includes('asks again'))
  // FreeDive first asks Tesseract what it can read.
  const told = (words) =>
    until('the note for the AI app', async () => words.test((await call('freedive_status')).data.note))
  async function eachAsks() {
    const result = act('Look at the note', [{ name: 'key', key: 'end' }, { name: 'key', key: 'home' }])
    for (const words of ['Press End', 'Press Home']) {
      await asked(words)
      assert.deepEqual(await again(), [], 'A list without a look at the screen')
      await press('#allow')
    }
    assert.equal((await result).data?.outcome, 'done')
  }
  try {
    await told(reads ? /approves a whole list of steps at once/ : /approves each click/)
    if (reads) {
      const large = await page.evaluate(enlarge, (await call('freedive_observe')).image)
      const [preview, rename, send] = placesOf(names, await recognize(large, AbortSignal.timeout(30_000)))
      const keys = [{ name: 'type', text: typed }, { name: 'key', key: 'primary+s' }]
      const steps = [preview, rename, ...keys, send]
      const result = act('Change the note', steps)
      await asked('Do these 5 steps?')
      assert.deepEqual(await again(), [false, false, false, false, true])
      await picture('one-yes-for-a-list')
      await above()
      await ringed(steps)
      await press('#allow')
      const yes = performance.now()
      const next = await asked('This can send something')
      await picture('sending-asks-again')
      await ringed([send])
      const saved = readFileSync(file, 'utf8')
      assert.ok(saved.includes(typed), saved)
      assert.equal(saved.replace(typed, '').trimEnd(), text.trimEnd())
      await press('#deny')
      assert.equal((await result).data?.outcome, 'refused')
      say(`one yes has covered four steps, ${Math.round(next - yes)} ms until the question about "Send"`)

      // With the other switch there is no list to read, only one yes for the AI app.
      await openCard()
      await press('#hubAlone')
      await press('#hubClose')
      await told(/click and type without a question, except before risky steps/)
      const later = act('Change it again', [preview, { name: 'type', text: typedLater }, keys[1], send])
      await asked('After your yes, only risky steps ask again')
      assert.deepEqual(await again(), [], 'A list although most steps do not ask')
      await picture('one-yes-for-the-ai-app')
      await above()
      await ringed([preview])
      await press('#allow')
      const start = performance.now()
      const risky = await asked('This can send something')
      await picture('only-sending-asks')
      await ringed([send])
      const both = readFileSync(file, 'utf8')
      assert.ok(both.includes(typed) && both.includes(typedLater), both)
      await press('#deny')
      assert.equal((await later).data?.outcome, 'refused')
      say(`three steps without a question, ${Math.round(risky - start)} ms until the one about "Send"`)
    } else {
      await eachAsks()
      await openCard()
      await press('#hubAlone')
      await press('#hubClose')
      await told(/approves each click/)
      await eachAsks()
      say('without Tesseract every step still asks, with each of the two switches')
    }
    assert.equal(await leave(), 0)
  } finally {
    editor.kill()
  }
  await close()
}

// --- Linux on Wayland, where no app may see or control the others ---

const inView = (element) => {
  const { x, y, width, height } = element.getBoundingClientRect()
  return element.contains(document.elementFromPoint(x + width / 2, y + height / 2))
}

async function wayland(program) {
  const session = { XDG_SESSION_TYPE: 'wayland' }
  const { page, close } = await open(program, join(work, 'wayland'), ['--ozone-platform=x11'], session)
  const reason = page.locator('#launchError')
  await reason.filter({ hasText: 'Desktop control requires an X11 session' }).waitFor()
  assert.ok(await reason.evaluate(inView), 'The reason is not in view')
  await pause(800)
  await picture('wayland')
  await close()
  const { call, leave } = await connect({ DISPLAY: process.env.DISPLAY, ...session })
  assert.match((await call('freedive_observe')).error, /runs on Wayland/)
  assert.equal(await leave(), 0)
  say('on Wayland the window and the AI app say what is missing')
}

// --- An update while FreeDive is still open ---

async function update(program) {
  const app = join(program, '..', 'resources', 'app')
  const file = join(app, 'package.json')
  writeFileSync(file, readFileSync(file, 'utf8').replace(version, '0.0.1'))
  // The app, and its MCP server as the settings of AI apps start it.
  spawn(program, [], { stdio: 'ignore' })
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' }
  spawn(program, [join(app, 'desktop', 'mcp.mjs')], { env, stdio: ['pipe', 'ignore', 'ignore'] })
  await pause(6000)
  await exec(join(files, installer), ['/S'], { timeout: 300_000 })
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).version, version)
  const { stdout } = await exec('tasklist', ['/FI', 'IMAGENAME eq FreeDive.exe'])
  assert.ok(!stdout.includes('FreeDive.exe'), 'The installer has not closed FreeDive')
  say('the installer replaces an open FreeDive')
}

const quit = () =>
  (windows
    ? exec('taskkill', ['/F', '/IM', 'FreeDive.exe'])
    : exec('pkill', ['-f', mac ? '/Applications/FreeDive.app/' : '/opt/free-dive/'])
  ).catch(() => {})

const soon = (start) => ((Date.now() - start) / 1000).toFixed(1)

async function ownStart(program, folder) {
  const one = await open(program, folder, [], { FREEDIVE_TIMINGS: '1' })
  one.app.on('console', (message) => /invalidated/.test(message.text()) && say('   the app: ' + message.text()))
  // What the app tells its page, with the time.
  await one.app.evaluate(({ BrowserWindow }) => {
    globalThis.sent = []
    globalThis.answers = []
    const real = globalThis.fetch
    globalThis.fetch = async (address, options) => {
      const response = await real(address, options)
      let told = ''
      try {
        const said = JSON.stringify(JSON.parse(options.body).messages.at(-1).content)
        told = said.match(/Important: .*?(?=\\n\\n|"[,}])/)?.[0] ?? ''
      } catch {}
      if (String(address).endsWith('/v1/chat/completions'))
        response
          .clone()
          .json()
          .then(({ choices, timings: t }) =>
            globalThis.answers.push({
              text: choices?.[0]?.message?.content,
              told,
              read: Math.round(t?.prompt_ms / 100) / 10,
              write: Math.round(t?.predicted_ms / 100) / 10,
            }),
          )
          .catch(() => {})
      return response
    }
    for (const { webContents } of BrowserWindow.getAllWindows()) {
      const send = webContents.send
      webContents.send = function (...args) {
        if (args[1] === 'state') {
          const { phase, text, id, review, countdownMs, steps } = args[2]
          globalThis.sent.push({ at: Date.now(), phase, text, id, review, countdownMs, steps: steps?.length })
        }
        return send.apply(this, args)
      }
    }
  })
  return one
}
const row = (page) =>
  page.evaluate(() => {
    const text = (id) => {
      const element = document.querySelector(id)
      return element.hidden ? '' : element.textContent.trim()
    }
    return {
      button: text('#hubOwnGet'),
      done: document.querySelector('#hubOwnLoad').hidden ? '' : text('#hubOwnDone'),
      note: text('#hubOwnNote'),
      error: text('#hubOwnError'),
    }
  })

// A click on the resting pill starts to listen, so the pointer only rests there. That
// opens the text box, and a click puts the cursor into it.
async function openBar({ page, place }) {
  const view = () => page.locator('#pill').getAttribute('data-view')
  if ((await page.locator('#feedback').getAttribute('data-phase')) === 'paused') {
    await point(await place('#stop'), true)
    await pause(800)
  }
  await until('the end of the last request', async () => ['rest', 'note', 'bar'].includes(await view()))
  await until('a pill at rest', async () => (await view()) !== 'note', 7000).catch(() => {})
  if ((await view()) === 'note') await point(await place('#status'), true)
  else await point(await place('#pill'))
  await page.locator('#prompt').waitFor({ timeout: 8000 })
  await pause(900)
  await point(await place('#prompt'), true)
  await until('the cursor in the text box', () =>
    page.evaluate(() => document.activeElement.id === 'prompt' && document.hasFocus()),
  )
}

// Types a request, says yes with a real click to each question, and returns what happened.
async function request(one, text, { yes = true, minutes = 14, stopAfter, roam, name = 'question' } = {}) {
  const { app, page, place, middle } = one
  await openBar(one)
  await page.locator('#prompt').fill(text)
  const from = await app.evaluate(() => globalThis.sent.length)
  const start = Date.now()
  say(`"${text}"`)
  await page.locator('#prompt').press('Enter')
  const asked = []
  const looks = []
  const phases = new Set()
  let told = 0
  let since = start
  let heard = await app.evaluate(() => globalThis.answers.length)
  let presses = 0
  for (;;) {
    const answers = await app.evaluate(() => globalThis.answers)
    for (const { text, read, write, told } of answers.slice(heard)) {
      if (told) say('   FreeDive has told it: ' + told)
      say(`   the model (${read} + ${write} s): ${text}`)
    }
    heard = answers.length
    const states = (await app.evaluate(() => globalThis.sent)).slice(from)
    for (const { at, phase, text, review, countdownMs } of states.slice(told)) {
      phases.add(phase)
      if (phase === 'thinking') continue
      const extra = `${review ? ` (${english(review)})` : ''}${countdownMs ? ` COUNTDOWN ${countdownMs}` : ''}`
      say(`   ${((at - start) / 1000).toFixed(1)} s  ${phase}: ${english(text)}${extra}`)
      if (['review', 'done'].includes(phase)) looks.push(Math.round((at - since) / 100) / 10)
    }
    told = states.length
    const last = states.at(-1)
    const result = () => ({ asked, looks, phases, last, seconds: +soon(start) })
    // On Linux the first click outside an open menu only closes the menu.
    const open = last?.phase === 'review' && asked.includes(last.id) && Date.now() - since > 4000
    if (open && ++presses > 3) throw Error('The question stays open: ' + english(last.text))
    if (open) say('   the question is still open, so press once more')
    if (last?.phase === 'review' && (open || !asked.includes(last.id))) {
      if (!open) (asked.push(last.id), (presses = 0))
      await pause(900)
      if (name) await picture(`${name}-${asked.length}${open ? '-again' : ''}`)
      await point(await place(yes ? '#allow' : '#deny'), true)
      since = Date.now()
      if (yes) continue
      await pause(800)
      return result()
    }
    // The pointer is free while the AI looks.
    if (roam && last?.phase === 'thinking' && Date.now() - start > 4000) {
      roam = false
      await picture(name + '-while-it-looks')
      await point(middle)
      await point({ x: middle.x + 90, y: middle.y + 60 })
    }
    if (stopAfter && Date.now() - start > stopAfter * 1000) {
      const pressed = Date.now()
      await point(await place('#stop'), true)
      const end = await until('the stop', async () => {
        const now = (await app.evaluate(() => globalThis.sent)).slice(from)
        for (const { phase } of now) phases.add(phase)
        return ['idle', 'paused', 'error'].includes(now.at(-1)?.phase) && now.at(-1)
      })
      return { ...result(), last: end, stopped: end.at - pressed }
    }
    if (['done', 'error', 'paused'].includes(last?.phase) || (last?.phase === 'idle' && states.length > 1))
      return result()
    if (Date.now() - start > minutes * 60_000) throw Error(`No end after ${minutes} minutes: ${JSON.stringify(last)}`)
    await pause(200)
  }
}

// --- A stand-in for the model. It has the list in its head and points to a line as the model
// does, a little beside it. So these are tries of FreeDive's own part: reading the text, taking
// words and lines out, writing, and looking at the result. ---

let dice = (Number(process.env.FREEDIVE_SEED || 1) * 2654435761) >>> 0
function random() {
  dice = (dice + 0x6d2b79f5) | 0
  let t = Math.imul(dice ^ (dice >>> 15), 1 | dice)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const upTo = (n) => Math.floor(random() * n)
const pick = (all) => all[upTo(all.length)]
const mixed = (all) => all.map((one) => [random(), one]).sort((a, b) => a[0] - b[0]).map(([, one]) => one)

const THINGS = (
  'rice|beans|salt|tea|milk|eggs|bread|apples|lamp|tent|guitar|socks|charger|passport|book|stamps|onions|leek|celery|' +
  'pepper|parsley|carrots|potatoes|yogurt|bananas|water bottle|sun cream|bus tickets|blue jacket|phone cable|cheese|' +
  'olive oil|candles|chairs|batteries|soap|rain coat|red scarf|camera|maps|coffee|honey|flour|paper cups|tooth brush'
).split('|')
const HEADS = ['Shopping list', 'To bring', 'For the trip', 'To do today', 'Groceries', 'Packing', 'What we need:']
const KINDS = ['del', 'del', 'del', 'del', 'word', 'word', 'add', 'between', 'two', 'both']

function makeTask() {
  const kind = pick(KINDS)
  const style = pick(['- ', '- ', '- ', '', '', '* ', '1. '])
  const many = 3 + upTo(8)
  const words = mixed(THINGS)
  const items = words.slice(0, many)
  const fresh = words.slice(many, many + 2)
  const lead = (i) => (style === '1. ' ? i + 1 + '. ' : style)
  const start = [pick(HEADS), ...(random() < 0.35 ? [''] : [])]
  const text = [...start, ...items.map((item, i) => lead(i) + item)]
  const row = (i) => text[start.length + i]
  const wanted = [...text]
  const plan = []
  const where = { first: 0, middle: 1 + upTo(many - 2), last: many - 1 }
  const spot = pick(Object.keys(where))
  const i = where[spot]
  const remove = (n) => {
    plan.push({ name: 'change', line: row(n), old: pick([row(n), row(n), items[n]]), new: '', to: null })
    wanted.splice(wanted.indexOf(row(n)), 1)
  }
  const add = (line, side, words, n = many) => {
    const full = lead(n) + words
    // The model forgets the dash now and then. FreeDive puts it there.
    const said = /^[-*]/.test(style) && random() < 0.3 ? words : full
    plan.push({ name: 'newLine', line, where: side, text: said, to: full })
    wanted.splice(wanted.indexOf(line) + (side === 'above' ? 0 : 1), 0, full)
  }
  let goal
  if (kind === 'del') {
    remove(i)
    goal = `Take the ${items[i]} off the list and save it`
  } else if (kind === 'word') {
    const all = random() < 0.4
    const full = lead(i) + fresh[0]
    plan.push({ name: 'change', line: row(i), old: all ? row(i) : items[i], new: all ? full : fresh[0], to: full })
    wanted[wanted.indexOf(row(i))] = full
    goal = `We need ${fresh[0]}, not ${items[i]}. Please correct that and save it`
  } else if (kind === 'add') {
    add(row(many - 1), pick(['end', 'below']), fresh[0])
    goal = `Put ${fresh[0]} at the end of the list and save it`
  } else if (kind === 'between') {
    const above = i === 0 || random() < 0.4
    add(row(i), above ? 'above' : 'below', fresh[0])
    goal = `Put ${fresh[0]} ${above ? 'above' : 'below'} the ${items[i]} and save it`
  } else if (kind === 'two') {
    const [a, b] = mixed(items.map((_, n) => n))
    remove(a)
    remove(b)
    goal = `Take the ${items[a]} and the ${items[b]} off the list and save it`
  } else {
    remove(i)
    // After the last line has gone, its number is free again.
    const gone = i === many - 1
    add(row(gone ? many - 2 : many - 1), 'below', fresh[0], gone ? many - 1 : many)
    goal = `Take the ${items[i]} off the list, put ${fresh[0]} at the end and save it`
  }
  const removals = plan.filter((one) => one.name === 'change').length
  return { kind, style, many, spot, goal, plan, removals, wanted, text, now: [...text], end: random() < 0.7 ? '\n' : '' }
}

const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]/g, '')
function apart(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

let lab
// The rows of a text stand in equal distances. So a few that were read give the place of all.
function measure(labels) {
  const found = []
  lab.now.forEach((line, i) => {
    const want = plain(line)
    if (!want) return
    const near = labels.filter(({ text }) => apart(plain(text), want) <= (want.length > 4 ? 1 : 0))
    if (near.length === 1) found.push({ i, ...near[0] })
  })
  if (found.length < 2) return
  const mean = (key) => found.reduce((sum, one) => sum + one[key], 0) / found.length
  const [i, y] = [mean('i'), mean('y')]
  const wide = found.reduce((sum, one) => sum + (one.i - i) ** 2, 0)
  const row = found.reduce((sum, one) => sum + (one.i - i) * (one.y - y), 0) / wide
  const left = Math.min(...found.map((one) => one.x - one.width / 2))
  const letter = mean('width') / (found.reduce((sum, one) => sum + lab.now[one.i].length, 0) / found.length)
  lab.fit = { top: y - row * i, row, left, letter, seen: found.length }
}
const beside = (size) => Math.max(-2, Math.min(2, Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random()))) * size
const clamp = (value) => Math.max(0, Math.min(1000, Math.round(value)))

function answer(question, labels) {
  const hint = question.match(/^Important: (.*)$/m)?.[1]
  const all = [...question.matchAll(/^\d+\. (?:added|changed|deleted) .*$/gm)].map(([one]) => one)
  // What FreeDive has taken back has to be done once more.
  const did = all.filter((one) => !one.includes('FreeDive has taken it back'))
  const right = did.filter((one) => one.endsWith('and that has worked')).length
  lab.first ??= [...lab.now]
  lab.now = [...lab.first]
  lab.done = Math.min(hint ? Math.max(lab.done, right) : did.length, did.length, lab.plan.length)
  for (const { line, name, where, to } of lab.plan.slice(0, lab.done)) {
    const at = lab.now.indexOf(line)
    if (name === 'newLine') lab.now.splice(at + (where === 'above' ? 0 : 1), 0, to)
    else lab.now.splice(at, 1, ...(to ? [to] : []))
  }
  measure(labels)
  const next = lab.plan[lab.done]
  lab.log.push({ hint, did: did.length, taken: all.length - did.length, right, fit: lab.fit && Object.fromEntries(Object.entries(lab.fit).map(([k, v]) => [k, +v.toFixed(1)])) })
  if (!next) return { name: 'done', text: 'The list is as you wanted it.' }
  if (!lab.fit) return { name: 'wait' }
  // Now and then a small model selects everything first.
  if (process.env.FREEDIVE_SELECT && lab.asked !== lab.done && lab.all !== lab.done && random() < 0.2) {
    lab.all = lab.done
    return { name: 'key', key: 'primary+a' }
  }
  if (lab.asked === lab.done && ++lab.again > 2) return { name: 'done', text: 'I could not do all of it.' }
  if (lab.asked !== lab.done) ((lab.asked = lab.done), (lab.again = 0))
  const { top, row, left, letter } = lab.fit
  const x = clamp(left + (letter * next.line.length) / 2 + beside(letter * 1.5))
  const y = clamp(top + row * lab.now.indexOf(next.line) + beside(row * 0.2))
  return next.name === 'change'
    ? { name: 'change', old: next.old, new: next.new, x, y }
    : { name: 'newLine', where: next.where, line: next.line, x, y, text: next.text }
}
const brain = createServer((request, response) => {
  let body = ''
  request.on('data', (part) => (body += part))
  request.on('end', () => {
    const { text, labels } = JSON.parse(body)
    let action
    try {
      action = answer(text, labels)
    } catch (error) {
      say('the stand-in: ' + error.stack)
      action = { name: 'wait' }
    }
    response.setHeader('Content-Type', 'application/json')
    const content = JSON.stringify({ seen: 'A list', left: '', action })
    response.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }))
  })
})
await new Promise((resolve) => brain.listen(0, '127.0.0.1', resolve))

const alone = !!process.env.FREEDIVE_ALONE
const letters = Number(process.env.FREEDIVE_LETTERS || 1)
const most = Number(process.env.FREEDIVE_TRIES || 30)
const minutes = Number(process.env.FREEDIVE_MINUTES || 14)
const lines = (text) => text.split(/\r?\n/).map((line) => line.trim().toLowerCase()).filter(Boolean)

const ASK_NOTEPAD = `
Add-Type -Namespace W -Name U -MemberDefinition '
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr a, IntPtr b, string c, string d);
[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, System.Text.StringBuilder l);'
$edit = [W.U]::FindWindowEx((Get-Process notepad).MainWindowHandle, [IntPtr]::Zero, 'Edit', $null)
if ($edit -eq [IntPtr]::Zero) { throw 'no text field' }
$text = New-Object System.Text.StringBuilder 20000
[void][W.U]::SendMessage($edit, 13, [IntPtr]20000, $text)
[Console]::Out.Write($text.ToString())
`
// What the editor shows at the end, also when it is not saved.
async function shownText() {
  if (windows) {
    const coded = Buffer.from(ASK_NOTEPAD, 'utf16le').toString('base64')
    return (await exec('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', coded])).stdout
  }
  if (mac) throw Error('only the file is read on a Mac') // Asking TextEdit can bring up a question.
  const window = ['search', '--onlyvisible', '--name', 'Mousepad$', 'windowactivate', '--sync']
  await exec('xdotool', [...window, 'key', '--clearmodifiers', 'ctrl+a'], { timeout: 10_000 })
  await pause(300)
  await exec('xdotool', ['key', '--clearmodifiers', 'ctrl+c'], { timeout: 10_000 })
  await pause(500)
  return (await exec('xclip', ['-o', '-selection', 'clipboard'], { timeout: 10_000 })).stdout
}

async function saveOnMac() {
  await exec('open', ['-a', 'TextEdit'], { timeout: 20_000 })
  await pause(700)
  const hand = pointer()
  try {
    hand.key('primary+s')
    await pause(1500)
  } finally {
    hand.close()
  }
}

async function darkWindow() {
  if (windows || mac || !process.env.FREEDIVE_DARK) return
  const text = ['$ npm test', 'tests 14 passed', '- list saved', '- tea', '- milk 2', 'the hall is open', '$'].join('\\n')
  const look = ['-bg', '#101010', '-fg', '#dddddd', '-fa', 'Monospace', '-fs', '12', '-geometry', process.env.FREEDIVE_DARK]
  spawn('xterm', [...look, '-e', 'sh', '-c', `printf '${text}'; sleep 99999`], { stdio: 'ignore' })
  await pause(2500)
}

async function hands(program) {
  const one = await ownStart(program, join(work, 'own'))
  const { app, page, press, openCard, close } = one
  // What the app itself still says before it goes away.
  await app.evaluate(({ app: me, crashReporter }) => {
    const { appendFileSync } = process.getBuiltinModule('fs')
    me.setPath('crashDumps', process.env.FREEDIVE_LAB_DUMPS)
    crashReporter.start({ uploadToServer: false })
    const note = (...all) => {
      try {
        appendFileSync(process.env.FREEDIVE_LAB_DEATH, `${Date.now()} ${all.map((o) => JSON.stringify(o)).join(' ')}\n`)
      } catch {}
    }
    note('watching', process.pid, process.versions.electron, process.versions.chrome)
    me.on('render-process-gone', (_event, page, details) => note('render-process-gone', page.getURL().slice(-30), details))
    me.on('child-process-gone', (_event, details) => note('child-process-gone', details))
    me.on('before-quit', () => note('before-quit', new Error('here').stack.split('\n').slice(1, 6)))
    process.on('exit', (code) => note('exit', code))
    process.on('uncaughtExceptionMonitor', (error) => note('uncaught', String(error.stack).slice(0, 600)))
  })
  await app.evaluate((_, address) => {
    const send = globalThis.fetch
    globalThis.fetch = async (to, options) => {
      if (!String(to).endsWith('/v1/chat/completions')) return send(to, options)
      const [{ image_url }, { text }] = JSON.parse(options.body).messages[1].content
      const seen = await globalThis.labLabels(image_url.url).catch(() => [])
      const labels = seen.map(({ text, x, y, width, height }) => ({ text, x, y, width, height }))
      return send(address, { method: 'POST', body: JSON.stringify({ text, labels }), signal: options.signal })
    }
  }, `http://127.0.0.1:${brain.address().port}/v1/chat/completions`)
  await page.waitForSelector('body.desktop #hub:not([hidden])')
  await page.locator('#hubOwnGet').scrollIntoViewIfNeeded()
  await pause(1200)
  say('the card: ' + JSON.stringify(await row(page)))
  await press('#hubOwnGet')
  await until('the free AI', async () => /Turn off/.test((await row(page)).button), 20_000)
  if (await page.locator('#hubClose').isVisible()) await press('#hubClose')
  await page.waitForSelector('#hub', { state: 'hidden' })
  if (alone) {
    await openCard()
    await press('#hubAlone')
    say('the switch: ' + (await page.locator('#hubAloneNote').innerText()))
    await press('#hubClose')
  }
  await picture('it-is-on')
  await darkWindow()

  const from = Date.now()
  let stuck = 0
  for (let i = 0; i < most && Date.now() - from < minutes * 60_000 && stuck < 4; i++) {
    lab = Object.assign(makeTask(), { done: 0, again: 0, log: [] })
    const deny = i % 7 === 6
    const file = join(work, `list-${i}.txt`)
    writeFileSync(file, lab.text.join('\n') + lab.end)
    const editor = await edit(file, letters)
    const { kind, style, many, spot, goal, removals } = lab
    const at = { i, kind, style, many, spot, deny, removals, questions: 0, phase: 'stuck', says: '', seconds: 0 }
    const heard = await app.evaluate(() => globalThis.answers.length)
    try {
      const result = await request(one, goal, { yes: !deny, name: '', minutes: 3 })
      at.phase = result.last.phase
      at.says = english(result.last.text)
      at.seconds = result.seconds
      at.questions = result.asked.length
      stuck = 0
    } catch (error) {
      at.says = error.message.split('\n')[0]
      stuck++
    }
    await pause(500)
    if (mac && deny) await saveOnMac().catch((error) => say('no save: ' + error.message.split('\n')[0]))
    const saved = readFileSync(file, 'utf8')
    const shown = await shownText().catch((error) => 'not read: ' + error.message.split('\n')[0])
    const wanted = deny ? lab.text : lab.wanted
    const same = (now) => JSON.stringify(lines(now)) === JSON.stringify(lines(wanted.join('\n')))
    const keep = lab.wanted.filter((line) => lab.text.includes(line)).map((line) => line.trim().toLowerCase()).filter(Boolean)
    // With a word still selected some editors only tell that word.
    const read = !shown.startsWith('not read') && lines(shown).length > 1
    const lost = [...new Set([saved, ...(read ? [shown] : [])].flatMap((now) => keep.filter((line) => !lines(now).includes(line))))]
    at.right = same(saved) && (!deny || !read || same(shown))
    at.lost = lost
    say('HAND ' + JSON.stringify(at))
    if (!at.right || lost.length || at.questions < (deny ? 1 : removals)) {
      await picture(`wrong-${i}`)
      const told = await app.evaluate((_, from) => globalThis.answers.slice(from).map(({ text }) => text), heard)
      say('WRONG ' + JSON.stringify({ i, goal, before: lab.text, wanted, saved, shown, told, log: lab.log }))
    }
    if (await page.locator('#stop').isVisible()) (await press('#stop').catch(() => {}), await pause(1500))
    await editor.kill()
    await pause(800)
  }
  await close().catch((error) => say('at the end: ' + error.message.split('\n')[0]))
}

try {
  if (windows) await clearScreen()
  const program = await install()
  await hands(program)
  say('All the tasks were tried')
} catch (error) {
  await picture('failed')
  throw error
} finally {
  await quit()
  release.close()
  release.closeAllConnections()
  brain.close()
  brain.closeAllConnections()
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
process.exit()
