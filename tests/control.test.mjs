import test from 'node:test'
import assert from 'node:assert/strict'
import { Control } from '../desktop/control.mjs'
import { clock } from './clock.mjs'

function harness(t, overrides = {}) {
  const display = { id: 1, scaleFactor: 1, bounds: { x: 0, y: 0, width: 1000, height: 1000 } }
  const state = {
    sample: { x: 200, y: 200, esc: false, typing: false, buttons: 0 },
    foreground: 10,
    panelBounds: { x: 400, y: 10, width: 200, height: 80 },
    panelFocused: false,
    events: [],
    escapes: 0,
    takes: [],
    closed: 0,
    activated: [],
  }
  const driver = {
    sample: () => ({ ...state.sample }),
    foreground: () => state.foreground,
    activate: (id) => state.activated.push(id),
    move: (pos) => {
      state.sample = { ...state.sample, x: pos.x, y: pos.y }
      state.events.push(['move', pos.x, pos.y])
    },
    button: (which, down, pos, count) => state.events.push(['button', which, down, pos.x, pos.y, count]),
    wheel: (dy) => state.events.push(['wheel', dy]),
    key: (name) => state.events.push(['key', name]),
    type: async (text) => state.events.push(['type', text]),
    close: () => state.closed++,
    ...overrides.driver,
  }
  const panel = {
    getBounds: () => state.panelBounds,
    isFocused: () => state.panelFocused,
    blur: () => {
      state.panelFocused = false
    },
    ...overrides.panel,
  }
  const control = new Control(
    { screen: { getPrimaryDisplay: () => display } },
    panel,
    {
      overlay: (a) => state.events.push(['overlay', a]),
      escape: () => state.escapes++,
      user: (info) => state.takes.push(info),
      fault: (msg) => state.events.push(['fault', msg]),
      ...overrides.callbacks,
    },
    () => driver,
    overrides.os,
  )
  t.after(() => control.close())
  return { state, control, driver }
}

test('Control closes the driver if constructor sampling fails or release throws on close', () => {
  let closed = 0
  assert.throws(
    () =>
      new Control(
        {
          screen: {
            getPrimaryDisplay: () => ({
              id: 1,
              scaleFactor: 1,
              bounds: { x: 0, y: 0, width: 1000, height: 1000 },
            }),
          },
        },
        { getBounds: () => ({ x: 0, y: 0, width: 10, height: 10 }), isFocused: () => false },
        { fault() {} },
        () => ({
          sample() {
            throw Error('sample boom')
          },
          close() {
            closed++
          },
        }),
      ),
    /sample boom/,
  )
  assert.equal(closed, 1)

  let closed2 = 0
  const ctrl = new Control(
    {
      screen: {
        getPrimaryDisplay: () => ({
          id: 1,
          scaleFactor: 1,
          bounds: { x: 0, y: 0, width: 1000, height: 1000 },
        }),
      },
    },
    { getBounds: () => ({ x: 0, y: 0, width: 10, height: 10 }), isFocused: () => false },
    { fault() {} },
    () => ({
      sample: () => ({ x: 0, y: 0, esc: false, typing: false, buttons: 0 }),
      foreground: () => 1,
      button() {
        throw Error('release boom')
      },
      close() {
        closed2++
      },
    }),
  )
  ctrl.held = { button: 'left', count: 1 }
  assert.throws(() => ctrl.close(), /release boom/)
  assert.equal(closed2, 1)
})

test('A fast click is pressed as soon as the pointer has arrived, and not before', async (t) => {
  const pass = clock(t)
  const { state, control, driver } = harness(t)
  const times = []
  driver.button = (_which, down) => times.push([down, performance.now(), state.sample.x])
  let lag = 0
  driver.move = (p) => setTimeout(() => (state.sample = { ...state.sample, ...p }), lag)
  const click = (name, speed, x) => {
    times.length = 0
    const started = performance.now()
    const done = control
      .perform({ name, x, y: 500 }, { guide: false, speed }, signal)
      .then(() => times.map(([down, at, where]) => [down, at - started, where]))
    done.catch(() => {})
    return done
  }
  const { signal } = new AbortController()

  const usual = click('click', 'fast', 300)
  await pass(100)
  assert.deepEqual(await usual, [
    [true, 8, 300],
    [false, 24, 300],
  ])
  // A busy computer moves the pointer later. The click waits for it.
  lag = 30
  const late = click('click', 'fast', 600)
  await pass(100)
  assert.deepEqual(await late, [
    [true, 32, 599],
    [false, 48, 599],
  ])
  // Apps can miss a short press of the other button, so that one stays as it was.
  lag = 0
  const other = click('rightClick', 'fast', 300)
  await pass(100)
  assert.deepEqual(await other, [
    [true, 8, 300],
    [false, 46, 300],
  ])
  // A pointer that never arrives presses nothing.
  driver.move = () => {}
  const lost = click('click', 'fast', 600)
  await pass(120)
  await assert.rejects(lost, /指针偏离目标/)
  assert.deepEqual(times, [])
})

