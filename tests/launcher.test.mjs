import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { answerFile, bridgeFile, writeAnswer } from '../desktop/agents.mjs'
import { createLauncher, RELEASES, userData } from '../desktop/launcher.mjs'

// An empty home folder, and FreeDive where its installer puts it.
function computer(t, platform) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'free-dive-launcher-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const home = join(base, 'home')
  const applications = join(base, 'Applications')
  mkdirSync(home)
  mkdirSync(applications)
  const env = {
    PATH: '',
    LOCALAPPDATA: join(home, 'Local'),
    APPDATA: join(home, 'Roaming'),
    ELECTRON_RUN_AS_NODE: '1',
    NODE_OPTIONS: '--x',
  }
  const place = {
    darwin: join(applications, 'FreeDive.app'),
    win32: join(env.LOCALAPPDATA, 'Programs', 'FreeDive', 'FreeDive.exe'),
    linux: join(home, '.local', 'bin', 'free-dive'),
  }[platform]
  function put(version, at = place) {
    const files = platform === 'darwin' ? join(at, 'Contents', 'Resources', 'app') : join(dirname(at), 'resources', 'app')
    mkdirSync(files, { recursive: true })
    writeFileSync(join(files, 'package.json'), JSON.stringify({ version }))
    if (platform !== 'darwin') writeFileSync(at, '')
    return at
  }
  const folder = userData({ platform, env, home })
  mkdirSync(folder, { recursive: true })
  return { base, home, applications, env, place, put, folder, file: bridgeFile(folder), platform }
}

// FreeDive itself: status() says what the bridge would answer.
function launcher(pc, { status = async () => { throw Error('closed') }, ...options } = {}) {
  const calls = []
  const bridge = { status, start: async () => calls.push(['bridge start']) }
  const start = (app, args, { env, detached }) => {
    calls.push([app, args, env, detached])
    const child = Object.assign(new EventEmitter(), { unref() {} })
    setImmediate(() => child.emit('spawn'))
    return child
  }
  const exec = async (program, args, { env } = {}) => {
    calls.push([program, args, env])
    return { stdout: '' }
  }
  const { platform, env, home, applications, file } = pc
  const l = createLauncher({ bridge, file, platform, arch: 'arm64', env, home, applications, self: {}, start, exec, waitMs: 10_000, ...options })
  return { ...l, calls }
}

test('the settings folder is the one Electron uses', () => {
  const home = join('/', 'home', 'me')
  assert.equal(userData({ platform: 'darwin', env: {}, home }), join(home, 'Library', 'Application Support', 'FreeDive'))
  assert.equal(userData({ platform: 'win32', env: {}, home }), join(home, 'AppData', 'Roaming', 'FreeDive'))
  assert.equal(userData({ platform: 'win32', env: { APPDATA: 'R' }, home }), join('R', 'FreeDive'))
  assert.equal(userData({ platform: 'linux', env: {}, home }), join(home, '.config', 'FreeDive'))
  assert.equal(userData({ platform: 'linux', env: { XDG_CONFIG_HOME: 'C' }, home }), join('C', 'FreeDive'))
})

for (const platform of ['darwin', 'win32', 'linux'])
  test(`FreeDive is found where it is installed (${platform})`, (t) => {
    const pc = computer(t, platform)
    const { find, about } = launcher(pc)
    assert.equal(find(), null)
    assert.equal(about().installed, false)
    assert.match(about().note, new RegExp(RELEASES))
    // Something else with that name is not FreeDive.
    mkdirSync(platform === 'darwin' ? pc.place : dirname(pc.place), { recursive: true })
    if (platform !== 'darwin') writeFileSync(pc.place, '')
    assert.equal(find(), null)
    pc.put('0.6.0')
    assert.deepEqual(find(), { app: pc.place, args: [], version: '0.6.0' })
    assert.match(about().note, /freedive_observe opens it/)
    pc.put('0.5.0')
    assert.match(about().note, /0\.5\.0 is on this computer/)
  })

