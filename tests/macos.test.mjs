// All event delivery is captured by this fake CoreGraphics/AppKit implementation,
// including on macOS. No test reads the real keyboard, moves a cursor or opens a window.
import test from 'node:test'
import assert from 'node:assert/strict'
import { eventsOf, giveBack, openMac } from '../desktop/macos.mjs'
import { keys } from '../src/actions.mjs'

function fixture() {
  const monitor = {
    point: { x: 20, y: 42 },
    getCursorScreenPoint() {
      return { ...this.point }
    },
  }
  const env = {
    events: [],
    active: process.pid + 1,
    alive: new Set([process.pid + 1, process.pid + 2]),
    pressed: new Set(),
    buttons: new Set(),
    counter: 7,
    closed: 0,
  }
  const api = {
    foreground: () => env.active,
    exists: (id) => env.alive.has(id),
    activate(id) {
      if (!env.alive.has(id)) return false
      env.active = id
      return true
    },
    // The HID key-down counter tracks the physical keyboard only. Private
    // session events below are recorded separately in env.events.
    counter: () => env.counter,
    pressed: (code) => env.pressed.has(code),
    held: (btn) => env.buttons.has(btn),
    move(pos, type, btn) {
      env.events.push(['move', type, pos.x, pos.y, btn])
    },
    button(type, pos, btn, count) {
      env.events.push(['button', type, pos.x, pos.y, btn, count])
    },
    wheel(dy) {
      env.events.push(['wheel', -dy])
    },
    key(code, down, flags) {
      env.events.push(['key', code, down, flags])
    },
    unicode(utf16, length, down) {
      env.events.push(['unicode', utf16.toString('utf16le'), length, down])
    },
    close() {
      env.closed++
    },
  }
  const driver = openMac({ screen: monitor }, null, api)
  return { env, monitor, driver, api }
}

test('macOS pointer actions track button state, support right-drag and release on close once', () => {
  const { env, driver } = fixture()
  driver.button('left', true, { x: 10, y: 15 }, 1)
  driver.move({ x: 50, y: 120 }, true)
  driver.button('left', false, { x: 50, y: 120 }, 1)
  driver.button('right', true, { x: 60, y: 70 }, 1)
  driver.move({ x: 80, y: 90 }, true)
  driver.button('right', false, { x: 80, y: 90 }, 1)
  driver.wheel(180)
  assert.deepEqual(env.events, [
    ['button', 1, 10, 15, 0, 1],
    ['move', 6, 50, 120, 0],
    ['button', 2, 50, 120, 0, 1],
    ['button', 3, 60, 70, 1, 1],
    ['move', 7, 80, 90, 1],
    ['button', 4, 80, 90, 1, 1],
    ['wheel', -180],
  ])
  driver.button('left', true, { x: 30, y: 40 }, 1)
  driver.close()
  driver.close()
  assert.equal(env.closed, 1)
  assert.deepEqual(env.events.at(-1), ['button', 2, 30, 40, 0, 1])
  assert.throws(() => driver.sample(), /Mac/)
  assert.throws(() => driver.move({ x: 5, y: 5 }))
})

test('macOS is asked for the window at a place in its own way of counting, from the bottom', () => {
  const { monitor, driver, api } = fixture()
  const asked = []
  monitor.getPrimaryDisplay = () => ({ bounds: { x: 0, y: 0, width: 1440, height: 900 } })
  api.windowAt = (pos) => asked.push(pos) && 26
  assert.equal(driver.windowAt({ x: 700, y: 0, buttons: 0 }), 26)
  assert.equal(driver.windowAt({ x: 0, y: 899 }), 26)
  // The middle of that point, so that a window edge next to it plays no part.
  assert.deepEqual(asked, [
    { x: 700.5, y: 899.5 },
    { x: 0.5, y: 0.5 },
  ])
  driver.close()
  assert.equal(driver.windowAt({ x: 700, y: 0 }), 0)
  assert.equal(asked.length, 2)
})

test('macOS checks process ownership before restoring focus and rejects its own process', async () => {
  const { env, driver, api } = fixture()
  const target = driver.foreground()
  env.active = process.pid + 2
  driver.activate(target)
  assert.equal(driver.foreground(), target)
  env.active = process.pid + 2
  api.activate = () => false
  assert.throws(() => driver.activate(target), /取消输入/)
  env.alive.delete(target)
  assert.throws(() => driver.activate(target), /取消输入/)
  env.active = process.pid
  assert.equal(driver.foreground(), null)
  assert.throws(() => driver.activate(process.pid), /取消输入/)
  assert.throws(() => driver.key('primary+a'), /取消输入/)
  await assert.rejects(driver.type('sample', new AbortController().signal), /取消输入/)
  assert.deepEqual(env.events, [])
})

