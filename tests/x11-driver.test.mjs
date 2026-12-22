// All event delivery is captured by this fake X11/XTest implementation,
// including on Linux. No test connects to an X display, reads keys or moves a cursor.
import test from 'node:test'
import assert from 'node:assert/strict'
import { openX11 } from '../desktop/x11.mjs'
import { keys } from '../src/actions.mjs'

// The names real apps offer when somebody copies there, as measured on Ubuntu 24.04.
const always = ['TIMESTAMP', 'TARGETS', 'MULTIPLE', 'SAVE_TARGETS']
const text = ['UTF8_STRING', 'COMPOUND_TEXT', 'TEXT', 'STRING', 'text/plain;charset=utf-8', 'text/plain']
const apps = {
  'Mousepad, gedit': [...always, 'GTK_TEXT_BUFFER_CONTENTS', 'application/x-gtk-text-buffer-rich-text', ...text],
  'GNOME Text Editor': ['SAVE_TARGETS', 'TIMESTAMP', 'TARGETS', ...text.slice(0, -1)],
  'KWrite, FeatherPad': ['text/plain', 'UTF8_STRING', 'STRING', 'TEXT', 'TARGETS', 'MULTIPLE', 'TIMESTAMP', 'SAVE_TARGETS'],
  'Xfce Terminal': [...always, ...text],
  'Chrome, a text field': [...always, ...text, 'chromium/x-internal-source-rfh-token', 'chromium/x-source-url'],
  'Firefox, a text field': [...always, ...text, 'text/x-moz-url-priv'],
  'Chrome, a page': [...always, ...text, 'chromium/x-internal-source-rfh-token', 'chromium/x-source-url', 'text/html'],
  'Firefox, a page': [...always, 'text/html', 'text/_moz_htmlcontext', 'text/_moz_htmlinfo', ...text, 'text/x-moz-url-priv'],
}
const tooMuch = {
  'a picture': [...always, 'image/png', 'image/bmp', 'image/jpeg'],
  'a picture of a web page': [...always, 'text/html', 'image/png'],
  'files': ['TIMESTAMP', 'TARGETS', 'MULTIPLE', 'text/uri-list', 'x-special/gnome-copied-files', 'UTF8_STRING'],
  'a part of a document': [...always, 'application/x-openoffice-link;windows_formatname="Link"', 'text/rtf', 'text/html', ...text],
  'a password': ['x-kde-passwordManagerHint', 'text/plain', 'UTF8_STRING', 'STRING', 'TEXT', 'TARGETS'],
}
const typed = ['text/plain', 'text/plain;charset=utf-8', 'UTF8_STRING', 'STRING', 'TEXT']