test('Control lets the driver explain the last input before keys and text', async (t) => {
  const { state, control, driver } = harness(t, {
    driver: {
      settle: async (signal) => {
        assert.ok(signal instanceof AbortSignal)
        state.events.push(['settle'])
        await new Promise(setImmediate)
        state.events.push(['settled'])
        if (state.pressed) throw Error('a key')
      },
    },
  })
  const cfg = { guide: false, speed: 'fast' }
  const run = (action) => control.perform(action, cfg, new AbortController().signal)
  await run({ name: 'key', key: 'enter' })
  await run({ name: 'type', text: 'hello' })
  assert.deepEqual(state.events, [
    ['settle'],
    ['settled'],
    ['key', 'enter'],
    ['settle'],
    ['settled'],
    ['type', 'hello'],
  ])
  state.pressed = true
  state.events.length = 0
  await assert.rejects(run({ name: 'type', text: 'hello' }), /a key/)
  assert.deepEqual(state.events, [['settle'], ['settled']])
  // Pointer actions need no keyboard, and the other systems have nothing to explain.
  state.events.length = 0
  await run({ name: 'move', x: 300, y: 300 })
  assert.deepEqual(state.events, [['move', 300, 300]])
  delete driver.settle
  await run({ name: 'key', key: 'enter' })
  assert.deepEqual(state.events.at(-1), ['key', 'enter'])
})

test('Control knows where the pointer is, unless it is on the pill or outside the selection', (t) => {
  const { state, control } = harness(t, { callbacks: { region: { x: 0, y: 0, width: 500, height: 500 } } })
  const at = (x, y) => {
    state.sample = { ...state.sample, x, y }
    control.observe()
    const point = control.pointer()
    return point && [point.x, point.y]
  }
  assert.deepEqual(at(200, 200), [200, 200])
  assert.equal(at(450, 40), null) // on the pill
  assert.equal(at(700, 200), null)
  assert.deepEqual(at(300, 300), [300, 300])
})

test('Control tells the driver what a person does in the window of FreeDive', (t) => {
  let own = 0
  const { control } = harness(t, { driver: { own: () => own++ } })
  const personal = ['mouseDown', 'mouseUp', 'mouseWheel', 'touchStart', 'touchEnd', 'pointerDown', 'rawKeyDown', 'keyUp']
  for (const type of personal) control.own(type)
  assert.equal(own, personal.length)
  // These also come without a hand on the mouse.
  for (const type of ['mouseMove', 'mouseEnter', 'mouseLeave', 'pointerRawUpdate', 'undefined']) control.own(type)
  assert.equal(own, personal.length)
  control.close()
  control.own('mouseDown')
  assert.equal(own, personal.length)
})

test('Control knows the window that a person has gone to, until FreeDive clicks or types', async (t) => {
  const pass = clock(t)
  const { state, control } = harness(t)
  const see = (front, change) => {
    state.sample = { ...state.sample, ...change }
    state.foreground = front
    control.observe()
    return control.working
  }
  const run = async (a) => {
    const step = control.perform(a, { guide: false, speed: 'fast' }, new AbortController().signal)
    await pass(200)
    await step
    return control.working
  }
  // This one has come up by itself.
  assert.equal(see(11), null)
  // These come up after a click, also a moment later, or after a key.
  assert.equal(see(11, { buttons: 1 }), 11)
  assert.equal(see(12, { buttons: 0 }), 12)
  await pass(2900)
  assert.equal(see(13), 13)
  await pass(200)
  assert.equal(see(14), 13)
  assert.equal(see(14, { typing: true }), 14)
  // A click on the pill is an answer and no work in another window.
  see(14, { typing: false })
  await pass(3000)
  assert.equal(see(15, { x: 450, y: 50, buttons: 1 }), 14)
  see(15, { x: 200, y: 200, buttons: 0 })
  // Nor is the pill a window to work in.
  see(14, { typing: true })
  state.panelFocused = true
  assert.equal(see(77, { typing: false }), 14)
  Object.assign(state, { panelFocused: false, foreground: 14 })

  // Scrolling and moving never ask, so they must not hide where the person is.
  assert.equal(await run({ name: 'scroll', dy: 100 }), 14)
  assert.equal(await run({ name: 'move', x: 300, y: 300 }), 14)
  for (const step of [{ name: 'click', x: 300, y: 300 }, { name: 'key', key: 'tab' }, { name: 'type', text: 'Ann' }]) {
    see(14, { typing: true })
    see(14, { typing: false })
    assert.equal(control.working, 14)
    assert.equal(await run(step), null)
    // Nor does a window that opens after that step count as the person's.
    assert.equal(see(16), null)
  }
})

