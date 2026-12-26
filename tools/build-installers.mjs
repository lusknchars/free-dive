// Usage: node tools/build-installers.mjs <target> [electron.zip] [--check]
// Targets: darwin-arm64 darwin-x64 (on macOS), linux-x64 linux-arm64 (on Linux),
// win32-x64 win32-arm64 (on Linux or macOS with makensis). Without a ZIP the pinned
// official Electron build is downloaded and checked against Electron's checksums.
// Native modules for a different OS or CPU are fetched by tools/fetch-native.mjs.
import { execFileSync } from 'node:child_process'
import {
  accessSync,
  chmodSync,
  constants,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { root, manifest, sha256, stageApp, verifyElectron } from './stage-app.mjs'
import { fetchNative, targets } from './fetch-native.mjs'

const args = process.argv.slice(2)
const [target] = args
const check = args.includes('--check')
const input = args.slice(1).find((a) => a !== '--check')
if (!targets.includes(target) || args.slice(1).some((a) => a.startsWith('--') && a !== '--check'))
  throw Error('Expected one of ' + targets.join(', ') + ', then optionally the official Electron ZIP and --check')
const [os, arch] = target.split('-')
const mac = os === 'darwin'
const win = os === 'win32'
const hosts = mac ? ['darwin'] : win ? ['linux', 'darwin'] : ['linux']
if (!hosts.includes(process.platform))
  throw Error('Build ' + target + ' on ' + hosts.join(' or ') + '. Mac builds need macOS and .deb builds need Linux.')
// Only run the bundled runtime when this machine can execute it.
const native = process.platform === os && process.arch === arch
if (!native && !process.env.FREEDIVE_NATIVE_MODULES) process.env.FREEDIVE_NATIVE_MODULES = fetchNative(target)
async function electronZip() {
  if (input) return resolve(input)
  const { downloadArtifact } = await import('@electron/get')
  return downloadArtifact({
    version: manifest.devDependencies.electron,
    platform: os,
    arch,
    artifactName: 'electron',
  })
}
const zip = await electronZip()
const { version } = manifest
const base = 'FreeDive-' + version
const icon = join(root, 'assets', mac ? 'icon.icns' : win ? 'icon.ico' : 'icon.png')
const debArch = { x64: 'amd64', arm64: 'arm64' }[arch]
const out = join(root, 'out')
const id = 'io.github.lusknchars.free-dive'
const exec = (binary, args, options = {}) => execFileSync(binary, args, { stdio: 'inherit', ...options })
const write = (file, contents, mode = 0o644) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, contents, { mode })
}
const copy = (src, file) => {
  mkdirSync(dirname(file), { recursive: true })
  copyFileSync(src, file)
}
const tools = mac
  ? ['ditto', 'plutil', 'codesign', 'pkgbuild']
  : win
    ? ['unzip', 'makensis']
    : ['unzip', 'dpkg-deb']
for (const command of tools) {
  if (
    !process.env.PATH.split(delimiter).some((dir) => {
      try {
        accessSync(join(dir, command), constants.X_OK)
        return true
      } catch {
        return false
      }
    })
  )
    throw Error('Missing tool: ' + command)
}
await verifyElectron(target, zip)
accessSync(icon)
if (win) accessSync(join(root, 'tools/windows.nsi'))
stageApp(target)
console.log('Verified runtime ZIP and checked build inputs for ' + target)

async function deliver(src, name) {
  const digest = await sha256(src)
  const path = join(out, name)
  // Build and hash before replacing a previous installer.
  const temp = mkdtempSync(join(out, '.deliver-'))
  try {
    copyFileSync(src, join(temp, name))
    write(join(temp, name + '.sha256'), digest + '  ' + name + '\n')
    for (const suffix of ['', '.sha256']) renameSync(join(temp, name + suffix), path + suffix)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
  console.log(digest + '  ' + name)
}

function smoke(executable, app) {
  if (!native) {
    console.warn('Skipped the runtime smoke test: this machine cannot run ' + target + ' binaries.')
    return
  }
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH,
    ELECTRON_RUN_AS_NODE: '1',
  }
  exec(
    executable,
    [
      '--input-type=module',
      '-e',
      [
        "import koffi from 'koffi'",
        "import {createRequire} from 'node:module'",
        "const {OnlineRecognizer}=createRequire(import.meta.url)('sherpa-onnx-node')",
        "if(![OnlineRecognizer,koffi.load].every(x=>typeof x==='function')) throw Error('Incomplete app runtime')",
      ].join('\n'),
    ],
    { cwd: app, env },
  )
}