test('macOS gives the keyboard to the app behind FreeDive before FreeDive hides', async () => {
  const own = process.pid
  const [behind, further, small] = [own + 1, own + 2, own + 3]
  const window = (app, change) => ({ app, layer: 0, alpha: 1, width: 800, height: 600, ...change })
  const start = (windows) => {
    const { env, api } = fixture()
    env.active = own
    env.alive.add(small)
    return { env, api: { ...api, windows: () => windows, regular: (id) => id !== small } }
  }

  // From front to back: the menu bar, a floating window, FreeDive itself, and things nobody works in.
  const skipped = [
    window(further, { layer: 25 }),
    window(further, { layer: 3 }),
    window(own),
    window(further, { alpha: 0 }),
    window(further, { width: 20, height: 20 }),
    window(further, { layer: NaN }),
    window(small),
  ]
  const one = start([...skipped, window(behind), window(further)])
  await giveBack({}, one.api)
  assert.equal(one.env.active, behind)
  assert.equal(one.env.closed, 1)

  // Nothing is behind FreeDive, or another app is in front already: nothing changes.
  const alone = start(skipped)
  await giveBack({}, alone.api)
  assert.equal(alone.env.active, own)
  assert.equal(alone.env.closed, 1)
  const away = start([window(behind)])
  away.env.active = further
  await giveBack({}, away.api)
  assert.equal(away.env.active, further)
  assert.equal(away.env.closed, 1)

  // macOS needs a moment, and it may refuse. FreeDive waits, but not for ever.
  const slow = start([window(behind)])
  slow.api.activate = (id) => setTimeout(() => (slow.env.active = id), 40)
  await giveBack({}, slow.api)
  assert.equal(slow.env.active, behind)
  const refused = start([window(behind)])
  refused.api.activate = () => true
  await giveBack({}, refused.api)
  assert.equal(refused.env.active, own)
  assert.equal(refused.env.closed, 1)

  // A list that macOS does not give is an error for the caller, and nothing stays open.
  const broken = start([])
  broken.api.windows = () => {
    throw Error('No list')
  }
  await assert.rejects(giveBack({}, broken.api), /No list/)
  assert.equal(broken.env.closed, 1)
})

test('macOS asks for the permission only when FreeDive wants to click or type', () => {
  const { env, monitor, api } = fixture()
  const asked = []
  let trusted = false
  api.trusted = (prompt) => {
    asked.push(prompt)
    return trusted
  }
  const driver = openMac({ screen: monitor }, null, api)
  // Opening the pill, watching the pointer and going back to an app need nothing.
  driver.sample()
  driver.activate(driver.foreground())
  assert.deepEqual(asked, [])
  const denied = /辅助功能/
  assert.throws(() => driver.ready(), denied)
  assert.deepEqual(asked, [false, true])
  assert.throws(() => driver.button('left', true, { x: 1, y: 2 }, 1), denied)
  assert.throws(() => driver.move({ x: 1, y: 2 }), denied)
  assert.throws(() => driver.wheel(10), denied)
  assert.throws(() => driver.key('enter'), denied)
  assert.deepEqual(env.events, [])
  // No restart is needed once the user has said yes, and nothing asks again.
  trusted = true
  asked.length = 0
  driver.ready()
  driver.wheel(10)
  assert.deepEqual(asked, [false])
  assert.deepEqual(env.events, [['wheel', -10]])
})

test('macOS says when an app protects what is typed, such as in a password field', () => {
  const { driver, api } = fixture()
  assert.equal(driver.secure(), false) // This Mac cannot tell.
  api.secure = () => false
  assert.equal(driver.secure(), false)
  api.secure = () => true
  assert.equal(driver.secure(), true)
  driver.close()
  assert.equal(driver.secure(), false)
})

test('macOS shortcuts enforce the allowlist and refuse delivery while modifiers are held', () => {
  const { env, driver } = fixture()
  driver.key('primary+shift+z')
  assert.deepEqual(env.events.slice(0, 2), [
    ['key', 6, true, (1 << 20) | (1 << 17)],
    ['key', 6, false, (1 << 20) | (1 << 17)],
  ])
  // Control changes the tab. Command+Tab would open the app switcher.
  driver.key('primary+tab')
  driver.key('primary+shift+tab')
  assert.deepEqual(
    env.events.splice(2).filter(([, , down]) => down),
    [
      ['key', 48, true, 1 << 18],
      ['key', 48, true, (1 << 18) | (1 << 17)],
    ],
  )
  assert.throws(() => driver.key('primary+v'))
  assert.throws(() => driver.key('alt+f'))
  env.pressed.add(55)
  assert.throws(() => driver.key('enter'))
  assert.equal(env.events.length, 2)
  env.pressed.clear()
  for (const key of keys) driver.key(key)
})