test('A busy computer that shows a move of FreeDive late makes nobody take over', async (t) => {
  const { state, control } = harness(t, {
    driver: {
      move(pos) {
        state.sample = { ...state.sample, ...pos }
        later += 600 // Nothing looks at the pointer meanwhile.
      },
    },
  })
  const now = performance.now.bind(performance)
  let later = 0
  t.mock.method(performance, 'now', () => now() + later)
  await control.perform({ name: 'move', x: 300, y: 300 }, { guide: false, speed: 'fast' }, new AbortController().signal)
  assert.deepEqual(state.takes, [])
  // Away from there it is a person, and also at that same place when FreeDive has long been there.
  for (const [x, takes] of [[330, 1], [299, 2]]) {
    later += 600
    state.sample = { ...state.sample, x }
    control.observe()
    assert.equal(state.takes.length, takes)
  }
})

test('A hand that rests on the mouse after a click on Approve does not take over', (t) => {
  const { state, control } = harness(t)
  const move = (x, y) => {
    state.sample = { ...state.sample, x, y }
    control.observe()
    return state.takes.length
  }
  assert.equal(move(450, 50), 1)
  control.own('mouseDown')
  assert.equal(move(454, 50), 2)
  control.own('mouseUp')
  assert.equal(move(460, 55), 2)
  assert.equal(move(480, 70), 2)
  // Further away it is a person who takes the mouse, also on the way back.
  assert.equal(move(480, 95), 3)
  assert.equal(move(455, 52), 4)
})

test('Control moves the pointer once the hand rests after a click on Approve', async (t) => {
  const pass = clock(t)
  const { state, control } = harness(t)
  const moved = [['move', 300, 300]]
  const run = (signal = new AbortController().signal) =>
    control.perform({ name: 'move', x: 300, y: 300 }, { guide: false, speed: 'fast' }, signal)
  const click = () => {
    state.sample = { ...state.sample, x: 450, y: 50 }
    control.observe()
    control.own('mouseUp')
    state.events.length = 0
    state.takes.length = 0
  }

  // The hand still moves for a moment.
  click()
  let pending = run()
  for (let i = 1; i <= 6; i++) {
    await pass(20)
    state.sample = { ...state.sample, x: 450 + 3 * i }
  }
  await pass(79)
  assert.deepEqual(state.events, [])
  await pass(50)
  assert.deepEqual(state.events, moved)
  await pending
  assert.deepEqual(state.takes, [])

  // A hand that never rests does not hold the step up for long.
  click()
  pending = run()
  for (let i = 1; i <= 59; i++) {
    state.sample = { ...state.sample, x: 450 + 3 * (i % 2) }
    await pass(10)
  }
  assert.deepEqual(state.events, [])
  await pass(50)
  assert.deepEqual(state.events, moved)
  await pending

  // Stopping also ends the wait.
  click()
  const ac = new AbortController()
  pending = run(ac.signal)
  ac.abort()
  await assert.rejects(pending)
  assert.deepEqual(state.events, [])

  // Without a click there is nothing to wait for.
  control.rest = null
  pending = run()
  assert.deepEqual(state.events, moved)
  await pass(50)
  await pending
})

