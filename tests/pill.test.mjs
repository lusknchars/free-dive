import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Control } from '../desktop/control.mjs'
import { column, dropped, EDGE, held, HOME, Pill, pillAt, readPlace, WIDEST } from '../desktop/pill.mjs'
import { clock } from './clock.mjs'

const area = { x: 0, y: 38, width: 1440, height: 862 }
const small = { width: 104, height: 46 }
const within = (inner, outer) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height

function setup(t, { file, displays } = {}) {
  const screens = displays ?? [{ id: 1, workArea: area }]
  const state = { bounds: { x: 160, y: 20, width: 1120, height: 820 }, ignore: [], sent: [], left: 0, moves: 0 }
  const win = {
    getBounds: () => ({ ...state.bounds }),
    setBounds: (b) => {
      state.bounds = { ...b }
      state.moves++
    },
    setMinimumSize: () => {},
    setIgnoreMouseEvents: (on) => state.ignore.push(on),
    isFocused: () => false,
    getNativeWindowHandle: () => Buffer.from([0x03, 0x00, 0xe0, 0x01, 0, 0, 0, 0]),
    getMediaSourceId: () => 'window:261:0',
    blur: () => {},
    webContents: { sendInputEvent: (e) => e.type === 'mouseLeave' && state.left++ },
  }
  const screen = {
    getPrimaryDisplay: () => screens[0],
    getAllDisplays: () => screens,
    getDisplayNearestPoint: (p) =>
      screens.find(({ workArea: a }) => p.x >= a.x && p.x < a.x + a.width && p.y >= a.y && p.y < a.y + a.height) ??
      screens[0],
  }
  const pill = new Pill({ win, screen, file, send: (op, value) => state.sent.push(value) })
  pill.open()
  // What the page does: draw the pill where it was told to and report it.
  const draw = (size = small) => {
    const place = state.sent.findLast((v) => v.side)
    const { width, height } = state.bounds
    const x = { left: EDGE, center: Math.round((width - size.width) / 2), right: width - EDGE - size.width }[
      place.align
    ]
    const y = place.side === 'top' ? place.gap : height - place.gap - size.height
    pill.layout({ pill: { x, y, ...size }, mask: { x, y, ...size } })
  }
  draw()
  const on = (r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })
  return { pill, state, draw, on, screens, last: () => state.sent.at(-1) }
}
const at = (pill) => {
  const w = pill.win.getBounds()
  return { ...pill.pill, x: w.x + pill.pill.x, y: w.y + pill.pill.y }
}

test('the pill starts at the bottom center inside a window that fills the work area height', (t) => {
  const { pill, state } = setup(t)
  assert.deepEqual(state.bounds, { x: 496, y: 38, width: WIDEST + 2 * EDGE, height: 862 })
  assert.deepEqual(state.sent[0], { side: 'bottom', align: 'center', gap: HOME.gap })
  const spot = at(pill)
  assert.equal(spot.x + spot.width / 2, 720)
  assert.equal(spot.y + spot.height, 38 + 862 - HOME.gap)
  assert.equal(pill.xid(), 0x1e00003)
})

test('clicks fall through the window except on the pill, and only for a pointer the user moved', (t) => {
  const { pill, state, on } = setup(t)
  assert.deepEqual(state.ignore, [true])
  const spot = on(at(pill))
  pill.track({ x: spot.x, y: spot.y - 200 }, { moved: true, now: 0 })
  assert.deepEqual(state.ignore, [true], 'the empty part of the window must not take clicks')
  pill.track(spot, { moved: true, now: 1000 })
  assert.deepEqual(state.ignore, [true, false])
  assert.deepEqual(state.sent.at(-1), { hover: true })
  pill.track({ x: spot.x, y: spot.y - 200 }, { moved: true, now: 1016 })
  assert.deepEqual(state.ignore, [true, false, true])
  assert.deepEqual(state.sent.at(-1), { hover: false })
  assert.equal(state.left, 1, 'the page must learn that the pointer left')
  // The AI's pointer crosses the pill on its way somewhere else.
  pill.track(spot, { moved: true, ai: true, now: 2000 })
  pill.track(spot, { now: 2100 })
  assert.deepEqual(state.ignore, [true, false, true])
  assert.deepEqual(state.sent.at(-1), { hover: false })
  // It stopped there. The next click by the user must not reach the app below.
  pill.track(spot, { now: 2400 })
  assert.deepEqual(state.ignore, [true, false, true, false])
})

