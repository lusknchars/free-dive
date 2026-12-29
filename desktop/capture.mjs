import { createHash } from 'node:crypto'
import { delay } from '../src/actions.mjs'
import { frameLayout, largest } from '../src/viewport.mjs'

// Evidence belongs to one local comparison. Keep its quantized thumbnail out
// of enumerable task data, provider prompts, logs and saved activity reports.
const features = new WeakMap()
const masked = 0x8000

// Both capture paths paint the panel #e4e9ef. A single antialiased glyph
// pixel often decodes to the same grey, especially on pale blue buttons.
// Only treat the colour as a panel where it forms a solid neighbourhood.
function panelColour(bytes, p, tolerance) {
  return (
    Math.abs(bytes[p] - 239) <= tolerance &&
    Math.abs(bytes[p + 1] - 233) <= tolerance &&
    Math.abs(bytes[p + 2] - 228) <= tolerance
  )
}

function panelPixel(bytes, width, height, i) {
  if (!panelColour(bytes, i * 4, 6)) return false
  const x = i % width,
    y = Math.floor(i / width)
  let count = 0
  for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
    for (let col = Math.max(0, x - 1); col <= Math.min(width - 1, x + 1); col++) {
      if (panelColour(bytes, (row * width + col) * 4, 3)) count++
    }
  }
  return count >= 6
}

// Where FreeDive has painted over its own panel in its last pictures. Many web pages have
// areas in nearly the same grey, and a click there would be refused every time. So the
// colour only counts for a picture that is not known here. The picture itself is not kept.
const painted = new Map()
const digest = (frame) => (typeof frame === 'string' ? createHash('sha1').update(frame).digest('base64') : undefined)
function remember(frame, { width, height, masks }) {
  painted.set(digest(frame), { width, height, masks })
  if (painted.size > 24) painted.delete(painted.keys().next().value)
}

// At the edge of the panel the smaller picture mixes both, so one more pixel around it.
function isBehind({ masks, ...size }, width, height) {
  const [sx, sy] = [width / size.width, height / size.height]
  const areas = masks.map(([left, top, w, h]) => ({
    left: Math.floor(left * sx) - 1,
    right: Math.ceil((left + w) * sx) + 1,
    top: Math.floor(top * sy) - 1,
    bottom: Math.ceil((top + h) * sy) + 1,
  }))
  return (i) => {
    const x = i % width
    const y = (i - x) / width
    return areas.some((o) => x >= o.left && x < o.right && y >= o.top && y < o.bottom)
  }
}

export function visualEvidence(nativeImage, frame) {
  try {
    const source = nativeImage.createFromDataURL(frame)
    if (source.isEmpty()) return null
    const size = source.getSize()
    // At 384 px a 12 px label can collapse to a nearly solid patch. Keep
    // enough texture to distinguish a small control from blank space.
    const scale = Math.min(1, 768 / size.width, 512 / size.height)
    const width = Math.round(size.width * scale)
    const height = Math.round(size.height * scale)
    if (width < 12 || height < 12) return null
    const small = scale < 1 ? source.resize({ width, height, quality: 'good' }) : source
    const bytes = small.toBitmap({ scaleFactor: 1 })
    if (bytes.length !== width * height * 4) return null
    const known = painted.get(digest(frame))
    const isHidden = known ? isBehind(known, width, height) : (i) => panelPixel(bytes, width, height, i)
    const colors = new Uint16Array(width * height)
    for (let i = 0; i < colors.length; i++) {
      const b = bytes[i * 4],
        g = bytes[i * 4 + 1],
        r = bytes[i * 4 + 2]
      colors[i] = isHidden(i) ? masked : ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
    }
    const evidence = Object.freeze({ width, height, sourceWidth: size.width, sourceHeight: size.height })
    features.set(evidence, colors)
    return evidence
  } catch {
    return null
  }
}

function comparable(a, b) {
  return (
    features.has(a) && features.has(b) && a.sourceWidth === b.sourceWidth && a.sourceHeight === b.sourceHeight
  )
}

function distance(a, b) {
  return (
    8 *
    Math.max(
      Math.abs((a >> 10) - (b >> 10)),
      Math.abs(((a >> 5) & 31) - ((b >> 5) & 31)),
      Math.abs((a & 31) - (b & 31)),
    )
  )
}

function targetArea({ width, height }, action) {
  const { x, y } = action ?? {}
  if (![x, y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1000)) return null
  const cx = Math.round((x * (width - 1)) / 1000)
  const cy = Math.round((y * (height - 1)) / 1000)
  const radius = Math.max(4, Math.round(Math.min(width, height) * 0.04))
  return {
    left: Math.max(0, cx - radius),
    right: Math.min(width - 1, cx + radius),
    top: Math.max(0, cy - radius),
    bottom: Math.min(height - 1, cy + radius),
  }
}