function fixture() {
  const codes = new Map([
    ['escape', 9],
    ['Control_L', 37],
    ['Control_R', 105],
    ['Shift_L', 50],
    ['Shift_R', 62],
    ['Alt_L', 64],
    ['Alt_R', 108],
    ['Super_L', 133],
    ['Super_R', 134],
    ['primary', 37],
    ['shift', 50],
    ['enter', 36],
    ['tab', 23],
    ['space', 65],
    ['backspace', 22],
    ['delete', 119],
    ['home', 110],
    ['end', 115],
    ['left', 113],
    ['right', 114],
    ['up', 111],
    ['down', 116],
    ['pageup', 112],
    ['pagedown', 117],
    // evdev keycodes of a US layout, one row at a time.
    ...[...'qwertyuiop'].map((c, i) => [c, 24 + i]),
    ...[...'asdfghjkl'].map((c, i) => [c, 38 + i]),
    ...[...'zxcvbnm'].map((c, i) => [c, 52 + i]),
    ...[...'1234567890'].map((c, i) => [c, 10 + i]),
  ])
  const env = {
    events: [],
    active: 42,
    px: 30,
    py: 60,
    buttons: 0,
    pressed: new Set(),
    closed: 0,
    flushes: 0,
    copied: new Map(), // The clipboard: X11 names and what an app gets under them.
    copies: [],
    fetched: [],
    primary: 'highlighted',
    copy: (names, value = 'prior') => (env.copied = new Map(names.map((name) => [name, isText(name) ? value : `${name} of ${value}`]))),
    text: () => env.copied.get('UTF8_STRING') ?? '',
  }
  const isText = (name) => typed.includes(name) || name === 'COMPOUND_TEXT'
  // Like Electron 45 on Linux: one item with standard names first, then all names of the other app.
  const wrapped = (name) => `electron application/osclipboard;format="${name}"`
  const standard = ['text/plain', 'text/html', 'text/rtf', 'image/png', 'text/uri-list']
  const clipboard = {
    async read() {
      const names = [...env.copied.keys()]
      if (!names.length) return []
      const types = standard.filter((name) => names.includes(name) || (name === 'text/plain' && names.some(isText)))
      types.push(...names.filter((name) => !standard.includes(name)).map(wrapped))
      const source = env.copied
      const getType = async (type) => {
        assert.ok(types.includes(type))
        const name = /format="(.+)"$/.exec(type)?.[1] ?? type
        env.fetched.push(name)
        return new Blob([source.get(name)], { type })
      }
      return [{ types, getType }]
    },
    readText: async () => env.text(),
    // Like Electron: writeText(), or plain text in an item, also takes the primary selection.
    writeText: async (text) => {
      env.primary = text
      env.copy(typed, text)
    },
    write: async ([{ items }]) => {
      const next = new Map()
      for (const [type, value] of Object.entries(items)) {
        const name = /^electron application\/osclipboard;format="(.+)"$/.exec(type)?.[1]
        assert.ok(name, `${type} would also take the primary selection`)
        next.set(name, typeof value === 'string' ? value : await value.text())
      }
      env.copied = next
      env.copies.push({ at: performance.now(), names: [...next.keys()], text: env.text() })
    },
    clear: () => env.copied.clear(),
  }
  env.copy(typed)
  const api = {
    close: () => env.closed++,
    flush: () => env.flushes++,
    scanCode: (name) => codes.get(name) ?? 0,
    foreground: () => env.active,
    activate(id) {
      env.active = id
      env.events.push(['activate', id])
    },
    pointer: () => ({ x: env.px, y: env.py, buttons: env.buttons }),
    keymap() {
      const bits = Buffer.alloc(32)
      for (const code of env.pressed) bits[code >> 3] |= 1 << (code & 7)
      return bits
    },
    move(x, y) {
      env.events.push(['move', x, y])
    },
    button(btn, down) {
      env.events.push(['button', btn, down])
    },
    key(code, down) {
      env.events.push(['key', code, down])
    },
  }
  class ClipboardItem {
    constructor(items) {
      this.items = items
    }
  }
  const driver = openX11({ clipboard, ClipboardItem }, { scaleFactor: 1.5 }, api)
  return { env, driver, api, clipboard }
}

test('X11 pointer actions scale DIPs, track held buttons and release on close once', () => {
  const { env, driver } = fixture()
  driver.button('left', true)
  driver.move({ x: 50, y: 120 })
  driver.button('left', false)
  driver.button('left', false) // Unheld release is a no-op
  driver.button('right', true)
  driver.button('right', false)
  assert.equal(env.flushes, 4)
  driver.wheel(180)
  driver.wheel(-90)
  assert.equal(env.flushes, 6) // One round trip per scroll, independent of the number of ticks.
  assert.deepEqual(env.events, [
    ['button', 1, true],
    ['move', 75, 180],
    ['button', 1, false],
    ['button', 3, true],
    ['button', 3, false],
    ['button', 5, true],
    ['button', 5, false],
    ['button', 5, true],
    ['button', 5, false],
    ['button', 4, true],
    ['button', 4, false],
  ])
  driver.button('left', true)
  assert.throws(() => driver.button('right', true), /松开鼠标/)
  // Close must still release a held button even if Esc is currently pressed.
  env.pressed.add(9)
  driver.close()
  driver.close()
  assert.equal(env.closed, 1)
  assert.deepEqual(env.events.at(-1), ['button', 1, false])
  assert.equal(driver.foreground(), null)
  assert.throws(() => driver.sample(), /X11/)
  assert.throws(() => driver.move({ x: 5, y: 5 }), /X11/)
  assert.throws(() => driver.wheel(120), /X11/)
  assert.throws(() => driver.activate(42), /取消输入/)
})

