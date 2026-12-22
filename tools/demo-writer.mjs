// Records FreeDive driving LibreOffice Writer by voice on a private X11 desktop.
// Run it with tools/demo/record-writer.sh, which builds the image from
// tools/demo/Dockerfile and sources tools/demo/desktop.sh: Xvfb at 1440 × 900
// (so OCR reads the screen without scaling), a compositor, Openbox and a
// PulseAudio null sink called "voice" whose monitor is the default microphone.
// tools/demo/voice.sh makes the WAVs.
//
//   node tools/demo-writer.mjs <voice dir with 1.wav … 4.wav> [out dir]
//
// What is real: the offline speech model hears each WAV through the virtual
// microphone, the local command parser plans the steps, Tesseract finds the
// menu items, and X11 input clicks, types and saves in LibreOffice Writer.
// What is scripted: the voice is a synthetic open voice (Piper, LJSpeech),
// and this script presses Allow on each review prompt.
//
// FREEDIVE_BENCH=1 measures speed instead of recording: no video, Allow is
// pressed as soon as a review appears, the app logs its stage timings, and
// <out dir>/freedive-writer.bench.json lists, per spoken line, the time from
// the end of the audio to the first review and from each Allow to the next.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { openPractice } from './launch-practice.mjs'

if (!/^:\d+$/.test(process.env.DISPLAY) || process.env.FREEDIVE_PRIVATE_XVFB !== process.env.DISPLAY) {
  throw Error('Use a private Xvfb instance with FREEDIVE_PRIVATE_XVFB set to DISPLAY')
}
const [width, height] = [1440, 900]
const x = (...args) => execFileSync('xdotool', args.map(String)).toString().trim()
assert.equal(x('getdisplaygeometry'), `${width} ${height}`)
const root = fileURLToPath(new URL('../', import.meta.url))
const voice = resolve(process.argv[2] || 'voice')
const output = resolve(process.argv[3] || 'out/writer')
const stem = 'freedive-writer'
const bench = process.env.FREEDIVE_BENCH === '1'
await mkdir(output, { recursive: true })

// What each WAV says, one line per file. The captions show the same words.
// Line 4 types over the file name that the Save dialog suggests.
const lines = (await readFile(join(root, 'tools/demo/lines.txt'), 'utf8')).trim().split('\n')
for (let i = 1; i <= lines.length; i++) assert.ok(existsSync(join(voice, i + '.wav')), `missing ${i}.wav`)

const documents = join(homedir(), 'Documents')
const saved = [join(documents, 'rooftop party.odt'), join(homedir(), 'rooftop party.odt')]
await mkdir(documents, { recursive: true })
for (const file of saved) await rm(file, { force: true })

const idle = (ms) => new Promise((done) => setTimeout(done, ms))
const log = []
let app, office, capture, started
const event = (value) => {
  const row = { ms: Math.round(performance.now() - started), value }
  log.push(row)
  console.log(row)
}

// A clean Writer profile without the first-run tips.
const officeProfile = await mkdtemp(join(tmpdir(), 'free-dive-writer-'))
await mkdir(join(officeProfile, 'user'), { recursive: true })
const prop = (path, name, value) =>
  `<item oor:path="${path}"><prop oor:name="${name}" oor:op="fuse"><value>${value}</value></prop></item>`
await writeFile(
  join(officeProfile, 'user', 'registrymodifications.xcu'),
  `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
${prop('/org.openoffice.Office.Common/Misc', 'ShowTipOfTheDay', false)}
${prop('/org.openoffice.Office.Common/Misc', 'FirstRun', false)}
${prop('/org.openoffice.Office.Common/Misc', 'UseLocking', false)}
${prop('/org.openoffice.Setup/Office', 'ooSetupInstCompleted', true)}
${prop('/org.openoffice.Setup/Office', 'FirstStartWizardCompleted', true)}
${prop('/org.openoffice.Office.Common/Save/Document', 'WarnAlienFormat', false)}
${prop('/org.openoffice.Office.Recovery/AutoSave', 'Enabled', false)}
</oor:items>
`,
)
const profile = await mkdtemp(join(tmpdir(), 'free-dive-profile-'))
const flags = ['--disable-gpu', '--disable-dev-shm-usage', '--lang=en-US', '--disable-background-networking']
if (process.env.FREEDIVE_TEST_NO_SANDBOX === '1') flags.push('--no-sandbox')

