#!/usr/bin/env node
// Draws the README banner, the word marks and the signs of the project page from the squares in
// ui/logo.mjs.
//
//   node tools/animate-logo.mjs                  writes the SVG files into docs/media
//   node tools/animate-logo.mjs --video out/logo also renders an MP4 and a GIF
//
// The animated banner is the still one with CSS motion added: the squares of the pointer dive
// in, a calm wave runs along the bottom edge, the words come into focus, and now and then the
// pointer clicks. Viewers who ask for reduced motion see the still banner. The video needs
// Chrome (set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, or Chrome in its usual place) and ffmpeg.
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { icon, LOGO, mark } from '../ui/logo.mjs'
import { dither, LIGHT, VIVID } from '../ui/wave.mjs'
import { tagline, title, word } from './letters.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const media = join(root, 'docs/media')
const ALL = [...VIVID, ...LIGHT]

// The grid: 80 x 25 squares of 12 with 4 between them, the same 3 to 1 as in the app.
const CELL = 16
const DOT = 12
const COLS = 80
const ROWS = 25
const LEFT = 12 // The first column of the logo.
const MIDDLE = LEFT + 8
const PERIOD = 40 // Columns from one crest to the next.
const LOOP = 9 // Seconds that a crest needs for them.
const at = (c, r) => `M${c * CELL + 2} ${r * CELL + 2}h${DOT}v${DOT}h-${DOT}z`
const bell = (x, width) => Math.exp(-((x / width) ** 2))
const seconds = (n) => +n.toFixed(2) + 's'

// How high the wave stands at one moment of its loop, 0 to 1.
const height = (p) => 1.5 + 3.1 * Math.max(0, Math.sin(p * 2 * Math.PI)) ** 1.5
const seen = (p, c, r) => {
  const h = height(p)
  const k = (h - r) / h
  return k > 0 && Math.min(0.94, 1.25 * k) * Math.min(1, h / 2) > dither(c, r)
}

/** The wave: each square stays in its place, and only comes and goes. */
function wave() {
  const rules = new Map()
  let art = ''
  for (let c = 0; c < COLS; c++) {
    let column = ''
    for (let r = 0; r < 5; r++) {
      // The squares of the logo have their own place in the wave.
      if (c >= LEFT && c < LEFT + 16) continue
      const steps = Array.from({ length: 100 }, (_, i) => seen(i / 100, c, r))
      if (!steps.includes(true)) continue
      const place = Math.floor(4.5 + ((c - MIDDLE) / COLS) * 6 + dither(c + 2, r + 1) + 8) % 8
      const light = [0.75, 0.5, 0.25, 0.1, 0][r] > dither(c + 1, r + 2)
      const path = `fill="${ALL[place + (light ? 8 : 0)]}" d="${at(c, ROWS - 1 - r)}"`
      if (!steps.includes(false)) {
        column += `<path ${path}/>`
        continue
      }
      const name = 'w' + r + (c & 3)
      const on = steps.indexOf(true)
      rules.set(name, [on, steps.lastIndexOf(true) + 1])
      const now = seen((((-c / PERIOD) % 1) + 1) % 1, c, r)
      column += `<path class="${name}"${now ? '' : ' opacity="0"'} ${path}/>`
    }
    const late = seconds((c / PERIOD) * LOOP - 2 * LOOP)
    const start = seconds(0.42 + Math.abs(c + 0.5 - MIDDLE) * 0.018)
    if (column) art += `<g class="c" style="--w:${late};--s:${start}">${column}</g>`
  }
  const css = [...rules].map(([name, [on, off]]) => {
    const frames = []
    if (on > 0) frames.push(`0%,${on}%{opacity:0}`)
    frames.push(`${on ? on + 3 : 0}%,${Math.max(on + 3, off - 3)}%{opacity:1}`)
    frames.push(`${off}%,100%{opacity:0}`)
    return `.${name}{animation:${name} ${LOOP}s linear var(--w) infinite}@keyframes ${name}{${frames.join('')}}`
  })
  return { art, css: css.join('\n') }
}

/** The logo. Its wave stands still, the pointer dives in and clicks now and then. */
function logo() {
  const parts = new Map()
  LOGO.big.forEach((row, r) =>
    [...row].forEach((sign, c) => {
      if (sign === '.') return
      const pointer = !'45cd'.includes(sign)
      const late = ((15 - r) * 0.034 + ((c * 7 + r * 3) % 3) * 0.05).toFixed(2)
      const key = (pointer ? 'p' : 's') + late
      const part = parts.get(key) ?? new Map()
      const fill = ALL[parseInt(sign, 16)]
      part.set(fill, (part.get(fill) ?? '') + at(LEFT + c, r + ROWS - 16))
      parts.set(key, part)
    }),
  )
  const draw = (kind) =>
    [...parts]
      .filter(([key]) => key[0] === kind)
      .map(([key, part]) => {
        const paths = [...part].map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join('')
        return `<g class="d" style="--s:${+key.slice(1)}s">${paths}</g>`
      })
      .join('')
  return { pointer: draw('p'), sea: draw('s') }
}

// Three short rays around the tip of the pointer, for the moment of a click.
const tip = [LEFT + 5, ROWS - 15]
const rays = [
  [[-2, 0], [-3, 0]],
  [[-2, -2], [-3, -3]],
  [[0, -2], [0, -3]],
]
  .map((ray) => ray.map(([c, r], i) => `<path class="r${i}" opacity="0" d="${at(tip[0] + c, tip[1] + r)}"/>`).join(''))
  .join('')

