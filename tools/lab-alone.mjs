// Usage: node tools/lab-alone.mjs <folder with the built files> <folder for pictures>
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
import { tmpdir } from 'node:os'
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
import { mcpFiles, unpack } from './build-mcp.mjs'
import { manifest, sha256 } from './stage-app.mjs'

if (!process.env.CI)
  throw Error('This installs FreeDive and moves the pointer. Only run it on a throwaway computer, with CI=1.')
const [files, pictures] = process.argv.slice(2).map((path) => resolve(path))
if (!pictures) throw Error('Expected the folder with the built files and a folder for the pictures')
mkdirSync(pictures, { recursive: true })
const mac = process.platform === 'darwin'
const windows = process.platform === 'win32'
if (windows) {
  const user = createRequire(import.meta.url)('koffi').load('user32.dll')
  const told = user.func('int SetProcessDpiAwarenessContext(intptr_t)')(-4) // for each display, version 2
  const size = user.func('int GetSystemMetrics(int)')
  console.log(`real pixels ${told ? 'yes' : 'no'}: ${size(0)} x ${size(1)}`)
}
const exec = promisify(execFile)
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

// A slow Windows machine can need some seconds until a new window of an app is there.
const FRONT = `Add-Type -Namespace Own -Name Front -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr window, System.Text.StringBuilder text, int most);'
$text = New-Object System.Text.StringBuilder 300
[void][Own.Front]::GetWindowText([Own.Front]::GetForegroundWindow(), $text, 300)
$text.ToString()`
async function comesUp(title) {
  await pause(1500)
  if (!windows) return
  const from = Date.now()
  const front = async () => (await exec('powershell', ['-NoProfile', '-Command', FRONT]).catch(() => ({ stdout: '' }))).stdout.trim()
  await until(`the window "${title}"`, async () => (await front()) === title, 40_000)
  say(`the window "${title}" is there after ${((Date.now() - from) / 1000 + 1.5).toFixed(1)} s at most`)
  await pause(500)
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
let count = 0
async function picture(name) {
  const path = join(pictures, `${String(++count).padStart(2, '0')}-${name}.png`)
  const script = join(work, 'shot.ps1')
  try {
    if (mac) await exec('/usr/sbin/screencapture', ['-x', path])
    else if (windows) {
      writeFileSync(script, SHOT)
      await exec('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, path])
    } else await exec('import', ['-window', 'root', path])
    say(`picture ${name}`)
  } catch (error) {
    say(`no picture ${name}: ${error.message}`) // Only for people to look at.
  }
}

// Moves and presses with the code FreeDive uses for its own clicks. The pill
// takes them for the user's, because they come from another program.
let scale = 1
let realMouse
function openMouse() {
  const koffi = createRequire(import.meta.url)('koffi')
  const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics')
  const release = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation').func('void CFRelease(void *)')
  const place = koffi.struct({ x: 'double', y: 'double' })
  const source = cg.func('void *CGEventSourceCreate(int)')(1) // The state of the hardware
  const create = cg.func('CGEventCreateMouseEvent', 'void *', ['void *', 'uint32_t', place, 'uint32_t'])
  const set = cg.func('void CGEventSetIntegerValueField(void *, uint32_t, int64_t)')
  const post = cg.func('void CGEventPost(uint32_t, void *)')
  const pressed = cg.func('bool CGEventSourceButtonState(int, uint32_t)')
  const old = cg.func('CGPostMouseEvent', 'int', [place, 'bool', 'uint32_t', 'bool'])
  let real // Unknown until the first press
  const send = (type, pos) => {
    const event = create(source, type, pos, 0)
    if (type !== 5) set(event, 1, 1)
    post(0, event)
    release(event)
  }
  return {
    move: (pos) => send(5, pos),
    button(_, down, pos) {
      if (real === false) return old(pos, true, 1, down)
      if (!down && real === undefined) {
        real = pressed(1, 0)
        say('a click of this test counts as a real one: ' + real)
      }
      send(down ? 1 : 2, pos)
    },
    close() {},
  }
}
function pointer() {
  const physical = ({ x, y }) => ({ x: Math.round(x * scale), y: Math.round(y * scale) })
  if (windows) return openWindows({ screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), dipToScreenPoint: physical } })
  if (mac) return (realMouse ??= openMouse())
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
  const place = async (selector) => {
    const box = await page.locator(selector).boundingBox()
    const { x, y } = await (await app.browserWindow(page)).evaluate((win) => win.getBounds())
    return { x: Math.round(x + box.x + box.width / 2), y: Math.round(y + box.y + box.height / 2) }
  }
  const press = async (selector) => {
    await page.locator(selector).scrollIntoViewIfNeeded()
    await point(await place(selector), true)
  }
  const openCard = async () => {
    // Next to a message, a click on the parachute starts to listen.
    if (await page.locator('#dismiss').isVisible()) await press('#dismiss')
    await point(await place('#config')) // The first click on a resting pill only opens it.
    await pause(800)
    await press('#config')
    await page.waitForSelector('#hub:not([hidden])')
    await pause(800)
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
  return { app, page, place, press, openCard, middle, ringed, above, close }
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
  const { page, place, middle, close } = await open(program, join(work, 'first'))
  await page.waitForSelector('body.desktop #hub:not([hidden])')
  await point(middle)
  await picture('first-start')
  await point(await place('#hubClose'), true)
  await page.waitForSelector('#hub', { state: 'hidden' })
  say('a real click closes the card')
  await point(middle)
  await pause(800)
  await picture('pill')
  await point(await place('#config'))
  await pause(800)
  await picture('pill-under-the-pointer')
  await close()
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
  if (mac) {
    const sizes = { WidthInChars: 90, HeightInChars: 22, NSFixedPitchFontSize: Math.round(14 * larger), RichText: 0, ApplePersistenceIgnoreState: 1 }
    for (const [key, value] of Object.entries(sizes))
      await exec('defaults', ['write', 'com.apple.TextEdit', key, '-int', String(value)])
    await exec('open', ['-a', 'TextEdit', file])
    await pause(8000)
    return { kill: () => exec('pkill', ['-x', 'TextEdit']).catch(() => {}) }
  }
  if (windows) {
    const size = ['/v', 'iPointSize', '/t', 'REG_DWORD', '/d', String(Math.round(110 * larger)), '/f']
    await exec('reg', ['add', 'HKCU\\Software\\Microsoft\\Notepad', ...size])
  }
  const env = { ...process.env, GDK_DPI_SCALE: String(larger) }
  const editor = spawn(windows ? 'notepad.exe' : 'mousepad', [file], { env, stdio: 'ignore' })
  if (windows) {
    const title = () => exec('powershell', ['-NoProfile', '-Command', '(Get-Process notepad).MainWindowTitle'])
    const ready = async () => (await title().catch(() => ({ stdout: '' }))).stdout.includes(basename(file))
    await until('the editor', ready, 60_000)
  }
  await pause(windows ? 2000 : 5000)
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

// --- Everyday work with the switch for fewer questions ---

import { chromium } from 'playwright-core'
import { reasons } from '../src/actions.mjs'
import { english } from '../ui/words.mjs'
import { pages } from './lab-pages.mjs'

// Mousepad keeps nothing from one start to the next: after a kill it would ask whether it
// shall bring the old text back, and that question lies over the text.
process.env.GSETTINGS_BACKEND = 'memory'

const errors = []
const check = (ok, text) => {
  if (!ok) errors.push(text)
  say(`${ok ? 'OK    ' : 'WRONG '} ${text}`)
  return ok
}
const keyOf = (review) =>
  review ? (Object.keys(reasons).find((key) => reasons[key] === review) ?? english(review)) : 'plain'

// Where the front window of a Mac app is. The system tells that without any permission.
async function frontWindow(app) {
  const script = `ObjC.import('CoreGraphics'); ObjC.import('Foundation')
    const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0)))
    JSON.stringify(list.find((w) => w.kCGWindowOwnerName === '${app}' && w.kCGWindowLayer === 0 && w.kCGWindowBounds.Height > 100)?.kCGWindowBounds ?? null)`
  return JSON.parse((await exec('osascript', ['-l', 'JavaScript', '-e', script], { timeout: 20_000 })).stdout)
}

// --- The pages in a real browser ---

const site = createServer((req, res) => {
  const page = pages[req.url.slice(1)]
  res.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(page ?? '')
})
let screenArea
const spot = ({ x, y }) => ({
  x: Math.round(((x - screenArea.x) / screenArea.width) * 1000),
  y: Math.round(((y - screenArea.y) / screenArea.height) * 1000),
})

async function browse() {
  if (!site.listening) await new Promise((done) => site.listen(0, '127.0.0.1', done))
  const chrome = mac
    ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    : windows
      ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      : '/usr/bin/google-chrome'
  // Without the bars that Chrome shows for a program that drives it.
  const start = (chromiumSandbox) =>
    chromium.launch({ executablePath: chrome, headless: false, chromiumSandbox, ignoreDefaultArgs: ['--enable-automation'] })
  return start(true).catch((error) => {
    say('Chrome needs to start without its sandbox: ' + error.message.split('\n')[0])
    return start(false)
  })
}

// A browser window at a known place, and what its page has noticed.
async function tab(browser, bounds) {
  const context = await browser.newContext({ viewport: null })
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  const { windowId } = await cdp.send('Browser.getWindowForTarget')
  // A window that fills the screen first gets its usual size back. Only the next call changes it.
  const resize = (bounds) =>
    until('the size of the window', async () => {
      await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } }).catch(() => {})
      await cdp.send('Browser.setWindowBounds', { windowId, bounds })
      await pause(400)
      const now = (await cdp.send('Browser.getWindowBounds', { windowId })).bounds
      return Math.abs(now.width - bounds.width) < 25 && Math.abs(now.left - bounds.left) < 25
    })
  await resize(bounds)
  let offset
  const go = async (name) => {
    await page.goto(`http://127.0.0.1:${site.address().port}/${name}`)
    await pause(700)
  }
  const place = async (id, left) => {
    const box = await page.locator('#' + id).boundingBox()
    return { x: offset.x + box.x + (left ?? box.width / 2), y: offset.y + box.y + box.height / 2 }
  }
  const value = (id) => page.evaluate((id) => document.getElementById(id).value, id)
  const soon = async (read, wanted) => {
    let now
    for (const end = Date.now() + 1500; Date.now() < end; await pause(60)) if ((now = await read()) === wanted) return true
    return now
  }
  const whole = () =>
    page.evaluate(() =>
      [did.length, ...[...document.querySelectorAll('input, textarea, select')].map((e) => (/x|radio/.test(e.type) ? e.checked : e.value))].join('|'),
    )
  // Only a real pointer knows where the page is on the screen.
  const measure = async () => {
    const at = await page.evaluate(() => ({ x: screenX, y: screenY, wide: outerWidth, offset: (window.offset = null) }))
    // On a Mac, a page notices the pointer only in the app in front. A click between the tabs brings it there.
    if (mac) await point({ x: at.x + Math.round(at.wide * 0.8), y: at.y + 14 }, true)
    offset = await until('the place of the page', async () => {
      await point({ x: at.x + 90, y: at.y + 260 })
      return page.evaluate(() => window.offset)
    })
    say(`a browser window at ${at.x}, ${at.y}, its page at ${JSON.stringify(offset)}`)
  }
  await go('notes')
  await measure()
  return {
    page,
    go,
    size: async (bounds) => {
      await resize(bounds)
      await pause(700)
      await measure()
    },
    place,
    value,
    click: async (id, left) => ({ name: 'click', ...spot(await place(id, left)) }),
    did: (id) => () => soon(() => page.evaluate(() => did.at(-1)), id),
    holds: (id, text) => () => soon(() => value(id), text),
    checked: (id) => () => soon(() => page.evaluate((id) => document.getElementById(id).checked, id), true),
    // For steps that must not happen: everything stays as it is now.
    still: async () => {
      const before = await whole()
      return async () => (await pause(500), (await whole()) === before || (await whole()))
    },
  }
}
const type = (text) => ({ name: 'type', text })
const key = (key) => ({ name: 'key', key })

