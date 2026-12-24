// The wave along the bottom edge of a card: squares of 3 px on a grid of 4 px, placed by
// a 4 x 4 ordered dither, in 16 colours. It says what FreeDive is doing.
export const CELL = 4
const DOT = 3
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((n) => (n + 0.5) / 16)
export const dither = (c, r) => BAYER[(r & 3) * 4 + (c & 3)]

// Magenta, pink, red, orange, teal, cyan, blue, violet. The same values as in look.css.
export const VIVID = ['#d14df9', '#fc4f99', '#fb4938', '#f9712a', '#1ee2c9', '#25bdf9', '#3393f9', '#9771fd']
export const LIGHT = ['#fba6fa', '#fca4c9', '#fda29a', '#fccb98', '#92efd8', '#93f3fb', '#94c8fb', '#c9a8fb']
// Moments with one clear meaning have one pair of colours.
const PAIR = {
  ask: ['#f9712a', '#fccb98'],
  done: ['#1ee2c9', '#92efd8'],
  error: ['#fb4938', '#fda29a'],
  hold: ['#6e6e6e', '#a6a6a6'],
}
/** How many rows the wave may use, and how many pictures a second it needs. */
export const ROWS = { listen: 10, think: 6, act: 4, ask: 6, hold: 4, done: 4, error: 4, shore: 6 }
const SPEED = { listen: 30, think: 30, act: 30, ask: 10 }
const SWEEP = 1.1

const { abs, cos, exp, floor, max, min, PI, round, sin } = Math
const bell = (x, middle, width) => exp(-(((x - middle) / width) ** 2))
const soft = (v) => ((v = min(1, max(0, v))), v * v * (3 - 2 * v))

/** The height of the wave in rows at place x (0 to 1), at the time t in seconds. */
export function height(mode, x, t, { level = 0, rows = ROWS[mode] } = {}) {
  const ends = min(1, x * 9, (1 - x) * 9)
  const ripple = 0.5 * sin(x * 19 + t * 2.1) + 0.4 * sin(x * 31 - t * 1.5)
  switch (mode) {
    case 'listen': {
      // A thin line, and a hump in the middle that is as high as the voice is loud.
      const hump = bell(x, 0.5 + 0.03 * sin(t * 0.9), 0.17 + 0.09 * level)
      return ends * 1.15 + (rows - 1) * (0.14 + 0.86 * level) * hump + ripple * (0.25 + 0.5 * level) * ends
    }
    case 'think': {
      // Slow at the ends, fast in the middle, with a thin trail behind it.
      const at = 0.5 - 0.45 * cos(t * PI * 1.12)
      const behind = (at - x) * sin(t * PI * 1.12) > 0
      return ends * 0.55 + (rows - 1) * bell(x, at, 0.13) + (behind ? 1.6 * bell(x, at, 0.42) : 0) + ripple * 0.3 * ends
    }
    case 'act': {
      // From left to right, always the same way.
      const run = max(0, sin((x * 1.6 - t * 0.55) * 2 * PI))
      return ends * 1.3 + (rows - 1.3) * run ** 1.4 + ripple * 0.25 * ends
    }
    case 'ask':
      return ends * 1.4 + (rows - 2.4) * bell(x, 0.5, 0.34) + 0.35 * sin(x * 9 + t * 0.7)
    case 'done': {
      // One crest runs through and leaves a low wave behind.
      const at = (t / SWEEP) * 1.3 - 0.12
      const calm = (ends * 1.1 + 2 * bell(x, 0.5, 0.34)) * soft((at - x) / 0.12)
      return calm + (rows - 0.5) * bell(x, at, 0.09)
    }
    case 'shore':
      return ends * 0.9 + (rows - 1.6) * bell(x, 0.38, 0.17) + 2.1 * bell(x, 0.74, 0.13) + 0.45 * ripple * ends
    default:
      return ends * 1.1 + 2 * bell(x, 0.5, 0.34)
  }
}

/**
 * The squares in `holder`, which sits at the bottom of a card and cuts off what leaves it.
 * `set()` says what to show, `hear()` gives the voice. It draws only while something moves.
 */