test('the pill knows its own window by the number that a Mac gives it', (t) => {
  const { pill } = setup(t)
  assert.equal(pill.takes(261), true)
  for (const window of [26, 2610, 1]) assert.equal(pill.takes(window), false)
  // No window there, or a system that does not say. Nobody needs its number then.
  pill.win.getMediaSourceId = () => assert.fail('asked for its number')
  for (const window of [0, undefined]) assert.equal(pill.takes(window), false)
})

test('a press belongs to the place where it started', (t) => {
  const { pill, state, on } = setup(t)
  const spot = on(at(pill))
  const away = { x: spot.x, y: spot.y - 300 }
  pill.track({ ...away, buttons: 1 }, { moved: true, now: 0 })
  pill.track({ ...spot, buttons: 1 }, { moved: true, now: 500 })
  assert.deepEqual(state.ignore, [true], 'a file dragged over the pill stays with its own app')
  pill.track({ ...spot, buttons: 0 }, { now: 516 })
  assert.equal(state.ignore.at(-1), false)
  pill.track({ ...spot, buttons: 1 }, { now: 532 })
  pill.track({ ...away, buttons: 1 }, { moved: true, now: 548 })
  assert.equal(state.ignore.at(-1), false, 'selecting text may leave the pill')
  pill.track({ ...away, buttons: 0 }, { now: 564 })
  assert.equal(state.ignore.at(-1), true)
})

test('screenshots hide the pill with its shadow, and everything until the page has reported', (t) => {
  const { pill, state } = setup(t)
  const spot = at(pill)
  const hidden = pill.getBounds()
  assert.ok(within(spot, hidden) && within(hidden, state.bounds))
  assert.ok(hidden.width <= spot.width + 28 && hidden.height <= spot.height + 32)
  assert.equal(hidden.y + hidden.height, 900, 'the shadow is cut at the window edge')
  // While listening, the hidden area can stay larger than the pill.
  pill.layout({
    pill: { x: 14, y: 780, width: 420, height: 46 },
    mask: { x: 14, y: 700, width: 420, height: 126 },
  })
  assert.equal(pill.getBounds().y, 38 + 700 - 12)
  assert.equal(pill.covers({ x: 720, y: 38 + 720 }), false)
  // A broken report must never uncover anything.
  const before = pill.getBounds()
  for (const bad of [null, {}, 7, { pill: { x: 0, y: 0, width: NaN, height: 5 } }, { pill: spot, mask: null }])
    pill.layout(bad)
  assert.deepEqual(pill.getBounds(), before)
  pill.close()
  pill.open()
  assert.deepEqual(pill.getBounds(), state.bounds)
  assert.equal(pill.covers({ x: 720, y: 860 }), false)
})

test('dragging keeps the pill under the hand, inside the screen, and remembers where it was left', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'free-dive-pill-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'pill.json')
  const { pill, state, on, draw } = setup(t, { file })
  const start = on(at(pill))
  let now = 1000
  const step = (p, buttons = 1) => pill.track({ ...p, buttons }, { moved: true, now: (now += 16) })
  step(start, 0)
  step(start)
  assert.equal(pill.dragging, false)
  assert.equal(pill.drag({ x: small.width / 2, y: small.height / 2 }), true)
  assert.equal(pill.dragging, true)
  assert.equal(pill.drag({ x: 5, y: 5 }), false, 'it is already in the hand')
  assert.equal(pill.drags, 1)
  for (const p of [
    { x: 700, y: 700 },
    { x: 400, y: 300 },
    { x: 90, y: 260 },
  ]) {
    step(p)
    const spot = on(at(pill))
    assert.deepEqual(spot, p)
    assert.ok(within(state.bounds, area), 'the window stays on the screen')
    assert.equal(state.bounds.height, area.height)
  }
  // Past the corner of the screen the pill stops at the margin.
  step({ x: -500, y: -500 })
  assert.deepEqual(at(pill), { x: EDGE, y: 38 + EDGE, ...small })
  step({ x: 80, y: 300 })
  const before = at(pill)
  step({ x: 80, y: 300 }, 0)
  assert.deepEqual(at(pill), before, 'letting go starts from where the pill was')
  let previous = before.x
  while (pill.dragging) {
    step({ x: 80, y: 300 }, 0)
    assert.ok(at(pill).x <= previous, 'the pill slides to the edge without going back')
    previous = at(pill).x
  }
  assert.deepEqual(state.sent.at(-1), { side: 'top', align: 'left', gap: 239 })
  const rest = at(pill)
  draw()
  assert.deepEqual(at(pill), rest, 'the page draws the pill where the hand left it')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { side: 'top', align: 'left', gap: 239, x: 0, display: 1 })
  const again = setup(t, { file })
  assert.deepEqual(at(again.pill), rest, 'the next start uses the same place')
})