// --- The AI app and the user ---

const watch = (app) =>
  app.evaluate(({ BrowserWindow }) => {
    globalThis.sent = []
    for (const { webContents } of BrowserWindow.getAllWindows()) {
      const send = webContents.send
      webContents.send = function (...args) {
        if (args[1] === 'state') {
          const { phase, text, id, review, steps } = args[2]
          globalThis.sent.push({ at: Date.now(), phase, text, id, review, steps: steps?.length })
        }
        return send.apply(this, args)
      }
    }
  })
const statesFrom = (app, from) =>
  app.evaluate((_, from) => ({ count: globalThis.sent.length, list: globalThis.sent.slice(from) }), from)

// Follows a step to its end, and answers each question with a real click.
const shown = new Set()
async function follow(one, from, begin, { no = false, over }) {
  let seen = from
  const asked = []
  const phases = []
  let waited = 0
  let finished = 0
  let open = null
  let text = ''
  for (let last = false; !last; await pause(30)) {
    last = Boolean(over(text, phases)) // Then the states up to its end are still to be read.
    const { count, list } = await statesFrom(one.app, seen)
    seen = count
    for (const state of list) {
      text = english(state.text)
      phases.push(state.phase)
      if (open && state.id !== open.id) {
        waited += state.at - open.at
        open = null
      }
      if (state.phase === 'review' && !open) {
        open = { id: state.id, at: state.at, pressed: 0, times: 0, why: keyOf(state.review) }
        asked.push(open.why)
      }
      if (['done', 'error', 'idle', 'paused'].includes(state.phase)) finished = state.at
    }
    if (open && !last && Date.now() - open.pressed > 4000) {
      if (open.times === 3) throw Error('The question stays open: ' + text)
      if (open.times) say('   the question is still open, so press once more')
      await pause(700)
      if (!shown.has(open.why)) {
        shown.add(open.why)
        await picture('asks-' + open.why.replace(/\W+/g, '-'))
      }
      await point(await one.place(no ? '#deny' : '#allow'), true)
      open.pressed = Date.now()
      open.times++
    }
  }
  return { asked, phases, text, ms: finished - begin - waited, whole: Date.now() - begin - waited }
}

