import { createRequire } from 'node:module'
import { delay, keys } from '../src/actions.mjs'

const keyNames = {
  primary: 'Control_L',
  shift: 'Shift_L',
  enter: 'Return',
  tab: 'Tab',
  escape: 'Escape',
  space: 'space',
  backspace: 'BackSpace',
  delete: 'Delete',
  home: 'Home',
  end: 'End',
  left: 'Left',
  right: 'Right',
  up: 'Up',
  down: 'Down',
  pageup: 'Page_Up',
  pagedown: 'Page_Down',
}

const modifierNames = ['Control_L', 'Control_R', 'Shift_L', 'Shift_R', 'Alt_L', 'Alt_R', 'Super_L', 'Super_R']
const inputError = 'X11 未接受输入，请检查窗口和权限'

// The names under which X11 apps ask for text. Electron's writeText() uses the
// same ones, but also takes the primary selection, which is the highlighted text.
// A GTK app then drops its highlight, and a paste adds to it instead of replacing it.
const textNames = ['text/plain', 'text/plain;charset=utf-8', 'UTF8_STRING', 'STRING', 'TEXT']
const byName = (name) => `electron application/osclipboard;format="${name}"`
const named = (text) => Object.fromEntries(textNames.map((name) => [byName(name), text]))

// Electron lists every name under which an app offers what was copied. These hold the
// same plain text, or only describe the clipboard and the place the text comes from.
const plainNames = new Set([
  ...['text/plain', 'UTF8_STRING', 'STRING', 'TEXT', 'COMPOUND_TEXT', 'C_STRING'],
  ...['TARGETS', 'MULTIPLE', 'TIMESTAMP', 'SAVE_TARGETS', 'DELETE', 'INCR', 'INSERT_SELECTION', 'INSERT_PROPERTY'],
  ...['LENGTH', 'LIST_LENGTH', 'CHARACTER_POSITION', 'LINE_NUMBER', 'COLUMN_NUMBER', 'FILE_NAME', 'ATOM', 'INTEGER'],
  ...['HOST_NAME', 'HOSTNAME', 'IP_ADDRESS', 'OWNER_OS', 'USER', 'CLASS', 'NAME', 'CLIENT_WINDOW'],
  ...['GTK_TEXT_BUFFER_CONTENTS', 'application/x-gtk-text-buffer-rich-text'],
  ...['chromium/x-internal-source-rfh-token', 'chromium/x-source-url', 'text/x-moz-url-priv'],
])
// Text with its format, from a web page or an app made like one, and from Vim.
const formattedNames = new Set([
  ...['text/html', 'text/_moz_htmlcontext', 'text/_moz_htmlinfo', 'chromium/x-web-custom-data'],
  ...['_VIM_TEXT', '_VIMENC_TEXT'],
])

// How long an app has to fetch the text after the paste key, in ms. A busy one takes
// longer. Without that time it would paste what was copied before, or nothing.
const PASTE = 170
const SLOW_PASTE = 600

