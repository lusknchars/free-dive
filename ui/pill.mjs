// The floating pill: what it shows, how big it is and how it moves.
//
// The page always has its final layout. A backdrop, a clip and a few buttons
// travel towards it, so text never wraps half way and the main process knows
// the right size before the first frame is drawn.

const WORKING = ['thinking', 'running']
const WIDEST = 420
const TIME = 460
const PAST = 0.05
// A soft spring that shoots 3.6 % past its goal, which is less than PAST.
const SPRING = `linear(${Array.from({ length: 41 }, (_, i) => {
  const t = i / 40
  const wave = Math.cos(6.6 * t) + (7 / 6.6) * Math.sin(6.6 * t)
  return i === 40 ? 1 : (1 - Math.exp(-7 * t) * wave).toFixed(4)
}).join(', ')})`

/** Which layout fits the moment. A question to the user wins over everything else. */
export function pillView({ phase, compact = false, mic = false, note = false, open = false }) {
  if (phase === 'review' || phase === 'paused') return phase
  if (WORKING.includes(phase)) return compact || !note ? 'talk' : 'work'
  if (mic) return 'talk'
  if (note) return 'note'
  return open ? 'bar' : 'rest'
}

/** What the little parachute is doing. */
export function pillMood({ phase, mic = false, note = false }) {
  if (phase === 'review') return 'ask'
  if (phase === 'paused') return 'hold'
  if (phase === 'thinking') return 'think'
  if (phase === 'running') return 'act'
  if (mic) return 'listen'
  return note && (phase === 'done' || phase === 'error') ? phase : 'calm'
}

/** The optional parts of a layout: text box, settings line and more than one row. */
export function pillParts({ view, open = false, typing = false, note = false }) {
  const input = view !== 'review' && (typing || view === 'bar' || view === 'paused' || (view === 'note' && open))
  return {
    input,
    foot: view === 'bar' || (view === 'note' && open),
    rows:
      view === 'review' ||
      view === 'paused' ||
      (input && (view === 'work' || view === 'note')) ||
      (view === 'talk' && note),
  }
}

/** The smallest rectangle around both. */
export function union(a, b) {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  }
}

/** The way from one rectangle to another. More than 1 is past the goal. */
export function between(a, b, part) {
  const at = (key) => a[key] + (b[key] - a[key]) * part
  return { x: at('x'), y: at('y'), width: at('width'), height: at('height') }
}

/** Everything a flight touches, with the bit that the spring shoots past its goal. */
export const sweep = (from, to) => union(union(from, to), between(from, to, 1 + PAST))

/** Words, and single Chinese characters. A space belongs to the word after it, so old words stay the same. */
export const words = (text) =>
  text.match(/\s*[\u3400-\u9fff\uf900-\ufaff]|\s*[^\s\u3400-\u9fff\uf900-\ufaff]+|\s+$/g) ?? []

/** Speech is quiet as a number. This gives a normal voice most of the height. */
export const loudness = (rms) => Math.min(1, (Math.max(0, rms) * 9) ** 0.7)

/**
 * `state()` tells what is going on, `talk()` starts listening and `call()`
 * reaches the main process. Run `sync()` after every change.
 */
