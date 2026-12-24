import { CELL, LIGHT, VIVID, dither } from './wave.mjs'

// An original, seeded landscape in small squares, like the wave: a sun, five ridges and firs.
// The same composition in every palette makes a useful, non-sensitive target for visual
// regression and model tests.
const [magenta, pink, red, orange, teal, cyan, blue, violet] = VIVID
const [, paleRed, , paleOrange, paleTeal, paleCyan, paleBlue, paleViolet] = LIGHT
// Sun: top and bottom. Glow around it. Then the ridges from far to near: edge and body.
const schemes = {
  sea: [paleCyan, cyan, blue, [paleViolet, violet], [paleBlue, blue], [paleCyan, cyan], [paleBlue, blue], [teal, violet]],
  dusk: [paleOrange, orange, pink, [LIGHT[0], magenta], [paleRed, pink], [paleOrange, red], [LIGHT[2], orange], [pink, magenta]],
  forest: [paleOrange, paleTeal, teal, [paleBlue, blue], [paleCyan, cyan], [paleTeal, teal], [paleCyan, teal], [teal, blue]],
}
const { ceil, exp, floor, hypot, max, min, round } = Math

// The skylines, as heights from the top (0) to the bottom (1).
const RIDGES = [
  [0.6, 0.62, 0.65, 0.6, 0.56, 0.61, 0.58, 0.54, 0.6, 0.57, 0.5, 0.42, 0.46, 0.4, 0.45, 0.5, 0.46],
  [0.66, 0.7, 0.65, 0.68, 0.72, 0.67, 0.63, 0.66, 0.61, 0.65, 0.6, 0.55, 0.59, 0.61, 0.54, 0.57, 0.52],
  [0.71, 0.74, 0.78, 0.73, 0.7, 0.74, 0.77, 0.72, 0.75, 0.78, 0.74, 0.69, 0.66, 0.7, 0.73, 0.67, 0.64],
  [0.79, 0.76, 0.8, 0.84, 0.82, 0.8, 0.83, 0.86, 0.84, 0.82, 0.85, 0.81, 0.77, 0.79, 0.75, 0.73, 0.76],
  [0.84, 0.87, 0.9, 0.88, 0.92, 0.95, 0.93, 0.96, 0.94, 0.91, 0.93, 0.89, 0.87, 0.84, 0.86, 0.82, 0.79],
]

// Which part of the picture each square belongs to: 0 is empty, 1 a star, 2 and 3 the sun, 4 its
// glow, then two for each ridge.
function compose(cols, rows) {
  let seed = 87613
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const lines = RIDGES.map((points, layer) => {
    // Halve every stretch and move the middle a little, always in the same way.
    let line = points
    for (let spread = 0.05 - layer * 0.006; line.length < 500; spread *= 0.55)
      line = line.flatMap((y, i) => (i ? [(line[i - 1] + y) / 2 + (rnd() - 0.5) * spread, y] : [y]))
    const edge = Array.from({ length: cols }, (_, c) => line[floor((c / cols) * line.length)] * rows)
    // Firs on the two ridges in front.
    if (layer > 2)
      for (let c = floor(rnd() * 5); c < cols; c += 3 + floor(rnd() * (layer > 3 ? 9 : 6))) {
        const tall = (layer > 3 ? 5 : 3) + rnd() ** 2 * (layer > 3 ? 11 : 6)
        const foot = edge[c]
        for (let i = -4; i <= 4; i++)
          if (edge[c + i] !== undefined) edge[c + i] = min(edge[c + i], foot - tall + Math.abs(i) * 2.6)
      }
    return edge
  })
  const sun = { x: cols * 0.79, y: rows * 0.4, r: min(rows * 0.235, cols * 0.2) }
  const cells = new Uint8Array(cols * rows)
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c
      const chance = rnd()
      const front = lines.findLastIndex((edge) => r >= edge[c])
      if (front >= 0) {
        if (lines.some((edge, layer) => layer > front && r + 1.5 >= edge[c])) continue
        const deep = r - lines[front][c]
        const near = front / 4
        // A bright edge, and below it fewer and fewer squares, like mist in a valley.
        const bright = deep < 1.4 || exp(-deep / (3.5 + near * 2)) * 0.9 > dither(c + 1, r + 2)
        const dense = max(front > 3 ? 0.07 : 0.2, 0.97 * exp(-deep / (rows * (0.1 + 0.05 * near))))
        if (dense > dither(c, r)) cells[i] = 5 + front * 2 + (bright ? 0 : 1)
        continue
      }
      // A dark line above every ridge keeps it apart from the one behind it.
      if (lines.some((edge, layer) => layer && r + 1.5 >= edge[c])) continue
      const way = hypot(c + 0.5 - sun.x, r + 0.5 - sun.y)
      if (way < sun.r) {
        const low = (r - sun.y + sun.r) / (2 * sun.r)
        cells[i] = low * 1.7 - 0.45 > dither(c + 2, r + 1) ? 3 : 2
      } else if (0.62 * exp(-(way - sun.r) / (rows * 0.17)) > dither(c, r) + 0.02) cells[i] = 4
      // No stars behind the words.
      else if (chance > 0.996 && (c > cols * 0.58 || r < rows * 0.15 || r > rows * 0.58)) cells[i] = 1
    }
  return cells
}