// A text cursor blinks, and it is away while another window has the keyboard. That is one thin
// upright line, or two when it has gone to another place. It says nothing about the target.
// `changed` has the rows that look different for each column of the target's area.
function isCursor(changed, a, b, { width, height }) {
  const isOther = (x, y) => y >= 0 && y < height && distance(a[y * width + x], b[y * width + x]) >= 24
  const pieces = []
  for (const x of [...changed.keys()].sort((one, other) => one - other)) {
    if (pieces.at(-1)?.right === x - 1) pieces.at(-1).right = x
    else pieces.push({ left: x, right: x })
  }
  return pieces.length < 3 && pieces.every(({ left, right }) => {
    if (!left || right > width - 2) return false
    const columns = Array.from({ length: right - left + 1 }, (_, i) => left + i)
    const rows = new Set(columns.flatMap((x) => changed.get(x)))
    // The area ends where a line can go on: the side of a frame is far longer.
    let [top, bottom] = [Math.min(...rows), Math.max(...rows)]
    while (columns.some((x) => isOther(x, top - 1))) rows.add(--top)
    while (columns.some((x) => isOther(x, bottom + 1))) rows.add(++bottom)
    // One solid piece, and at its ends the page goes on at both sides, also right behind a tall
    // letter. A button that has moved or grown a little has the page at one side only.
    const standsIn = (points) =>
      [...rows].filter((y) =>
        columns.some((x) =>
          [left - 1, right + 1].every((beside) => distance(points[y * width + x], points[y * width + beside]) >= 24),
        ),
      ).length >= Math.max(2, rows.size / 5)
    // A new digit is thin, too, but only as tall as the one in front of it: "Pay $1" is not "Pay $11".
    const isLetter = (points) => {
      if (!standsIn(points)) return false
      const paper = points[Math.max(0, top - 1) * width + left]
      const isInk = (y) =>
        y >= 0 &&
        y < height &&
        [2, 3, 4, 5, 6].some((d) => left >= d && distance(points[y * width + left - d], paper) >= 48)
      let [first, last] = [top, bottom]
      while (first <= last && !isInk(first)) first++
      while (last > first && !isInk(last)) last--
      if (last <= first) return false
      while (isInk(first - 1)) first--
      while (isInk(last + 1)) last++
      // Much taller ink is the lines above and below, which touch this one.
      const taller = bottom - top - (last - first)
      return taller <= 1 && taller >= -3
    }
    return (
      rows.size === bottom - top + 1 &&
      rows.size >= Math.max(4, columns.length * 3) &&
      rows.size < height * 0.08 &&
      (standsIn(a) || standsIn(b)) &&
      !isLetter(a) &&
      !isLetter(b)
    )
  })
}

// Reject blank or obscured targets even when both frames are identical.
// This is a local stability check, not a replacement for OCR or approval.
// `blank` is for a place that a person has just said yes to: the empty page of
// a document has nothing on it, and still that is where the text belongs.
export function inspectTarget(before, after, click, { blank = false } = {}) {
  if (!comparable(before, after)) return false
  const area = targetArea(before, click)
  if (!area) return false
  const a = features.get(before),
    b = features.get(after)
  let horizontal = 0,
    vertical = 0
  const changed = new Map()
  for (let y = area.top; y <= area.bottom; y++) {
    for (let x = area.left; x <= area.right; x++) {
      const i = y * before.width + x
      if (a[i] === masked || b[i] === masked) return false
      if (distance(a[i], b[i]) >= 24) changed.set(x, [...(changed.get(x) ?? []), y])
      if (x > area.left && distance(a[i], a[i - 1]) >= 48) horizontal++
      if (y > area.top && distance(a[i], a[i - before.width]) >= 48) vertical++
    }
  }
  return isCursor(changed, a, b, before) && (blank || (horizontal >= 4 && vertical >= 4))
}

