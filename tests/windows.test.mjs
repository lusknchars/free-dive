// All event delivery is captured by this fake user32 implementation, including
// on Windows. No test reads the real keyboard, moves a cursor or opens a window.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SM_CXVIRTUALSCREEN,
  SM_CYVIRTUALSCREEN,
  SM_XVIRTUALSCREEN,
  SM_YVIRTUALSCREEN,
  openWindows,
  readGuiFocus,
  readVirtualScreen,
  virtualMousePoint,
} from '../desktop/windows.mjs'
import { keys } from '../src/actions.mjs'

const MOVE_VIRTUAL = 0x0001 | 0x4000 | 0x8000

function fixture({
  asyncTick = false,
  virtualScreen = { left: 0, top: 0, width: 1920, height: 1080 },
  withMetric = true,
  dipToScreenPoint = ({ x, y }) => ({ x: Math.round(x * 1.5), y: Math.round(y * 1.5) }),
} = {}) {
  const monitor = {
    point: { x: 20, y: 42 },
    getCursorScreenPoint() {
      return { ...this.point }
    },
    dipToScreenPoint,
  }
  const env = {
    batches: [],
    posted: [],
    moves: [],
    kind: 'Edit',
    focused: 101n,
    active: 5n,
    pid: process.pid + 1,
    held: new Set(),
    tick: 7,
    tiny: new Set(), // times when the mouse moved by less than a pixel
    pixel: 0, // moves that the scaled position does not show
    own: '', // where FreeDive has moved the pointer
    clock: 1000,
    step: 0, // how far every look at the clock moves it
    accepts: [],
  }
  const api = {
    current: () => env.active,
    focus: () => env.focused,
    kind: () => env.kind,
    insert(...message) {
      env.posted.push(message)
      return env.accepts.shift() ?? true
    },
    pointer: () => [monitor.point.x, monitor.point.y, env.pixel, env.own].join(),
    moved: (tick) => env.tiny.has(tick),
    owner: () => env.pid,
    activate(hwnd) {
      env.active = hwnd
      return true
    },
    cursor(x, y) {
      env.moves.push([x, y])
      if (!asyncTick) env.tick++
      return true
    },
    ...(withMetric && {
      metric: (index) =>
        ({
          [SM_XVIRTUALSCREEN]: virtualScreen.left,
          [SM_YVIRTUALSCREEN]: virtualScreen.top,
          [SM_CXVIRTUALSCREEN]: virtualScreen.width,
          [SM_CYVIRTUALSCREEN]: virtualScreen.height,
        })[index],
    }),
    lastInput: () => env.tick,
    state: (key) => (env.held.has(key) ? -32768 : 0),
    send(n, data, size) {
      assert.equal(size, 40)
      assert.equal(data.length, 40 * n)
      env.batches.push(
        Array.from({ length: n }, (_, i) => {
          const packet = data.subarray(40 * i, 40 * (i + 1))
          if (packet.readUInt32LE() === 1)
            return [packet.readUInt16LE(8), packet.readUInt16LE(10), packet.readUInt32LE(12)]
          assert.equal(packet.readUInt32LE(), 0)
          const flags = packet.readUInt32LE(20)
          if (flags & 1) {
            assert.equal(packet.readInt32LE(16), 0)
            env.own = [packet.readInt32LE(8), packet.readInt32LE(12)].join()
            return [flags, packet.readInt32LE(8), packet.readInt32LE(12)]
          }
          assert.equal(packet.readInt32LE(8), 0)
          assert.equal(packet.readInt32LE(12), 0)
          return [flags, packet.readInt32LE(16)]
        }),
      )
      if (!asyncTick) env.tick++
      return env.accepts.shift() ?? n
    },
  }
  const driver = openWindows({ screen: monitor }, null, api, () => (env.clock += env.step))
  // What the regular looks tell about typing, every 16 ms
  const typing = (count) =>
    Array.from({ length: count }, () => {
      env.clock += 16
      return driver.sample().typing
    })
  typing(3)
  return { env, monitor, driver, api, typing }
}