test('On Linux, Control never takes the pill for the window to work in', async (t) => {
  const signal = new AbortController().signal
  const { state, control } = harness(t, {
    os: 'linux',
    driver: {
      activate(id) {
        state.activated.push(id)
        state.foreground = id
      },
    },
    panel: { xid: () => 77 },
  })
  assert.equal(control.front(), 10)
  // After a click on Approve the pill has the keyboard, but Electron does not know it yet.
  state.foreground = 77
  state.sample = { ...state.sample, typing: true }
  control.observe()
  assert.deepEqual([control.target, control.front(), state.takes], [10, 10, []])
  state.sample = { ...state.sample, typing: false }
  await control.perform({ name: 'key', key: 'enter' }, { guide: false, speed: 'fast' }, signal)
  assert.deepEqual(state.activated, [10])
  assert.deepEqual(state.events, [['key', 'enter']])
  // Another window counts at once, and so does typing in it.
  state.foreground = 11
  state.sample = { ...state.sample, typing: true }
  control.observe()
  assert.deepEqual([control.target, control.front(), state.takes.length], [11, 11, 1])

  const early = harness(t, { os: 'linux', driver: { foreground: () => 77 }, panel: { xid: () => 77 } })
  assert.deepEqual([early.control.target, early.control.front()], [null, null])
  await assert.rejects(early.control.restore(signal), /请先切换到需要操作的窗口/)
})

test('Control waits until the key that pressed Approve is up again', async (t) => {
  const { state, control } = harness(t)
  const run = (action, signal = new AbortController().signal) =>
    control.perform(action, { guide: false, speed: 'fast' }, signal)
  for (const action of [
    { name: 'key', key: 'enter' },
    { name: 'move', x: 300, y: 300 },
  ]) {
    state.events.length = 0
    state.panelFocused = true
    control.own('rawKeyDown')
    const pending = run(action)
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(state.panelFocused, true)
    assert.deepEqual(state.events, [])
    control.own('keyUp')
    await pending
    assert.equal(state.events.length, 1)
  }
  // Before a click, the window gets the keyboard back already for the last look at the screen.
  state.events.length = 0
  state.panelFocused = true
  control.own('rawKeyDown')
  const back = control.restore(new AbortController().signal)
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(state.panelFocused, true)
  control.own('keyUp')
  await back
  assert.deepEqual([state.panelFocused, state.events], [false, []])
  state.events.length = 1
  // Without a release, such as after a change of windows, it goes on by itself.
  control.own('keyDown')
  control.pressed -= 990
  await run({ name: 'move', x: 310, y: 300 })
  assert.equal(state.events.length, 2)
  control.own('keyDown')
  const stopped = new AbortController()
  const pending = run({ name: 'move', x: 320, y: 300 }, stopped.signal)
  stopped.abort()
  await assert.rejects(pending)
  assert.equal(state.events.length, 2)
})

test('Control enforces panel occlusion, region bounds, guide mode, and restores focus for keys', async (t) => {
  const { state, control } = harness(t)
  await assert.rejects(
    control.perform(
      { name: 'click', x: 500, y: 50 },
      { guide: false, speed: 'fast' },
      new AbortController().signal,
    ),
    /遮挡/,
  )
  await assert.rejects(
    control.perform(
      { name: 'click', x: 500, y: 500 },
      { guide: true, speed: 'fast' },
      new AbortController().signal,
    ),
    /仅标注/,
  )
  await control.perform(
    { name: 'mark', x: 500, y: 500 },
    { guide: true, speed: 'fast' },
    new AbortController().signal,
  )
  assert.equal(state.events[0][0], 'overlay')

  state.panelFocused = true
  await control.perform(
    { name: 'key', key: 'enter' },
    { guide: false, speed: 'fast' },
    new AbortController().signal,
  )
  assert.deepEqual(state.activated, [10])
  assert.deepEqual(state.events.at(-1), ['key', 'enter'])
})

// On a Mac, a red button or a text takes no click while the pill has the keyboard.
test('On a Mac, the app before is in front again before it gets a click', async (t) => {
  const cfg = { guide: false, speed: 'fast' }
  const { signal } = new AbortController()
  const first = async (os, a) => {
    const { state, control } = harness(t, { os, driver: { activate: (id) => state.events.push(['activate', id]) } })
    state.panelFocused = true
    await control.perform(a, cfg, signal)
    assert.equal(state.panelFocused, state.events[0][0] !== 'activate')
    return state.events[0]
  }
  const place = { x: 300, y: 300 }
  for (const name of ['click', 'doubleClick', 'rightClick']) {
    assert.deepEqual(await first('darwin', { name, ...place }), ['activate', 10], name)
  }
  assert.deepEqual(await first('darwin', { name: 'drag', ...place, x2: 350, y2: 300 }), ['activate', 10])
  // These reach every window, so a person can go on writing in the pill.
  assert.equal((await first('darwin', { name: 'scroll', dy: 100 }))[0], 'wheel')
  assert.equal((await first('darwin', { name: 'move', ...place }))[0], 'move')
  for (const os of ['win32', 'linux']) assert.equal((await first(os, { name: 'click', ...place }))[0], 'move', os)
})

