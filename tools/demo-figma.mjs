// Records FreeDive building a phone screen in the Figma desktop app by voice,
// on a Mac. It takes over the main display for about two minutes, so leave
// the mouse and keyboard alone while it runs.
//
//   node tools/demo-figma.mjs <voice dir with 1.wav … 5.wav> [out dir]
//
// Before running it:
// - Open the Figma desktop app, signed in, with an empty draft named
//   "FreeDive demo" in the front tab and the File tab (layers) on the left.
//   The script checks the window title, then clears that canvas.
// - Give the app that runs this script (Terminal, for example) Accessibility
//   and Screen Recording in System Settings › Privacy & Security.
// - Install ffmpeg with Homebrew, and build the freedive-demo Docker image
//   (tools/demo/record-writer.sh does it), whose ffmpeg burns the captions.
// - Make the WAVs with tools/demo/voice.sh and tools/demo/figma-lines.txt.
//
// What is real: the offline speech model hears each WAV, the local command
// parser plans the steps, the macOS accessibility tree finds "Android
// Compact", "Vertical", "Font style", "Bold" and "Font size"
// (FREEDIVE_ACCESSIBILITY=1), and macOS input presses keys, clicks and pastes
// in Figma.
// What is scripted: the voice is a synthetic open voice (Piper, LJSpeech)
// played into the panel's microphone input instead of a real microphone, with
// its pauses inside a line shortened; this script presses Approve on each
// review, places the Figma window and clears the canvas first. In the video,
// the account avatar is blurred and the margins show only the backdrop.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { openPractice } from './launch-practice.mjs'
import { cleanName } from '../desktop/accessibility.mjs'
import { openAx } from '../desktop/ax.mjs'
import { WIDEST } from '../desktop/pill.mjs'

assert.equal(process.platform, 'darwin', 'This demo drives the Figma desktop app on macOS')
const root = fileURLToPath(new URL('../', import.meta.url))
const voice = resolve(process.argv[2] || 'voice')
const output = resolve(process.argv[3] || 'out/figma')
const stem = 'freedive-figma'
const fileName = process.env.FREEDIVE_FIGMA_FILE || 'FreeDive demo'
await mkdir(output, { recursive: true })

const lines = (await readFile(join(root, 'tools/demo/figma-lines.txt'), 'utf8')).trim().split('\n')
for (let i = 1; i <= lines.length; i++) assert.ok(existsSync(join(voice, i + '.wav')), `missing ${i}.wav`)
const said = join(output, 'voice')

const run = (cmd, args) => execFileSync(cmd, args).toString().trim()
const osa = (script) => run('osascript', ['-e', script])
const jxa = (script) => run('osascript', ['-l', 'JavaScript', '-e', script])
const idle = (ms) => new Promise((done) => setTimeout(done, ms))
const figma = Number(run('pgrep', ['-x', 'Figma']).split('\n')[0])
assert.ok(figma > 0, 'Open the Figma desktop app first')

const log = []
let app, capture, started
const event = (value) => {
  const row = { ms: Math.round(performance.now() - started), value }
  log.push(row)
  console.log(row)
}

async function waitFor(check, ms, what) {
  const until = performance.now() + ms
  for (;;) {
    // System Events quits when idle and can refuse the first call while it starts.
    const value = await Promise.resolve()
      .then(check)
      .catch((error) => (performance.now() > until ? Promise.reject(error) : null))
    if (value) return value
    if (performance.now() > until) throw Error('Timed out waiting for ' + what)
    await idle(150)
  }
}

// Bring Figma forward and make sure the demo draft, not real work, is in
// front before any key reaches it.
async function frontDraft() {
  osa('tell application "Figma" to activate')
  await waitFor(
    () =>
      osa('tell application "System Events" to get name of first process whose frontmost is true') ===
      'Figma',
    5000,
    'Figma to come to the front',
  )
  const title = osa('tell application "System Events" to get title of front window of process "Figma"')
  assert.equal(title, fileName, `Open the "${fileName}" draft in Figma's front tab`)
}

const keyCode = (code, modifiers = '') =>
  osa(`tell application "System Events" to key code ${code}${modifiers && ` using {${modifiers}}`}`)