test('X11 validates window handles and refuses shortcuts without foreground focus', async () => {
  const { env, driver } = fixture()
  assert.equal(driver.foreground(), 42)
  for (const id of [0, 1, -1, 2.5, NaN, 0x100000000, '42']) {
    env.active = id
    assert.equal(driver.foreground(), null)
    assert.throws(() => driver.activate(id), /取消输入/)
  }
  assert.throws(() => driver.activate(0), /取消输入/)
  assert.throws(() => driver.activate(1), /取消输入/)
  assert.throws(() => driver.activate(null), /取消输入/)
  assert.throws(() => driver.key('primary+a'), /取消输入/)
  await assert.rejects(driver.type('hello', new AbortController().signal), /取消输入/)
  driver.activate(99)
  assert.equal(driver.foreground(), 99)
})

test('X11 shortcuts enforce the allowlist and block input when physical modifiers or Esc are held', () => {
  const { env, driver } = fixture()
  driver.key('primary+shift+z')
  assert.deepEqual(env.events, [
    ['key', 37, true],
    ['key', 50, true],
    ['key', 52, true],
    ['key', 52, false],
    ['key', 50, false],
    ['key', 37, false],
  ])
  assert.throws(() => driver.key('primary+v'), /不支持/)
  assert.throws(() => driver.key('alt+f'), /不支持/)
  env.pressed.add(37) // Control_L held physically
  assert.throws(() => driver.key('enter'), /X11/)
  assert.throws(() => driver.move({ x: 10, y: 10 }), /X11/)
  assert.throws(() => driver.button('left', true), /X11/)
  assert.throws(() => driver.wheel(90), /X11/)
  env.pressed.clear()
  for (const code of [9, 105, 50, 62, 64, 108, 133, 134]) {
    env.pressed.add(code)
    assert.throws(() => driver.key('enter'), /X11/)
    env.pressed.clear()
  }
  for (const key of keys) driver.key(key)
})

test('X11 sample scales pointer coordinates and reports Esc, buttons and typing', () => {
  const { env, driver } = fixture()
  assert.deepEqual(driver.sample(), {
    x: 20,
    y: 40,
    esc: false,
    typing: false,
    buttons: 0,
  })
  env.pressed.add(38)
  env.buttons = 1
  assert.deepEqual(driver.sample(), {
    x: 20,
    y: 40,
    esc: false,
    typing: true,
    buttons: 1,
  })
  env.pressed.clear()
  env.pressed.add(9)
  assert.equal(driver.sample().esc, true)
  env.pressed.clear()
  env.buttons = 2
  assert.throws(() => driver.button('left', true), /松开鼠标/)
})

const paste = [
  ['key', 37, true],
  ['key', 55, true],
  ['key', 55, false],
  ['key', 37, false],
]

test('X11 type puts back the text that was copied before, and aborts on focus change', async () => {
  const { env, driver } = fixture()
  await driver.type('你好 FreeDive', new AbortController().signal)
  assert.equal(env.text(), 'prior')
  // Highlighted text stays highlighted, so that the paste replaces it.
  assert.equal(env.primary, 'highlighted')
  assert.deepEqual(
    env.copies.map(({ names, text }) => [names, text]),
    [
      [typed, '你好 FreeDive'],
      [typed, 'prior'],
    ],
  )
  assert.deepEqual(env.events, paste)

  env.copied.clear()
  await driver.type('empty-prior', new AbortController().signal)
  assert.equal(env.copied.size, 0)

  const ac = new AbortController()
  const pending = driver.type('aborted', ac.signal)
  ac.abort()
  await assert.rejects(pending)
  assert.equal(env.copied.size, 0)

  const { env: env2, driver: driver2, clipboard: cb2 } = fixture()
  const origWrite = cb2.write
  cb2.write = async (value) => {
    env2.active = 0
    return origWrite(value)
  }
  await assert.rejects(driver2.type('switched', new AbortController().signal), /取消输入/)
  assert.equal(env2.text(), 'prior')

  const { env: env3, driver: driver3, clipboard: cb3 } = fixture()
  const ac3 = new AbortController()
  const origWrite3 = cb3.write
  cb3.write = async (value) => {
    await origWrite3(value)
    setTimeout(() => ac3.abort(), 10)
  }
  await assert.rejects(driver3.type('abort-mid-paste', ac3.signal))
  assert.equal(env3.text(), 'prior')
})

