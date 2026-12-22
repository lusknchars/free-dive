// Opens FreeDive for an AI app, and installs it after the user has said yes.
// It runs inside the MCP server, as plain Node, and does nothing before the
// AI app calls a tool that needs the screen.
import { execFile, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { access, constants, mkdir, mkdtemp, open as openFile, rename, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { answerFile, readAnswer } from './agents.mjs'

export const RELEASES = 'https://github.com/lusknchars/free-dive/releases/latest'
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const MAX_DOWNLOAD = 400 * 1024 * 1024
const REFUSED =
  'The user said "Not now" to FreeDive. Do not ask again. If they want it after all, call freedive_start.'
const NOT_ANSWERED =
  'FreeDive has asked the user and has no answer yet. Ask them to click Allow in the small FreeDive pill on their ' +
  'screen, then call this again.'
const NEEDS_X11 =
  'FreeDive cannot see or control this desktop, because it runs on Wayland. It needs an X11 session: ask the user to ' +
  'sign out and pick one on the sign-in screen, often called "Xorg" or "X11". More about it: ' +
  'https://github.com/lusknchars/free-dive/blob/main/docs/packaging.md#linux-on-wayland'

// The folder Electron picks for the settings of FreeDive.
export function userData({ platform = process.platform, env = process.env, home = homedir() } = {}) {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'FreeDive')
  if (platform === 'win32') return join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'FreeDive')
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'FreeDive')
}

export const pause = (ms, signal) =>
  new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }, ms)
    if (signal?.aborted) stop()
    else signal?.addEventListener('abort', stop, { once: true })
  })