async function act(one, goal, what, no) {
  const { count } = await statesFrom(one.app, Infinity)
  const begin = Date.now()
  let ended = null
  const args = typeof what === 'string' ? { command: what } : { actions: what }
  const answer = one.call('freedive_act', { live: true, observe: true, goal, ...args }).then(
    (value) => (ended = value),
    (error) => (ended = { error: error.message }),
  )
  const got = await follow(one, count, begin, { no, over: () => ended })
  await answer
  return { ...got, outcome: ended.data?.outcome ?? 'no outcome', problem: ended.data?.problem ?? ended.error }
}

const tried = []
let trusted = false // Has the AI app a yes for its start?
async function step(one, goal, what, { asks = '', no = false, outcome = no ? 'refused' : 'done', test, kind } = {}) {
  const wanted = asks || (trusted ? '' : 'start')
  const got = await act(one, goal, what, no)
  const list = got.asked.join(' ')
  let right = list === wanted && got.outcome === outcome
  const page = right && test ? await test() : true
  right &&= page === true
  tried.push({ goal, wanted, list, ms: got.ms, whole: got.whole, kind: kind ?? (typeof what === 'string' ? 'command' : what[0].name) })
  trusted = got.outcome === 'done' ? trusted || list === 'start' : got.outcome === 'failed' && trusted
  check(
    right,
    `${goal}: ${list ? `asks (${list})` : 'no question'}, ${got.outcome}${got.problem ? ` (${got.problem})` : ''}, ${got.ms} ms` +
      (list === wanted ? '' : `, expected ${wanted || 'no question'}`) +
      (page === true ? '' : `, but the page has ${JSON.stringify(page)}`),
  )
  return got
}

