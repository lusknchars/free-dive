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
        // An overloaded Mac notes a press late.
        for (let i = 0; i < 100 && !(real = pressed(1, 0)); i++)
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20)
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

const { english } = await import('../ui/words.mjs')
// --- Hands-free in the installed app. A sound file takes the place of the microphone ---

const errors = []
const check = (ok, text) => {
  if (!ok) errors.push(text)
  say(`${ok ? 'OK    ' : 'WRONG '} ${text}`)
}

// Sentences of computer voices, with a quiet room before and between them.
const rate = 16000
const lead = 45
const script = [
  ['chat', 4],
  ['bread', 5],
  ['enter', 8],
  ['milk', 5],
  ['save', 6],
  ['delete', 7],
  ['no', 5],
  ['file', 13],
  ['escape', 6],
  ['help', 14],
]
function samples(name) {
  const bytes = readFileSync(new URL(`./voice/${name}.wav`, import.meta.url))
  for (let at = 12; ; ) {
    const size = bytes.readUInt32LE(at + 4)
    const start = bytes.byteOffset + at + 8
    if (bytes.toString('latin1', at, at + 4) === 'data') return new Int16Array(bytes.buffer.slice(start, start + size))
    at += 8 + size + (size % 2)
  }
}
function sound(path) {
  const times = {}
  const parts = []
  let length = lead * rate
  for (const [name, gap] of script) {
    const wave = samples(name)
    let last = wave.length - 1
    while (last > 0 && Math.abs(wave[last]) < 650) last--
    times[name] = { from: length / rate, to: (length + last) / rate, next: (length + wave.length + gap * rate) / rate }
    parts.push([length, wave])
    length += wave.length + gap * rate
  }
  const all = Int16Array.from({ length }, () => (Math.random() - 0.5) * 40)
  for (const [at, wave] of parts)
    for (let i = 0; i < wave.length; i++) all[at + i] = Math.max(-32768, Math.min(32767, all[at + i] + wave[i]))
  const head = Buffer.alloc(44)
  head.write('RIFF', 0, 'latin1')
  head.writeUInt32LE(36 + all.byteLength, 4)
  head.write('WAVEfmt ', 8, 'latin1')
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36, 'latin1')
  head.writeUInt32LE(all.byteLength, 40)
  writeFileSync(path, Buffer.concat([head, Buffer.from(all.buffer)]))
  return times
}

// Is a menu open on this computer?
const windowList = `ObjC.import('CoreGraphics')
const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(1, 0)))
JSON.stringify(list.map((one) => [one.kCGWindowOwnerName, one.kCGWindowLayer, one.kCGWindowBounds.Height]))`
async function menuOpen() {
  if (mac) {
    const { stdout } = await exec('osascript', ['-l', 'JavaScript', '-e', windowList])
    const menus = JSON.parse(stdout).filter(([owner, layer]) => layer === 101 && !/FreeDive|Electron/.test(owner))
    say('open menus: ' + JSON.stringify(menus))
    return menus.length > 0
  }
  const koffi = createRequire(import.meta.url)('koffi')
  return !!koffi.load('user32.dll').func('uintptr_t FindWindowW(str16, str16)')('#32768', null)
}