const motion = (css) => `
    <style>
      .c { animation: in .4s var(--s) ease-out backwards }
      .d { animation: dive .62s var(--s) cubic-bezier(.25, .9, .35, 1) backwards }
      .pointer { animation: press 9s 5s infinite }
      .r0 { animation: ray0 9s 5s infinite }
      .r1 { animation: ray1 9s 5s infinite }
      .title { animation: focus .7s .75s ease-out backwards }
      .tagline { animation: focus .7s 1.05s ease-out backwards }
      .glow { animation: in 1.4s .5s ease-out backwards }
      @keyframes in { from { opacity: 0 } }
      @keyframes dive { from { opacity: 0; transform: translateY(-190px) } 30% { opacity: 1 } 62% { transform: translateY(14px) } }
      @keyframes focus { from { opacity: 0; filter: blur(9px) } }
      @keyframes press { 0%, 5%, 100% { transform: none } 1.6%, 2.6% { transform: translateY(8px) } }
      @keyframes ray0 { 0%, 1.4%, 5%, 100% { opacity: 0 } 2%, 3.4% { opacity: 1 } }
      @keyframes ray1 { 0%, 2.2%, 6.4%, 100% { opacity: 0 } 3%, 4.6% { opacity: 1 } }
      ${css.replaceAll('\n', '\n      ')}
      @media (prefers-reduced-motion: reduce) { * { animation: none !important } }
    </style>`

export function banner({ moving = false } = {}) {
  const sea = wave()
  const mark = logo()
  const note = moving ? 'FreeDive banner with motion.' : 'FreeDive banner.'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 400" width="1280" height="400" role="img" aria-label="FreeDive">
  <title>FreeDive</title>
  <!-- ${note} Made by tools/animate-logo.mjs from the logo in ui/logo.mjs. Text is Inter (SIL Open Font License 1.1), converted to outlines. -->
  <defs>${moving ? motion(sea.css) : ''}
    <clipPath id="card"><rect width="1280" height="400" rx="76"/></clipPath>
    <filter id="soft" x="-20%" y="-30%" width="140%" height="160%"><feGaussianBlur stdDeviation="26"/></filter>
  </defs>
  <g clip-path="url(#card)">
    <rect width="1280" height="400" fill="#1c1c1c"/>
    <g class="glow" filter="url(#soft)" opacity=".4">${glow()}</g>
    <g class="wave" shape-rendering="crispEdges">${sea.art}${mark.sea}</g>
    <g class="pointer" shape-rendering="crispEdges">${mark.pointer}</g>
    <g fill="#fba6fa">${rays}</g>
    <path class="title" transform="translate(526.72 206)" fill="#ebebeb" d="${title}"/>
    <path class="tagline" transform="translate(531.72 262)" fill="#b3b3b3" d="${tagline}"/>
  </g>
  <rect x="1" y="1" width="1278" height="398" rx="75" fill="none" stroke="#262626" stroke-width="2"/>
</svg>
`
}

// A soft light behind the pointer and along the edge. It stands still, that is easy to draw.
function glow() {
  const ways = new Map()
  const add = (fill, c, r, w = 1) =>
    ways.set(fill, (ways.get(fill) ?? '') + `M${c * CELL} ${r * CELL}h${CELL * w}v${CELL}h-${CELL * w}z`)
  LOGO.big.forEach((row, r) => [...row].forEach((s, c) => s !== '.' && add(ALL[parseInt(s, 16)], LEFT + c, r + ROWS - 16)))
  for (let c = 0; c < COLS; c += 4)
    for (let r = 0; r < 1 + 2 * bell(c - MIDDLE, 26); r++)
      add(ALL[Math.floor(5 + ((c - MIDDLE) / COLS) * 6 + 8) % 8], c, ROWS - 1 - r, 4)
  return [...ways].map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join('')
}

/** The logo with the name, for a light and for a dark page. */
export const wordmark = (ink) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 261 64" width="261" height="64" role="img" aria-label="FreeDive">
  <title>FreeDive</title>
  <!-- Made by tools/animate-logo.mjs. Text is Inter (SIL Open Font License 1.1), converted to outlines. -->
  ${icon(64)}
  <path transform="translate(78 48.73)" fill="${ink}" d="${word}"/>
</svg>
`

async function video(svg, out) {
  const { chromium } = await import('playwright-core')
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
  const fps = 30
  const length = 10
  const frames = await mkdtemp(join(tmpdir(), 'freedive-logo-'))
  const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 400 }, deviceScaleFactor: 1.5 })
    // The corners of the banner are round. The page behind them has the colour of the app's page.
    await page.setContent(`<!doctype html><body style="margin:0;background:#030303">${svg}</body>`)
    await page.evaluate(() => document.getAnimations().forEach((a) => a.pause()))
    for (let i = 0; i < fps * length; i++) {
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
    ...['-framerate', String(fps), '-i', join(frames, '%04d.png'), '-c:v', 'libx264', '-preset', 'slow'],
    ...['-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4],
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
  const files = {
    'banner.svg': banner(),
    'banner-animated.svg': banner({ moving: true }),
    'wordmark.svg': wordmark('#1c1c1c'),
    'wordmark-dark.svg': wordmark('#ebebeb'),
    'icon.svg': icon(32) + '\n',
    'mark.svg': mark().replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ') + '\n',
  }
  for (const [name, svg] of Object.entries(files)) {
    await writeFile(join(media, name), svg)
    console.log('wrote', join(media, name))
  }
  const i = process.argv.indexOf('--video')
  if (i > 0) {
    const made = await video(files['banner-animated.svg'], resolve(process.argv[i + 1] ?? join(root, 'out/logo')))
    console.log('wrote', made.mp4, made.gif)
  }
}