export function createPill({ call, state, talk, t }) {
  const $ = (id) => document.getElementById(id)
  const dock = $('dock')
  const pill = $('pill')
  const shell = $('shell')
  const inside = $('inside')
  const field = $('prompt')
  // Cards above the pill: the full settings and the small start card.
  const cards = [$('settings'), $('hub')]
  const card = () => cards.find((each) => !each.hidden)
  const caption = $('caption')
  const bars = [...$('wave').children]
  const ring = pill.querySelector('.ring')
  const movers = ['config', 'wave', 'mic', 'pause', 'stop'].map($)
  const still = matchMedia('(prefers-reduced-motion: reduce)')

  let active = false // Desktop mode is on.
  let near = false // The pointer is over the pill,
  let peek = false // and has been there for a moment.
  let firm = false // Something other than the pointer keeps the pill open.
  let quiet = false // Just dropped: stay small until the pointer has left once.
  let pressed = null
  let dragged = false
  let dragging = false
  let quick = null // The pointer opened the pill just now.
  let spoke = -Infinity
  let target = null
  let flight = null
  let spots = new Map()
  let mask = null // What screenshots leave out,
  let steady = false // and whether it may only grow.
  let sent, told, asked, aim, arrival, guard

  function flag(name, value) {
    if (value === false) delete pill.dataset[name]
    else pill.dataset[name] = value === true ? '' : value
  }

  // The text box has the keyboard, or somebody walks through the buttons with Tab.
  function keyboard() {
    const at = document.activeElement
    return document.hasFocus() && (at === field || (inside.contains(at) && at.matches(':focus-visible')))
  }

  function sync() {
    const s = state()
    if (s.desktop !== active) s.desktop ? enter() : leave()
    const note = !$('feedback').hidden
    const typing = !!field.value
    // A click has to reach the button that was there when it began.
    if (!pressed && !dragging) firm = s.settings || typing || keyboard()
    const view = pillView({ phase: s.phase, compact: s.compact, mic: s.mic, note, open: firm || peek })
    const parts = pillParts({ view, open: firm, typing, note })
    flag('view', view)
    flag('mood', pillMood({ phase: s.phase, mic: s.mic, note }))
    for (const part in parts) flag(part, parts[part])
    flag('typing', typing)
    flag('mic', s.mic)
    flag('ear', s.ear) // Hands-free, it waits for its name.
    flag('task', !['idle', 'done', 'error'].includes(s.phase))
    flag('report', view === 'note' && !($('activity').hidden && $('grant').hidden))
    $('config').title = t(active && view === 'rest' ? '开始说话' : '控制设置')
    meter(s.live)
    say(s.caption)
    tell()
    hold(s, view)
    if (active) layout()
  }

  function enter() {
    active = true
    target = quick = sent = null
    steady = peek = quiet = false
    pill.classList.add('arriving')
    arrival = setTimeout(arrive, 600)
  }

  function leave() {
    active = near = peek = firm = quiet = dragged = dragging = false
    pressed = target = null
    land()
    clearTimeout(aim)
    clearTimeout(arrival)
    arrival = null
    pill.classList.remove('arriving')
  }

  // The window is visible now, so the pill can come in.
  function arrive() {
    if (!arrival) return
    clearTimeout(arrival)
    arrival = null
    pill.classList.remove('arriving')
    if (still.matches) return
    const edge = dock.dataset.side === 'top' ? -12 : 12
    for (const part of [shell, inside])
      part.animate(
        { opacity: [0, 1, 1], translate: [`0px ${edge}px`, '0px 0px'], scale: [0.84, 1] },
        { duration: 620, easing: SPRING },
      )
  }

  // --- Size and movement -------------------------------------------------

  const far = (a, b) => Math.abs(a.x - b.x) > 0.5 || Math.abs(a.y - b.y) > 0.5
  const progress = () => flight.runs[0].effect.getComputedTiming().progress ?? 1

  function land() {
    for (const run of flight?.runs ?? []) run.cancel()
    flight = null
  }

  function layout() {
    const { x, y, width, height } = pill.getBoundingClientRect()
    if (!width) return
    const next = { x, y, width, height }
    const now = new Map()
    for (const el of movers) if (el.offsetParent) now.set(el, { x: x + el.offsetLeft, y: y + el.offsetTop })
    const same =
      target &&
      !far(next, target) &&
      Math.abs(width - target.width) < 0.5 &&
      Math.abs(height - target.height) < 0.5 &&
      [...now].every(([el, at]) => !spots.has(el) || !far(at, spots.get(el)))
    if (same) {
      spots = now
      return report()
    }
    if (!target || arrival || dragging || still.matches) {
      land()
      target = next
      spots = now
      return report()
    }
    // A change of mind on the way starts from where everything is right now.
    const part = flight ? progress() : 1
    const from = flight ? between(flight.from, target, part) : target
    const drift = flight?.drift
    land()
    const how = { duration: TIME, easing: SPRING }
    const edges = [y - from.y, from.x + from.width - x - width, from.y + from.height - y - height, x - from.x]
      .map((v) => (-v).toFixed(2) + 'px')
      .join(' ')
    const runs = [
      shell.animate({ inset: [edges, '0px 0px 0px 0px'] }, how),
      inside.animate(
        { clipPath: [`inset(${edges} round 23px)`, 'inset(0px 0px 0px 0px round 23px)'] },
        how,
      ),
    ]
    flight = { from, runs, drift: new Map() }
    for (const [el, at] of now) {
      const old = spots.get(el)
      if (!old) continue
      const way = drift?.get(el) ?? { x: 0, y: 0 }
      const off = { x: old.x + way.x * (1 - part) - at.x, y: old.y + way.y * (1 - part) - at.y }
      if (!far(off, { x: 0, y: 0 })) continue
      flight.drift.set(el, off)
      runs.push(el.animate({ translate: [`${off.x}px ${off.y}px`, '0px 0px'] }, how))
    }
    target = next
    spots = now
    const mine = flight
    runs[0].onfinish = () => {
      if (flight !== mine) return
      flight = null
      report()
    }
    report()
  }

  // Where the pill can be until the next report. The main process lets clicks
  // through everywhere else and hides this part from the AI.
  function report() {
    let area = flight ? sweep(flight.from, target) : target
    const above = card()
    if (above) area = union(area, above.getBoundingClientRect())
    const before = steady ? mask : null
    mask = area
    // From the first word until a spoken request starts, screenshots must stay
    // comparable. So the widest pill counts at once, and nothing gets smaller.
    steady = pill.dataset.view === 'talk'
    if (steady) {
      const width = Math.min(WIDEST, innerWidth - 28)
      mask = union(mask, sweep(target, { ...target, x: (innerWidth - width) / 2, width }))
      if (before) mask = union(mask, before)
    }
    const now = { pill: area, mask, moving: !!flight }
    const message = JSON.stringify(now)
    if (message === sent) return
    sent = message
    call('layout', now)
  }

  // --- What it says ------------------------------------------------------

  // New words fade in, words that are already there stay still.
  function say({ text, soft = false }) {
    const line = caption.firstElementChild
    flag('soft', soft)
    if (line.textContent !== text) {
      const next = words(text)
      let i = 0
      while (i < next.length && line.childNodes[i]?.textContent === next[i]) i++
      while (line.childNodes.length > i) line.lastChild.remove()
      for (; i < next.length; i++) {
        const word = document.createElement('span')
        word.textContent = next[i]
        line.append(word)
      }
    }
    // A long sentence shows its end and fades out on the left.
    caption.classList.toggle('long', line.offsetWidth > caption.clientWidth + 1)
  }

  function tell() {
    const text = $('status').textContent
    if (text === told) return
    told = text
    if (active && !still.matches)
      $('status').animate({ opacity: [0, 1], translate: ['0px 5px', '0px 0px'] }, { duration: 240, easing: 'ease-out' })
  }

  // A new question must not get a click that was meant for what was there before.
  function hold(s, view) {
    const key = active && (view === 'review' ? 'review ' + s.id : view === 'paused' && view)
    if (key === asked) return
    asked = key
    sent = null // The main process waits to hear that a card has closed.
    clearTimeout(guard)
    for (const run of ring.getAnimations()) run.cancel()
    const button = key && $(view === 'review' ? 'allow' : 'resume')
    for (const each of [$('allow'), $('resume')]) each.toggleAttribute('data-wait', (each.disabled = each === button))
    if (button)
      guard = setTimeout(() => {
        button.disabled = false
        button.removeAttribute('data-wait')
      }, 500)
    if (view === 'review' && s.countdown && !still.matches)
      ring.animate({ strokeDashoffset: [0, 100] }, { duration: s.countdown, fill: 'forwards' })
  }

  // --- Live voice --------------------------------------------------------

  const REACH = [1, 0.84, 0.58]
  const trail = new Array(8).fill(0)
  const sizes = []
  let frame = 0
  let heard = 0
  let level = 0
  let before = 0
  let glow

  function meter(on) {
    on = !!on && !still.matches
    if (on === !!frame) return
    if (on) return void (frame = requestAnimationFrame(beat))
    cancelAnimationFrame(frame)
    frame = heard = level = 0
    glow = null
    trail.fill(0)
    sizes.length = 0
    for (const bar of bars) bar.style.height = ''
    pill.style.removeProperty('--level')
  }

  // The middle bar follows the voice. The others repeat it a little later and lower.
  function beat(now) {
    frame = requestAnimationFrame(beat)
    if (now - before < 14) return
    level += (heard - level) * (1 - Math.exp(-Math.min(60, now - before) / (heard > level ? 22 : 95)))
    before = now
    heard = 0
    trail.pop()
    trail.unshift(level)
    bars.forEach((bar, i) => {
      const out = Math.abs(i - 2)
      const size = Math.round((4 + 18 * trail[out * 3] * REACH[out]) * 2) / 2
      if (sizes[i] !== size) bar.style.height = (sizes[i] = size) + 'px'
    })
    const shown = level.toFixed(2)
    if (shown !== glow) pill.style.setProperty('--level', (glow = shown))
  }

  // --- Pointer -----------------------------------------------------------

  // Open after a moment, so a passing pointer does nothing. Close a bit later.
  function linger() {
    clearTimeout(aim)
    const want = near && !quiet
    if (want === peek || pressed || dragging) return
    aim = setTimeout(
      () => {
        peek = want
        // Only the resting pill opens. Elsewhere a click means what it hits.
        quick = want && pill.dataset.view === 'rest' ? { time: performance.now(), way: 0 } : null
        sync()
      },
      want ? 180 : 380,
    )
  }

  function release() {
    dragged = false
    if (!pressed || dragging) return
    pressed = null
    linger()
    sync()
  }

  async function carry({ left, top, view }) {
    pressed = {}
    dragged = dragging = true
    if (view === 'rest') {
      quiet = true
      field.blur()
    }
    let started = false
    try {
      started = await call('drag', { x: left, y: top })
    } catch {
      // The pill stays where it is.
    }
    if (started || !dragging) return
    dragging = false
    release()
  }

  // A press in a list that is too long scrolls it. Everywhere else it moves the pill.
  const scrolls = (list) => !!list && list.scrollHeight > list.clientHeight

  pill.addEventListener('pointerdown', (e) => {
    dragged = false
    if (!active || e.button) return
    pressed = {}
    const { view } = pill.dataset
    const button = e.target.closest('button, input, summary')
    if (card() || (button && button.id !== 'config') || (view === 'note' && e.target.closest('#status'))) return
    if (scrolls(e.target.closest('#steps'))) return
    const at = pill.getBoundingClientRect()
    pressed = { x: e.clientX, y: e.clientY, left: e.clientX - at.x, top: e.clientY - at.y, view }
  })
  addEventListener('pointermove', (e) => {
    if (quick) quick.way += Math.hypot(e.movementX, e.movementY)
    if (!pressed) return
    if (!e.buttons) release()
    else if (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 4) carry(pressed)
  })
  // The click comes right after this event, before any timer.
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => setTimeout(release))

  pill.addEventListener(
    'click',
    (e) => {
      if (!active) return
      const swallow = () => {
        e.preventDefault()
        e.stopPropagation()
      }
      // The second half of a double click would land on whatever just appeared.
      if (dragged || performance.now() - spoke < 400) return swallow()
      const { view, input } = pill.dataset
      const early = view === 'bar' && quick && performance.now() - quick.time < 500 && quick.way < 8
      const orb = e.target.closest('#config')
      if (view === 'rest' || early || (orb && view === 'note' && input === undefined)) {
        quick = null
        spoke = performance.now()
        swallow()
        return talk()
      }
      // A click on a message is an answer to it, unless it selects text.
      if (view === 'note' && !e.target.closest('button, input, #activity') && getSelection().isCollapsed)
        field.focus({ preventScroll: true })
    },
    true,
  )

  function message({ shown, summon, hover, left, top, side, align, gap }) {
    if (shown) arrive()
    if (summon !== undefined) summon ? field.focus({ preventScroll: true }) : field.blur()
    if (hover !== undefined) {
      near = hover
      if (!near) quiet = false
      linger()
    }
    if (left !== undefined) {
      flag('dragging', true)
      pill.style.left = left + 'px'
      pill.style.top = top + 'px'
    }
    if (side) {
      dock.dataset.side = side
      dock.dataset.align = align
      dock.style.setProperty('--gap', gap + 'px')
      flag('dragging', false)
      pill.style.left = pill.style.top = ''
      dragging = steady = false
      pressed = target = sent = null
      linger()
      if (active) sync()
    }
  }

  // An AI app has taken a picture of the screen. The orb flashes like a camera.
  // Returns whether the pill has room to say more.
  function glance() {
    if (!active) return false
    $('config').animate(
      { opacity: [0.95, 0], scale: still.matches ? [1, 1] : [0.72, 1] },
      { duration: 800, easing: 'ease-out', pseudoElement: '::after' },
    )
    return pill.dataset.view === 'rest'
  }

  const later = () => setTimeout(() => active && sync())
  for (const type of ['focus', 'blur']) addEventListener(type, later)
  for (const type of ['focusin', 'focusout']) pill.addEventListener(type, later)
  addEventListener('resize', () => {
    target = null
    steady = false
    if (active) layout()
  })
  const watch = new ResizeObserver(() => active && layout())
  for (const part of [inside, ...cards]) watch.observe(part)

  return { sync, message, glance, level: (rms) => void (heard = Math.max(heard, loudness(rms))) }
}