// How much of the screen's height looks different now, in thousandths. A row counts
// when a piece of it as wide as a short word has changed. The thin frame around a
// field that is active now is no such piece. With a place, only the rows count that
// hang together there: a window that is active again also gets another title and menu.
// Then a narrow piece is enough: “12” in small letters is a few dots wide on a large screen.
export function changedRows(before, after, place) {
  if (!comparable(before, after)) return null
  const a = features.get(before),
    b = features.get(after)
  const { width, height } = before
  const changed = Array.from({ length: height }, (_, y) => {
    let wide = 0
    for (let i = y * width; i < (y + 1) * width; i++)
      if (a[i] !== masked && b[i] !== masked && distance(a[i], b[i]) >= 32) wide++
    return wide >= (place === undefined ? 8 : 3)
  })
  let rows = changed.filter(Boolean).length
  if (place !== undefined) {
    const middle = Math.round((place * (height - 1)) / 1000)
    const start = [0, -1, 1, -2, 2].map((d) => middle + d).find((y) => changed[y])
    let [top, bottom] = [start, start]
    while (changed[top - 1]) top--
    while (changed[bottom + 1]) bottom++
    rows = start === undefined ? 0 : bottom - top + 1
  }
  return Math.round((rows * 1000) / height)
}

// A repaint at a target or a distributed content change can justify a new
// model observation. Neither alone proves that the requested goal succeeded.
export function compareEvidence(
  before,
  after,
  action,
  { delta = 32, targetFraction = 0.035, bodyFraction = 0.09, allowListUpdate = false } = {},
) {
  if (!comparable(before, after)) return { changed: false, target: false, body: false, relevant: false }
  const a = features.get(before),
    b = features.get(after)
  const { width, height } = before
  const area = targetArea(before, action)
  const bins = new Uint32Array(16)
  const bands = allowListUpdate && new Uint32Array(12)
  let outline = 0
  let changedPixels = 0,
    near = 0,
    content = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (a[i] === masked || b[i] === masked) continue
      const contrast = distance(a[i], b[i])
      if (
        allowListUpdate &&
        area &&
        contrast >= 16 &&
        y >= area.top &&
        y <= area.bottom &&
        x >= area.left - width * 0.04 &&
        x <= area.right + width * 0.04
      )
        outline++
      if (contrast < delta) continue
      changedPixels++
      if (area && x >= area.left && x <= area.right && y >= area.top && y <= area.bottom) near++
      // Ignore the outside edges for broad transitions (clocks, status bars).
      if (x < width * 0.08 || x >= width * 0.92 || y < height * 0.08 || y >= height * 0.92) continue
      bins[Math.floor((y * 4) / height) * 4 + Math.floor((x * 4) / width)]++
      if (allowListUpdate) bands[Math.floor((y * 12) / height)]++
      content++
    }
  }
  const localSize = area ? (area.right - area.left + 1) * (area.bottom - area.top + 1) : 0
  const target = near >= Math.max(6, localSize * targetFraction)
  const pixels = width * height
  const body = content >= bodyFraction * pixels && bins.filter((count) => count >= pixels * 0.003).length >= 4
  // A thin tab outline accompanied by new list rows can be much smaller
  // than a navigation repaint. Only allow a fresh look at the NEXT clause:
  // this evidence alone can never complete a task or validate a cached point.
  const list =
    allowListUpdate &&
    outline >= Math.max(10, localSize * 0.007) &&
    content >= pixels * 0.0035 &&
    bands.filter((n) => n >= pixels * 0.0008).length >= 2
  return { changed: changedPixels >= 6, target, body, relevant: target || body || list }
}

// Align two crops of the already masked observations. The model sees
// only the selected region, never an additional desktop capture.
export function selectionPanels(nativeImage, before, after, point) {
  if (!before || !after || ![point?.x, point?.y].every(n => n >= 0 && n <= 1000 && Number.isFinite(n))) return
  try {
    const frames = [before, after].map(url => nativeImage.createFromDataURL(url))
    const { width: w, height: h } = frames[0].getSize()
    if (w < 48 || h < 48 || frames.some(f => f.isEmpty() || f.getSize().width !== w || f.getSize().height !== h)) return
    const width = Math.min(720, w)
    const height = Math.min(320, h)
    const x = Math.max(0, Math.min(w - width, Math.round(w * point.x / 1000 - width / 2)))
    const y = Math.max(0, Math.min(h - height, Math.round(h * point.y / 1000 - height * 0.65)))
    const parts = frames.map(f => f.crop({ x, y, width, height }).toBitmap({ scaleFactor: 1 }))
    if (parts.some(p => p.length !== width * height * 4)) return
    return nativeImage.createFromBitmap(Buffer.concat(parts), { width, height: height * 2 }).toDataURL()
  } catch {
    return undefined
  }
}