async function buildMac(dir) {
  const extracted = join(dir, 'electron')
  const payload = join(dir, 'payload')
  const bundle = join(payload, 'FreeDive.app')
  const contents = join(bundle, 'Contents')
  const resources = join(contents, 'Resources')
  const app = join(resources, 'app')
  const plist = join(contents, 'Info.plist')
  mkdirSync(payload)
  exec('ditto', ['-x', '-k', zip, extracted])
  renameSync(join(extracted, 'Electron.app'), bundle)
  for (const file of ['LICENSE', 'LICENSES.chromium.html']) copy(join(extracted, file), join(resources, file))
  unlinkSync(join(resources, 'default_app.asar'))
  const files = stageApp(target, app)
  copy(icon, join(resources, 'electron.icns'))
  for (const [k, v] of Object.entries({
    CFBundleName: 'FreeDive',
    CFBundleDisplayName: 'FreeDive',
    CFBundleIdentifier: id,
    CFBundleShortVersionString: version,
    CFBundleVersion: version,
    NSMicrophoneUsageDescription: 'Transcribe your spoken instructions when you turn on the microphone.',
  }))
    exec('plutil', ['-replace', k, '-string', v, plist])
  for (const key of [
    'NSCameraUsageDescription',
    'NSBluetoothAlwaysUsageDescription',
    'NSBluetoothPeripheralUsageDescription',
    'NSAudioCaptureUsageDescription',
  ]) {
    exec('plutil', ['-remove', key, plist])
  }
  write(
    join(resources, 'install-voice.command'),
    [
      '#!/bin/sh',
      'set -eu',
      'dir=$(CDPATH="" cd -- "$(dirname -- "$0")" && pwd)',
      'export ELECTRON_RUN_AS_NODE=1',
      'exec "$dir/../MacOS/Electron" "$dir/app/tools/voice-install.mjs" "$@"',
      '',
    ].join('\n'),
    0o755,
  )
  // Sign nested native modules before the outer app. No developer identity or notarization is assumed.
  const sign = ['--force', '--timestamp=none', '--sign', '-']
  for (const file of files) if (/\.(node|dylib)$/.test(file)) exec('codesign', [...sign, join(app, file)])
  exec('codesign', [...sign, '--deep', bundle])
  exec('codesign', ['--verify', '--strict', '--deep', bundle])
  smoke(join(contents, 'MacOS/Electron'), app)
  const pkg = base + '-mac-' + arch + '.pkg'
  const components = join(dir, 'components.plist')
  exec('pkgbuild', ['--analyze', '--root', payload, components])
  exec('plutil', ['-replace', '0.BundleIsRelocatable', '-bool', 'NO', components])
  exec('pkgbuild', [
    '--root',
    payload,
    '--component-plist',
    components,
    '--identifier',
    id,
    '--version',
    version,
    '--install-location',
    '/Applications',
    join(dir, pkg),
  ])
  await deliver(join(dir, pkg), pkg)
  if (process.env.FREEDIVE_SKIP_DMG === '1') return
  const dmg = base + '-mac-' + arch + '.dmg'
  symlinkSync('/Applications', join(payload, 'Applications'))
  try {
    await diskImage(payload, join(dir, dmg))
  } catch (e) {
    // A release needs both files. For a build on your own Mac the PKG is enough.
    if (process.env.CI) throw e
    console.warn('PKG built. Optional DMG unavailable: ' + e.message)
    return
  }
  await deliver(join(dir, dmg), dmg)
}

// macOS sometimes looks through the new app just then and answers "Resource busy". A little later it works.
async function diskImage(folder, file) {
  const options = ['-ov', '-volname', 'FreeDive', '-srcfolder', folder, '-fs', 'HFS+', '-format', 'UDZO']
  for (let left = 6; ; left--) {
    try {
      exec('hdiutil', ['create', ...options, file])
      break
    } catch (e) {
      if (!left) throw e
      console.warn('No disk image yet. Trying again in 5 seconds.')
      await new Promise((done) => setTimeout(done, 5000))
    }
  }
  exec('hdiutil', ['verify', file])
}

function extractElectron(payload) {
  mkdirSync(payload, { recursive: true })
  exec('unzip', ['-q', zip, '-d', payload])
  unlinkSync(join(payload, 'resources/default_app.asar'))
  const app = join(payload, 'resources/app')
  stageApp(target, app)
  return app
}