const signal = () => new AbortController().signal
const begun = async (env) => {
  while (!env.batches.length) await new Promise(setImmediate)
}
const KEY = [false, false, true, false] // told once, when nothing else explains it
const NOTHING = [false, false, false, false, false]

test('Win64 mouse coordinates use the Electron display conversion, including during drags', () => {
  const { env, driver } = fixture()
  driver.button('left', true)
  driver.move({ x: 50, y: 120 }, true)
  driver.button('left', false)
  driver.button('right', true)
  driver.button('right', false)
  driver.wheel(180)
  driver.wheel(-1)
  assert.deepEqual(env.moves, [])
  assert.deepEqual(env.batches.flat(), [
    [2, 0],
    [MOVE_VIRTUAL, Math.round((75 * 65535) / 1919), Math.round((180 * 65535) / 1079)],
    [4, 0],
    [8, 0],
    [16, 0],
    [2048, -240],
    [2048, 120],
  ])
  driver.button('left', true)
  driver.close()
  assert.deepEqual(env.batches.at(-1), [[4, 0]])
  assert.throws(() => driver.sample(), /Windows/)
  assert.throws(() => driver.move({ x: 5, y: 5 }))
})

test('Windows checks ownership before restoring focus and rejects its own windows', async () => {
  const { env, driver, api } = fixture()
  const target = driver.foreground()
  env.active = 2n
  await driver.activate(target)
  assert.equal(driver.foreground(), target)
  env.active = 1n
  api.activate = async () => false
  await assert.rejects(driver.activate(target), /取消输入/)
  env.pid++
  await assert.rejects(driver.activate(target), /取消输入/)
  env.pid = process.pid
  assert.equal(driver.foreground(), null)
  assert.throws(() => driver.key('primary+a'), /取消输入/)
  await assert.rejects(driver.type('sample', new AbortController().signal), /取消输入/)
  assert.deepEqual(env.batches, [])
})

test('Windows knows its own password fields', () => {
  const { env, driver, api } = fixture()
  const PASSWORD = 0x50010020 // the style that the system gives to such a field
  let style = 0x50010080
  api.style = (hwnd) => (assert.equal(hwnd, env.focused), style)
  assert.equal(driver.secure(), false)
  style = PASSWORD
  for (const [kind, secure] of [
    ['Edit', true],
    ['RichEdit50W', true],
    ['WindowsForms10.EDIT.app.0.141b42a_r6_ad1', true],
    ['Button', false], // Here the same bit means something else.
  ]) {
    env.kind = kind
    assert.equal(driver.secure(), secure, kind)
  }
  env.kind = 'Edit'
  env.focused = 0n
  assert.equal(driver.secure(), false)
  env.focused = 101n
  driver.close()
  assert.equal(driver.secure(), false)
})

test('Windows shortcuts send one approved chord and release keys in reverse order', () => {
  const { env, driver } = fixture()
  driver.key('primary+shift+z')
  assert.deepEqual(env.batches[0], [
    [17, 0, 0],
    [16, 0, 0],
    [90, 0, 0],
    [90, 0, 2],
    [16, 0, 2],
    [17, 0, 2],
  ])
  driver.key('left')
  assert.deepEqual(env.batches[1], [
    [37, 0, 1],
    [37, 0, 3],
  ])
  assert.throws(() => driver.key('primary+v'))
  assert.throws(() => driver.key('alt+tab'))
  env.held.add(0x11)
  assert.throws(() => driver.key('enter'))
  assert.equal(env.batches.length, 2)
  env.held.clear()
  for (const key of keys) driver.key(key)
})

test('Windows encodes UTF-16 without splitting a surrogate pair across batches', async () => {
  const { env, driver } = fixture()
  await driver.type('12345678901🌊中', new AbortController().signal)
  assert.equal(env.batches.length, 2)
  assert.deepEqual(env.batches[0].slice(-4), [
    [0, 0xd83c, 4],
    [0, 0xd83c, 6],
    [0, 0xdf0a, 4],
    [0, 0xdf0a, 6],
  ])
  assert.deepEqual(env.batches[1], [
    [0, 0x4e2d, 4],
    [0, 0x4e2d, 6],
  ])
})