test('a personal Applications folder, a link in PATH and a chosen place count too', { skip: process.platform === 'win32' }, (t) => {
  const mac = computer(t, 'darwin')
  const own = mac.put('0.6.0', join(mac.home, 'Applications', 'FreeDive.app'))
  assert.equal(launcher(mac).find().app, own)
  const other = mac.put('0.7.0', join(mac.base, 'Else', 'FreeDive.app'))
  mac.env.FREEDIVE_APP = other
  assert.equal(launcher(mac).find().app, other)

  const linux = computer(t, 'linux')
  const real = linux.put('0.6.0', join(linux.base, 'free-dive-linux-x64', 'free-dive'))
  mkdirSync(join(linux.base, 'bin'))
  symlinkSync(real, join(linux.base, 'bin', 'free-dive'))
  linux.env.PATH = `relative:${join(linux.base, 'bin')}`
  assert.equal(launcher(linux).find().app, real)
})

test('settings written by FreeDive open the same FreeDive again', (t) => {
  const pc = computer(t, 'darwin')
  pc.put('0.6.0')
  const mine = pc.put('0.6.1', join(pc.base, 'Mine', 'FreeDive.app'))
  const root = join(mine, 'Contents', 'Resources', 'app')
  const execPath = join(mine, 'Contents', 'MacOS', 'Electron')
  // The package for npx has no app next to it, even inside another Electron.
  assert.equal(launcher(pc, { self: { electron: '45', execPath, root } }).find().version, '0.6.0')
  mkdirSync(join(root, 'desktop'))
  writeFileSync(join(root, 'desktop', 'main.mjs'), '')
  assert.deepEqual(launcher(pc, { self: { electron: '45', execPath, root } }).find(), { app: mine, args: [], version: '0.6.1' })
  assert.equal(launcher(pc, { self: { electron: undefined, execPath, root } }).find().version, '0.6.0')

  // From the source code, Electron needs to know the folder.
  const code = join(pc.base, 'free-dive')
  mkdirSync(join(code, 'desktop'), { recursive: true })
  writeFileSync(join(code, 'desktop', 'main.mjs'), '')
  writeFileSync(join(code, 'package.json'), '{"version":"0.6.2"}')
  assert.deepEqual(launcher(pc, { self: { electron: '45', execPath, root: code } }).find(), { app: mine, args: [code], version: '0.6.2' })
})

for (const platform of ['darwin', 'win32', 'linux'])
  test(`FreeDive starts as an app of its own (${platform})`, async (t) => {
    const pc = computer(t, platform)
    pc.put('0.6.0')
    pc.env.DISPLAY = ':1'
    let asked = 0
    const l = launcher(pc, { status: async () => ({ desktop: ++asked > 2 }) })
    const notes = []
    await l.open({ agent: 'Claude Code', notify: (note) => notes.push(note) })
    assert.match(notes[0], /click Allow/)
    assert.equal(l.calls.length, 1)
    const [program, args, env] = l.calls[0]
    if (platform === 'darwin') {
      assert.equal(program, '/usr/bin/open')
      assert.deepEqual(args, ['-g', '-n', '-a', pc.place, '--args', '--agent=Claude Code'])
    } else {
      assert.deepEqual([program, args, l.calls[0][3]], [pc.place, ['--agent=Claude Code'], true])
    }
    // These two are only for the server, which may be the program of FreeDive.
    assert.equal(env.ELECTRON_RUN_AS_NODE, undefined)
    assert.equal(env.NODE_OPTIONS, undefined)
    assert.equal(env.DISPLAY, ':1')
  })

test('settings in another folder, and a desktop that the AI app does not name', async (t) => {
  const pc = computer(t, 'linux')
  pc.put('0.6.0')
  const other = join(pc.base, 'profile')
  const exec = async (program) => ({
    stdout: program === 'systemctl' ? 'HOME=/x\nWAYLAND_DISPLAY=wayland-0\nDISPLAY=:7\nSECRET=1\n' : '',
  })
  const l = launcher({ ...pc, file: bridgeFile(other) }, { status: async () => (l.calls.length ? { desktop: true } : null), exec })
  await l.open({ agent: 'x' })
  const [, args, env] = l.calls[0]
  assert.deepEqual(args, ['--agent=x', `--user-data-dir=${other}`])
  assert.deepEqual([env.DISPLAY, env.WAYLAND_DISPLAY, env.SECRET], [':7', 'wayland-0', undefined])

  const plain = launcher(pc, { status: async () => ({ desktop: true }), exec: async () => { throw Error('No systemd') } })
  await plain.open({ agent: 'x' })
  assert.equal(plain.calls[0][2].DISPLAY, ':0')
})

