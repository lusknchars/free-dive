#!/usr/bin/env node
// Animates the README banner.
//
//   node tools/animate-logo.mjs                  writes docs/media/banner-animated.svg
//   node tools/animate-logo.mjs --video out/logo also renders an MP4 and a GIF
//
// The animated SVG is the static banner with CSS motion added: the parachute
// drops in and then sways, air streaks rise past it, a sheen crosses the
// glass, the clouds drift and the name slides in. Viewers who ask for reduced
// motion see the static banner. The video needs Chrome (set
// PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, or Chrome in its usual macOS place)
// and ffmpeg.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'docs/media/banner.svg')
const target = join(root, 'docs/media/banner-animated.svg')

// The parachute's canopy center in banner coordinates, the pivot of its sway.
const pivot = '321px 150px'

const style = `
    <style>
      .fd-drop { animation: fd-drop 1.8s cubic-bezier(.2, .85, .25, 1) both }
      .fd-sway { transform-box: view-box; transform-origin: ${pivot}; animation: fd-sway 6s ease-in-out 1.2s infinite }
      .fd-clouds { animation: fd-drift 14s ease-in-out infinite alternate }
      .fd-streak { opacity: 0; animation: fd-rise 2.6s linear infinite }
      .fd-sheen { animation: fd-sheen 6s ease-in-out 2.1s infinite }
      .fd-title { animation: fd-in 1s cubic-bezier(.2, .8, .2, 1) .9s both }
      .fd-tagline { animation: fd-in 1s cubic-bezier(.2, .8, .2, 1) 1.25s both }
      @keyframes fd-drop { from { transform: translateY(-430px) } to { transform: none } }
      @keyframes fd-sway {
        0%, 100% { transform: none }
        25% { transform: translateY(-6px) rotate(2.4deg) }
        50% { transform: none }
        75% { transform: translateY(6px) rotate(-2.4deg) }
      }
      @keyframes fd-drift { from { transform: none } to { transform: translateX(-46px) } }
      @keyframes fd-rise {
        from { transform: translateY(150px); opacity: 0 }
        30% { opacity: .55 }
        to { transform: translateY(-300px); opacity: 0 }
      }
      @keyframes fd-sheen { from { transform: none } 22%, to { transform: translateX(1150px) } }
      @keyframes fd-in { from { opacity: 0; transform: translateX(-28px) } to { opacity: 1; transform: none } }
      @media (prefers-reduced-motion: reduce) {
        .fd-drop, .fd-sway, .fd-clouds, .fd-sheen, .fd-title, .fd-tagline { animation: none }
        .fd-streak { display: none }
      }
    </style>
    <linearGradient id="fdSheen" x1="0" x2="1" y1="0" y2="0">
      <stop stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#fff" stop-opacity=".9"/><stop offset=".55" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="fdStreak" x1="0" x2="0" y1="0" y2="1">
      <stop stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>`

// Rising air, behind the parachute: [x, start y, length, delay in seconds].
const streaks = [
  [150, 330, 90, 0],
  [214, 380, 60, 1.1],
  [262, 360, 110, 0.5],
  [388, 390, 70, 1.6],
  [452, 340, 100, 0.8],
  [508, 370, 64, 2],
]
  .map(
    ([x, y, h, d]) =>
      `<rect class="fd-streak" x="${x}" y="${y}" width="2.5" height="${h}" rx="1.25" fill="url(#fdStreak)" style="animation-delay:${d}s"/>`,
  )
  .join('')

// Index just past the </g> that closes the <g …> opening at `start`.
function closing(svg, start) {
  const tags = /<g\b[^>]*?(\/?)>|<\/g>/g
  tags.lastIndex = start
  let depth = 0
  for (let m; (m = tags.exec(svg));) {
    if (m[0] === '</g>') depth--
    else if (!m[1]) depth++
    if (depth === 0) return m.index
  }
  throw Error('Unbalanced <g> in banner.svg')
}

function at(svg, text) {
  const i = svg.indexOf(text)
  if (i < 0 || svg.indexOf(text, i + 1) >= 0) throw Error('banner.svg changed: cannot find one ' + text)
  return i
}