async function speak(program, mode) {
  say(`--- the microphone: ${mode} ---`)
  const file = join(work, `spoken-${mode}.txt`)
  const wave = join(work, 'sentences.wav')
  const times = sound(wave)
  const { app, page, place, middle, close } = await open(program, join(work, 'voice-' + mode), mode === 'device' ? [] : [
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${wave}%noloop`,
    '--disable-features=AudioServiceSandbox,AudioServiceOutOfProcess',
  ], { FREEDIVE_TIMINGS: '1' })
  // What the app itself says about its speed.
  const told = []
  const own = app.process()
  for (const stream of [own.stdout, own.stderr])
    createInterface({ input: stream }).on('line', (line) => told.push({ at: Date.now(), line }))
  const press = async (selector) => point(await place(selector), true)
  // All that the app tells its page, with the time.
  await app.evaluate(({ BrowserWindow, ipcMain }) => {
    globalThis.sent = []
    globalThis.pieces = []
    ipcMain.on('pcm', (_event, sound) => globalThis.pieces.push([Date.now(), sound.length]))
    for (const { webContents } of BrowserWindow.getAllWindows()) {
      const send = webContents.send
      webContents.send = function (...args) {
        try {
          globalThis.sent.push({ at: Date.now(), op: args[1], value: JSON.parse(JSON.stringify(args[2] ?? null)) })
        } catch {}
        return send.apply(this, args)
      }
    }
  })
  await page.evaluate(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (wanted) => {
      const stream = await real(wanted)
      window.micAt = Date.now()
      window.micName = stream.getAudioTracks()[0].label
      window.micHas = JSON.stringify(stream.getAudioTracks()[0].getSettings())
      return stream
    }
  })
  if (mac) {
    // The sound comes from a file. If this Mac would ask a person about its microphone, skip that question.
    const status = await app.evaluate(({ systemPreferences }) => systemPreferences.getMediaAccessStatus('microphone'))
    say('the permission for the microphone: ' + status)
    if (status !== 'granted')
      await app.evaluate(({ systemPreferences }) => void (systemPreferences.askForMediaAccess = async () => true))
  }
  await page.waitForSelector('body.desktop #hub:not([hidden])')
  await page.locator('#hubFree').scrollIntoViewIfNeeded()
  await pause(800)
  await picture('the-card')
  const pressed = Date.now()
  await press('#hubFree')
  await pause(1500)
  await picture('the-download')
  let mic = await until('the microphone', () => page.evaluate(() => window.micAt), 300_000)
  let player
  if (mode === 'device') {
    player = spawn('afplay', [wave], { stdio: 'inherit' })
    mic = Date.now()
  }
  check(true, `one click gets the speech pack and opens the microphone, after ${((mic - pressed) / 1000).toFixed(1)} s`)
  say('the microphone: ' + (await page.evaluate(() => window.micName + ' ' + window.micHas)))
  if (await page.locator('#hubClose').isVisible()) await press('#hubClose')
  await page.waitForSelector('#hub', { state: 'hidden' })
  await point(middle)
  writeFileSync(file, '')
  const editor = await edit(file, Number(process.env.FREEDIVE_LETTERS) || 1.6)
  try {
    await picture('it-listens')
    const load = () =>
      app.evaluate(({ app }) => app.getAppMetrics().reduce((sum, one) => sum + (one.cpu.cumulativeCPUUsage ?? NaN), 0))
    const time = (name, what = 'to') => mic + times[name][what] * 1000
    const before = await load()
    const from = Date.now()
    await pause(Math.min(8000, time('chat', 'from') - Date.now() - 1500))
    say(`listening costs ${(((await load()) - before) * 100000 / (Date.now() - from)).toFixed(1)} % of one processor core`)
    check(Date.now() < time('chat', 'from'), 'the editor is open before the first word')

    const look = () =>
      page.evaluate(() => {
        const text = (id) => (document.querySelector(id).hidden ? '' : document.querySelector(id).textContent.trim())
        return { view: document.querySelector('#pill').dataset.view, say: text('#say'), why: text('#review') && text('#why') }
      })
    // What the app did after this sentence, until the next one begins.
    const after = async (name, shot) => {
      if (shot) {
        await pause(time(name) + shot - Date.now())
        await picture('after-' + name)
      }
      let seen = shot && (await look())
      // The page can be a moment behind the app.
      for (let i = 0; i < 20 && name === 'delete' && !/yes [a-z]+/i.test(seen.say); i++) {
        await pause(150)
        seen = await look()
      }
      await pause(Math.max(0, time(name, 'next') - Date.now() - 200))
      const all = (await app.evaluate(() => globalThis.sent)).filter(
        (one) => one.at >= time(name, 'from') && one.at < time(name, 'next') - 200,
      )
      const states = all.filter((one) => one.op === 'state').map(({ at, value }) => ({ at, ...value }))
      const heard = all.filter((one) => one.op === 'transcript' && one.value?.text).at(-1)?.value.text
      const did = states.filter((one) => ['running', 'done', 'review', 'error'].includes(one.phase))
      const line = did.map((one) => `${one.phase} ${Math.round(one.at - time(name))} ms (${english(one.text)})`).join(', ')
      say(`"${heard ?? ''}": ${line || 'nothing'}`)
      const speed = told.filter((one) => /^(timing|accessibility) /.test(one.line) && one.at >= time(name) - 1500 && one.at < time(name, 'next') - 200)
      if (speed.length) say('  its own times: ' + speed.map((one) => `${one.line.replace('timing ', '')} at ${Math.round(one.at - time(name))}`).join(', '))
      return { all, states, seen, phase: states.at(-1)?.phase }
    }
    const talk = await after('chat')
    const leaked = JSON.stringify(talk.all).match(/pasta|lunch|thinking about|today/i)
    check(!talk.states.length && !leaked, 'talk without its name does nothing')
    check((await after('bread')).phase === 'done', '"FreeDive, type …" types without a click')
    check((await after('enter')).phase === 'done', '"Press enter" right after that needs no name')
    check((await after('milk')).phase === 'done', 'and the next text')
    check((await after('save', 2500)).phase === 'done', '"FreeDive, save the file"')
    const text = readFileSync(file, 'utf8')
    say('the file: ' + JSON.stringify(text))
    check(/^one loaf of bread\r?\ntwo bottles of milk\s*$/i.test(text), 'the file has both lines, without a wrong letter')
    const asked = await after('delete', 2500)
    check(asked.phase === 'review' && /yes [a-z]+/i.test(asked.seen.say), `Delete asks and wants a word: ${JSON.stringify(asked.seen)}`)
    check((await after('no')).phase === 'idle', '"No" ends it')
    const clicked = await after('file', 9000)
    check(clicked.phase === 'done', '"FreeDive, click on File" clicks')
    if (windows || mac) check(await menuOpen(), 'and the menu is open')
    check((await after('escape', 2500)).phase === 'done', '"Press escape"')
    if (windows || mac) check(!(await menuOpen()), 'and the menu is closed')
    check((await after('help', 9000)).phase === 'done', '"FreeDive, click on Help" clicks')
    if (windows || mac) check(await menuOpen(), 'and the Help menu is open')
  } finally {
    const all = await app.evaluate(() => globalThis.sent).catch(() => [])
    const lines = all.map((one) => `${((one.at - mic) / 1000).toFixed(2)} ${one.op} ${JSON.stringify(one.value)?.slice(0, 400)}`)
    writeFileSync(join(pictures, `messages-${mode}.txt`), lines.join('\n'))
    writeFileSync(join(pictures, `own-lines-${mode}.txt`), told.map((one) => ((one.at - mic) / 1000).toFixed(2) + ' ' + one.line).join('\n'))
    const pieces = await app.evaluate(() => globalThis.pieces).catch(() => [])
    if (!pieces.length) check(false, `${mode}: no sound reaches FreeDive`)
    else {
      const parts = []
      for (const [at, length] of pieces) {
        const i = Math.floor((at - pieces[0][0]) / 5000)
        parts[i] = (parts[i] ?? 0) + length
      }
      const whole = Array.from(parts, (one) => one ?? 0).slice(0, -1)
      const all = whole.reduce((sum, one) => sum + one, 0) / (whole.length * 5 * rate)
      const seconds = (pieces.at(-1)[0] - pieces[0][0]) / 1000
      const heard = pieces.reduce((sum, [, length]) => sum + length, 0) / rate
      say(
        `RESULT ${mode}: ${heard.toFixed(1)} s of sound in ${seconds.toFixed(1)} s, ` +
          `percent in each 5 s: ${whole.map((one) => Math.round(one / rate / 0.05)).join(' ')}`,
      )
      check(all > 0.97, `${mode}: ${(all * 100).toFixed(1)} % of the sound reaches FreeDive`)
    }
    player?.kill()
    writeFileSync(join(pictures, 'sentences.wav'), readFileSync(wave))
    editor.kill()
  }
  await close()
}

try {
  if (windows) await clearScreen()
  const program = await install()
  for (const mode of (process.env.FREEDIVE_MICS ?? 'file,device').split(',')) {
    try {
      await speak(program, mode)
    } catch (error) {
      check(false, `${mode}: ${error.message.split('\n')[0]}`)
      await picture(mode + '-failed')
      await quit()
      await pause(2000)
    }
  }
  if (errors.length) throw Error('Not right: ' + errors.join('; '))
  say('Hands-free works in the installed app')
} catch (error) {
  await picture('failed')
  throw error
} finally {
  await quit()
  release.close()
  release.closeAllConnections()
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
process.exit()