async function stop() {
  if (!capture) return
  const end = once(capture, 'exit')
  capture.stdin.end('q')
  const [code] = await end
  capture = null
  assert.equal(code, 0)
}

async function waitFor(check, ms, what) {
  const until = performance.now() + ms
  for (;;) {
    const value = await check()
    if (value) return value
    if (performance.now() > until) throw Error('Timed out waiting for ' + what)
    await idle(150)
  }
}

// Stop the screen capture, burn captions and write the MP4, GIF and JSON.
async function finishVideo(captions) {
  await idle(2600)
  await stop()

  // Burn short captions so the silent preview still tells the story. They sit
  // above Writer, because the pill is at the bottom of the screen.
  const font = '/usr/share/fonts/opentype/inter/Inter-SemiBold.otf'
  const filters = []
  for (const [i, c] of captions.entries()) {
    const textfile = join(output, `caption-${i + 1}.txt`)
    // Plain ASCII: ffmpeg 6.1 drawtext drops the last bytes of a line with
    // multibyte characters such as curly quotes.
    await writeFile(textfile, '"' + c.text.replace(/\.$/, '') + '"')
    filters.push(
      `drawtext=fontfile=${font}:textfile=${textfile}:fontsize=26:fontcolor=white:box=1:boxcolor=0x0b1d33@0.86:boxborderw=16:x=(w-text_w)/2:y=104:enable='between(t,${(c.from / 1000).toFixed(2)},${(c.to / 1000).toFixed(2)})'`,
    )
  }
  execFileSync('ffmpeg', [
    ...['-hide_banner', '-loglevel', 'error', '-i', join(output, stem + '.raw.mp4')],
    ...['-vf', filters.join(','), '-c:v', 'libx264', '-preset', 'slow', '-crf', '20'],
    ...['-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', '-y', join(output, stem + '.mp4')],
  ])
  await rm(join(output, stem + '.raw.mp4'))
  for (let i = 1; i <= captions.length; i++) await rm(join(output, `caption-${i}.txt`))
  await writeFile(join(output, stem + '.json'), JSON.stringify({ captions, log }, null, 2) + '\n')
  // The inline preview has no sound, a smaller frame and a lower rate.
  execFileSync('ffmpeg', [
    ...['-hide_banner', '-loglevel', 'error', '-i', join(output, stem + '.mp4')],
    '-filter_complex',
    '[0:v]fps=10,scale=1120:-2:flags=lanczos,split=2[a][b];[a]palettegen=stats_mode=diff:max_colors=200[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle',
    ...['-loop', '0', '-y', join(output, stem + '.gif')],
  ])
}

// Per spoken line: audio end → first review, and each Allow → the next review
// or the end of the command. A wait that includes the approval itself is not
// counted, since Allow is pressed as soon as the review appears.
function benchSummary(rows) {
  const lines = []
  let line, mark
  for (const { ms, value } of rows) {
    if (value === 'audio end') {
      line = { audioEnd: ms, firstReview: null, steps: [], timings: [] }
      lines.push(line)
      mark = ms
    } else if (!line) continue
    else if (/^(review|done) /.test(value)) {
      if (line.firstReview === null) line.firstReview = ms - line.audioEnd
      else line.steps.push(ms - mark)
      if (value.startsWith('done ')) line.total = ms - line.audioEnd
    } else if (value === 'allow') mark = ms
    else if (value.startsWith('timing ')) line.timings.push(value.slice(7))
  }
  return { lines, log: rows }
}