// A real left click at a screen point. Figma's Layers panel ignores some
// clicks sent through System Events.
let mouse
async function clickAt(x, y) {
  if (!mouse) {
    const koffi = createRequire(import.meta.url)('koffi')
    const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics')
    const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
    const point = koffi.struct({ x: 'double', y: 'double' })
    const create = cg.func('CGEventCreateMouseEvent', 'void *', ['void *', 'uint32_t', point, 'uint32_t'])
    const post = cg.func('void CGEventPost(uint32_t, void *)')
    const release = cf.func('void CFRelease(void *)')
    mouse = (type, at) => {
      const made = create(null, type, at, 0)
      post(0, made)
      release(made)
    }
  }
  for (const type of [5, 1, 2]) {
    // Move, left down, left up.
    mouse(type, { x, y })
    await idle(60)
  }
}

// Screen points of named controls in Figma's window, through the same reader
// FreeDive uses.
let tree
function controls(name) {
  tree ??= openAx()
  const found = tree.find(cleanName(name), cleanName, { pid: figma, limit: 3000, budget: 6000 })
  return found?.items ?? []
}

async function stop() {
  if (!capture) return
  const end = once(capture, 'exit')
  capture.stdin.end('q')
  const [code] = await end
  capture = null
  assert.equal(code, 0)
}

const ffmpeg = (...args) => spawnSync('ffmpeg', ['-hide_banner', ...args], { encoding: 'utf8' }).stderr

// Piper pauses up to 0.6 s at a comma, and the speech model ends a command
// after 0.4 to 0.55 s of silence, which would cut a line in two. Pauses inside
// a line are shortened to 0.3 s; the video plays the same shortened files.
function tighten(from, to) {
  const cuts = []
  let start
  const quiet = ffmpeg('-i', from, '-af', 'silencedetect=noise=-45dB:d=0.3', '-f', 'null', '-')
  for (const [, kind, at] of quiet.matchAll(/silence_(start|end): ([\d.]+)/g)) {
    if (kind === 'start') start = Number(at)
    else if (start > 0.05 && at - start > 0.3)
      cuts.push(`between(t,${(start + 0.15).toFixed(3)},${(at - 0.15).toFixed(3)})`)
  }
  const filter = cuts.length ? `aselect='not(${cuts.join('+')})',asetpts=N/SR/TB` : 'anull'
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', from, '-af', filter, to])
}

// The capture device whose frames match the main display. ffmpeg prints the
// device list and the frame size of a one-frame test capture on stderr.
function screenDevice(size) {
  const list = ffmpeg('-f', 'avfoundation', '-list_devices', 'true', '-i', '')
  for (const [, index] of list.matchAll(/\[(\d+)\] Capture screen \d+/g)) {
    const info = ffmpeg('-f', 'avfoundation', '-i', index + ':none', '-frames:v', '1', '-f', 'null', '-')
    if (info.includes(`${size.width}x${size.height}`)) return index
  }
  return null
}

await mkdir(said, { recursive: true })
for (let i = 1; i <= lines.length; i++) tighten(join(voice, i + '.wav'), join(said, i + '.wav'))