export async function revalidateAction({ planned, action, capture, review, signal, verifyTarget, settle = [0] }) {
  signal.throwIfAborted()
  if (!planned?.evidence) return false
  // A cleared approval marker can survive for one compositor frame.
  // Re-sample a covered target only, and never retry after a model vote.
  let current
  for (const ms of settle) {
    const sample = await capture(ms)
    signal.throwIfAborted()
    if (!comparable(planned.evidence, sample?.evidence)) return false
    if (!verifyTarget || inspectTarget(planned.evidence, sample.evidence, action)) {
      current = sample
      break
    }
  }
  if (!current) return false

  const options = { bodyFraction: 0.03 }
  if (!compareEvidence(planned.evidence, current.evidence, action, options).relevant) return true

  const verdict = await review(current)
  signal.throwIfAborted()
  if (verdict !== 'keep') return false
  // A vote can only authorize the frame the reviewer actually saw.
  const latest = await capture()
  signal.throwIfAborted()
  return comparable(current.evidence, latest?.evidence) &&
    !compareEvidence(current.evidence, latest.evidence, action, options).relevant &&
    (!verifyTarget || inspectTarget(current.evidence, latest.evidence, action))
}

const noPicture = '无法获取主屏画面，请检查录屏权限'

// Electron refuses with a plain text instead of an Error, for example on a Mac
// without the permission to record the screen.
async function screenSources(desktopCapturer, thumbnailSize, signal) {
  try {
    return await desktopCapturer.getSources({ types: ['screen'], thumbnailSize, fetchWindowIcons: false })
  } catch (cause) {
    throw Error(noPicture, { cause })
  } finally {
    signal.throwIfAborted()
  }
}

// With several monitors, X11 offers a single unlabeled source for the whole
// desktop. Cut the primary display out of it, but only after checking that the
// frame spans every display, so another monitor's pixels are never sent instead.
async function primaryFromDesktop(desktopCapturer, displays, display, signal) {
  const left = Math.min(...displays.map((d) => d.bounds.x)),
    top = Math.min(...displays.map((d) => d.bounds.y)),
    right = Math.max(...displays.map((d) => d.bounds.x + d.bounds.width)),
    bottom = Math.max(...displays.map((d) => d.bounds.y + d.bounds.height))
  const size = { width: right - left, height: bottom - top }
  const sources = await screenSources(desktopCapturer, size, signal)
  const frame = sources.length === 1 && !sources[0].display_id ? sources[0].thumbnail : null
  if (!frame || frame.isEmpty()) return null
  const actual = frame.getSize()
  if (Math.abs(actual.width - size.width) > 1 || Math.abs(actual.height - size.height) > 1) return null
  const { x, y, width, height } = display.bounds
  return frame.crop({ x: x - left, y: y - top, width, height })
}

// A screen set to 150 % or 200 % has more real pixels than its size says. Ask
// for them as far as the finished picture has room: a selected area gets sharp,
// and the whole screen takes no longer than before.
function captureSize(display, region) {
  const { width, height } = display.size
  const area = region ?? display.size
  const real = Math.min(display.scaleFactor || 1, 3840 / width, 3840 / height)
  const scale = Math.max(1, Math.min(real, largest.width / area.width, largest.height / area.height))
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}

// Windows can leave out the name of a screen. Take a picture without one only
// if every other screen has its own, never because of its place in the list.
function unnamedSource(sources, displays, display) {
  const unnamed = sources.filter((s) => !s.display_id)
  const others = displays.filter((d) => d.id !== display.id)
  if (unnamed.length !== 1 || sources.length !== displays.length || others.length !== displays.length - 1) return
  if (others.every((d) => sources.some((s) => s.display_id === String(d.id)))) return unnamed[0]
}

// While the user moves the pill, nobody knows which place the picture shows.
// So wait until it is put down, and take a new one if it was picked up meanwhile.
async function whileResting(panel, signal, take) {
  for (;;) {
    while (panel.dragging) await delay(50, signal)
    const { drags } = panel
    const taken = await take()
    if (panel.drags === drags) return taken
  }
}

// The pictures for the models are made smaller, and small letters blur in them. So the
// text reader can have the last few as they are on the screen, with the same places
// covered. They are never sent or stored, and forgotten after a few seconds.
let latest = []
let forgetting
function keep(frame, whole) {
  latest = [{ frame, whole }, ...latest].slice(0, 3)
  clearTimeout(forgetting)
  forgetting = setTimeout(() => (latest = []), 3500)
  forgetting.unref()
}

// The pixels behind this very picture, or null when it is gone.
export const asShown = (frame) => latest.find((o) => o.frame === frame)?.whole() ?? null

