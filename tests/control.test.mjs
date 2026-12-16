import test from 'node:test'
import assert from 'node:assert/strict'
import { Control } from '../desktop/control.mjs'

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