// One part that fails does not end the others.
const only = process.env.FREEDIVE_PARTS?.split(',')
async function part(one, name, work) {
  if (only && !only.includes(name)) return
  try {
    await work()
    await picture('after-' + name)
  } catch (error) {
    check(false, `${name}: ${error.message.split('\n')[0]}`)
    await picture(name + '-failed')
    await one.call('freedive_stop').catch(() => {})
    trusted = false
    await pause(1500)
  }
}

// After a restart, the card that lets the AI app in says how it works.
async function comeBack(program, folder) {
  const app = await open(program, folder, ['--agent=Claude Code'])
  await app.page.waitForSelector('#pill[data-view=review]')
  await until('the card with the switch', async () =>
    /without asking, except before risky steps/.test(await app.page.locator('#feedback').innerText()),
  )
  await pause(800)
  await picture('the-card-after-a-restart')
  await app.press('#allow')
  await until('the yes', () => existsSync(bridgeFile(folder)))
  return { ...app, ...(await connect({ FREEDIVE_BRIDGE_FILE: bridgeFile(folder) })) }
}

async function look(one) {
  const { error, image } = await one.call('freedive_observe')
  if (!image) throw Error(error)
}
const told = (one, words) =>
  until('the note for the AI app', async () => words.test((await one.call('freedive_status')).data?.note))
async function flip(one, on) {
  await one.openCard()
  await one.press('#hubAlone')
  await pause(1500)
  await picture(on ? 'the-switch-is-on' : 'the-switch-is-off')
  assert.equal(await one.page.locator('#hubAlone').isChecked(), on)
  await one.press('#hubClose')
  await one.page.waitForSelector('#hub', { state: 'hidden' })
  await told(one, on ? /click and type without a question, except before risky steps/ : /approves each click/)
  trusted = false
}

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

// A command of the user, typed into the pill.
async function command(one, text, { asks = '', no = false, phase = no ? 'idle' : 'done', test } = {}) {
  await openBar(one)
  await one.page.locator('#prompt').fill(text)
  const { count } = await statesFrom(one.app, Infinity)
  const begin = Date.now()
  await one.page.locator('#prompt').press('Enter')
  const ends = ['done', 'error', 'paused', 'idle']
  const got = await follow(one, count, begin, {
    no,
    over: (_, phases) => ends.includes(phases.at(-1)) && phases.length > 1 && Date.now() - begin > 600,
  })
  const list = got.asked.join(' ')
  const page = test ? await test() : true
  trusted = false // A command of the user takes the place of what the AI app was doing.
  tried.push({ goal: text, wanted: asks, list, ms: got.ms, whole: got.whole, kind: 'own command' })
  return check(
    list === asks && got.phases.at(-1) === phase && page === true,
    `the user types "${text}": ${list ? `asks (${list})` : 'no question'}, ${got.phases.at(-1)}, "${got.text}", ${got.ms} ms` +
      (page === true ? '' : `, but the page has ${JSON.stringify(page)}`),
  )
}

