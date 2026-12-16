// All event delivery is captured by this fake user32 implementation, including
// on Windows. No test reads the real keyboard, moves a cursor or opens a window.
import test from 'node:test'
import assert from 'node:assert/strict'
import { openWindows } from '../desktop/windows.mjs'
import { keys } from '../src/actions.mjs'

function fixture() {
  const monitor = {
    point: { x: 20, y: 42 },
    getCursorScreenPoint() {
      return { ...this.point }
    },
    dipToScreenPoint({ x, y }) {
      return { x: Math.round(x * 1.5), y: Math.round(y * 1.5) }
    },
  }
  const env = {
    batches: [],
    moves: [],
    focused: 101n,
    active: 5n,
    pid: process.pid + 1,
    held: new Set(),
    tick: 7,
    accepts: [],
  }
  const api = {
    current: () => env.active,
    focus: () => env.focused,
    owner: () => env.pid,
    activate(hwnd) {
      env.active = hwnd
      return true
    },
    cursor(x, y) {
      env.moves.push([x, y])
      env.tick++
      return true
    },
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
          return [packet.readUInt32LE(20), packet.readInt32LE(16)]
        }),
      )
      env.tick++
      return env.accepts.shift() ?? n
    },
  }
  const driver = openWindows({ screen: monitor }, null, api)
  return { env, monitor, driver, api }
}

test('Win64 mouse coordinates use the Electron display conversion, including during drags', () => {
  const { env, driver } = fixture()
  driver.button('left', true)
  driver.move({ x: 50, y: 120 }, true)
  driver.button('left', false)
  driver.button('right', true)
  driver.button('right', false)
  driver.wheel(180)
  driver.wheel(-1)
  assert.deepEqual(env.moves, [[75, 180]])
  assert.deepEqual(env.batches.flat(), [
    [2, 0],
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
  driver.activate(target)
  assert.equal(driver.foreground(), target)
  env.active = 1n
  api.activate = () => false
  assert.throws(() => driver.activate(target), /取消输入/)
  env.pid++
  assert.throws(() => driver.activate(target), /取消输入/)
  env.pid = process.pid
  assert.equal(driver.foreground(), null)
  assert.throws(() => driver.key('primary+a'), /取消输入/)
  await assert.rejects(driver.type('sample', new AbortController().signal), /取消输入/)
  assert.deepEqual(env.batches, [])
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

test('Windows interrupts pending text on abort, foreground change or lost child focus', async () => {
  for (const change of ['active', 'focused', 'abort']) {
    const { env, driver } = fixture()
    const controller = new AbortController()
    const pending = driver.type('x'.repeat(40), controller.signal)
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
  const { driver, env, monitor } = fixture()
  assert.deepEqual(driver.sample(), { x: 20, y: 42, esc: false, buttons: 0, typing: false })
  env.tick++
  assert.equal(driver.sample().typing, true)
  assert.equal(driver.sample().typing, false)
  env.held.add(0x1b)
  assert.equal(driver.sample().esc, true)
  env.held.clear()
  env.held.add(1)
  env.tick++
  assert.deepEqual(driver.sample(), { x: 20, y: 42, esc: false, buttons: 1, typing: false })
  env.held.clear()
  monitor.point.x++
  env.tick++
  assert.equal(driver.sample().typing, false)
  driver.key('enter')
  assert.equal(driver.sample().typing, false)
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
  revoked = true
  await assert.rejects(pending, /voice takeover/)
  assert.equal(checks, 2)
  assert.equal(env.batches.length, 1)
  assert.equal(env.batches[0].length, 24)
})