test('X11 types after somebody copied text in any app, and brings its format back', async () => {
  await Promise.all(
    Object.entries(apps).map(async ([app, names]) => {
      const { env, driver } = fixture()
      env.copy(names, `Copied in ${app}`)
      const before = env.copied
      await driver.type('typed', new AbortController().signal)
      assert.deepEqual(env.events, paste, app)
      assert.equal(env.text(), `Copied in ${app}`)
      const formatted = names.filter((name) => /html/.test(name))
      assert.deepEqual([...env.copied.keys()].sort(), [...formatted, ...typed].sort(), app)
      for (const name of formatted) assert.equal(env.copied.get(name), before.get(name), app)
      // Fetching a name such as DELETE would change something in the other app.
      assert.deepEqual(env.fetched.sort(), formatted.sort(), app)
    }),
  )
})

test('X11 does not type when that would lose a picture, files or a password', async () => {
  for (const [what, names] of Object.entries(tooMuch)) {
    const { env, driver } = fixture()
    env.copy(names)
    const before = new Map(env.copied)
    await assert.rejects(driver.type('blocked', new AbortController().signal), /图片、文件/, what)
    assert.deepEqual(env.copied, before, what)
    assert.deepEqual([env.events, env.copies, env.fetched], [[], [], []], what)
  }
})

test('X11 gives a busy app time to fetch the text before the old text comes back', async () => {
  const { env, driver, api } = fixture()
  let pressed
  const key = api.key
  api.key = (...event) => {
    pressed = performance.now()
    key(...event)
  }
  await driver.type('typed', new AbortController().signal)
  assert.ok(env.copies[1].at - pressed > 590, `${env.copies[1].at - pressed} ms`)

  // The same after a stop. The next text waits, so it does not take this one for a copied text.
  const stop = new AbortController()
  const stopped = driver.type('stopped', stop.signal)
  setTimeout(() => stop.abort(), 30)
  await new Promise((done) => setTimeout(done, 60))
  assert.equal(env.text(), 'stopped')
  await Promise.all([assert.rejects(stopped), driver.type('next', new AbortController().signal)])
  assert.deepEqual(
    env.copies.slice(2).map(({ text }) => text),
    ['stopped', 'prior', 'next', 'prior'],
  )

  // What somebody copies in the meantime stays.
  const typing = driver.type('typed', new AbortController().signal)
  setTimeout(() => env.copy(typed, 'copied meanwhile'), 60)
  await typing
  assert.equal(env.text(), 'copied meanwhile')

  // With nothing copied before, the text stays as long.
  env.copied.clear()
  const first = driver.type('first', new AbortController().signal)
  await new Promise((done) => setTimeout(done, 450))
  assert.equal(env.text(), 'first')
  await first
  assert.equal(env.copied.size, 0)
})

test('X11 checks the speech approval after clipboard writes even if the window is unchanged', async () => {
  const { driver, env, clipboard } = fixture()
  let revoked = false
  const write = clipboard.write
  clipboard.write = async (value) => {
    await write(value)
    revoked = true
  }
  const assertFocus = () => {
    if (revoked) throw Error('voice takeover')
  }
  await assert.rejects(driver.type('obsolete', new AbortController().signal, assertFocus), /voice takeover/)
  assert.equal(env.active, 42)
  assert.deepEqual(env.events, [])
  assert.equal(env.text(), 'prior')
})