test('Windows gives the text field of the new Notepad the whole text at once', async () => {
  const { env, driver, typing } = fixture()
  env.kind = 'RichEditD2DPT'
  const text = 'Round 1: 🌊中 '.repeat(4)
  await driver.type(text, signal())
  assert.deepEqual(env.batches, [])
  assert.deepEqual(env.posted, [[101n, text]])

  // The same rules as for keys: stop on a key of the user, a new focus or a refusal.
  env.step = 5
  env.tick++
  await assert.rejects(driver.type(text, signal()), /检测到手动按键/)
  typing(2)
  await assert.rejects(
    driver.type(text, signal(), () => env.tick++),
    /检测到手动按键/,
  )
  typing(4)
  const pending = driver.type(text, signal())
  env.focused++
  await assert.rejects(pending, /无法确认目标窗口/)
  const stopped = new AbortController()
  const late = driver.type(text, stopped.signal)
  stopped.abort()
  await assert.rejects(late)
  assert.equal(env.posted.length, 1)
  env.accepts.push(false)
  await assert.rejects(driver.type(text, signal()), /Windows/)
  assert.equal(env.posted.length, 2)
})

test('Windows interrupts pending text on abort, foreground change or lost child focus', async () => {
  for (const change of ['active', 'focused', 'abort']) {
    const { env, driver } = fixture()
    const controller = new AbortController()
    const pending = driver.type('x'.repeat(40), controller.signal)
    await begun(env)
    if (change === 'abort') controller.abort()
    else env[change]++
    await assert.rejects(pending)
    assert.equal(env.batches.length, 1)
  }
})

test('Windows refuses partial delivery without retrying the action or leaving a modifier held', async () => {
  const { env, driver } = fixture()
  env.accepts.push(2)
  assert.throws(() => driver.key('primary+shift+z'))
  assert.deepEqual(env.batches[1], [
    [16, 0, 2],
    [17, 0, 2],
  ])
  env.accepts.push(1)
  await assert.rejects(driver.type('abc', new AbortController().signal))
  assert.deepEqual(env.batches[3], [[0, 97, 6]])
  env.accepts.push(0)
  assert.throws(() => driver.button('left', true))
  driver.close()
  assert.equal(env.batches.length, 5)
})

test('Windows reports Esc, buttons and activity without retaining typed keys', () => {
  const { driver, env, monitor, typing } = fixture()
  assert.deepEqual(driver.sample(), { x: 20, y: 42, esc: false, buttons: 0, typing: false })
  env.tick++
  assert.deepEqual(typing(4), KEY)
  env.held.add(0x1b)
  assert.equal(driver.sample().esc, true)
  env.held.clear()
  env.held.add(1)
  env.tick++
  assert.deepEqual(driver.sample(), { x: 20, y: 42, esc: false, buttons: 1, typing: false })
  env.held.clear()
  monitor.point.x++
  env.tick++
  assert.deepEqual(typing(5), NOTHING)
  driver.key('enter')
  assert.deepEqual(typing(5), NOTHING)
  // Somebody who types fast does not hide a key behind the next one.
  const fast = Array.from({ length: 12 }, () => (env.tick++, typing(1)[0]))
  assert.ok(fast.indexOf(true) === 2 && fast.filter(Boolean).length > 2)
})