test('on Wayland the AI app hears what is missing, and nothing opens', async (t) => {
  const pc = computer(t, 'linux')
  pc.put('0.6.0')
  const status = async () => null
  const named = launcher({ ...pc, env: { ...pc.env, DISPLAY: ':0', XDG_SESSION_TYPE: 'wayland' } }, { status })
  await assert.rejects(named.open({ agent: 'x' }), /runs on Wayland.*X11 session/)
  await assert.rejects(named.open({ agent: 'x', status: { desktop: false, waiting: false } }), /runs on Wayland/)
  assert.deepEqual(named.calls, [])
  const exec = async () => ({ stdout: 'WAYLAND_DISPLAY=wayland-0\nDISPLAY=:0\nXDG_SESSION_TYPE=wayland\n' })
  const found = launcher(pc, { status, exec })
  await assert.rejects(found.open({ agent: 'x' }), /runs on Wayland/)
  assert.equal(found.calls.length, 0)
})

test('a FreeDive that runs only gets the question', async (t) => {
  const pc = computer(t, 'darwin')
  const l = launcher(pc, { status: async () => ({ desktop: true, waiting: false }) })
  await l.open({ agent: 'x', status: { desktop: false, waiting: false } })
  assert.deepEqual(l.calls, [['bridge start']])
  // Before 0.6.0 there was no such question.
  await assert.rejects(l.open({ status: { desktop: false } }), /Control my computer/)
})

test('"Not now" ends the call and is remembered until the user wants FreeDive', async (t) => {
  const pc = computer(t, 'darwin')
  pc.put('0.6.0')
  const answers = answerFile(pc.folder)
  // An answer from before is not the answer to this question.
  writeAnswer(answers, false)
  await new Promise((r) => setTimeout(r, 5))
  let allowed = false
  const l = launcher(pc, { status: async () => ({ desktop: allowed }), waitMs: 400 })
  await assert.rejects(l.open({ agent: 'x' }), /click Allow in the small FreeDive pill/)
  setTimeout(() => writeAnswer(answers, false), 30)
  await assert.rejects(l.open({ agent: 'x' }), /said "Not now"/)
  const before = l.calls.length
  await assert.rejects(l.open({ agent: 'x' }), /said "Not now"/)
  assert.equal(l.calls.length, before, 'nothing may ask the user again')
  assert.match(l.about().note, /Not now/)
  allowed = true
  await l.open({ agent: 'x', again: true })
  assert.match(l.about().note, /freedive_observe opens it/)
  await l.open({ agent: 'x' })
})

test('a cancelled call stops waiting, and problems have a plain text', async (t) => {
  const pc = computer(t, 'darwin')
  await assert.rejects(launcher(pc).open({ agent: 'x' }), /not on this computer yet/)
  pc.put('0.6.0')
  const controller = new AbortController()
  setTimeout(() => controller.abort(Error('Cancelled by the app')), 20)
  await assert.rejects(launcher(pc).open({ agent: 'x', signal: controller.signal }), /Cancelled by the app/)
  const broken = launcher(pc, { exec: async () => { throw Error('/usr/bin/open: secret path') } })
  await assert.rejects(broken.open({ agent: 'x' }), /^Error: FreeDive could not be opened\. Ask the user/)
  pc.put('0.5.0')
  const old = launcher(pc)
  await assert.rejects(old.open({ agent: 'x' }), /install the new version/)
  await assert.rejects(old.install(), /install the new version/)
  assert.deepEqual(old.calls, [])
})