try {
  // The pill goes to the top of the screen, above Figma.
  const profile = await mkdtemp(join(tmpdir(), 'free-dive-profile-'))
  await writeFile(join(profile, 'pill.json'), JSON.stringify({ side: 'top', align: 'center', gap: 16, x: 0.5 }))
  app = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: ['--lang=en-US', '--user-data-dir=' + profile, root],
    env: { ...process.env, LANG: 'en_US.UTF-8', FREEDIVE_ACCESSIBILITY: '1' },
  })
  const panel = await app.firstWindow()
  const $ = (id) => panel.locator('#' + id)
  await openPractice(panel)
  if ((await panel.locator('html').getAttribute('lang')) !== 'en') {
    await $('language').click()
    await panel.waitForSelector('html[lang=en] body[data-ready=yes]')
    await openPractice(panel)
  }
  const display = await app.evaluate(({ screen, systemPreferences }) => {
    // The voice comes from files, not the microphone, so do not ask for it.
    systemPreferences.askForMediaAccess = async () => true
    // Keep display changes in the log: one that ends control explains a
    // command that runs on the practice canvas instead.
    globalThis.demoDisplay = []
    const emit = screen.emit
    screen.emit = function (name, ...args) {
      if (name.startsWith('display-')) globalThis.demoDisplay.push(name + ' ' + JSON.stringify(args[2] ?? ''))
      return emit.call(this, name, ...args)
    }
    const { bounds, workArea, scaleFactor } = screen.getPrimaryDisplay()
    return { bounds, workArea, scaleFactor }
  })
  const { workArea: area, scaleFactor: scale } = display
  // A microphone input that plays the WAVs: the panel's speech pipeline gets
  // them exactly as it would get a voice.
  await panel.evaluate(() => {
    const context = new AudioContext({ sampleRate: 48000 })
    const input = context.createMediaStreamDestination()
    navigator.mediaDevices.getUserMedia = async () => input.stream.clone()
    window.demoSay = async (base64) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
      const sound = context.createBufferSource()
      sound.buffer = await context.decodeAudioData(bytes.buffer)
      sound.connect(input)
      await context.resume()
      await new Promise((done) => {
        sound.onended = done
        sound.start()
      })
    }
  })
  // A plain backdrop over the wallpaper, at desktop level, so no desktop
  // icons or other windows show around Figma. macOS draws desktop widgets
  // above that level, so a picture of the backdrop is laid over the margins
  // around Figma and the panel in the video as well.
  const backdrop = await app.evaluate(async ({ BrowserWindow }, area) => {
    const wallpaper = new BrowserWindow({
      ...area,
      type: 'desktop',
      frame: false,
      focusable: false,
      skipTaskbar: true,
      show: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    wallpaper.setIgnoreMouseEvents(true)
    const bg = `<meta charset=utf-8><style>
   body{margin:0;height:100vh;background:linear-gradient(118deg,#0f2a44,#1d4b73 55%,#0b1d33);font:16px Inter,-apple-system,sans-serif;color:#bcd3ea}
   header{display:flex;align-items:flex-start;justify-content:space-between;padding:34px 44px}
   strong{display:block;color:white;font-size:26px;letter-spacing:-.6px;margin-bottom:6px}
   aside{text-align:right}
   </style><header><div><strong>FreeDive</strong>Voice control for the apps you already use</div>
   <aside><strong>Figma</strong>Offline speech · Accessibility tree · No API key</aside></header>`
    await wallpaper.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(bg))
    wallpaper.showInactive()
    globalThis.demoWallpaper = wallpaper
    await new Promise((done) => setTimeout(done, 500))
    return (await wallpaper.webContents.capturePage()).toPNG().toString('base64')
  }, area)
  await writeFile(join(output, 'backdrop.png'), Buffer.from(backdrop, 'base64'))

  // Figma between the panel and a band at the bottom for the captions,
  // across the full width, on an empty canvas.
  const top = area.y + 170
  const band = 72
  await frontDraft()
  osa(
    `tell application "System Events" to tell front window of process "Figma"
      set position to {${area.x}, ${top}}
      set size to {${area.width}, ${area.y + area.height - band - top}}
    end tell`,
  )
  await idle(800)
  await frontDraft()
  keyCode(53)
  keyCode(53)
  keyCode(0, 'command down')
  keyCode(51)
  await idle(600)
  // Park the pointer over the empty canvas, away from every button.
  jxa(
    `ObjC.import('CoreGraphics'); $.CGWarpMouseCursorPosition({ x: ${area.x + 420}, y: ${area.y + area.height - band - 140} })`,
  )

  await $('computer').click()
  await $('mode').selectOption('local')
  await $('localOcr').check()
  await $('apply').click()
  await panel.waitForSelector('body.desktop')
  await idle(600)
  await frontDraft()
  await $('prompt').focus()
  await $('mic').click()
  await panel.waitForSelector('#mic[aria-pressed=true]', { timeout: 15000 })
  await idle(1500)
  await frontDraft()
  // FreeDive's pill: the margins left and right of it get the backdrop picture.
  // Its window is larger but see-through, so take the pill at its widest.
  const pill = await panel.evaluate(() => {
    const { x, y, width, height } = document.querySelector('#pill').getBoundingClientRect()
    return { x: screenX + x, y: screenY + y, width, height }
  })
  const panels = [{ ...pill, x: pill.x + (pill.width - WIDEST) / 2, width: WIDEST }]
  assert.ok(pill.width, 'no FreeDive pill on screen')
  assert.ok(
    WIDEST < area.width / 2 && pill.y + pill.height <= top + 2,
    'the FreeDive pill should sit above Figma: ' + JSON.stringify(pill),
  )

  // Record the work area: no menu bar and no Dock.
  const device = screenDevice({ width: display.bounds.width * scale, height: display.bounds.height * scale })
  assert.ok(device, 'No screen capture device matches the main display')
  const crop = [area.width * scale, area.height * scale, (area.x - display.bounds.x) * scale, area.y * scale]
  capture = spawn(
    'ffmpeg',
    [
      ...['-hide_banner', '-loglevel', 'error', '-f', 'avfoundation', '-capture_cursor', '1'],
      ...['-framerate', '30', '-pixel_format', 'nv12', '-i', device + ':none'],
      ...['-vf', `crop=${crop.join(':')},scale=1440:-2:flags=lanczos,fps=30`],
      ...[
        '-c:v',
        'h264_videotoolbox',
        '-b:v',
        '14M',
        '-pix_fmt',
        'yuv420p',
        '-y',
        join(output, stem + '.raw.mp4'),
      ],
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] },
  )
  started = performance.now()
  await idle(2000)
  const phase = () => $('feedback').getAttribute('data-phase')
  const captions = []
  const spoken = []
  for (const [i, line] of lines.entries()) {
    const before = await $('status').innerText()
    const from = performance.now() - started
    event('say ' + line)
    let heard = '',
      listening = true
    const listen = (async () => {
      while (listening) {
        const text = await $('prompt')
          .getAttribute('placeholder')
          .catch(() => '')
        if (text && !/^Listening/.test(text) && text !== heard) heard = text
        await idle(80)
      }
    })()
    const wav = await readFile(join(said, i + 1 + '.wav'))
    spoken.push({ file: i + 1 + '.wav', at: Math.round(performance.now() - started) })
    await panel.evaluate((data) => window.demoSay(data), wav.toString('base64'))
    event('audio end')
    await idle(700)
    listening = false
    await listen
    event('heard ' + heard)
    // Moving the mouse or pressing a key hands control back to the person at
    // the Mac, and FreeDive stops listening. Say so instead of timing out.
    if ((await $('mic').getAttribute('aria-pressed')) !== 'true')
      throw Error('FreeDive stopped listening: the mouse moved or a key was pressed during the take')
    await waitFor(
      async () => (await phase()) !== 'done' || (await $('status').innerText()) !== before,
      9000,
      'the command to start',
    )
    for (;;) {
      const now = await waitFor(
        async () => {
          const p = await phase()
          return ['review', 'done', 'error', 'paused'].includes(p) && p
        },
        30000,
        'a review prompt',
      )
      const status = await $('status').innerText()
      if (now === 'done') {
        event('done ' + status)
        break
      }
      if (now !== 'review') throw Error(`Step failed (${now}): ${status}`)
      event('review ' + status)
      await idle(1300)
      event('allow')
      await $('allow').click()
      await waitFor(
        async () => (await phase()) !== 'review' || (await $('status').innerText()) !== status,
        8000,
        'the step to run',
      )
    }
    captions.push({ from, to: performance.now() - started, text: line })
    await idle(1400)
  }
  await idle(2600)
  await stop()

  // Check the result in Figma's own accessibility tree, after the recording:
  // select each layer in the Layers panel and read what Figma shows for it.
  // Figma describes a layer on the canvas fully only while it is selected,
  // and only a moment after the click, so each check waits for its answer.
  const select = async (name, check, what) => {
    await frontDraft()
    const [row] = controls(name).filter((c) => c.role === 'AXRow')
    assert.ok(row, `no "${name}" layer`)
    // Two quick clicks would be a double click, which renames a layer.
    await idle(900)
    await clickAt(row.x + row.width / 2, row.y + row.height / 2)
    return waitFor(
      () => {
        const [shape] = controls(name + ', Design frame')
          .concat(controls(name))
          .filter((c) => c.role === 'AXGroup' && c.x > row.x + row.width)
        return shape && check(shape) && shape
      },
      5000,
      what,
    )
  }
  const inside = (a, b) =>
    a.x >= b.x - 2 &&
    a.y >= b.y - 2 &&
    a.x + a.width <= b.x + b.width + 2 &&
    a.y + a.height <= b.y + b.height + 2
  const text = (name, style, size) =>
    select(
      name,
      () => {
        const [box] = controls('Font style').filter((c) => c.role === 'AXComboBox')
        return (
          box &&
          controls(style).some((c) => inside(c, box)) &&
          controls('Font size').some((c) => c.name.endsWith(`: ${size} px`))
        )
      },
      `"${name}" in ${style} ${size} px`,
    )
  // Figma names a frame after the preset it came from, and an Android Compact
  // frame is 412 × 917; the shape on the canvas shows it was not resized.
  const frame = await select(
    'Android Compact - 1',
    (shape) =>
      Math.abs(shape.width / shape.height - 412 / 917) < 0.01 &&
      controls('Vertical gap between objects').length,
    'the 412 × 917 Android Compact frame with auto layout',
  )
  const title = await text('weekend hikes', 'Bold', 40)
  const subtitle = await text('three trails near you', 'Regular', 20)
  assert.ok(inside(title, frame) && inside(subtitle, frame), 'the texts are not inside the frame')
  assert.ok(title.y - frame.y < frame.height * 0.08, 'the title is not at the top of the frame')
  assert.ok(subtitle.y >= title.y + title.height * 0.8, 'the subtitle is not under the title')
  assert.ok(subtitle.y - (title.y + title.height) < frame.height * 0.08, 'the texts are not stacked')
  keyCode(53)
  keyCode(53)
  event('Verified in Figma: 412 × 917 frame with auto layout, title Bold 40, subtitle Regular 20')

  // The account avatar sits in the "Multiplayer tools" button. Blur it with
  // room to spare, in video pixels.
  const [avatar] = controls('Multiplayer tools')
  assert.ok(avatar, 'no avatar button to blur')
  const k = 1440 / area.width
  const even = (v) => Math.max(0, Math.round(v / 2) * 2)
  const blur = {
    x: even((avatar.x - area.x - 8) * k),
    y: even((avatar.y - area.y - 6) * k),
    w: even((avatar.width + 16) * k),
    h: even((avatar.height + 12) * k),
  }

  // The margins around Figma and the panel, in video pixels: the strip above
  // Figma left and right of the panel, down to Figma's top edge so no widget
  // edge shows; the band above the panel, where a notch app can draw; and
  // the caption band below Figma.
  const width = even(area.width * k)
  const height = even(area.height * k)
  const left = even((Math.min(...panels.map((p) => p.x)) - area.x - 10) * k)
  const right = even((Math.max(...panels.map((p) => p.x + p.width)) - area.x + 10) * k)
  const strip = even((top - area.y + 1) * k)
  const above = even((Math.min(...panels.map((p) => p.y)) - area.y - 2) * k)
  const below = even((area.y + area.height - band + 2 - area.y) * k)
  const margins = { left, right, above, strip, below }
  // Desktop widgets sit in the top strips: never let one go uncovered.
  assert.ok(
    0 < left &&
      left < right &&
      right < width &&
      0 < above &&
      above < strip &&
      strip < below &&
      below < height,
    'the margins around Figma do not fit: ' + JSON.stringify(margins),
  )
  // The picture covers the margins in full. Beside the panel the live screen
  // stays, darkened by the panel's shadow, which its window cuts off at the
  // sides; the picture fades out over `fade` pixels there instead of ending
  // in a line. The panel's window starts at its top edge, so no fade there.
  const fade = 12
  const cover = (
    `if(gte(Y,${below}),255,if(lt(Y,${strip}),if(gte(X,${left})*lt(X,${right})*gte(Y,${above}),` +
    `255*max(0,1-min(X-${left},${right - 1}-X)/${fade}),255),0))`
  ).replaceAll(',', '\\,')
  const backdropInput = spoken.length + 1
  const font = '/usr/share/fonts/opentype/inter/Inter-SemiBold.otf'
  const filters = [
    `[${backdropInput}:v]scale=${width}:${height}:flags=lanczos,format=rgba,geq=r=r(X\\,Y):g=g(X\\,Y):b=b(X\\,Y):a=${cover}[cover]`,
    `[0:v][cover]overlay=0:0,format=yuv420p,split[v][b]`,
    `[b]crop=${blur.w}:${blur.h}:${blur.x}:${blur.y},boxblur=lr=min(w\\,h)/3:lp=3:cr=min(cw\\,ch)/3:cp=3[blurred]`,
    `[v][blurred]overlay=${blur.x}:${blur.y}[clean]`,
  ]
  let last = 'clean'
  for (const [i, c] of captions.entries()) {
    await writeFile(join(output, `caption-${i + 1}.txt`), '"' + c.text.replace(/\.$/, '') + '"')
    filters.push(
      `[${last}]drawtext=fontfile=${font}:textfile=/out/caption-${i + 1}.txt:fontsize=22:fontcolor=white:box=1:boxcolor=0x0b1d33@0.86:boxborderw=12:x=(w-text_w)/2:y=h-${Math.round((band * k) / 2)}-text_h/2:enable='between(t,${(c.from / 1000).toFixed(2)},${(c.to / 1000).toFixed(2)})'[c${i}]`,
    )
    last = `c${i}`
  }
  // The voice, placed where it was played into the panel and padded to the
  // length of the video. FFmpeg 7 stops with "No space left on device" when
  // -shortest has to wait on the slow video encoder instead.
  const [, h, m, s] = ffmpeg('-i', join(output, stem + '.raw.mp4')).match(/Duration: (\d+):(\d+):([\d.]+)/)
  const seconds = (Number(h) * 60 + Number(m)) * 60 + Number(s)
  const mix = spoken.map((s, i) => `[${i + 1}:a]adelay=${s.at}|${s.at}[a${i}]`)
  mix.push(
    spoken.map((_, i) => `[a${i}]`).join('') +
      `amix=inputs=${spoken.length}:normalize=0,apad=whole_dur=${seconds}[voice]`,
  )
  execFileSync('docker', [
    ...['run', '--rm', '-v', `${output}:/out`, '-v', `${said}:/voice:ro`, 'freedive-demo', 'ffmpeg'],
    ...['-hide_banner', '-loglevel', 'error', '-i', `/out/${stem}.raw.mp4`],
    ...spoken.flatMap((s) => ['-i', '/voice/' + s.file]),
    ...['-i', '/out/backdrop.png'],
    ...['-filter_complex', [...filters, ...mix].join(';'), '-map', `[${last}]`, '-map', '[voice]'],
    ...['-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p'],
    ...['-c:a', 'aac', '-b:a', '160k', '-ac', '1', '-movflags', '+faststart', '-y', `/out/${stem}.mp4`],
  ])
  execFileSync('docker', [
    ...['run', '--rm', '-v', `${output}:/out`, 'freedive-demo', 'ffmpeg'],
    ...['-hide_banner', '-loglevel', 'error', '-i', `/out/${stem}.mp4`, '-filter_complex'],
    '[0:v]fps=10,scale=1120:-2:flags=lanczos,split=2[a][b];[a]palettegen=stats_mode=diff:max_colors=200[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
    ...['-loop', '0', '-y', `/out/${stem}.gif`],
  ])
  await rm(join(output, stem + '.raw.mp4'))
  await rm(join(output, 'backdrop.png'))
  await rm(said, { recursive: true })
  for (let i = 1; i <= captions.length; i++) await rm(join(output, `caption-${i}.txt`))
  await writeFile(
    join(output, stem + '.json'),
    JSON.stringify({ captions, spoken, blur, log }, null, 2) + '\n',
  )
} finally {
  await stop()
  const changes = await app?.evaluate(() => globalThis.demoDisplay).catch(() => null)
  if (changes?.length) console.log('display changes:', changes)
  await app?.close().catch(() => {})
}