test('Windows does not take a click, a tap or a resting hand for typing', () => {
  const { driver, env, monitor, typing } = fixture()
  // The time of an input changes a moment before the button shows as down or up.
  for (const change of [() => env.held.add(1), () => env.held.clear()]) {
    env.tick++
    assert.deepEqual(typing(1), [false])
    change()
    assert.deepEqual(typing(5), NOTHING)
  }
  // A button can also show first.
  env.held.add(2)
  assert.deepEqual(typing(1), [false])
  env.tick++
  assert.deepEqual(typing(5), NOTHING)
  env.held.clear()
  env.tick++
  typing(3)
  // On a scaled screen a move by one pixel can leave the position as it was,
  // and a hand on the mouse moves it by less than that.
  env.pixel++
  env.tick++
  assert.deepEqual(typing(5), NOTHING)
  for (let i = 0; i < 40; i++) {
    env.tiny.add(++env.tick)
    assert.deepEqual(typing(1), [false])
  }
  // Windows may note such a move a moment after its time.
  env.tick++
  assert.deepEqual(typing(1), [false])
  env.tiny.add(env.tick)
  assert.deepEqual(typing(5), NOTHING)
  // A quick tap on FreeDive's own window is over before a look. The window tells.
  env.tick += 2
  assert.deepEqual(typing(1), [false])
  driver.own()
  assert.deepEqual(typing(5), NOTHING)
  env.tick += 2
  driver.own()
  assert.deepEqual(typing(5), NOTHING)
  // Anywhere else it means that the person has taken over, as every key does.
  env.tick += 2
  assert.deepEqual(typing(4), KEY)
  env.tiny.add(++env.tick)
  typing(1)
  env.tick++
  assert.deepEqual(typing(4), KEY)
  assert.deepEqual(monitor.point, { x: 20, y: 42 })
})

test('Windows types on while the mouse is let go or rests, but never over a key', async () => {
  const text = 'x'.repeat(40)
  const during = async (change) => {
    const { env, driver, typing } = fixture()
    env.step = 3
    env.held.add(1)
    env.tick++
    typing(3)
    const pending = driver.type(text, signal())
    env.tick++
    change(env)
    return { env, driver, typing, pending }
  }
  const letters = (env) => env.batches.flat().length / 2
  for (const change of [
    (env) => env.held.clear(),
    (env) => setTimeout(() => env.held.clear(), 12),
    (env) => env.pixel++,
    (env) => env.tiny.add(env.tick),
  ]) {
    const { env, typing, pending } = await during(change)
    await pending
    assert.equal(letters(env), text.length)
    env.held.clear()
    assert.deepEqual(typing(5), NOTHING)
  }
  const { env, typing, pending } = await during(() => {})
  await assert.rejects(pending, /检测到手动按键/)
  assert.ok(letters(env) <= 12)
  assert.equal(typing(4).filter(Boolean).length, 1)
})

test('Windows waits for the last input to be explained before it types', async () => {
  const { env, driver, typing } = fixture()
  env.step = 3
  await driver.settle(signal())
  env.tick++
  setTimeout(() => env.held.add(1), 12)
  await driver.settle(signal())
  driver.key('enter')
  assert.equal(env.batches.length, 1)
  typing(3)
  env.tick++
  await assert.rejects(driver.settle(signal()), /检测到手动按键/)
  assert.throws(() => driver.key('enter'), /检测到手动按键/)
  assert.equal(driver.sample().typing, true)
  await driver.settle(signal())
  // A regular look may tell about the key while the text still waits.
  env.tick++
  const waiting = driver.settle(signal())
  assert.deepEqual(typing(4), [false, true, false, false])
  await assert.rejects(waiting, /检测到手动按键/)
  const stopped = new AbortController()
  env.tick++
  const aborted = driver.settle(stopped.signal)
  stopped.abort()
  await assert.rejects(aborted)
})

test('Windows checks external approval callback before each text batch even when focus stays unchanged', async () => {
  const { driver, env } = fixture()
  let revoked = false
  let checks = 0
  const assertFocus = () => {
    checks++
    if (revoked) throw Error('voice takeover')
  }
  const pending = driver.type('123456789012rest', new AbortController().signal, assertFocus)
  await begun(env)
  revoked = true
  await assert.rejects(pending, /voice takeover/)
  assert.equal(checks, 2)
  assert.equal(env.batches.length, 1)
  assert.equal(env.batches[0].length, 24)
})