async function everyday(program) {
  const folder = join(work, 'alone')
  let one = await letIn(program, folder)
  await watch(one.app)
  screenArea = await one.app.evaluate(({ screen }) => screen.getPrimaryDisplay().bounds)
  say(`the screen: ${JSON.stringify(screenArea)}, scale ${scale}`)
  const browser = await browse()
  const wide = { left: 0, top: 0, width: Math.min(1100, screenArea.width - 10), height: 680 }
  const a = await tab(browser, wide)
  await a.go('mail')

  await flip(one, true)
  check(await one.page.locator('#config .alone').isVisible(), 'the pill has the orange dot')
  await point(await a.place('row4', 20)) // Away from the pill, and no click.
  await pause(1500)
  await picture('the-pill-at-rest')
  await look(one)

  await part(one, 'mail', async () => {
    await step(one, 'Open the first mail', [await a.click('row1')], { test: a.did('row1') })
    await step(one, 'Go back to the inbox', [await a.click('inbox')], { test: a.did('inbox') })
    await step(one, 'Start a new mail', [await a.click('new')], { test: a.did('new') })
    await step(one, 'Click into "To"', [await a.click('to')])
    await step(one, 'Write the address', [type('garden@example.com')], { test: a.holds('to', 'garden@example.com') })
    await step(one, 'Click into "Subject"', [await a.click('subject')])
    await step(one, 'Write the subject', [type('Tulips')], { test: a.holds('subject', 'Tulips') })
    await step(one, 'Click into the message', [await a.click('message')])
    const text = 'Hello, how many tulips do you have this week? We need about thirty.'
    await step(one, 'Write the message', [type(text)], { test: a.holds('message', text) })
    await step(one, 'Save the draft', [await a.click('draft')], { test: a.did('draft') })
    await step(one, 'Send the mail', [await a.click('send')], { asks: 'send', test: a.did('send') })
    await step(one, 'Open the second mail', [await a.click('row2')], { test: a.did('row2') })
    await step(one, 'Delete the mail', [await a.click('delete')], { asks: 'delete', no: true, test: await a.still() })
    await step(one, 'Go back to the inbox', [await a.click('inbox')], { test: a.did('inbox') })
    await step(one, 'Open the third mail', [await a.click('row3')], { test: a.did('row3') })
    await step(one, 'Answer it', [await a.click('reply')], { asks: 'send', test: a.did('reply') })
  })

  await part(one, 'form', async () => {
    await a.go('form')
    await look(one)
    const names = [await a.click('first'), type('Mara'), key('tab'), type('Stone'), key('tab'), type('Graz')]
    await step(one, 'Fill in the names in one call', names, { test: a.holds('city', 'Graz'), kind: 'six steps' })
    check((await a.value('first')) === 'Mara' && (await a.value('last')) === 'Stone', 'all three fields are right')
    await step(one, 'Go to the country', [key('tab')])
    if (mac) {
      await step(one, 'Choose the next country', [type('B')], { asks: 'key', test: a.holds('country', 'Brazil') })
      await step(one, 'Open the list of countries', [await a.click('country')])
      await picture('the-open-list')
      await step(one, 'Choose another country', 'click Canada', { test: a.holds('country', 'Canada') })
    } else await step(one, 'Choose the next country', [key('down')], { test: a.holds('country', 'Brazil') })
    await step(one, 'Click into "E-mail"', [await a.click('mail')])
    await step(one, 'Write the address', [type('mara@example.com')], { test: a.holds('mail', 'mara@example.com') })
    await step(one, 'Tick "I grow vegetables"', [await a.click('news')], { test: a.checked('news') })
    await step(one, 'Go on', [await a.click('next')], { asks: 'confirm', test: a.did('next') })
  })

  await part(one, 'password', async () => {
    await a.go('password')
    await look(one)
    await step(one, 'Click into "Password"', [await a.click('password')])
    await step(one, 'Write a word there', [type('tulips')], { asks: 'secret', no: true, test: await a.still() })
    await step(one, 'Go back', [await a.click('back')], { test: a.did('back') })
  })

  await part(one, 'shop', async () => {
    await a.go('shop')
    await look(one)
    await step(one, 'Click into the search', [await a.click('search')])
    await step(one, 'Search for cups', [type('blue cups')], { test: a.holds('search', 'blue cups') })
    await step(one, 'Scroll down', [{ name: 'scroll', dy: 300 }])
    await step(one, 'Scroll up', [{ name: 'scroll', dy: -300 }])
    await step(one, 'Put the blue cup into the cart', [await a.click('add1')], { test: a.did('add1') })
    await step(one, 'Put the tea into the cart', [await a.click('add2')], { test: a.did('add2') })
    await step(one, 'Open the cart', [await a.click('cart')], { test: a.did('cart') })
    await step(one, 'Take one more', [await a.click('more')], { test: a.did('more') })
    await step(one, 'Keep shopping', [await a.click('shopping')], { test: a.did('shopping') })
    await step(one, 'Open the cart again', [await a.click('cart')], { test: a.did('cart') })
    await step(one, 'Go to the checkout', [await a.click('checkout')], { asks: 'pay', test: a.did('checkout') })
    await step(one, 'Pay', [await a.click('pay')], { asks: 'pay', no: true, test: await a.still() })
  })

  await part(one, 'settings', async () => {
    await a.go('settings')
    await look(one)
    await step(one, 'Tick "Show the clock"', [await a.click('clock')], { test: a.checked('clock') })
    await step(one, 'Open "Display"', [await a.click('display')], { test: a.did('display') })
    await step(one, 'Tick "Dark mode"', [await a.click('dark')], { test: a.checked('dark') })
    await step(one, 'Choose "Large"', [await a.click('large')], { test: a.checked('large') })
    await step(one, 'Click the cross', [await a.click('cross')], { asks: 'unknown', test: a.did('cross') })
    await step(one, 'Open "General"', [await a.click('general')], { test: a.did('general') })
    await step(one, 'Reset everything', [await a.click('reset')], { asks: 'delete', no: true, test: await a.still() })
  })

  await part(one, 'dialog', async () => {
    await a.go('notes')
    await look(one)
    await step(one, 'Open the dialog', [await a.click('rename')], { test: a.did('rename') })
    await step(one, 'Write the new name', [type('Weekend')], { test: a.holds('title', 'Weekend') })
    await step(one, 'Press "OK"', [await a.click('ok')], { asks: 'confirm', test: a.did('ok') })
    await step(one, 'Click into the note', [await a.click('note')])
    await step(one, 'Write a word', [type('one')], { test: a.holds('note', 'one') })
    const over = [key('primary+a'), type('two')]
    await step(one, 'Write over everything', over, { asks: 'replace', no: true, test: a.holds('note', 'one') })
    await step(one, 'Move the cursor', [key('end')])
    await step(one, 'Press Enter', [key('enter')], { asks: 'key', test: a.holds('note', 'one\n') })
  })

  // A second window beside the first one, where the user works.
  await a.go('notes')
  const half = Math.floor(screenArea.width / 2)
  const size = { width: half, height: 480 }
  await a.size({ left: 0, top: 0, ...size })
  // On a Mac, FreeDive tells apps apart, not windows.
  const other = mac ? await browse() : browser
  const b = await tab(other, { left: half, top: 0, ...size })
  await part(one, 'two-windows', async () => {
    await point(await a.place('note'), true)
    await pause(500)
    await look(one)
    await step(one, 'Click into the note', [await a.click('note')])
    await step(one, 'Write into the note', [type('first')], { test: a.holds('note', 'first') })
    await point(await b.place('note'), true)
    say('the user clicks into the other window')
    await step(one, 'Write without a look', [type('second')], { asks: 'window', no: true, test: await b.still() })
    check((await a.value('note')) === 'first', 'nothing was typed in either window')
    await look(one)
    await step(one, 'Go back to the first window', [await a.click('note')])
    await step(one, 'Go on there', [key('end')])
    await step(one, 'Write there', [type(' third')], { test: a.holds('note', 'first third') })
    await point(await b.place('note'), true)
    say('the user clicks into the other window again')
    await look(one)
    await step(one, 'Write where the user is', [type('hello')], { asks: 'window', test: b.holds('note', 'hello') })
    await step(one, 'Go on in that window', [type(' again')], { test: b.holds('note', 'hello again') })
  })

  await part(one, 'takeover', async () => {
    await a.go('notes')
    await b.go('notes')
    await point(await a.place('note'), true)
    await pause(500)
    await look(one)
    await step(one, 'Work where the user is now', [await a.click('note')], { asks: 'window' })
    const lines = Array.from({ length: 8 }, (_, i) => type(`line ${i + 1} of a long text, `))
    const going = act(one, 'Write a long text', lines)
    await until('the first words', () => a.value('note'), 20_000)
    await point(await b.place('note'), true)
    const got = await going
    trusted = false
    await pause(800)
    const [first, second] = [await a.value('note'), await b.value('note')]
    check(got.outcome === 'taken_over' && !got.asked.length, `the user clicks elsewhere: ${got.outcome} after ${got.ms} ms`)
    check(!second && first.length < 200, `${first.length} letters in the first window, ${second.length} in the user's`)
    await look(one)
    await step(one, 'Go back to the first window', [await a.click('note')])
  })

  if (mac)
    await part(one, 'by-itself', async () => {
      const file = join(work, 'by-itself.txt')
      writeFileSync(file, 'one line\n')
      await a.go('notes')
      await point(await a.place('note'), true)
      await pause(4000) // Long enough that the click has nothing to do with the new window.
      await look(one)
      const editor = await edit(file)
      try {
        await picture('an-app-by-itself')
        const before = await a.value('note')
        const blind = await act(one, 'Write without a look', [type('not here')])
        check(
          blind.outcome === 'failed' && /window has changed/i.test(blind.problem) && !blind.asked.length,
          `an app that comes up by itself: ${blind.outcome} (${blind.problem}), asked ${blind.asked.join(' ') || 'nothing'}`,
        )
        check((await a.value('note')) === before, 'nothing was typed into the first app')
        await look(one)
        await step(one, 'Write there after a look', [type('bulbs')])
        await step(one, 'Save it', [key('primary+s')], {
          test: async () => (await pause(700), readFileSync(file, 'utf8').includes('bulbs') || readFileSync(file, 'utf8')),
        })
        check(!readFileSync(file, 'utf8').includes('not here'), 'the new app has only the text from after the look')
      } finally {
        await editor.kill()
      }
    })
  else await part(one, 'by-itself', async () => {
    await a.go('notes')
    await point(await a.place('note'), true)
    await pause(500)
    await look(one)
    const opens = a.page.context().waitForEvent('page', { timeout: 15_000 })
    await step(one, 'Open the help', [await a.click('later')], { test: a.did('later') })
    const help = await opens
    await pause(1500)
    await picture('a-window-by-itself')
    const there = () => help.evaluate(() => document.getElementById('answer').value)
    const blind = await act(one, 'Write without a look', [type('not here')])
    const text = await there()
    if (blind.outcome === 'done' && !text) say('that window did not get the keyboard')
    else
      check(
        blind.outcome === 'failed' && /window has changed/i.test(blind.problem) && !text && !blind.asked.length,
        `a window that comes up by itself: ${blind.outcome} (${blind.problem}), it has "${text}"`,
      )
    await look(one)
    if (blind.outcome !== 'done')
      await step(one, 'Write there after a look', [type('bulbs')], { test: async () => (await there()) === 'bulbs' || there() })
    await help.close()
  })

  await part(one, 'user', async () => {
    await a.size(wide)
    await a.go('mail')
    await point(await a.place('row4', 20), true)
    await pause(500)
    await command(one, 'click Drafts', { test: a.did('drafts') })
    await command(one, 'click New mail', { test: a.did('new') })
    await command(one, 'click Send', { asks: 'send', no: true, test: await a.still() })
  })
  // After a yes, the ring of the question lies over the name that is looked for once more.
  await part(one, 'yes', async () => {
    await a.size(wide)
    await a.go('mail')
    await point(await a.place('row4', 20), true)
    await pause(500)
    await look(one)
    const times = []
    for (let i = 0; i < 5; i++)
      for (const [name, id, why] of [['Send', 'send', 'send'], ['Discard', 'discard', 'delete']]) {
        await step(one, 'Start a mail', [await a.click('new')], { test: a.did('new') })
        const got = await step(one, `Click "${name}" after a yes`, 'click ' + name, { asks: why, test: a.did(id) })
        if (got.outcome === 'done') times.push(got.ms)
      }
    say(`RESULT after a yes: ${times.length} of 10 clicks by name worked, ${times.join(', ')} ms`)
  })
  await browser.close()
  if (mac) await other.close()
  site.close()

  if (mac)
    await part(one, 'editor', async () => {
      const file = join(work, 'garden.txt')
      writeFileSync(file, '')
      const editor = await edit(file)
      try {
        await look(one)
        await step(one, 'Write a line', [type('Buy tulips on Monday')])
        await step(one, 'Save it', [key('primary+s')], {
          test: async () => (await pause(700), readFileSync(file, 'utf8').trim() === 'Buy tulips on Monday'),
        })
        const home = process.env.HOME
        const folders = [join(home, 'Documents'), join(home, 'Desktop'), work, home]
        // On its first start on a new Mac, TextEdit does not know yet that it should write plain text.
        const copies = folders.flatMap((folder) =>
          ['copy.txt', 'copy.rtf', 'own.txt', 'own.rtf'].map((name) => join(folder, name)),
        )
        const savedAt = () => Math.max(0, ...copies.filter((copy) => existsSync(copy)).map((copy) => statSync(copy).mtimeMs))
        let last = savedAt()
        const there = async () => (await pause(1200), savedAt() > last || 'no new copy')
        for (const [name, again] of [['copy', false], ['own', false], ['copy', true]]) {
          await step(one, 'Start a new note', 'click File then click New')
          await pause(1000)
          await look(one)
          await step(one, 'Write a word', [type(name === 'own' ? 'big sunflower' : 'tulips')])
          // The text cursor waits in front of the text. Only a click that arrives below brings it to the end.
          if (name === 'own') await step(one, 'Go to the start of the text', [key('primary+a'), key('left')])
          await step(one, 'Save the new note', [key('primary+s')])
          await pause(1800)
          await picture(`save-${name}${again ? '-again' : ''}`)
          await look(one)
          await step(one, 'Write its name', [type(name)])
          if (name === 'own') {
            // The keyboard is in the pill then, as after a click on Approve.
            if (!(await command(one, 'click Save', { test: there }))) {
              await picture('the-note-is-still-open')
              // The first of these clicks can again do no more than bring the editor to the front.
              for (let i = 0; i < 2 && (await there()) !== true; i++)
                trusted = (await act(one, 'Save it after all', 'click Save')).outcome === 'done'
            }
          } else await step(one, 'Save the copy', 'click Save', again ? {} : { test: there })
          last = savedAt()
          await look(one)
          if (name === 'own') {
            // The yes is a click on the pill, so the pill has the keyboard when FreeDive clicks into the text.
            const at = await frontWindow('TextEdit')
            say('the front window of the editor: ' + JSON.stringify(at))
            const below = spot({ x: at.X + at.Width / 2, y: at.Y + at.Height * 0.6 })
            await step(one, 'Click into the text', [{ name: 'click', ...below }], { asks: 'start' })
            await picture('a-click-into-a-text')
            await step(one, 'Write two letters there', [type('ZZ')])
            const words = () => {
              const found = copies.filter((copy) => /own\.(txt|rtf)$/.test(copy) && existsSync(copy))
              return /[a-z]*ZZ[a-z]*/i.exec(found.map((copy) => readFileSync(copy, 'utf8')).join(' '))?.[0] ?? 'no ZZ'
            }
            await step(one, 'Save the text', [key('primary+s')], {
              test: async () => (await pause(1000), say('the text is now ' + words()), /sunflowerZZ/i.test(words()) || words()),
            })
            await picture('the-letters-at-the-end')
            last = savedAt()
            await look(one)
          }
        }
        await pause(1500)
        await picture('replace-it')
        await look(one)
        await step(one, 'Replace the old copy', 'click Replace', {
          asks: 'confirm',
          test: async () => {
            const saved = await there()
            await picture('after-replace')
            return saved
          },
        })
      } finally {
        await editor.kill()
      }
    })
  else await part(one, 'editor', async () => {
    const file = join(work, 'garden.txt')
    writeFileSync(file, '')
    const editor = await edit(file)
    try {
      await look(one)
      await step(one, 'Write a line', [type('Buy tulips on Monday')])
      await step(one, 'Save it', [key('primary+s')], {
        test: async () => (await pause(500), readFileSync(file, 'utf8').trim() === 'Buy tulips on Monday'),
      })
      // Notepad offers the user's own folder first.
      const folders = [work, join(process.env.USERPROFILE ?? work, 'Documents')]
      const copies = folders.flatMap((folder) => ['copy.txt', 'copy'].map((name) => join(folder, name)))
      const savedAt = () => Math.max(0, ...copies.filter((copy) => existsSync(copy)).map((copy) => statSync(copy).mtimeMs))
      let last = savedAt()
      const there = async () => (await pause(1000), savedAt() > last || 'no new copy')
      await step(one, 'Open "Save As"', 'click File then click Save As')
      await comesUp('Save As')
      await picture('save-as')
      // This window comes up after the picture of the step, so an AI app looks once more.
      await look(one)
      await step(one, 'Write the new name', [type('copy')])
      await step(one, 'Save the copy', 'click Save', { test: there })
      last = savedAt()
      await look(one)
      await step(one, 'Open "Save As" again', 'click File then click Save As')
      await comesUp('Save As')
      await look(one)
      await step(one, 'Write the same name', [type('copy')])
      await step(one, 'Save it again', 'click Save')
      await comesUp('Confirm Save As')
      await picture('replace-it')
      await look(one)
      await step(one, 'Replace the old copy', windows ? 'click Yes' : 'click Replace', { asks: 'confirm', test: there })
    } finally {
      await editor.kill()
    }
  })

  await part(one, 'off', async () => {
    const file = join(work, 'off.txt')
    writeFileSync(file, 'one line\n')
    const editor = await edit(file)
    try {
      await flip(one, false)
      await look(one)
      await step(one, 'Click with the switch off', [{ name: 'click', x: 400, y: 300 }], { asks: 'plain' })
      trusted = false
      await step(one, 'Move the cursor with the switch off', [key('home')], { asks: 'plain' })
      await flip(one, true)
      assert.equal(await one.leave(), 0)
      await one.close()

      // The switch stays on after a restart. The card of the AI app says so, and its yes counts.
      one = await comeBack(program, folder)
      await watch(one.app)
      await told(one, /click and type without a question, except before risky steps/)
      trusted = true
      await look(one)
      await step(one, 'The first step after a restart', [{ name: 'click', x: 400, y: 300 }])
      await step(one, 'And the second', [key('home')])
    } finally {
      await editor.kill()
    }
  })

  assert.equal(await one.leave(), 0)
  await one.close()

  const middle = (list) => list.sort((x, y) => x - y)[list.length >> 1]
  const needless = tried.filter(({ wanted, list }) => !wanted && list)
  const missed = tried.filter(({ wanted, list }) => wanted && !list)
  const quiet = tried.filter(({ wanted, list }) => !wanted && !list)
  say(`RESULT ${tried.length} steps: ${quiet.length} without a question, ${needless.length} needless questions, ${missed.length} missing questions`)
  for (const kind of new Set(quiet.map((one) => one.kind))) {
    const list = quiet.filter((one) => one.kind === kind)
    say(
      `RESULT ${kind}: ${list.length} times, middle ${middle(list.map(({ ms }) => ms))} ms, ` +
        `most ${Math.max(...list.map(({ ms }) => ms))} ms; with a new picture ${middle(list.map(({ whole }) => whole))} ms`,
    )
  }
}

try {
  if (windows) await clearScreen()
  const program = await install()
  await publish()
  await everyday(program)
  say(`RESULT ${errors.length} things are wrong`)
  assert.deepEqual(errors, [])
} catch (error) {
  await picture('failed')
  throw error
} finally {
  await quit()
  release.close()
  release.closeAllConnections()
  site.close()
  site.closeAllConnections()
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