// The pill's window is much larger than the pill, and lets clicks through once it is told to. On a
// Mac that takes a moment, and right after the window has given the keyboard back even longer.
test('On a Mac, no click goes to the window of the pill', async (t) => {
  const pass = clock(t)
  const [PILL, OTHER] = [26, 40]
  let until = 0
  const looks = []
  const { state, control } = harness(t, {
    os: 'darwin',
    driver: {
      windowAt(pos) {
        looks.push([pos.x, pos.y])
        return performance.now() < until ? PILL : OTHER
      },
    },
    panel: { takes: (window) => window === PILL },
  })
  const presses = () => state.events.filter((e) => e[0] === 'button' && e[2]).length
  // Lets a step run to its end: how often it has pressed, and after how long.
  const run = async (a, late) => {
    looks.length = state.events.length = 0
    const from = performance.now()
    until = from + late
    const step = control.perform(a, { guide: false, speed: 'fast' }, new AbortController().signal)
    let end
    step.then(...Array(2).fill(() => (end = performance.now())))
    while (!end) await pass(1)
    await step
    return [presses(), end - from]
  }
  const click = { name: 'click', x: 300, y: 300 }
  const [, usual] = await run(click, 0)
  assert.deepEqual(looks, [[300, 300]])
  const [times, slow] = await run(click, 100)
  assert.equal(times, 1)
  assert.ok(slow >= usual + 80 && slow <= usual + 100, `${slow} ms`)
  assert.equal((await run({ name: 'rightClick', x: 300, y: 300 }, 50))[0], 1)
  assert.equal((await run({ name: 'drag', x: 300, y: 300, x2: 340, y2: 300 }, 50))[0], 1)

  // It must not press at all while that window stays in the way.
  await assert.rejects(run(click, 5000), /控制条遮挡/)
  assert.equal(presses(), 0)
  await assert.rejects(run({ ...click, name: 'doubleClick' }, 5000), /控制条遮挡/)
  assert.equal(presses(), 0)

  // Scrolling and moving press nothing.
  await run({ name: 'scroll', dy: 100 }, 5000)
  await run({ name: 'move', x: 310, y: 300 }, 5000)
  assert.deepEqual(looks, [])
})

test('A click on a Mac works without an app to go back to, and ends with a stop', async (t) => {
  const cfg = { guide: false, speed: 'fast' }
  const presses = (state) => state.events.filter((e) => e[0] === 'button' && e[2]).length
  const alone = harness(t, { os: 'darwin' })
  alone.state.panelFocused = true
  alone.state.foreground = null
  alone.control.target = null
  await alone.control.perform({ name: 'click', x: 300, y: 300 }, cfg, new AbortController().signal)
  assert.equal(presses(alone.state), 1)

  const stop = new AbortController()
  const stopped = harness(t, { os: 'darwin', driver: { activate: () => stop.abort() } })
  stopped.state.panelFocused = true
  await assert.rejects(stopped.control.perform({ name: 'click', x: 300, y: 300 }, cfg, stop.signal), {
    name: 'AbortError',
  })
  assert.equal(presses(stopped.state), 0)
})

test('Control observes physical mouse button pressed during doubleClick inter-click gap', async (t) => {
  const { state, control } = harness(t)
  let clicks = 0
  const origButton = control.driver.button
  control.driver.button = (which, down, pos, count) => {
    origButton(which, down, pos, count)
    if (!down && ++clicks === 1) state.sample.buttons = 1
  }
  await assert.rejects(
    control.perform(
      { name: 'doubleClick', x: 300, y: 300 },
      { guide: false, speed: 'fast' },
      new AbortController().signal,
    ),
    /松开鼠标/,
  )
  assert.equal(state.events.filter((e) => e[0] === 'button' && e[2] === true).length, 1)
})