test('Windows allows zero hwndFocus for key and type while still aborting focus changes', async () => {
  const { env, driver } = fixture()
  env.focused = 0n
  let checks = 0
  driver.key('enter')
  assert.deepEqual(env.batches[0], [
    [13, 0, 0],
    [13, 0, 2],
  ])
  await driver.type('123456789012ok', new AbortController().signal, () => {
    checks++
  })
  assert.equal(checks, 2)
  assert.equal(env.batches.length, 3)

  for (const next of [101n, null]) {
    const { env: e, driver: d } = fixture()
    e.focused = 0n
    const pending = d.type('x'.repeat(40), new AbortController().signal)
    await begun(e)
    e.focused = next
    await assert.rejects(pending, /无法确认目标窗口，已取消输入/)
    assert.equal(e.batches.length, 1)
  }

  const { env: e2, driver: d2 } = fixture()
  e2.focused = 0n
  const pendingFg = d2.type('x'.repeat(40), new AbortController().signal)
  await begun(e2)
  e2.active++
  await assert.rejects(pendingFg, /无法确认目标窗口，已取消输入/)
  assert.equal(e2.batches.length, 1)

  const { env: e3, driver: d3 } = fixture()
  const pendingLost = d3.type('x'.repeat(40), new AbortController().signal)
  await begun(e3)
  e3.focused = 0n
  await assert.rejects(pendingLost, /无法确认目标窗口，已取消输入/)
  assert.equal(e3.batches.length, 1)
})

test('Windows still rejects key and type when GetGUIThreadInfo fails (focus === null)', async () => {
  const { env, driver } = fixture()
  env.focused = null
  assert.throws(() => driver.key('enter'), /无法确认目标窗口，已取消输入/)
  await assert.rejects(driver.type('sample', new AbortController().signal), /无法确认目标窗口，已取消输入/)
  assert.deepEqual(env.batches, [])
})

test('readGuiFocus resets the reused GUITHREADINFO buffer and cbSize before each call', () => {
  const gui = Buffer.alloc(72, 0xff)
  const seen = []
  const first = readGuiFocus((threadId, buf) => {
    seen.push({ threadId, cbSize: buf.readUInt32LE(0), zeroed: buf.subarray(4).every((b) => b === 0) })
    buf.writeBigUInt64LE(42n, 8)
    buf.writeBigUInt64LE(101n, 16)
    buf[71] = 0xab
    return 1
  }, gui)
  assert.equal(first, 101n)

  const second = readGuiFocus((threadId, buf) => {
    seen.push({ threadId, cbSize: buf.readUInt32LE(0), zeroed: buf.subarray(4).every((b) => b === 0) })
    return 1
  }, gui)
  assert.equal(second, 0n)

  gui.writeBigUInt64LE(999n, 16)
  const failed = readGuiFocus((threadId, buf) => {
    seen.push({ threadId, cbSize: buf.readUInt32LE(0), zeroed: buf.subarray(4).every((b) => b === 0) })
    return 0
  }, gui)
  assert.equal(failed, null)
  assert.deepEqual(seen, [
    { threadId: 0, cbSize: 72, zeroed: true },
    { threadId: 0, cbSize: 72, zeroed: true },
    { threadId: 0, cbSize: 72, zeroed: true },
  ])
})

test('Windows does not consume unobserved hardware input when sending a shortcut', () => {
  const { driver, env, typing } = fixture()
  env.tick++
  assert.throws(() => driver.key('enter'), /检测到手动按键/)
  assert.equal(env.batches.length, 0)
  assert.deepEqual(typing(4), [false, true, false, false])
})

test('Windows cancels text if manual input arrives during the final focus check', async () => {
  const { driver, env } = fixture()
  env.step = 3
  await assert.rejects(
    driver.type('draft', signal(), () => env.tick++),
    /检测到手动按键/,
  )
  assert.equal(env.batches.length, 0)
  assert.equal(driver.sample().typing, true)

  // It only waits when that input turns out to be a move of the mouse.
  let checks = 0
  await driver.type('draft', signal(), () => {
    if (checks++) return
    const tick = ++env.tick
    setTimeout(() => env.tiny.add(tick), 5)
  })
  assert.equal(checks, 2)
  assert.equal(env.batches.flat().length, 10)
})