test('a drag needs a press on the pill itself', (t) => {
  const { pill, on, state } = setup(t)
  const spot = on(at(pill))
  assert.equal(pill.drag({ x: 5, y: 5 }), false)
  assert.equal(pill.dragging, false, 'the pointer is not on the pill')
  pill.track({ ...spot, y: spot.y - 200, buttons: 1 }, { moved: true, now: 1000 })
  pill.track({ ...spot, buttons: 1 }, { moved: true, now: 1016 })
  assert.equal(pill.drag({ x: 5, y: 5 }), false)
  assert.equal(pill.dragging, false, 'the press started in another app')
  pill.track({ ...spot, buttons: 0 }, { now: 1032 })
  assert.equal(pill.drag({ x: NaN, y: 5 }), false)
  assert.equal(pill.drags, 0)
  const moves = state.moves
  pill.drag({ x: 52, y: 23 })
  pill.track({ ...spot, buttons: 0 }, { now: 1048 })
  assert.equal(pill.grab, null)
  assert.equal(state.moves, moves, 'a short press moves nothing')
})

test('the pill can live on another display and comes home when that display is gone', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'free-dive-pill-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'pill.json')
  const displays = [
    { id: 1, workArea: area },
    { id: 2, workArea: { x: 1440, y: 0, width: 1920, height: 1080 } },
  ]
  const { pill, on, state } = setup(t, { file, displays })
  let now = 1000
  const step = (p, buttons) => pill.track({ ...p, buttons }, { moved: true, now: (now += 16) })
  step(on(at(pill)), 0)
  step(on(at(pill)), 1)
  pill.drag({ x: 52, y: 23 })
  step({ x: 2400, y: 1000 }, 1)
  step({ x: 2400, y: 1000 }, 0)
  while (pill.grab) step({ x: 2400, y: 1000 }, 0)
  assert.equal(state.bounds.height, 1080)
  assert.ok(within(at(pill), displays[1].workArea))
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).display, 2)
  const alone = setup(t, { file })
  assert.ok(within(at(alone.pill), area))
  assert.ok(within(alone.state.bounds, area))
})

test('a moved Dock only moves the pill with it', (t) => {
  const { pill, state, screens, draw } = setup(t)
  screens[0] = { id: 1, workArea: { ...area, height: 790 } }
  pill.reflow()
  draw()
  assert.equal(state.bounds.height, 790)
  assert.equal(at(pill).y + small.height, 38 + 790 - HOME.gap)
  pill.close()
  const { moves } = state
  pill.reflow()
  assert.equal(state.moves, moves, 'a closed pill leaves the window alone')
  assert.equal(state.ignore.at(-1), false, 'the normal window takes clicks again')
})

test('every drop place opens fully on the screen, and dropping again keeps it', () => {
  for (const a of [area, { x: -1280, y: 0, width: 1280, height: 720 }, { x: 0, y: 0, width: 400, height: 600 }])
    for (let i = 0; i <= 12; i++)
      for (let k = 0; k <= 8; k++) {
        const from = held(a, small, { x: a.x + (a.width * i) / 12 - 40, y: a.y + (a.height * k) / 8 - 20 })
        const spot = { x: from.window.x + from.left, y: from.window.y + from.top, ...small }
        assert.ok(within(from.window, a) && within(spot, a))
        const place = dropped(a, spot)
        const rest = pillAt(a, place, small)
        assert.ok(within(column(a, place), a))
        assert.ok(within(rest, a), JSON.stringify({ a, spot, place, rest }))
        const widest = { width: Math.min(WIDEST, a.width - 2 * EDGE), height: 46 }
        assert.ok(within(pillAt(a, place, widest), a), 'the open pill must fit')
        // Only the pull towards an edge or the middle may move it, and only a
        // little. A screen narrower than the window has just three places.
        assert.ok(Math.abs(rest.y - spot.y) <= 40)
        if (a.width > 600) assert.ok(Math.abs(rest.x - spot.x) <= 40)
        const repeat = pillAt(a, dropped(a, rest), small)
        assert.ok(Math.abs(repeat.x - rest.x) <= 1 && Math.abs(repeat.y - rest.y) <= 1)
      }
})