export function createLauncher({
  bridge,
  file,
  platform = process.platform,
  arch = process.arch,
  env = process.env,
  home = homedir(),
  self = { electron: process.versions.electron, execPath: process.execPath, root: ROOT },
  exec = promisify(execFile),
  start = spawn,
  fetcher = fetch,
  releases = RELEASES,
  applications = '/Applications',
  waitMs = 45_000,
}) {
  const mac = platform === 'darwin'
  const windows = platform === 'win32'
  let refused = false // "Not now" counts for this AI app until it is started again.
  let job = null // One download at a time.

  const files = (app) => (mac ? join(app, 'Contents', 'Resources', 'app') : join(dirname(app), 'resources', 'app'))
  function inspect(path, args = []) {
    try {
      const app = realpathSync(path)
      const { version } = JSON.parse(readFileSync(join(args[0] ?? files(app), 'package.json'), 'utf8'))
      return { app, args, version }
    } catch {
      return null // Not there, or something else with this name.
    }
  }

  // The settings FreeDive writes start this server with the program of
  // FreeDive itself. A source checkout also needs its folder as an argument.
  function own() {
    if (!self.electron || !existsSync(join(self.root, 'desktop', 'main.mjs'))) return null
    const app = mac ? resolve(self.execPath, '..', '..', '..') : self.execPath
    const packaged = basename(self.root) === 'app' && /^resources$/i.test(basename(dirname(self.root)))
    return inspect(app, packaged ? [] : [self.root])
  }

  function find() {
    if (env.FREEDIVE_APP) return inspect(env.FREEDIVE_APP)
    const mine = own()
    if (mine) return mine
    if (mac) return inspect(join(applications, 'FreeDive.app')) ?? inspect(join(home, 'Applications', 'FreeDive.app'))
    if (windows) {
      const local = env.LOCALAPPDATA || join(home, 'AppData', 'Local')
      return inspect(join(local, 'Programs', 'FreeDive', 'FreeDive.exe'))
    }
    const folders = (env.PATH || '').split(':').filter(isAbsolute)
    for (const folder of ['/opt/free-dive', ...folders, join(home, '.local', 'bin')]) {
      const found = inspect(join(folder, 'free-dive'))
      if (found) return found
    }
    return null
  }

  const missing = () =>
    windows || mac
      ? 'FreeDive is not on this computer yet. Ask the user whether you may install it (free, about 150 MB). After a ' +
        `yes, call freedive_start with install: true. They can also install it themselves: ${releases}`
      : `FreeDive is not on this computer yet. Ask the user to install it from ${releases} (the .deb file for Debian ` +
        'and Ubuntu, else the .tar.gz file), then call this again.'
  const outdated = (version) =>
    `FreeDive ${version} is on this computer. AI apps can open it from version 0.6.0 on. Ask the user to install the ` +
    `new version from ${releases}. It keeps their settings.`
  const isOld = (version) => /^0\.[0-5]\./.test(version)

  async function launch({ app, args }, agent, session) {
    const child = { ...env, ...session }
    // These are for this server, which may run as FreeDive's own program.
    delete child.ELECTRON_RUN_AS_NODE
    delete child.NODE_OPTIONS
    const options = [...args, `--agent=${agent}`]
    // Settings from another profile of FreeDive belong to that profile.
    if (resolve(dirname(file)) !== resolve(userData({ platform, env, home })))
      options.push(`--user-data-dir=${dirname(file)}`)
    // open makes FreeDive an app of its own. Started directly, it would ask
    // for the macOS permissions in the name of the AI app.
    if (mac) return exec('/usr/bin/open', ['-g', '-n', '-a', app, '--args', ...options], { env: child, timeout: 20_000 })
    const running = start(app, options, { env: child, detached: true, stdio: 'ignore' })
    await new Promise((done, failed) => running.once('spawn', done).once('error', failed))
    running.unref()
  }

  // AI apps often start their servers without the variables of the desktop.
  async function desktop() {
    if (mac || windows || env.DISPLAY || env.WAYLAND_DISPLAY) return {}
    const runtime = env.XDG_RUNTIME_DIR || `/run/user/${process.getuid?.()}`
    const wanted = /^(DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|XDG_SESSION_TYPE|XDG_CURRENT_DESKTOP|DBUS_SESSION_BUS_ADDRESS)=(.+)$/
    const { stdout = '' } = await exec('systemctl', ['--user', 'show-environment'], {
      env: { ...env, XDG_RUNTIME_DIR: runtime },
      timeout: 5000,
    }).catch(() => ({}))
    const found = stdout.split('\n').map((line) => wanted.exec(line)).filter(Boolean)
    return { XDG_RUNTIME_DIR: runtime, DISPLAY: ':0', ...Object.fromEntries(found.map(([, key, value]) => [key, value])) }
  }

  // What freedive_status says while FreeDive is not running.
  function about() {
    const found = find()
    if (!found) return { installed: false, note: missing() }
    if (isOld(found.version)) return { installed: true, note: outdated(found.version) }
    return { installed: true, note: refused ? REFUSED : 'FreeDive is not running. freedive_observe opens it and asks the user.' }
  }

  // Resolves once the user has allowed this AI app and the pill is there.
  async function open({ agent = '', status, signal, notify, again = false }) {
    if (refused && !again) throw Error(REFUSED)
    if (status && status.waiting === undefined)
      throw Error('FreeDive is open, but screen control is off. Ask the user to click "Control my computer" in FreeDive.')
    const session = await desktop()
    if (!mac && !windows && { ...env, ...session }.XDG_SESSION_TYPE === 'wayland') throw Error(NEEDS_X11)
    const began = Date.now()
    if (status) await bridge.start(signal)
    else {
      const found = find()
      if (!found) throw Error(missing())
      if (isOld(found.version)) throw Error(outdated(found.version))
      try {
        await launch(found, agent, session)
      } catch {
        throw Error('FreeDive could not be opened. Ask the user to open it, then call this again.')
      }
    }
    for (;;) {
      notify?.('Waiting for the user to click Allow in the FreeDive pill')
      const now = await bridge.status(signal).catch(() => signal?.throwIfAborted())
      if (now?.desktop) {
        refused = false
        return now
      }
      const answer = readAnswer(answerFile(dirname(file)))
      if (answer && !answer.allowed && answer.at >= began) {
        refused = true
        throw Error(REFUSED)
      }
      if (Date.now() - began >= waitMs) throw Error(NOT_ANSWERED)
      await pause(300, signal)
    }
  }

  async function get(name, signal) {
    const res = await fetcher(`${releases}/download/${name}`, { signal })
    if (!res.ok) throw Error(`The download of FreeDive failed (HTTP ${res.status}). Try again later, or use ${releases}`)
    return res
  }

  async function chip() {
    if (arch === 'arm64') return 'arm64'
    if (windows) return /^ARM/i.test(env.PROCESSOR_IDENTIFIER || '') ? 'arm64' : 'x64'
    // An Intel version of Node on Apple silicon.
    const { stdout = '' } = await exec('/usr/sbin/sysctl', ['-n', 'hw.optional.arm64']).catch(() => ({}))
    return stdout.trim() === '1' ? 'arm64' : 'x64'
  }

  async function download(progress, folder, signal) {
    const ending = (mac ? 'mac-' : 'windows-') + (await chip()) + (mac ? '\\.dmg' : '\\.exe')
    const sums = await (await get('SHA256SUMS.txt', signal)).text()
    const [, sum, name] = new RegExp(`^([a-f0-9]{64}) [ *](FreeDive-[\\d.]+-${ending})$`, 'm').exec(sums) ?? []
    if (!name) throw Error(`The newest FreeDive has no file for this computer. See ${releases}`)
    const res = await get(name, signal)
    const total = Number(res.headers.get('content-length'))
    const hash = createHash('sha256')
    const path = join(folder, name)
    const target = await openFile(path, 'wx', 0o600)
    let size = 0
    try {
      for await (const chunk of res.body) {
        size += chunk.length
        if (size > MAX_DOWNLOAD) throw Error('The download of FreeDive is larger than expected.')
        hash.update(chunk)
        await target.write(chunk)
        if (total) progress.text = `Downloading FreeDive: ${Math.floor((size / total) * 100)}%`
      }
    } finally {
      await target.close()
    }
    if (hash.digest('hex') !== sum) throw Error('The download of FreeDive is damaged. Try again.')
    return path
  }

  async function installMac(image, folder) {
    const disk = join(folder, 'disk')
    const personal = join(home, 'Applications')
    const target = await access(applications, constants.W_OK).then(() => applications, () => personal)
    await mkdir(target, { recursive: true })
    const next = join(target, `.FreeDive-${randomUUID()}.app`)
    const mount = ['attach', '-nobrowse', '-readonly', '-noautoopen', '-mountpoint', disk, image]
    await exec('/usr/bin/hdiutil', mount, { timeout: 120_000 })
    try {
      await exec('/usr/bin/ditto', [join(disk, 'FreeDive.app'), next], { timeout: 180_000 })
      await rename(next, join(target, 'FreeDive.app'))
    } finally {
      await rm(next, { recursive: true, force: true })
      await exec('/usr/bin/hdiutil', ['detach', '-force', disk], { timeout: 60_000 }).catch(() => {})
    }
  }

  function begin() {
    const controller = new AbortController()
    const progress = { text: 'Downloading FreeDive', ended: false, stop: () => controller.abort(Error('Cancelled')) }
    const work = async () => {
      const folder = await mkdtemp(join(tmpdir(), 'free-dive-install-'))
      try {
        const path = await download(progress, folder, controller.signal)
        progress.text = 'Installing FreeDive'
        if (mac) await installMac(path, folder)
        else await exec(path, ['/S'], { timeout: 300_000 })
        if (!find()) throw Error(`FreeDive could not be installed. The user can do it from ${releases}`)
      } finally {
        await rm(folder, { recursive: true, force: true }).catch(() => {})
      }
    }
    progress.done = work()
      .catch((error) => {
        progress.error = error
      })
      .finally(() => {
        progress.ended = true
      })
    return progress
  }

  // Long downloads go on between two calls. Each call waits for its share.
  async function install({ signal, notify } = {}) {
    const found = find()
    if (found && isOld(found.version)) throw Error(outdated(found.version))
    if (found && !job) return { installed: true }
    if (!mac && !windows) throw Error(missing())
    const current = (job ??= begin())
    const end = Date.now() + waitMs
    try {
      while (!current.ended) {
        notify?.(current.text)
        if (Date.now() >= end)
          return { installed: false, note: `${current.text}. Call freedive_start with install: true again to wait for it.` }
        await pause(300, signal)
      }
    } catch (error) {
      current.stop()
      job = null
      throw error
    }
    job = null
    if (current.error) throw current.error
    return { installed: true }
  }

  async function close() {
    job?.stop()
    await job?.done
  }

  return { find, about, open, install, close }
}