test('Windows stops before the next text batch on hardware input between samples', async () => {
  const { driver, env } = fixture()
  env.step = 3
  const typing = driver.type('123456789012second', signal())
  await begun(env)
  env.tick++
  await assert.rejects(typing, /检测到手动按键/)
  assert.equal(env.batches.length, 1)
  assert.equal(driver.sample().typing, true)
})

test('Windows preserves unobserved user input across move and wheel', () => {
  const { driver, env, typing } = fixture()
  env.tick++
  driver.move({ x: 30, y: 40 })
  assert.deepEqual(typing(4), [false, true, false, false])

  env.tick++
  driver.wheel(180)
  assert.deepEqual(typing(4), [false, true, false, false])
})

test('Windows notices a key while it moves the pointer itself', () => {
  const { driver, env } = fixture()
  const glide = (key) =>
    Array.from({ length: 12 }, (_, i) => {
      env.clock += 9
      if (key && i === 2) env.tick++
      driver.move({ x: 30 + i, y: 40 })
      env.tiny.add(env.tick) // Windows notes FreeDive's moves as well.
      return driver.sample().typing
    }).filter(Boolean).length
  assert.equal(glide(false), 0)
  assert.equal(glide(true), 1)

  // The next move of FreeDive can have the same time as the key.
  const same = fixture({ asyncTick: true })
  same.env.tick++
  same.driver.move({ x: 30, y: 40 })
  same.env.tiny.add(same.env.tick)
  assert.deepEqual(same.typing(4), [false, true, false, false])
})

test('Windows absorbs a delayed SendInput tick without masking later user input', async () => {
  const { driver, env, typing } = fixture({ asyncTick: true })

  // wheel() returns before the kernel RIT updates GetLastInputInfo.
  driver.wheel(180)
  env.clock += 4
  assert.equal(driver.sample().typing, false)
  env.clock += 12
  env.tick++
  assert.deepEqual(typing(5), NOTHING)

  // A subsequent real keystroke is still reported.
  env.tick++
  assert.deepEqual(typing(4), KEY)

  // If the grace window expires without a delayed tick, later user input is reported.
  driver.wheel(-180)
  env.clock += 80
  env.tick++
  assert.deepEqual(typing(4), KEY)

  // Multi-batch typing tolerates a delayed RIT tick between chunks.
  const pending = driver.type('123456789012ok', signal())
  while (env.batches.length < 3) await new Promise(setImmediate)
  env.clock += 10
  env.tick++
  await pending
  assert.equal(env.batches.length, 4)
  assert.deepEqual(typing(5), NOTHING)
})

test('Windows close is idempotent and suppresses release failures under UIPI', () => {
  const { driver, env } = fixture()
  driver.button('left', true)
  env.accepts.push(0)
  assert.doesNotThrow(() => driver.close())
  assert.equal(env.batches.length, 2)
  assert.deepEqual(env.batches[1], [[4, 0]])
  assert.doesNotThrow(() => driver.close())
  assert.equal(env.batches.length, 2)
})

test('screen positions map to 0 to 65535 across all monitors, clamped, and never divide by zero', () => {
  const primary = { left: 0, top: 0, width: 1920, height: 1080 }
  assert.deepEqual(virtualMousePoint(0, 0, primary), { dx: 0, dy: 0 })
  assert.deepEqual(virtualMousePoint(1919, 1079, primary), { dx: 65535, dy: 65535 })
  // A second monitor to the left of and above the primary one.
  const both = { left: -1920, top: -1080, width: 3840, height: 2160 }
  assert.deepEqual(virtualMousePoint(-1920, -1080, both), { dx: 0, dy: 0 })
  assert.deepEqual(virtualMousePoint(0, 0, both), {
    dx: Math.round((1920 * 65535) / 3839),
    dy: Math.round((1080 * 65535) / 2159),
  })
  assert.deepEqual(virtualMousePoint(-5000, 9999, both), { dx: 0, dy: 65535 })
  assert.deepEqual(virtualMousePoint(10, 50, { left: 10, top: 0, width: 1, height: 101 }), { dx: 0, dy: 32768 })
  assert.equal(virtualMousePoint(10, 10, null), null)
  assert.equal(virtualMousePoint(10, 10, { ...primary, width: 0 }), null)
  assert.equal(virtualMousePoint(NaN, 10, primary), null)
})