function x11Api() {
  if (!process.env.DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland')
    throw Error('桌面控制需要 X11 会话。请注销，若登录界面有 X11（Xorg）选项请选择它，或改用 Xfce 等桌面。练习画布在这里也能用。')
  const koffi = createRequire(import.meta.url)('koffi')
  const x = koffi.load('libX11.so.6')
  const test = koffi.load('libXtst.so.6')
  const open = x.func('void *XOpenDisplay(const char *)')
  const close = x.func('int XCloseDisplay(void *)')
  const sync = x.func('int XSync(void *, int)')
  const symbol = x.func('unsigned long XStringToKeysym(const char *)')
  const code = x.func('unsigned char XKeysymToKeycode(void *, unsigned long)')
  const pointer = x.func(
    'int XQueryPointer(void *, unsigned long, _Out_ unsigned long *, _Out_ unsigned long *, _Out_ int *, _Out_ int *, _Out_ int *, _Out_ int *, _Out_ unsigned int *)',
  )
  const keymap = x.func('int XQueryKeymap(void *, void *)')
  const rootWindow = x.func('unsigned long XDefaultRootWindow(void *)')
  const getFocus = x.func('int XGetInputFocus(void *, _Out_ unsigned long *, _Out_ int *)')
  const setFocus = x.func('int XSetInputFocus(void *, unsigned long, int, unsigned long)')
  const move = test.func('int XTestFakeMotionEvent(void *, int, int, int, unsigned long)')
  const button = test.func('int XTestFakeButtonEvent(void *, unsigned int, int, unsigned long)')
  const keyboard = test.func('int XTestFakeKeyEvent(void *, unsigned int, int, unsigned long)')
  const connection = open(null)
  if (!connection) throw Error('无法连接 X11 显示器')
  const root = rootWindow(connection)
  const flush = () => sync(connection, 0)
  return {
    close: () => close(connection),
    flush,
    scanCode: (name) => code(connection, symbol(keyNames[name] ?? name)),
    foreground() {
      const id = [0]
      getFocus(connection, id, [0])
      return Number(id[0])
    },
    activate(id) {
      setFocus(connection, id, 2, 0)
      flush()
    },
    pointer() {
      const buttons = [0],
        px = [0],
        py = [0]
      pointer(connection, root, [0], [0], px, py, [0], [0], buttons)
      return { x: px[0], y: py[0], buttons: (buttons[0] >> 8) & 31 }
    },
    keymap() {
      const bits = Buffer.alloc(32)
      keymap(connection, bits)
      return bits
    },
    move(xPos, yPos) {
      move(connection, -1, xPos, yPos, 0)
      flush()
    },
    button(which, down) {
      button(connection, which, Number(down), 0)
    },
    key(keyCode, down) {
      keyboard(connection, keyCode, Number(down), 0)
    },
  }
}

function keyDown(bits, code) {
  return Boolean(code && bits[code >> 3] & (1 << (code & 7)))
}

// All X coordinates here are physical pixels. The driver converts Electron DIPs
// at the boundary. This backend intentionally supports one X screen only.
export function openX11({ clipboard, ClipboardItem }, display, api = x11Api()) {
  let closed = false
  let held = null
  let restored = Promise.resolve()
  const scale = display.scaleFactor
  const escape = api.scanCode('escape')
  const modifiers = modifierNames.map((name) => api.scanCode(name)).filter(Boolean)

  const available = () => {
    if (closed) throw Error(inputError)
    const bits = api.keymap()
    if (keyDown(bits, escape) || modifiers.some((c) => keyDown(bits, c))) throw Error(inputError)
  }

  // XGetInputFocus can return None (0) or PointerRoot (1) instead of a window.
  const validWindow = (id) => Number.isInteger(id) && id > 1 && id <= 0xffffffff
  const foreground = () => {
    if (closed) return null
    const id = api.foreground()
    return validWindow(id) ? id : null
  }

  function sendKey(name) {
    available()
    const codes = name.split('+').map((part) => api.scanCode(part))
    if (codes.some((c) => !c)) throw Error('当前键盘布局不支持此快捷键')
    try {
      for (const c of codes) api.key(c, true)
    } finally {
      for (const c of codes.reverse()) api.key(c, false)
      api.flush()
    }
  }

  function button(which, down) {
    const kind = which === 'right' ? 'right' : 'left'
    const btn = kind === 'right' ? 3 : 1
    if (down) {
      available()
      if (held || (api.pointer().buttons & 7)) throw Error('请先松开鼠标按键')
      api.button(btn, true)
      held = kind
      api.flush()
    } else if (held === kind) {
      held = null
      api.button(btn, false)
      api.flush()
    }
  }

  // What was copied, ready to be written again. Don't destroy pictures, files or anything unknown.
  async function copied() {
    const kept = {}
    const formats = (await clipboard.read()).flatMap((item) =>
      item.types.map((type) => {
        const name = /^electron application\/osclipboard;format="(.+)"$/s.exec(type)?.[1] ?? type
        return { item, type, name, kind: name.replace(/;.*$/s, '') }
      }),
    )
    if (formats.some(({ kind }) => !plainNames.has(kind) && !formattedNames.has(kind))) {
      throw Error('现在输入会丢失你复制的内容，例如图片、文件或文档的一部分。请先复制一段纯文本，再试一次。')
    }
    for (const { item, type, name, kind } of formats) {
      if (formattedNames.has(kind)) kept[byName(name)] = await item.getType(type)
    }
    const text = await clipboard.readText()
    if (text) Object.assign(kept, named(text))
    return Object.keys(kept).length ? kept : null
  }

  async function restore(text, before, pasted) {
    if (pasted) await new Promise((done) => setTimeout(done, pasted + SLOW_PASTE - performance.now()))
    if ((await clipboard.readText()) !== text) return // Something else was copied in the meantime.
    if (before) await clipboard.write([new ClipboardItem(before)])
    else clipboard.clear()
  }

  return {
    foreground,
    activate(id) {
      if (closed || !validWindow(id)) throw Error('无法确认目标窗口，已取消输入')
      api.activate(id)
    },
    sample() {
      if (closed) throw Error(inputError)
      const { x, y, buttons } = api.pointer()
      // Never return, retain or log typed keys. Only active input and Esc matter.
      const bits = api.keymap()
      const esc = keyDown(bits, escape)
      return {
        x: Math.round(x / scale),
        y: Math.round(y / scale),
        esc,
        typing: bits.some((v) => v !== 0),
        buttons,
      }
    },
    move(pos) {
      available()
      api.move(Math.round(pos.x * scale), Math.round(pos.y * scale))
    },
    button,
    wheel(dy) {
      available()
      for (let i = 0; i < Math.max(1, Math.round(Math.abs(dy) / 90)); i++) {
        api.button(dy > 0 ? 5 : 4, true)
        api.button(dy > 0 ? 5 : 4, false)
      }
      api.flush()
    },
    key(name) {
      if (!keys.has(name)) throw Error('不支持这个按键组合')
      if (!foreground()) throw Error('无法确认目标窗口，已取消输入')
      sendKey(name)
    },
    async type(text, signal, assertFocus) {
      available()
      const target = foreground()
      if (!target) throw Error('无法确认目标窗口，已取消输入')
      // XTest has no Unicode input method, so the text goes through the clipboard.
      await restored.catch(() => {}) // A step that was stopped still has to put its part back.
      const before = await copied()
      signal.throwIfAborted()
      await clipboard.write([new ClipboardItem(named(text))])
      let pasted = 0
      try {
        signal.throwIfAborted()
        if (foreground() !== target) throw Error('无法确认目标窗口，已取消输入')
        // A new utterance can revoke approval even when the window hasn't changed.
        assertFocus?.()
        sendKey('primary+v')
        pasted = performance.now()
        await delay(PASTE, signal)
      } finally {
        restored = restore(text, before, pasted)
        await restored
      }
    },
    close() {
      if (closed) return
      try {
        if (held) button(held, false)
      } finally {
        closed = true
        api.close()
      }
    },
  }
}