// One-shot capture keeps the pointer out of the OCR input on X11. Only the
// primary display can be selected, even if an OS changes the source order.
export async function snapshot(platform, control, panel, region, signal, compact = false) {
  const [{ pixels, width, height, masks, whole }] = await whileResting(panel, signal, () =>
    cutOut(platform, control, panel, [region], signal),
  )
  const scoped = platform.nativeImage.createFromBitmap(pixels, { width, height })
  const frame = 'data:image/jpeg;base64,' + scoped.toJPEG(compact ? 78 : 90).toString('base64')
  keep(frame, whole)
  remember(frame, { width, height, masks })
  return frame
}

// What is around each of these points of the screen, in its real pixels and
// without the pill. For looks that never leave this computer (place.mjs).
export async function closeUps(platform, control, panel, points, signal) {
  if (!points.length) return []
  const { bounds } = control.display
  const shift = (at, size, all) => Math.max(0, Math.min(all - size, Math.round(at - size / 2)))
  const regions = points.map((p) => ({
    x: shift(p.x - bounds.x, 480, bounds.width),
    y: shift(p.y - bounds.y, 160, bounds.height),
    width: 480,
    height: 160,
  }))
  const parts = await whileResting(panel, signal, () => cutOut(platform, control, panel, regions, signal))
  return parts.map(({ pixels, width, height, masks, scale }, i) => {
    const region = regions[i]
    const place = (at, start, all) => Math.max(0, Math.min(all - 1, Math.round((at - start) * scale)))
    return {
      bytes: pixels,
      width,
      height,
      scale,
      x: place(points[i].x - bounds.x, region.x, width),
      y: place(points[i].y - bounds.y, region.y, height),
      edge: {
        left: region.x === 0,
        right: region.x + region.width === bounds.width,
        top: region.y === 0,
        bottom: region.y + region.height === bounds.height,
      },
      hidden: masks.filter(([left, top, w, h]) => left < width && left + w > 0 && top < height && top + h > 0),
    }
  })
}

// Takes one picture of the main screen and cuts these areas out of it.
async function cutOut(platform, control, panel, regions, signal) {
  const { desktopCapturer, screen } = platform
  const display = control.display
  const startBounds = panel.getBounds()
  const sources = await screenSources(desktopCapturer, captureSize(display, regions[0]), signal)
  control.assertDisplay()
  // Without the permission macOS hands out a picture with no windows in it.
  // Asking for the picture above has already opened the question of the system.
  const access = process.platform === 'darwin' && platform.systemPreferences?.getMediaAccessStatus?.('screen')
  if (access && access !== 'granted') throw Error(noPicture)
  const displays = screen.getAllDisplays()
  const named = sources.find((s) => s.display_id === String(display.id))
  let frame = (named ?? unnamedSource(sources, displays, display))?.thumbnail
  if (!frame && sources.length === 1) {
    if (displays.length === 1) frame = sources[0].thumbnail
    else if (!sources[0].display_id) {
      frame = await primaryFromDesktop(desktopCapturer, displays, display, signal)
      control.assertDisplay()
    }
  }
  if (!frame || frame.isEmpty()) throw Error(noPicture)
  const endBounds = panel.getBounds()
  return regions.map((region) => {
    const part = (most) => cut(frame, display.bounds, region, [startBounds, endBounds], most)
    return { ...part(), whole: () => part(unlimited) }
  })
}

const unlimited = { width: Infinity, height: Infinity }

function cut(frame, display, region, panels, most) {
  const size = frame.getSize()
  const layout = (panel) => frameLayout({ display, region, panel }, size.width, size.height, most)
  const {
    source: [x, y, w, h],
    width,
    height,
    mask,
  } = layout(panels[0])
  let cropped =
    !region && !x && !y && w === size.width && h === size.height && frame.toBitmap
      ? frame
      : frame.crop({ x, y, width: w, height: h })
  if (w !== width || h !== height) cropped = cropped.resize({ width, height, quality: 'good' })
  const pixels = cropped.toBitmap({ scaleFactor: 1 })
  if (pixels.length !== width * height * 4) throw Error('无效的屏幕尺寸')
  const fill = Buffer.from([239, 233, 228, 255])
  const last = layout(panels[1]).mask
  const masks = last.every((v, i) => v === mask[i]) ? [mask] : [mask, last]
  for (const [left, top, mw, mh] of masks) {
    const start = Math.max(0, left),
      end = Math.min(width, left + mw)
    if (start >= end) continue
    for (let row = Math.max(0, top); row < Math.min(top + mh, height); row++) {
      pixels.fill(fill, (row * width + start) * 4, (row * width + end) * 4)
    }
  }
  return { pixels, width, height, masks, scale: width / (region ?? display).width }
}