// The release page with one file for this computer.
function releases(name, data, { sum = createHash('sha256').update(data).digest('hex'), slow = false } = {}) {
  const asked = []
  const fetcher = async (url, { signal }) => {
    asked.push(url.split('/download/')[1])
    if (url.endsWith('SHA256SUMS.txt')) return new Response(`${'0'.repeat(64)}  free-dive.html\n${sum}  ${name}\n`)
    if (!url.endsWith(name)) return new Response('', { status: 404 })
    const body = new ReadableStream({
      async pull(c) {
        if (slow) await new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason), { once: true }))
        c.enqueue(new TextEncoder().encode(data))
        c.close()
      },
    })
    return new Response(body, { headers: { 'content-length': String(data.length) } })
  }
  return { fetcher, asked }
}
const leftovers = () => new Set(readdirSync(tmpdir()).filter((name) => name.startsWith('free-dive-install-')))

test('after a yes, FreeDive is downloaded, checked and installed on a Mac', async (t) => {
  const pc = computer(t, 'darwin')
  const page = releases('FreeDive-0.6.0-mac-arm64.dmg', 'the disk image')
  const before = leftovers()
  const steps = []
  const exec = async (program, args) => {
    const [command] = args
    steps.push([program, command])
    if (command === 'attach') {
      assert.equal(readFileSync(args.at(-1), 'utf8'), 'the disk image')
      pc.put('0.6.0', join(args[args.indexOf('-mountpoint') + 1], 'FreeDive.app'))
    } else if (program === '/usr/bin/ditto') cpSync(args[0], args[1], { recursive: true })
    return { stdout: '' }
  }
  const l = launcher(pc, { fetcher: page.fetcher, exec })
  assert.deepEqual(await l.install(), { installed: true })
  assert.equal(l.find().app, pc.place)
  assert.deepEqual(readdirSync(pc.applications), ['FreeDive.app'])
  assert.deepEqual(steps.map((s) => s[1]).filter((s) => /tach/.test(s)), ['attach', 'detach'])
  assert.deepEqual(page.asked, ['SHA256SUMS.txt', 'FreeDive-0.6.0-mac-arm64.dmg'])
  assert.deepEqual([...leftovers()].filter((name) => !before.has(name)), [])
  // It is there now.
  assert.deepEqual(await l.install(), { installed: true })
  assert.equal(page.asked.length, 2)
})

test('the Windows installer runs silently', async (t) => {
  const pc = computer(t, 'win32')
  const page = releases('FreeDive-0.6.0-windows-x64.exe', 'installer')
  let ran
  const exec = async (program, args) => {
    ran = [readFileSync(program, 'utf8'), args]
    pc.put('0.6.0')
  }
  const l = launcher(pc, { arch: 'x64', fetcher: page.fetcher, exec })
  assert.deepEqual(await l.install(), { installed: true })
  assert.deepEqual(ran, ['installer', ['/S']])
})

test('a damaged, missing or cancelled download installs nothing', async (t) => {
  const pc = computer(t, 'darwin')
  const exec = async () => assert.fail('nothing may be installed')
  const name = 'FreeDive-0.6.0-mac-arm64.dmg'
  const damaged = releases(name, 'something else', { sum: 'b'.repeat(64) })
  await assert.rejects(launcher(pc, { fetcher: damaged.fetcher, exec }).install(), /damaged/)
  const other = releases('FreeDive-0.6.0-mac-x64.dmg', 'x')
  await assert.rejects(launcher(pc, { fetcher: other.fetcher, exec }).install(), /no file for this computer/)
  const down = async () => new Response('', { status: 503 })
  await assert.rejects(launcher(pc, { fetcher: down, exec }).install(), /HTTP 503/)

  const slow = releases(name, 'x', { slow: true })
  const l = launcher(pc, { fetcher: slow.fetcher, exec, waitMs: 50 })
  // A long download goes on, and the next call waits for the same one.
  assert.match((await l.install()).note, /install: true again/)
  assert.match((await l.install()).note, /install: true again/)
  assert.equal(slow.asked.length, 2)
  const controller = new AbortController()
  setTimeout(() => controller.abort(Error('Cancelled by the app')), 10)
  await assert.rejects(l.install({ signal: controller.signal }), /Cancelled by the app/)
  await l.close()
  assert.equal(existsSync(pc.place), false)
})

test('on Linux the user installs FreeDive', async (t) => {
  await assert.rejects(launcher(computer(t, 'linux')).install(), /Ask the user to install it/)
})