test('a damaged saved place is ignored', () => {
  const good = { side: 'top', align: 'left', gap: 20, x: 0.25, display: 3 }
  assert.deepEqual(readPlace(JSON.stringify(good)), good)
  for (const bad of [
    '',
    '{',
    'null',
    '[]',
    JSON.stringify({ ...good, side: 'middle' }),
    JSON.stringify({ ...good, align: 'constructor' }),
    JSON.stringify({ ...good, gap: -1 }),
    JSON.stringify({ ...good, x: 4 }),
    JSON.stringify({ ...good, x: null }),
  ])
    assert.equal(readPlace(bad), null)
  const dir = mkdtempSync(join(tmpdir(), 'free-dive-pill-'))
  try {
    const file = join(dir, 'pill.json')
    writeFileSync(file, 'not json')
    assert.deepEqual(setup(null, { file }).state.sent[0], { side: 'bottom', align: 'center', gap: HOME.gap })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// The pill together with the part that moves the pointer.
function setupPointer(t) {
  const pass = clock(t)
  const display = { id: 1, scaleFactor: 1, bounds: { x: 0, y: 0, width: 1440, height: 900 }, workArea: area }
  const { pill, state, draw } = setup(t, { displays: [display] })
  const spot = at(pill)
  // The user has just clicked Approve, so the pointer rests on the pill.
  let sample = { x: spot.x + 50, y: spot.y + 20, buttons: 0, esc: false, typing: false }
  const presses = []
  const taken = []
  const control = new Control(
    { screen: { getPrimaryDisplay: () => display } },
    pill,
    { overlay() {}, escape() {}, user: (info) => taken.push(info), fault: (m) => assert.fail(m) },
    () => ({
      sample: () => ({ ...sample }),
      foreground: () => 1,
      activate() {},
      move: (p) => (sample = { ...sample, x: p.x, y: p.y }),
      button: (_which, down) => presses.push([down, state.ignore.at(-1)]),
      close() {},
    }),
  )
  t.after(() => control.close())
  pill.track(sample, { moved: true })
  assert.equal(state.ignore.at(-1), false)
  const start = (step) => control.perform(step, { speed: 'fast' }, new AbortController().signal)
  const click = (step) => Promise.all([start(step), pass(1000)])
  const to = (x, y) => ({ name: 'click', x: Math.round((x / 1440) * 1000), y: Math.round((y / 900) * 1000) })
  return { pass, pill, draw, spot, presses, taken, start, click, to }
}

test('the AI pointer can cross and click beside the pill, but never on it', async (t) => {
  const { spot, presses, taken, click, to } = setupPointer(t)
  await click(to(spot.x + 50, spot.y - 60))
  assert.deepEqual(
    presses,
    [
      [true, true],
      [false, true],
    ],
    'the window must let the click through before the button goes down',
  )
  await assert.rejects(click(to(spot.x + 50, spot.y + 20)), /控制条遮挡/)
  assert.equal(presses.length, 2)
  assert.deepEqual(taken, [])
})

test('a click waits for the card that closes over its place, and no other click does', async (t) => {
  const { pass, pill, draw, spot, presses, taken, start, click, to } = setupPointer(t)
  const under = to(spot.x + 50, spot.y - 60)
  const beside = to(100, 100)
  const card = { width: WIDEST, height: 200 }
  const fly = () => {
    const { pill: big } = pill
    pill.answered()
    pill.layout({ pill: big, mask: big, moving: true })
  }
  draw(card)
  await assert.rejects(click(under), /控制条遮挡/, 'an open question is no reason to wait')
  assert.equal(presses.length, 0)

  fly()
  await click(beside)
  assert.equal(presses.length, 2, 'nothing covers this place')
  presses.length = 0

  draw(card)
  fly()
  const waiting = start(under)
  await pass(460)
  assert.equal(presses.length, 0, 'the card is still closing')
  draw()
  await pass(100)
  await waiting
  assert.equal(presses.length, 2)
  presses.length = 0

  // A drag waits as well, if the card is over its way.
  draw(card)
  fly()
  const drag = start({ ...beside, name: 'drag', x2: under.x, y2: under.y })
  await pass(300)
  assert.deepEqual([presses.length, pill.closes()], [0, true])
  draw()
  assert.equal(pill.closes(), false)
  await pass(3000)
  await drag
  assert.equal(presses.length, 2)
  presses.length = 0

  // A page that never answers cannot hold a click for long, and the pill is still safe.
  draw(card)
  fly()
  await assert.rejects(Promise.all([start(under), pass(1100)]), /控制条遮挡/)
  assert.deepEqual([presses.length, taken], [0, []])
})