test('macOS gets a plain click right after a shortcut', () => {
  // As in macOS, a new event holds down the keys that the last event of its source held down.
  const source = { flags: 0 }
  const make = (from) => ({ flags: from.flags })
  const posted = []
  const events = eventsOf({
    source,
    mouse: make,
    wheel: make,
    keyboard: make,
    unicode() {},
    setValue() {},
    setFlags: (event, flags) => (event.flags = flags),
    post(_tap, event) {
      posted.push(event.flags)
      source.flags = event.flags
    },
    release() {},
  })
  const command = 1 << 20
  for (const next of [
    () => events.move({ x: 10, y: 10 }, 5, 0),
    () => events.button(1, { x: 10, y: 10 }, 0, 1),
    () => events.wheel(3),
    () => events.unicode([97], 1, true),
    () => events.key(36, true, 0),
  ]) {
    events.key(1, true, command)
    events.key(1, false, command)
    next()
    assert.deepEqual(posted.splice(0), [command, command, 0])
  }
})

test('macOS encodes UTF-16 without splitting a surrogate pair across batches', async () => {
  const { env, driver } = fixture()
  await driver.type('123456789🌊中', new AbortController().signal)
  assert.deepEqual(env.events, [
    ['unicode', '123456789🌊', 11, true],
    ['unicode', '123456789🌊', 11, false],
    ['unicode', '中', 1, true],
    ['unicode', '中', 1, false],
  ])
})

test('macOS interrupts pending text on abort or foreground application change', async () => {
  for (const change of ['active', 'abort']) {
    const { env, driver } = fixture()
    const controller = new AbortController()
    const pending = driver.type('x'.repeat(30), controller.signal)
    if (change === 'abort') controller.abort()
    else env.active = process.pid + 2
    await assert.rejects(pending)
    assert.equal(env.events.length, 2)
  }
})

test('macOS reports Esc, buttons and external typing without self-interruption', async () => {
  const { driver, env } = fixture()
  assert.deepEqual(driver.sample(), { x: 20, y: 42, esc: false, buttons: 0, typing: false })
  env.counter++
  assert.equal(driver.sample().typing, true)
  assert.equal(driver.sample().typing, false)
  env.pressed.add(53)
  env.counter++
  assert.equal(driver.sample().esc, true)
  assert.equal(driver.sample().typing, false)
  env.pressed.clear()
  env.buttons.add(0)
  assert.deepEqual(driver.sample(), { x: 20, y: 42, esc: false, buttons: 1, typing: false })
  env.buttons.clear()
  driver.key('enter')
  assert.equal(driver.sample().typing, false)
  await driver.type('hello', new AbortController().signal)
  assert.equal(driver.sample().typing, false)
})

test('macOS does not consume unobserved hardware input when sending a shortcut', () => {
  const { driver, env } = fixture()
  driver.sample()
  env.counter++
  assert.throws(() => driver.key('enter'), /输入/)
  assert.equal(env.events.length, 0)
  assert.equal(driver.sample().typing, true)
  assert.equal(driver.sample().typing, false)
})

test('macOS stops before the next batch on hardware input between samples', async () => {
  const { driver, env } = fixture()
  const typing = driver.type('1234567890second', new AbortController().signal)
  env.counter++
  await assert.rejects(typing, /输入/)
  assert.equal(env.events.length, 2)
  assert.equal(driver.sample().typing, true)
})

test('macOS preserves a user key pressed during a synthetic key down/up pair', () => {
  const { driver, env, api } = fixture()
  const post = api.key
  api.key = (code, down, flags) => {
    post(code, down, flags)
    if (down) env.counter++
  }
  driver.key('enter')
  assert.equal(driver.sample().typing, true)
})

test('macOS checks external approval callback before each text batch even when focus stays unchanged', async () => {
  const { driver, env } = fixture()
  let revoked = false
  let checks = 0
  const assertFocus = () => {
    checks++
    if (revoked) throw Error('voice takeover')
  }
  const pending = driver.type('1234567890rest', new AbortController().signal, assertFocus)
  revoked = true
  await assert.rejects(pending, /voice takeover/)
  assert.equal(checks, 2)
  assert.equal(env.events.length, 2)
  assert.equal(env.events[0][1], '1234567890')
})

test('macOS shortcuts follow the keyboard layout so AZERTY Command+A never becomes Command+Q', () => {
  const { env, driver, api } = fixture()
  // French AZERTY: A is on the US Q key (12), Z on the US W key (13).
  const azerty = { a: 12, z: 13, c: 8 }
  api.keyFor = (char) => azerty[char] ?? null
  driver.key('primary+a')
  driver.key('primary+shift+z')
  assert.deepEqual(
    env.events.map(([, code, down]) => [code, down]),
    [
      [12, true],
      [12, false],
      [13, true],
      [13, false],
    ],
  )
  // A letter missing from the layout is refused rather than guessed.
  assert.throws(() => driver.key('primary+f'), /键盘布局/)
  assert.equal(env.events.length, 4)
  // Named keys keep their fixed codes.
  driver.key('enter')
  assert.deepEqual(env.events.at(-1), ['key', 36, false, 0])
})

test('macOS falls back to US positions when the layout cannot be read', () => {
  const { env, driver, api } = fixture()
  api.keyFor = () => undefined
  driver.key('primary+a')
  assert.deepEqual(env.events[0], ['key', 0, true, 1 << 20])
})
