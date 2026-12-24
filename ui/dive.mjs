// The logo on the start screen. Its squares dive in one after the other, a wave runs out to
// both sides, and then everything stands still.
import { LOGO } from './logo.mjs'
import { CELL, LIGHT, VIVID, dither } from './wave.mjs'

const ALL = [...VIVID, ...LIGHT]
const DOT = 3
const ROWS = 18
const FALL = 0.56
const END = 2.1
const { abs, ceil, exp, floor, max, min, PI, round, sin } = Math
const bell = (x, width) => exp(-((x / width) ** 2))

export function dive(canvas, { still = matchMedia('(prefers-reduced-motion: reduce)') } = {}) {
  const g = canvas.getContext('2d')
  let frame = 0

  function draw(age) {
    if (!canvas.clientWidth) return // The start screen has just closed.
    const scale = window.devicePixelRatio || 1
    const cols = ceil(canvas.clientWidth / CELL)
    const wide = round(cols * CELL * scale)
    const high = round(ROWS * CELL * scale)
    if (canvas.width !== wide) canvas.width = wide
    if (canvas.height !== high) canvas.height = high
    g.clearRect(0, 0, wide, high)
    const square = (c, y, fill, alpha = 1) => {
      g.globalAlpha = alpha
      g.fillStyle = fill
      g.fillRect(round(c * CELL * scale), round(y * scale), round(DOT * scale), round(DOT * scale))
    }
    const left = floor((cols - 16) / 2)
    const middle = left + 8
    // The wave: a line that opens from the middle, one crest that runs out, and a calm hill.
    const front = (age - 0.42) * 62
    for (let c = 0; c < cols; c++) {
      const way = abs(c + 0.5 - middle)
      if (way > front) continue
      const ends = min(1, (cols / 2 - way) / 9)
      const crest = 7 * bell(way - front + 6, 5) * max(0, 1 - front / 70)
      const calm = 0.9 + 3.6 * bell(way, 15) + 0.5 * sin(c * 0.62) + 0.4 * sin(c * 0.27 + 2)
      const h = ends * calm + crest
      const inside = c >= left && c < left + 16
      for (let r = 0; r < h; r++) {
        // The squares of the logo have their own place in the wave.
        if (inside && r < 5) continue
        const k = (h - r) / h
        if (min(0.94, 1.25 * k) * min(1, h / 2) <= dither(c, r)) continue
        const light = bell(k - 0.62, 0.18) + (k > 0.6 ? 0.42 : 0) > dither(c + 1, r + 2)
        const place = floor(4.5 + ((c - middle) / cols) * 8 + dither(c + 2, r + 1) + 8) % 8
        square(c, (ROWS - 1 - r) * CELL, ALL[place + (light ? 8 : 0)])
      }
    }
    LOGO.big.forEach((row, r) =>
      [...row].forEach((sign, c) => {
        if (sign === '.') return
        // The point of the pointer comes last. Each square sinks a little too deep and comes up again.
        const late = (15 - r) * 0.034 + ((c * 7 + r * 3) % 9) * 0.016
        const p = min(1, max(0, (age - late) / FALL))
        if (!p) return
        const fall = (1 - min(1, p * 1.45)) ** 3
        const sink = p > 0.6 ? sin(((p - 0.6) / 0.4) * PI) * 5 : 0
        square(left + c, (r + 2) * CELL - 70 * fall + sink, ALL[parseInt(sign, 16)], min(1, p * 3))
      }),
    )
    // The same squares again, soft, behind the sharp ones.
    g.globalAlpha = 0.45
    g.globalCompositeOperation = 'destination-over'
    g.filter = `blur(${8 * scale}px)`
    g.drawImage(canvas, 0, 0)
    g.filter = 'none'
    g.globalCompositeOperation = 'source-over'
  }

  function play() {
    cancelAnimationFrame(frame)
    if (still.matches) return draw(END)
    const start = performance.now()
    const next = (now) => {
      const age = max(0, now - start) / 1000
      draw(min(age, END))
      if (age < END) frame = requestAnimationFrame(next)
    }
    frame = requestAnimationFrame(next)
  }

  // It plays each time the start screen comes up, and is drawn again for a new size.
  let seen = 0
  new ResizeObserver(() => {
    const width = canvas.clientWidth
    if (width === seen) return
    cancelAnimationFrame(frame)
    if (width) seen ? draw(END) : play()
    seen = width
  }).observe(canvas)
}