// Read the saved file with Python's zip reader. Writer stores text in content.xml.
function savedText(file) {
  return execFileSync('python3', [
    '-I',
    '-c',
    'import sys, zipfile; print(zipfile.ZipFile(sys.argv[1]).read("content.xml").decode())',
    file,
  ]).toString()
}

try {
  office = spawn(
    'soffice',
    ['-env:UserInstallation=file://' + officeProfile, '--writer', '--norestore', '--nologo'],
    { stdio: 'ignore', detached: true },
  )
  const writer = await waitFor(
    () => {
      try {
        return x('search', '--onlyvisible', '--name', 'LibreOffice Writer').split('\n')[0]
      } catch {
        return ''
      }
    },
    40000,
    'LibreOffice Writer',
  )
  await idle(2000)
  execFileSync('wmctrl', ['-i', '-r', writer, '-b', 'remove,maximized_vert,maximized_horz'])
  execFileSync('wmctrl', ['-i', '-r', writer, '-e', '0,40,150,1360,730'])

  app = await _electron.launch({
    executablePath: createRequire(import.meta.url)('electron'),
    args: [...flags, '--user-data-dir=' + profile, root],
    env: {
      ...process.env,
      LANG: 'en_US.UTF-8',
      LC_ALL: 'en_US.UTF-8',
      ...(bench && { FREEDIVE_TIMINGS: '1' }),
    },
  })
  if (bench)
    createInterface({ input: app.process().stdout }).on('line', (line) => {
      if (started && /^(timing|accessibility) /.test(line)) event(line)
    })
  const panel = await app.firstWindow()
  const $ = (id) => panel.locator('#' + id)
  // The practice entry is the quickest way to the settings. It closes
  // before recording starts.
  await openPractice(panel)
  if ((await panel.locator('html').getAttribute('lang')) !== 'en') {
    await $('language').click()
    await panel.waitForSelector('html[lang=en] body[data-ready=yes]')
    await openPractice(panel)
  }
  const backdrop = await app.evaluate(async ({ BrowserWindow, screen }) => {
    const { width, height } = screen.getPrimaryDisplay().bounds
    const wallpaper = new BrowserWindow({
      x: 0,
      y: 0,
      width,
      height,
      frame: false,
      // A focusable window stays managed by Openbox, so it can sit below Writer.
      skipTaskbar: true,
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    })
    const bg = `<meta charset=utf-8><style>
   body{margin:0;height:100vh;background:linear-gradient(118deg,#0f2a44,#1d4b73 55%,#0b1d33);font:16px Inter,Arial,sans-serif;color:#bcd3ea}
   header{display:flex;align-items:flex-start;justify-content:space-between;padding:30px 44px}
   strong{display:block;color:white;font-size:26px;letter-spacing:-.6px;margin-bottom:6px}
   aside{text-align:right}
   </style><header><div><strong>FreeDive</strong>Voice control for the apps you already use</div>
   <aside><strong>LibreOffice Writer</strong>Offline speech · Local OCR · No API key</aside></header>`
    await wallpaper.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(bg))
    wallpaper.showInactive()
    globalThis.demoWallpaper = wallpaper
    return '0x' + wallpaper.getNativeWindowHandle().readUInt32LE(0).toString(16)
  })
  // Keep the backdrop under every other window.
  await idle(300)
  execFileSync('wmctrl', ['-i', '-r', backdrop, '-b', 'add,below,sticky'])
  await $('computer').click()
  await $('mode').selectOption('local')
  await $('localOcr').check()
  await $('apply').click()
  await panel.waitForSelector('body.desktop')
  await idle(600)
  x('windowactivate', '--sync', writer)
  x('mousemove', 1300, 620)
  await $('prompt').focus()
  await $('mic').click()
  await panel.waitForSelector('#mic[aria-pressed=true]', { timeout: 15000 })
  await idle(2500)
  x('windowactivate', '--sync', writer)

  const phase = () => $('feedback').getAttribute('data-phase')
  if (!bench)
    capture = spawn(
      'ffmpeg',
      [
        ...['-hide_banner', '-loglevel', 'error'],
        ...['-thread_queue_size', '1024', '-f', 'x11grab', '-framerate', '30'],
        ...['-video_size', `${width}x${height}`, '-i', process.env.DISPLAY],
        ...['-thread_queue_size', '1024', '-f', 'pulse', '-i', 'voice.monitor'],
        ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p'],
        ...['-c:a', 'aac', '-b:a', '160k', '-ac', '1', '-y', join(output, stem + '.raw.mp4')],
      ],
      { stdio: ['pipe', 'ignore', 'inherit'] },
    )
  started = performance.now()
  await idle(1800)
  const captions = []
  for (const [i, line] of lines.entries()) {
    const before = await $('status').innerText()
    const from = performance.now() - started
    event('say ' + line)
    // The panel shows live partial speech in the prompt placeholder. Keep the
    // last one in the log, so a misheard take is easy to spot.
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
    const play = spawn('paplay', ['--device=voice', join(voice, i + 1 + '.wav')], { stdio: 'ignore' })
    const [code] = await once(play, 'exit')
    assert.equal(code, 0)
    event('audio end')
    await idle(700)
    listening = false
    await listen
    event('heard ' + heard)
    // Approve each reviewed step until this command reports done.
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
      // FreeDive refuses to type if another window takes focus after approval.
      // It waits for the dialog a shortcut opens. Check that before approving.
      if (status.includes('Type “rooftop party”'))
        await waitFor(
          () => {
            try {
              return x('search', '--onlyvisible', '--name', '^Save')
            } catch {
              return ''
            }
          },
          15000,
          'the Save dialog',
        )
      await idle(bench ? 0 : 1300)
      event('allow')
      await $('allow').click()
      // A quick step can reach the next review between two polls.
      await waitFor(
        async () => (await phase()) !== 'review' || (await $('status').innerText()) !== status,
        8000,
        'the step to run',
      )
    }
    captions.push({ from, to: performance.now() - started, text: line })
    // A click can leave the pointer over a toolbar button. Park it, so a
    // tooltip does not cover the next command.
    x('mousemove', 1300, 620)
    await idle(1400)
  }

  // A bench run measures speed, so its numbers are saved before the text checks,
  // and a misheard word is reported instead of failing the run.
  if (bench)
    await writeFile(join(output, stem + '.bench.json'), JSON.stringify(benchSummary(log), null, 2) + '\n')
  const file = await waitFor(() => saved.find((f) => existsSync(f)), 10000, 'the saved document')
  await idle(800)
  const xml = savedText(file)
  const missing = [
    'Friday rooftop party',
    'June twentieth at seven on the roof deck',
    'bring a snack and a friend',
  ].filter((text) => !xml.includes(text))
  const titled = /<text:p text:style-name="Title">Friday rooftop party<\/text:p>/.test(xml)
  if (bench && (missing.length || !titled))
    event(
      'Text differs (speed numbers still valid): ' + [...missing, ...(titled ? [] : ['Title'])].join(', '),
    )
  else {
    assert.deepEqual(missing, [])
    assert.ok(titled, 'the first line is not in the Title style')
    event('Verified ' + file.replace(homedir(), '~') + ' (Title style and all three lines)')
  }
  if (!bench) await finishVideo(captions)
} catch (error) {
  // The screen usually shows what went wrong.
  const grab = ['-f', 'x11grab', '-video_size', `${width}x${height}`, '-i', process.env.DISPLAY]
  try {
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...grab, '-frames:v', '1', '-y', join(output, 'failed.png')])
  } catch {}
  throw error
} finally {
  await stop()
  await app?.close().catch(() => {})
  if (office?.pid) {
    try {
      process.kill(-office.pid)
    } catch {}
  }
  await rm(profile, { recursive: true, force: true })
  await rm(officeProfile, { recursive: true, force: true })
}
