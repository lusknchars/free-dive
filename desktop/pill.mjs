import { readFileSync, writeFileSync } from 'node:fs'

// The floating pill is drawn in a tall, see-through window that fills the
// height of the work area. Opening, typing or a long answer only changes the
// page inside it, so the window itself never jumps. Clicks fall through the
// window everywhere except on the pill, and only the pill is painted over in
// screenshots and kept clear of the AI's pointer.
export const WIDEST = 420
export const EDGE = 14
const COLUMN = WIDEST + EDGE * 2
// How far the shadow reaches past the pill. A screenshot must not show it.
const SHADOW = { top: 12, side: EDGE, bottom: 20 }
export const HOME = { side: 'bottom', align: 'center', gap: 16, x: 0.5 }
const SNAP = 40
const GLIDE = 180
// A pointer the AI just moved is only passing over the pill.
const PASSING = 250
// A card needs about half a second to close, and the page says when it has. This is
// the longest wait for that (ms).
const CLOSING = 1000

const clamp = (value, min, max) => Math.max(min, Math.min(Math.max(min, max), value))
const inside = (r, p) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height
const meet = (a, b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/** The window for a remembered place. */
export function column(area, place) {
  const width = Math.min(COLUMN, area.width)
  return {
    x: area.x + Math.round((area.width - width) * place.x),
    y: area.y,
    width,
    height: area.height,
  }
}

export const gapIn = (area, place) => Math.round(clamp(place.gap, EDGE, area.height / 2))

/** Where a pill of this size sits on the screen for a remembered place. */
export function pillAt(area, place, { width, height }) {
  const w = column(area, place)
  const gap = gapIn(area, place)
  const x = {
    left: w.x + EDGE,
    center: w.x + Math.round((w.width - width) / 2),
    right: w.x + w.width - EDGE - width,
  }[place.align]
  return { x, y: place.side === 'top' ? area.y + gap : area.y + area.height - gap - height, width, height }
}

/**
 * Hold the pill at a point during a drag. The window follows sideways and stays
 * on the screen, and the page places the pill inside it.
 */
export function held(area, { width, height }, corner) {
  const x = clamp(Math.round(corner.x), area.x + EDGE, area.x + area.width - EDGE - width)
  const y = clamp(Math.round(corner.y), area.y + EDGE, area.y + area.height - EDGE - height)
  const wide = Math.min(COLUMN, area.width)
  const left = clamp(Math.round(x + width / 2 - wide / 2), area.x, area.x + area.width - wide)
  return {
    window: { x: left, y: area.y, width: wide, height: area.height },
    left: x - left,
    top: y - area.y,
  }
}

/**
 * Letting go decides how the pill opens: upwards from the lower half of the
 * screen, and away from a side edge that is too close for the widest pill.
 */
export function dropped(area, pill) {
  const wide = Math.min(COLUMN, area.width)
  const free = area.width - wide
  const center = pill.x + pill.width / 2 - area.x
  const left = pill.x - area.x
  const right = area.width - left - pill.width
  const side = pill.y + pill.height / 2 < area.y + area.height / 2 ? 'top' : 'bottom'
  const edge = side === 'top' ? pill.y - area.y : area.y + area.height - pill.y - pill.height
  const gap = edge <= SNAP ? HOME.gap : Math.round(edge)
  const at = (align, start) => ({ side, align, gap, x: free > 0 ? clamp(start / free, 0, 1) : 0.5 })
  if (Math.abs(center - area.width / 2) <= SNAP / 2) return at('center', free / 2)
  if (left <= SNAP) return at('left', 0)
  if (right <= SNAP) return at('right', free)
  if (center < wide / 2) return at('left', left - EDGE)
  if (center > area.width - wide / 2) return at('right', left + pill.width + EDGE - wide)
  return at('center', center - wide / 2)
}

/** A saved place is only a hint. Anything unexpected in the file is ignored. */
export function readPlace(text) {
  let v
  try {
    v = JSON.parse(text)
  } catch {
    return null
  }
  if (!['top', 'bottom'].includes(v?.side) || !['left', 'center', 'right'].includes(v.align)) return null
  if (!Number.isFinite(v.gap) || v.gap < 0 || !Number.isFinite(v.x) || v.x < 0 || v.x > 1) return null
  return { side: v.side, align: v.align, gap: v.gap, x: v.x, display: Number.isFinite(v.display) ? v.display : null }
}

// Whole pixels, rounded outwards, never outside the window.
function rect(value, window) {
  if (!value || !['x', 'y', 'width', 'height'].every((k) => Number.isFinite(value[k]))) return null
  const x = clamp(Math.floor(value.x), 0, window.width)
  const y = clamp(Math.floor(value.y), 0, window.height)
  const width = clamp(Math.ceil(value.x + value.width), x, window.width) - x
  const height = clamp(Math.ceil(value.y + value.height), y, window.height) - y
  return width && height ? { x, y, width, height } : null
}

export class Pill {
  constructor({ win, screen, send, file }) {
    this.win = win
    this.screen = screen
    this.send = send
    this.file = file
    this.active = false
    // How often the user has picked the pill up.
    this.drags = 0
    // Until when a card that was answered can still be closing.
    this.closing = -Infinity
  }

  /** The user is moving the pill, or it still glides to its new place. */
  get dragging() {
    return !!this.grab
  }

  isFocused() {
    return this.win.isFocused()
  }

  blur() {
    this.win.blur()
  }

  /** The number of its window in X11, for Linux. */
  xid() {
    return this.win.getNativeWindowHandle().readUInt32LE(0)
  }

  /** Whether a click that goes to this window, by its number on a Mac, goes to the pill. */
  takes(window) {
    return !!window && this.win.getMediaSourceId().split(':')[1] === String(window)
  }

  open() {
    if (this.active) return this.#announce()
    let saved = null
    try {
      saved = this.file && readPlace(readFileSync(this.file, 'utf8'))
    } catch {
      // Nothing saved yet.
    }
    this.place = saved ?? { ...HOME, display: null }
    this.active = true
    this.pill = this.mask = this.grab = this.press = null
    this.aiAt = this.closing = -Infinity
    this.taking = this.hover = false
    this.win.setIgnoreMouseEvents(true)
    this.win.setMinimumSize(300, 60)
    this.reflow()
  }

  close() {
    if (!this.active) return
    this.active = false
    this.pill = this.mask = this.grab = this.press = null
    this.win.setIgnoreMouseEvents(false)
  }

  /** Fit the window to the work area again, as when the Dock moves. */
  reflow() {
    if (!this.active) return
    this.grab = null
    const display =
      this.screen.getAllDisplays().find((d) => d.id === this.place.display) ?? this.screen.getPrimaryDisplay()
    this.area = display.workArea
    this.#move(column(this.area, this.place))
    this.#announce()
  }

  #announce() {
    this.send('pill', { side: this.place.side, align: this.place.align, gap: gapIn(this.area, this.place) })
  }

  #move(bounds) {
    const now = this.win.getBounds()
    if (['x', 'y', 'width', 'height'].some((k) => now[k] !== bounds[k])) this.win.setBounds(bounds)
  }

  /** The page reports where it drew the pill, before that is on screen. */
  layout(value) {
    if (!this.active) return
    const window = this.win.getBounds()
    const pill = rect(value?.pill, window)
    const mask = rect(value?.mask, window)
    if (!pill || !mask) return
    if (!value.moving) this.closing = -Infinity
    if (this.grab) {
      // The hand decides the position. A new state can still change the size.
      this.grab.size = { width: pill.width, height: pill.height }
      return
    }
    this.pill = pill
    this.mask = mask
  }

  /** What a screenshot hides and the AI may not click. Everything until the page has reported. */
  getBounds() {
    const w = this.win.getBounds()
    if (!this.mask) return w
    const { x, y, width, height } = this.mask
    const left = Math.max(0, x - SHADOW.side)
    const top = Math.max(0, y - SHADOW.top)
    return {
      x: w.x + left,
      y: w.y + top,
      width: Math.min(w.width, x + width + SHADOW.side) - left,
      height: Math.min(w.height, y + height + SHADOW.bottom) - top,
    }
  }

  /** The user has answered, so the card with the question closes now. */
  answered(now = performance.now()) {
    this.closing = now + CLOSING
  }

  /** Whether that card is still over this place, or still there at all. */
  closes(place) {
    return performance.now() < this.closing && (!place || meet(this.getBounds(), place))
  }

  covers(point) {
    if (!this.pill) return false
    const w = this.win.getBounds()
    return inside(this.pill, { x: point.x - w.x, y: point.y - w.y })
  }

  /** Let the AI's next click reach the app below, wherever the pointer is now. */
  pass(now = performance.now()) {
    this.aiAt = now
    this.#take(false)
  }

  /** Called for every pointer sample, about 60 times a second. */
  track(point, { moved = false, ai = false, now = performance.now() } = {}) {
    if (!this.active) return
    if (ai) this.aiAt = now
    if (this.grab) return this.#follow(point, now)
    const over = this.covers(point)
    const down = !!point.buttons
    // A press belongs to where it started: a drag from another app must pass
    // over the pill, and selecting text may leave it.
    if (!down) this.press = null
    else this.press ??= over && this.taking ? 'pill' : 'away'
    this.#take(down ? this.press === 'pill' : over && now - this.aiAt > PASSING)
    const hover = over && !(down && this.press === 'away') && (this.hover || (moved && !ai))
    if (hover !== this.hover) this.send('pill', { hover: (this.hover = hover) })
  }

  #take(on) {
    if (on === this.taking) return
    this.taking = on
    this.win.setIgnoreMouseEvents(!on)
    // The page no longer sees the pointer, so tell it that it left.
    if (!on) this.win.webContents?.sendInputEvent?.({ type: 'mouseLeave', x: 0, y: 0 })
  }

  /** The user drags the pill and holds it this far from its corner. False if that cannot be. */
  drag(value) {
    if (!this.active || this.grab || !this.pill || !this.taking || this.press === 'away') return false
    if (!Number.isFinite(value?.x) || !Number.isFinite(value?.y)) return false
    const { width, height } = this.pill
    this.grab = { x: clamp(value.x, 0, width), y: clamp(value.y, 0, height), size: { width, height } }
    this.drags++
    return true
  }

  #follow(point, now) {
    const { grab } = this
    if (!grab.glide) {
      const display = this.screen.getDisplayNearestPoint({ x: Math.round(point.x), y: Math.round(point.y) })
      this.area = display.workArea
      const from = this.#put({ x: point.x - grab.x, y: point.y - grab.y })
      if (point.buttons) return
      const place = { ...dropped(this.area, from), display: display.id }
      grab.glide = { from, to: pillAt(this.area, place, grab.size), place, start: now }
    }
    const { from, to, place, start } = grab.glide
    const settled = Math.hypot(to.x - from.x, to.y - from.y) < 1
    const part = settled ? 1 : Math.min(1, (now - start) / GLIDE)
    const eased = 1 - (1 - part) ** 3
    this.#put({ x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased })
    if (part < 1) return
    this.grab = this.press = null
    this.place = place
    this.#move(column(this.area, place))
    this.#announce()
    try {
      if (this.file) writeFileSync(this.file, JSON.stringify(place) + '\n')
    } catch {
      // The pill then starts at its old place next time.
    }
  }

  // Returns where the pill now is on the screen.
  #put(corner) {
    const { size } = this.grab
    const { window, left, top } = held(this.area, size, corner)
    this.#move(window)
    if (this.pill.x !== left || this.pill.y !== top || !this.grab.sent) {
      this.grab.sent = true
      this.send('pill', { left, top })
    }
    this.pill = this.mask = { x: left, y: top, ...size }
    return { x: window.x + left, y: window.y + top, ...size }
  }
}