test('Control.restore activates target before blurring panel on win32', async (t) => {
  const calls = []
  const { state, control } = harness(t, {
    os: 'win32',
    driver: {
      activate(id) {
        assert.equal(state.panelFocused, true)
        calls.push(['activate', id])
        state.foreground = id
      },
    },
    panel: {
      blur() {
        calls.push(['blur'])
        state.panelFocused = false
      },
    },
  })
  state.panelFocused = true
  state.foreground = null
  await control.restore(new AbortController().signal)
  assert.deepEqual(calls, [['activate', 10], ['blur']])

  // When SetForegroundWindow takes the keyboard away from the panel, skip redundant blur().
  const syncCalls = []
  const sync = harness(t, {
    os: 'win32',
    driver: {
      activate(id) {
        assert.equal(sync.state.panelFocused, true)
        syncCalls.push(['activate', id])
        sync.state.panelFocused = false
        sync.state.foreground = id
      },
    },
    panel: {
      blur() {
        syncCalls.push(['blur'])
        sync.state.panelFocused = false
      },
    },
  })
  sync.state.panelFocused = true
  sync.state.foreground = null
  await sync.control.restore(new AbortController().signal)
  assert.deepEqual(syncCalls, [['activate', 10]])

  // The panel hears of it a moment after the call. A blur() then would bring another window to the front.
  const lateCalls = []
  const late = harness(t, {
    os: 'win32',
    driver: {
      async activate(id) {
        lateCalls.push(['activate', id])
        late.state.foreground = id
        setTimeout(() => (late.state.panelFocused = false), 25)
      },
    },
    panel: { blur: () => lateCalls.push(['blur']) },
  })
  late.state.panelFocused = true
  late.state.foreground = null
  await late.control.restore(new AbortController().signal)
  assert.deepEqual(lateCalls, [['activate', 10]])
})

test('Control.restore waits until the text field has the keyboard on Windows', async (t) => {
  // The window comes to the front first, and its text field a moment later.
  const fields = [0n, 101n, 101n, 101n]
  const { state, control } = harness(t, { os: 'win32', driver: { focus: () => fields.shift() } })
  state.panelFocused = true
  await control.restore(new AbortController().signal)
  assert.deepEqual(fields, [101n])

  let field = 0n
  const restless = harness(t, { os: 'win32', driver: { focus: () => field++ } })
  restless.state.panelFocused = true
  await assert.rejects(restless.control.restore(new AbortController().signal), /无法确认目标窗口/)
})

test('Control.restore lets clicks through before it blurs and activates on non-win32 platforms', async (t) => {
  for (const os of ['darwin', 'linux']) {
    const calls = []
    const { state, control } = harness(t, {
      os,
      driver: {
        activate(id) {
          assert.equal(state.panelFocused, false)
          calls.push(['activate', id])
          state.foreground = id
        },
      },
      panel: {
        pass: () => calls.push(['pass']),
        blur() {
          calls.push(['blur'])
          state.panelFocused = false
        },
      },
    })
    state.panelFocused = true
    state.foreground = null
    await control.restore(new AbortController().signal)
    assert.deepEqual(calls, [['pass'], ['blur'], ['activate', 10]])
  }
})

test('Control.restore handles unfocused panel, missing target, and activation failure safely', async (t) => {
  const calls = []
  const { state, control } = harness(t, {
    os: 'win32',
    driver: {
      activate(id) {
        calls.push(['activate', id])
      },
    },
    panel: {
      blur() {
        calls.push(['blur'])
        state.panelFocused = false
      },
    },
  })

  // Unfocused/hidden panel returns immediately without touching target, blur, or activate.
  state.panelFocused = false
  control.target = null
  await control.restore(new AbortController().signal)
  assert.deepEqual(calls, [])

  // Focused panel with missing target rejects before blur or activate.
  state.panelFocused = true
  await assert.rejects(control.restore(new AbortController().signal), /请先切换到需要操作的窗口/)
  assert.deepEqual(calls, [])
  assert.equal(state.panelFocused, true)

  // Activation failure on win32 propagates without blurring the panel.
  const failCalls = []
  const failing = harness(t, {
    os: 'win32',
    driver: {
      activate(id) {
        failCalls.push(['activate', id])
        throw Error('无法确认目标窗口，已取消输入')
      },
    },
    panel: {
      blur() {
        failCalls.push(['blur'])
        failing.state.panelFocused = false
      },
    },
  })
  failing.state.panelFocused = true
  await assert.rejects(failing.control.restore(new AbortController().signal), /无法确认目标窗口/)
  assert.deepEqual(failCalls, [['activate', 10]])
  assert.equal(failing.state.panelFocused, true)

  // Foreground mismatch after activation rejects cleanly.
  const mismatch = harness(t, {
    os: 'win32',
    driver: {
      activate() {
        mismatch.state.foreground = 99
      },
    },
  })
  mismatch.state.panelFocused = true
  await assert.rejects(mismatch.control.restore(new AbortController().signal), /无法确认目标窗口/)
})