test('the size of all monitors comes from the system and is refused when it makes no sense', () => {
  const seen = []
  const sizes = {
    [SM_XVIRTUALSCREEN]: -1920,
    [SM_YVIRTUALSCREEN]: -360,
    [SM_CXVIRTUALSCREEN]: 3840,
    [SM_CYVIRTUALSCREEN]: 1440,
  }
  const bounds = readVirtualScreen((index) => {
    seen.push(index)
    return sizes[index]
  })
  assert.deepEqual(seen, [76, 77, 78, 79])
  assert.deepEqual(bounds, { left: -1920, top: -360, width: 3840, height: 1440 })
  assert.equal(readVirtualScreen(undefined), null)
  assert.equal(readVirtualScreen(() => 0), null)
  assert.equal(readVirtualScreen(() => NaN), null)
})

test('Windows moves and drags across monitors of different scale with real move events', () => {
  // Left monitor: 2560x1440 at 100%, at (-2560, -360). Primary: 1920x1080 at 150%.
  const { driver, env } = fixture({
    virtualScreen: { left: -2560, top: -360, width: 4480, height: 1440 },
    dipToScreenPoint: ({ x, y }) =>
      x < 0 ? { x: Math.round(x), y: Math.round(y) } : { x: Math.round(x * 1.5), y: Math.round(y * 1.5) },
  })
  driver.move({ x: -1280, y: -180 }, false)
  driver.button('left', true)
  driver.move({ x: -100, y: 0 }, true)
  driver.move({ x: 640, y: 360 }, true)
  driver.button('left', false)
  assert.deepEqual(env.moves, [])
  assert.deepEqual(env.batches.flat(), [
    [MOVE_VIRTUAL, Math.round((1280 * 65535) / 4479), Math.round((180 * 65535) / 1439)],
    [2, 0],
    [MOVE_VIRTUAL, Math.round((2460 * 65535) / 4479), Math.round((360 * 65535) / 1439)],
    [MOVE_VIRTUAL, Math.round((3520 * 65535) / 4479), Math.round((900 * 65535) / 1439)],
    [4, 0],
  ])
  // A refused move throws, and the held button can still be released.
  driver.button('left', true)
  env.accepts.push(0)
  assert.throws(() => driver.move({ x: 200, y: 200 }, true), /Windows/)
  driver.button('left', false)
  assert.deepEqual(env.batches.at(-1), [[4, 0]])
})

test('Windows does not take its own delayed pointer moves for the user', () => {
  const { driver, env, typing } = fixture({ asyncTick: true })
  // The system counts the move a little later, even when the pointer stays where it was.
  driver.move({ x: 20, y: 42 }, false)
  env.clock += 5
  assert.equal(driver.sample().typing, false)
  env.clock += 10
  env.tick++
  assert.deepEqual(typing(5), NOTHING)
  driver.button('left', true)
  driver.move({ x: 50, y: 80 }, true)
  env.clock += 12
  env.tick++
  assert.deepEqual(typing(5), NOTHING)
  driver.button('left', false)
  env.clock += 10
  env.tick++
  assert.deepEqual(typing(5), NOTHING)
  // A real key press after it still counts.
  env.tick++
  assert.deepEqual(typing(4), KEY)
})

test('Windows falls back to SetCursorPos only when the size of the monitors is unknown', () => {
  for (const options of [{ withMetric: false }, { virtualScreen: { left: 0, top: 0, width: 0, height: 0 } }]) {
    const { driver, env } = fixture(options)
    driver.move({ x: 50, y: 120 }, true)
    assert.deepEqual(env.moves, [[75, 180]])
    assert.deepEqual(env.batches, [])
  }
  const { driver, env } = fixture({ dipToScreenPoint: () => ({ x: NaN, y: 10 }) })
  assert.throws(() => driver.move({ x: 10, y: 10 }), /Windows/)
  assert.deepEqual(env.moves, [])
  assert.deepEqual(env.batches, [])
})