export function createWave(holder, { width = 420, depth = 112, still = { matches: false } } = {}) {
  const cols = Math.ceil(width / CELL)
  const deep = Math.ceil(depth / CELL)
  const glow = document.createElement('canvas')
  const crisp = document.createElement('canvas')
  glow.width = cols
  glow.height = deep
  glow.className = 'glow'
  holder.replaceChildren(glow, crisp)
  for (const canvas of [glow, crisp]) canvas.style.cssText = `width:${cols * CELL}px;height:${deep * CELL}px`
  const far = glow.getContext('2d')
  const near = crisp.getContext('2d')
  const lit = new Float32Array(cols * deep)
  const tint = new Uint8Array(cols * deep)

  let mode = ''
  let since = 0 // When this mode began, in seconds.
  let from = 0 // The visible part of the canvas,
  let to = width
  let caps = null // and how many rows are free below the words.
  let heard = 0
  let level = 0
  let last = 0
  let show = null // Sparks on their way.
  let ring = null // A crest that runs outward from a button.
  let finger = false // The mouse is over the wave,
  let touched = 0 // where it is,
  let pull = 0 // and how far it pulls the squares up.
  let frame = 0
  let timer = 0
  let scale = 0

  const clock = () => performance.now() / 1000

  function set(next) {
    if (next.from !== undefined) from = next.from
    if (next.to !== undefined) to = next.to
    if (next.caps !== undefined) caps = next.caps
    const changed = next.mode !== undefined && next.mode !== mode
    if (changed) {
      mode = next.mode
      since = clock()
      if (mode !== 'listen') heard = level = 0
    }
    if (still.matches) return picture()
    wake()
  }

  // One picture without movement.
  function picture() {
    stop()
    show = ring = null
    level = 0.75
    fill(mode === 'done' ? SWEEP * 2 : 0.9, 1)
    paint()
  }

  function wake() {
    if (frame || timer) return
    frame = requestAnimationFrame(tick)
  }
  function stop() {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    frame = timer = 0
  }

  function tick(now) {
    frame = 0
    const time = now / 1000
    const step = min(0.1, max(0.001, time - last))
    last = time
    level += (heard - level) * (1 - exp(-step / (heard > level ? 0.03 : 0.12)))
    heard = 0
    pull += ((finger && SPEED[mode] ? 1 : 0) - pull) * (1 - exp(-step / 0.12))
    const age = time - since
    fill(age, 1 - exp(-step / 0.07))
    paint()
    if (show && !show.draw(near, time - show.start)) show = null
    if (ring && time - ring.start > 0.75) ring = null
    // A still mode draws until it has settled, then everything stops.
    const settled = age > (mode === 'done' ? SWEEP + 0.5 : 0.7)
    if (settled && !show && !ring && !SPEED[mode]) return
    // Short movements get every frame of the screen, the endless ones 30 a second.
    if (show || ring) return wake()
    const pause = 1000 / (settled ? SPEED[mode] : 30)
    timer = setTimeout(() => {
      timer = 0
      wake()
    }, max(0, pause - 10))
  }

  // Which squares are on, and in which colour.
  function fill(age, ease) {
    const rows = ROWS[mode] ?? 0
    const pair = PAIR[mode]
    const first = floor(from / CELL)
    const wide = max(1, to / CELL - first)
    // Colours drift once around in ten seconds. They go on where the last mode stopped.
    const drift = still.matches || !SPEED[mode] ? 0.9 : ((since + age) * 0.8) % 8
    for (let c = 0; c < cols; c++) {
      const x = (c + 0.5 - first) / wide
      const free = caps ? caps[c] : deep
      let h = mode && x > 0 && x < 1 ? min(height(mode, x, age, { level, rows }), free) : 0
      if (show?.gate) h *= show.gate(c * CELL, age)
      if (ring && h) {
        const way = abs(c * CELL - ring.x)
        const front = (clock() - ring.start) * 620
        h = min(free, h * soft((front - way) / 50 + 0.4) + 4.5 * bell(way, front, 34) * max(0, 1 - front / 430))
      }
      if (pull > 0.02 && h) h = min(free, h + 5 * pull * bell(c * CELL, touched, 30))
      for (let r = 0; r < deep; r++) {
        const i = r * cols + c
        // k is 0 at the top of the wave and 1 at the edge of the card.
        const k = h > 0 ? (h - r) / h : 0
        // Few squares at the top, then half of them, then almost all. One in 16 stays dark.
        const dense = k > 0 ? min(0.94, 1.25 * k) * min(1, h / 2) : 0
        const on = dense > dither(c, r) ? 1 : 0
        lit[i] += (on - lit[i]) * ease
        if (lit[i] < 0.03) lit[i] = 0
        if (!on) continue
        const light = exp(-(((k - 0.62) / 0.18) ** 2)) + (k > 0.6 ? 0.42 : 0) > dither(c + 1, r + 2)
        const place = floor(x * 6.5 - drift + r * 0.22 + dither(c + 2, r + 1) - 0.5 + 16) % 8
        tint[i] = place + (light ? 8 : 0)
      }
      // Very faint single dots around the wave.
      haze[c] = h > 1 ? min(deep, Math.ceil(h + 2.5), free) : 0
    }
    colours = pair
  }
  const haze = new Uint8Array(cols)
  let colours

  function paint() {
    const now = window.devicePixelRatio || 1
    if (now !== scale) {
      scale = now
      crisp.width = round(cols * CELL * scale)
      crisp.height = round(deep * CELL * scale)
    }
    const dot = max(1, round(DOT * scale))
    const speck = max(1, round(scale))
    near.clearRect(0, 0, crisp.width, crisp.height)
    far.clearRect(0, 0, cols, deep)
    for (let c = 0; c < cols; c++)
      for (let r = 0; r < deep; r++) {
        const i = r * cols + c
        const x = round(c * CELL * scale)
        const y = round((deep - r - 1) * CELL * scale)
        if (!lit[i]) {
          if (r >= haze[c]) continue
          near.globalAlpha = 0.07
          near.fillStyle = '#fff'
          near.fillRect(x + speck, y + speck, speck, speck)
          continue
        }
        const vivid = colours ? colours[0] : VIVID[tint[i] % 8]
        near.globalAlpha = lit[i]
        near.fillStyle = tint[i] < 8 ? vivid : colours ? colours[1] : LIGHT[tint[i] % 8]
        near.fillRect(x, y, dot, dot)
        far.globalAlpha = lit[i]
        far.fillStyle = vivid
        far.fillRect(c, deep - r - 1, 1, 1)
      }
    near.globalAlpha = 1
  }

  // --- Start and stop ----------------------------------------------------

  const centre = (el) => {
    const box = el.getBoundingClientRect()
    const own = crisp.getBoundingClientRect()
    return { x: box.x + box.width / 2 - own.x, y: box.y + box.height / 2 - own.y, r: box.width / 2 }
  }
  const spread = (i) => (i * 0.618034) % 1

  /** The button stretches like a drop, a part of it leaves, and sparks become the wave. */
  function burst(button, other) {
    if (still.matches || !button) return
    const sparks = Array.from({ length: 22 }, (_, i) => ({
      wait: 0.1 + 0.22 * spread(i),
      time: 0.3 + 0.16 * spread(i + 7),
      goal: 0.5 + 0.8 * (spread(i + 3) - 0.5) * (0.4 + 0.6 * spread(i + 5)),
      up: 10 + 26 * spread(i + 11),
      tint: i % 8,
    }))
    show = {
      start: clock(),
      gate: (x, age) => soft((age - 0.24 - 0.12 * abs(x / width - 0.5)) / 0.34),
      draw(g, age) {
        const here = centre(button)
        const there = other && other !== button ? centre(other) : { x: here.x - 58, y: here.y + 12, r: 5 }
        const part = soft(age / 0.4)
        const drop = {
          x: here.x + (there.x - here.x) * part,
          y: here.y + (there.y - here.y) * part,
          r: here.r * (1 - part) + min(here.r, there.r) * part,
        }
        g.save()
        g.scale(scale, scale)
        if (part < 1) melt(g, here, drop)
        g.restore()
        for (const s of sparks) {
          const p = (age - s.wait) / s.time
          const goal = { x: from + (to - from) * s.goal, y: deep * CELL - 5 }
          fly(g, part < 0.5 ? here : drop, goal, p, s.up, s.tint)
        }
        return age < 0.8
      },
    }
    since = show.start
    wake()
  }

  /** Where the middle of a button is in the wave, for `ripple`. */
  const place = (button) => centre(button).x
  /** An answer runs from the place of its button through the whole wave. */
  function ripple(x) {
    if (still.matches) return
    ring = { x, start: clock() }
    wake()
  }

  /** The mouse is over the wave at a place on the screen, or gone. It pulls the squares up a little. */
  function touch(at) {
    finger = at !== null
    if (finger) touched = at - crisp.getBoundingClientRect().x
  }

  /** The squares of the wave fly back into the button. */
  function gather(button) {
    if (still.matches || !button) return
    const all = []
    for (let i = 0; i < lit.length; i++) if (lit[i] > 0.4) all.push(i)
    const every = max(1, all.length / 64)
    const sparks = []
    for (let n = 0; n < all.length; n += every) {
      const i = all[floor(n)]
      sparks.push({
        x: (i % cols) * CELL + 1.5,
        y: (deep - floor(i / cols) - 1) * CELL + 2.5,
        wait: 0.2 * spread(n + 1),
        time: 0.3 + 0.24 * spread(n + 5),
        up: 4 + 16 * spread(n + 9),
        tint: tint[i],
      })
    }
    if (!sparks.length) return
    show = {
      start: clock(),
      draw(g, age) {
        const goal = centre(button)
        // Nothing leaves the card, also while it gets smaller.
        const box = holder.getBoundingClientRect()
        const own = crisp.getBoundingClientRect()
        const [left, right] = [box.x - own.x + 6, box.right - own.x - 6]
        for (const s of sparks)
          fly(g, { x: min(right, max(left, s.x)), y: s.y }, goal, (age - s.wait) / s.time, s.up, s.tint)
        return age < 0.8
      },
    }
    wake()
  }

  // One square on a bow, with a short tail that fades.
  function fly(g, a, b, p, up, colour) {
    if (p <= 0 || p >= 1) return
    const at = (v) => {
      const e = v * v * (3 - 2 * v)
      return [a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e - up * 4 * e * (1 - e)]
    }
    g.fillStyle = colour < 8 ? VIVID[colour] : LIGHT[colour % 8]
    for (let i = 4; i >= 0; i--) {
      const [x, y] = at(max(0, p - i * 0.035))
      const size = i ? 2 : DOT
      g.globalAlpha = i ? 0.34 - i * 0.07 : min(1, (1 - p) * 5)
      g.fillRect(round((x - size / 2) * scale), round((y - size / 2) * scale), round(size * scale), round(size * scale))
    }
    g.globalAlpha = 1
  }

  // Two round drops, and the thin neck between them until it tears.
  function melt(g, a, b) {
    const way = Math.hypot(b.x - a.x, b.y - a.y)
    const reach = (a.r + b.r) * 1.35
    const ball = new Path2D()
    ball.arc(b.x, b.y, max(0, b.r - 0.5), 0, 2 * PI)
    g.fillStyle = '#343434'
    g.fill(ball)
    if (way < 1 || way > reach) return
    const nx = -(b.y - a.y) / way
    const ny = (b.x - a.x) / way
    const mx = (a.x + b.x) / 2
    const my = (a.y + b.y) / 2
    const w = min(a.r, b.r) * (1 - way / reach) * 0.9
    const [ra, rb] = [a.r * 0.86, b.r * 0.86]
    const neck = new Path2D()
    neck.moveTo(a.x + nx * ra, a.y + ny * ra)
    neck.quadraticCurveTo(mx + nx * w, my + ny * w, b.x + nx * rb, b.y + ny * rb)
    neck.lineTo(b.x - nx * rb, b.y - ny * rb)
    neck.quadraticCurveTo(mx - nx * w, my - ny * w, a.x - nx * ra, a.y - ny * ra)
    g.fill(neck)
  }

  return { set, burst, gather, place, ripple, touch, hear: (v) => void (heard = max(heard, v)), get mode() { return mode } }
}

/** One low wave that stands still, for a card such as the settings. */
export function shore(holder, width, still) {
  const wave = createWave(holder, { width, depth: 40, still: { matches: true, ...still } })
  wave.set({ mode: 'shore' })
  return wave
}