// Wraps the element opening at `start` (ending at `end`) in `before` … `after`.
const wrap = (svg, start, end, before, after) =>
  svg.slice(0, start) + before + svg.slice(start, end) + after + svg.slice(end)

export function animate(svg) {
  // Work from the end of the file backwards so earlier offsets stay valid.
  const text = at(svg, '<g filter="url(#bText)" fill="#fff">')
  const title = svg.indexOf('<path', text)
  const tagline = svg.indexOf('<path', title + 1)
  const pathEnd = (i) => svg.indexOf('/>', i) + 2
  svg = wrap(svg, tagline, pathEnd(tagline), '<g class="fd-tagline">', '</g>')
  svg = wrap(svg, title, pathEnd(title), '<g class="fd-title">', '</g>')

  const mark = at(svg, '<g transform="translate(85.84 -44.70) scale(0.46)">')
  const dome = at(svg, '<g clip-path="url(#bMdomeClip)">')
  const domeEnd = closing(svg, dome)
  svg =
    svg.slice(0, domeEnd) +
    '<g transform="rotate(18 512 400)" style="mix-blend-mode:screen"><rect class="fd-sheen" x="-260" y="-40" width="120" height="880" fill="url(#fdSheen)"/></g>' +
    svg.slice(domeEnd)
  svg = wrap(
    svg,
    mark,
    closing(svg, mark) + 4,
    `<g class="fd-streaks">${streaks}</g><g class="fd-drop"><g class="fd-sway">`,
    '</g></g>',
  )

  const cloudOpen = '<g clip-path="url(#bStile)" filter="url(#bScloud)" fill="#fff">'
  const clouds = at(svg, cloudOpen)
  svg = wrap(svg, clouds + cloudOpen.length, closing(svg, clouds), '<g class="fd-clouds">', '</g>')

  svg = svg.replace('<defs>', '<defs>' + style)
  return svg.replace(
    /<!-- FreeDive banner\. /,
    '<!-- FreeDive animated banner, made from banner.svg by tools/animate-logo.mjs. ',
  )
}

async function video(svg, out) {
  const { chromium } = await import('playwright-core')
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  const executablePath =
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? (existsSync(mac) ? mac : undefined)
  const fps = 30
  const seconds = 10
  const frames = await mkdtemp(join(tmpdir(), 'freedive-logo-'))
  const browser = await chromium.launch({ executablePath })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 400 }, deviceScaleFactor: 1.5 })
    // The banner's corners are rounded. The page behind them uses the same sky,
    // so the video looks full-bleed.
    await page.setContent(
      `<!doctype html><body style="margin:0;background:linear-gradient(#2c78d4,#5a9fe6 60%,#8cc2f1)">${svg}</body>`,
    )
    await page.evaluate(() => document.getAnimations().forEach((a) => a.pause()))
    for (let i = 0; i < fps * seconds; i++) {
      await page.evaluate(
        (t) => document.getAnimations().forEach((a) => (a.currentTime = t)),
        (i * 1000) / fps,
      )
      await page.screenshot({ path: join(frames, String(i).padStart(4, '0') + '.png') })
    }
  } finally {
    await browser.close()
  }
  await mkdir(out, { recursive: true })
  const mp4 = join(out, 'freedive-logo.mp4')
  const gif = join(out, 'freedive-logo.gif')
  const ffmpeg = (...args) =>
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' })
  ffmpeg(
    '-framerate',
    String(fps),
    '-i',
    join(frames, '%04d.png'),
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-crf',
    '16',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    mp4,
  )
  ffmpeg(
    '-i',
    mp4,
    '-vf',
    'fps=20,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=192:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle',
    gif,
  )
  await rm(frames, { recursive: true, force: true })
  return { mp4, gif }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const svg = animate(await readFile(source, 'utf8'))
  await writeFile(target, svg)
  console.log('wrote', target)
  const i = process.argv.indexOf('--video')
  if (i > 0) {
    const files = await video(svg, resolve(process.argv[i + 1] ?? join(root, 'out/logo')))
    console.log('wrote', files.mp4, files.gif)
  }
}