// Pictures whose new colours are still on their way, with the way to end that at once.
const sweeps = new WeakMap()
/** Shows the finished picture now. Says if the colours were still running. */
export function settle(canvas) {
  const finish = sweeps.get(canvas)
  finish?.()
  return Boolean(finish)
}
/** Draws the landscape. With `sweep` the new colours run over it from left to right. */
export function paint(canvas, theme, { sweep = false } = {}) {
  const width = canvas.clientWidth || 1200
  const height = canvas.clientHeight || 520
  const scale = window.devicePixelRatio || 1
  const cols = ceil(width / CELL)
  const rows = ceil(height / CELL)
  settle(canvas)
  const c = canvas.getContext('2d')
  const wide = round(width * scale)
  const tall = round(height * scale)
  if (canvas.width !== wide || canvas.height !== tall) {
    canvas.width = wide
    canvas.height = tall
  }
  const cells = compose(cols, rows)
  const [top, bottom, glow, ...ridges] = schemes[theme]
  const colours = ['', '#8a8a8a', top, bottom, glow, ...ridges.flat()]
  const dot = max(1, round(3 * scale))
  // The columns from `from` up to `to`, with a bright front.
  function draw(from, to, front = 0) {
    for (let i = 0; i < cells.length; i++) {
      const col = i % cols
      const row = floor(i / cols)
      const at = col + dither(col, row) * 14
      if (at < from || at >= to) continue
      const [x, y] = [round(col * CELL * scale), round(row * CELL * scale)]
      c.clearRect(x, y, round((col + 1) * CELL * scale) - x, round((row + 1) * CELL * scale) - y)
      const lit = at >= to - front && dither(col + 1, row) < 0.5
      if (!cells[i] && !lit) continue
      c.fillStyle = lit ? colours[cells[i] >= 5 ? 5 + ((cells[i] - 5) & ~1) : 2] : colours[cells[i]]
      c.globalAlpha = lit && !cells[i] ? 0.5 : 1
      c.fillRect(x, y, dot, dot)
    }
    c.globalAlpha = 1
  }
  if (!sweep) return draw(0, Infinity)
  const start = performance.now()
  const end = cols + 30
  let done = 0
  let frame = requestAnimationFrame(step)
  sweeps.set(canvas, finish)
  function step(now) {
    const p = min(1, max(0, (now - start) / 620))
    if (p === 1) return finish()
    const to = end * (1 - (1 - p) ** 2)
    draw(max(0, done - 16), to, 12)
    done = to
    frame = requestAnimationFrame(step)
  }
  function finish() {
    cancelAnimationFrame(frame)
    sweeps.delete(canvas)
    draw(max(0, done - 16), Infinity)
  }
}