async function buildWindows(dir) {
  const payload = join(dir, 'payload')
  extractElectron(payload)
  renameSync(join(payload, 'electron.exe'), join(payload, 'FreeDive.exe'))
  copy(icon, join(dir, 'icon.ico'))
  copy(icon, join(payload, 'icon.ico'))
  write(
    join(payload, 'install-voice.cmd'),
    [
      '@echo off',
      'setlocal',
      'set "ELECTRON_RUN_AS_NODE=1"',
      '"%~dp0FreeDive.exe" "%~dp0resources\\app\\tools\\voice-install.mjs" %*',
      'if errorlevel 1 (pause & exit /b 1)',
      'echo Voice model ready. Restart FreeDive.',
      'pause',
      '',
    ].join('\r\n'),
  )
  // Delete exactly the installed files, preserving local settings and any extra files.
  const commands = []
  function collect(folder) {
    for (const entry of readdirSync(join(payload, folder), { withFileTypes: true })) {
      if (!/^[\w .@+-]+$/.test(entry.name)) throw Error('Unexpected payload name: ' + entry.name)
      const path = join(folder, entry.name)
      if (entry.isDirectory()) collect(path)
      else if (!entry.isFile()) throw Error('Unexpected payload entry: ' + path)
      commands.push(
        (entry.isDirectory() ? 'RMDir' : 'Delete') + ' "$INSTDIR\\' + path.replaceAll('/', '\\') + '"',
      )
    }
  }
  collect('')
  write(join(dir, 'uninstall-files.nsh'), commands.join('\n') + '\n')
  copy(join(root, 'tools/windows.nsi'), join(dir, 'windows.nsi'))
  // makensis aborts with std::bad_alloc when no UTF-8 locale is set, which is the
  // default for apps and agents started outside a login shell.
  const locale = process.env.LC_ALL || process.env.LC_CTYPE || process.env.LANG || ''
  const env = /utf-?8/i.test(locale)
    ? process.env
    : { ...process.env, LC_ALL: process.platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8' }
  exec('makensis', ['-V2', '-DVERSION=' + version, '-DARCH=' + arch, ...(arch === 'arm64' ? ['-DARM64'] : []), 'windows.nsi'], {
    cwd: dir,
    env,
  })
  await deliver(join(dir, 'FreeDive-' + arch + '.exe'), base + '-windows-' + arch + '.exe')
}

async function buildLinux(dir) {
  const tree = join(dir, 'deb')
  const payload = join(tree, 'opt/free-dive')
  const app = extractElectron(payload)
  const binary = join(payload, 'free-dive')
  renameSync(join(payload, 'electron'), binary)
  for (const f of [binary, join(payload, 'chrome_crashpad_handler')]) chmodSync(f, 0o755)
  // Ubuntu 23.10 and newer only allow Chromium's sandbox through this set-user-ID helper.
  chmodSync(join(payload, 'chrome-sandbox'), 0o4755)
  smoke(binary, app)
  write(
    join(payload, 'install-voice'),
    [
      '#!/bin/sh',
      'set -eu',
      'dir=$(CDPATH="" cd -- "$(dirname -- "$0")" && pwd)',
      'export ELECTRON_RUN_AS_NODE=1',
      'exec "$dir/free-dive" "$dir/resources/app/tools/voice-install.mjs" "$@"',
      '',
    ].join('\n'),
    0o755,
  )
  mkdirSync(join(tree, 'usr/bin'), { recursive: true })
  symlinkSync('/opt/free-dive/free-dive', join(tree, 'usr/bin/free-dive'))
  copy(icon, join(tree, 'usr/share/icons/hicolor/512x512/apps/free-dive.png'))
  write(
    join(tree, 'usr/share/applications/free-dive.desktop'),
    [
      '[Desktop Entry]',
      'Version=1.0',
      'Type=Application',
      'Name=FreeDive',
      'Comment=Control your desktop with text and voice',
      'Exec=/usr/bin/free-dive',
      'Icon=free-dive',
      'Terminal=false',
      'Categories=Utility;Accessibility;',
      'StartupWMClass=free-dive',
      '',
    ].join('\n'),
  )
  write(
    join(tree, 'DEBIAN/control'),
    [
      'Package: free-dive',
      'Version: ' + version,
      'Architecture: ' + debArch,
      'Section: utils',
      'Priority: optional',
      'Maintainer: FreeDive contributors <lusknchars@users.noreply.github.com>',
      'Homepage: https://github.com/lusknchars/free-dive',
      // The t64 names come first. On Ubuntu 24.04 and later, libasound2 is only a
      // virtual name, and apt on a bare system satisfies it with the OSS
      // stand-in, which lacks ALSA symbols Electron needs, so the app does not start.
      'Depends: libc6, libgtk-3-0t64 | libgtk-3-0, libnss3, libx11-6, libxtst6, libxss1, libgbm1, libasound2t64 | libasound2, libatk-bridge2.0-0t64 | libatk-bridge2.0-0, libdrm2, libxkbcommon0, libxcomposite1, libxdamage1, libxfixes3, libxrandr2, libdbus-1-3, libnspr4',
      'Recommends: tesseract-ocr, tesseract-ocr-eng, curl, bzip2, tar',
      'Description: Desktop control with local voice and optional model assistance',
      ' FreeDive supports screen annotation, local speech and',
      ' reviewed desktop actions. Desktop control on Linux requires X11.',
      '',
    ].join('\n'),
  )
  const deb = 'free-dive_' + version + '_' + debArch + '.deb'
  exec('dpkg-deb', ['--root-owner-group', '-Zgzip', '-z6', '--build', tree, join(dir, deb)])
  exec('dpkg-deb', ['--info', join(dir, deb)])
  await deliver(join(dir, deb), deb)
}

if (!check) {
  mkdirSync(out, { recursive: true })
  const dir = mkdtempSync(join(tmpdir(), 'free-dive-build-'))
  try {
    if (mac) await buildMac(dir)
    else if (win) await buildWindows(dir)
    else await buildLinux(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
