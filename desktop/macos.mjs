import { createRequire } from 'node:module'
import { delay, keys } from '../src/actions.mjs'

// US key positions. Letters are a fallback only: shortcuts look up the current
// layout first, because AZERTY puts A where QWERTY has Q (Command+A would quit).
const codes = {
  ...Object.fromEntries([...'asdfhgzxcv'].map((c, i) => [c, i])),
  ...Object.fromEntries([...'bqweryt123465'].map((c, i) => [c, i + 11])),
  9: 25,
  7: 26,
  8: 28,
  0: 29,
  o: 31,
  u: 32,
  i: 34,
  p: 35,
  l: 37,
  j: 38,
  k: 40,
  n: 45,
  m: 46,
  enter: 36,
  tab: 48,
  space: 49,
  backspace: 51,
  escape: 53,
  home: 115,
  pageup: 116,
  delete: 117,
  end: 119,
  pagedown: 121,
  left: 123,
  right: 124,
  down: 125,
  up: 126,
}
const modifiers = [54, 55, 56, 58, 59, 60, 61, 62]
const inputError = 'Mac 未接受输入，请检查窗口和权限'

// Use private synthetic events at the session tap. The HID activity poll sees
// only input presence, pointer position and Esc. No persistent global key hook.
function macApi({ systemPreferences }) {
  if (process.platform !== 'darwin') throw Error('此系统暂不支持控制桌面')
  const koffi = createRequire(import.meta.url)('koffi')
  const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics')
  const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
  koffi.load('/System/Library/Frameworks/AppKit.framework/AppKit')
  const objc = koffi.load('/usr/lib/libobjc.A.dylib')
  const point = koffi.struct({ x: 'double', y: 'double' })
  const release = cf.func('void CFRelease(void *)')
  const source = cg.func('void *CGEventSourceCreate(int)')(-1)
  if (!source) throw Error('无法创建控制事件源')
  const mouse = cg.func('CGEventCreateMouseEvent', 'void *', ['void *', 'uint32_t', point, 'uint32_t'])
  const keyboard = cg.func('void *CGEventCreateKeyboardEvent(void *, uint16_t, bool)')
  const unicode = cg.func('void CGEventKeyboardSetUnicodeString(void *, size_t, const void *)')
  const setFlags = cg.func('void CGEventSetFlags(void *, uint64_t)')
  const setValue = cg.func('void CGEventSetIntegerValueField(void *, uint32_t, int64_t)')
  const wheel = cg.func(
    'void *CGEventCreateScrollWheelEvent2(void *, uint32_t, uint32_t, int32_t, int32_t, int32_t)',
  )
  const post = cg.func('void CGEventPost(uint32_t, void *)')
  const pressed = cg.func('bool CGEventSourceKeyState(int, uint16_t)')
  const held = cg.func('bool CGEventSourceButtonState(int, uint32_t)')
  const counter = cg.func('uint32_t CGEventSourceCounterForEventType(int, uint32_t)')
  const cls = objc.func('void *objc_getClass(const char *)')
  const sel = objc.func('void *sel_registerName(const char *)')
  const object = objc.func('objc_msgSend', 'void *', ['void *', 'void *'])
  const pid = objc.func('objc_msgSend', 'int', ['void *', 'void *'])
  const boolMsg = objc.func('objc_msgSend', 'bool', ['void *', 'void *'])
  const lookup = objc.func('objc_msgSend', 'void *', ['void *', 'void *', 'int'])
  const activate = objc.func('objc_msgSend', 'bool', ['void *', 'void *', 'unsigned long'])
  const windowAt = objc.func('objc_msgSend', 'long', ['void *', 'void *', point, 'long'])
  const policy = objc.func('objc_msgSend', 'long', ['void *', 'void *'])
  const workspace = object(cls('NSWorkspace'), sel('sharedWorkspace'))
  const runningApp = cls('NSRunningApplication')
  const frontSel = sel('frontmostApplication')
  const pidSel = sel('processIdentifier')
  const terminatedSel = sel('isTerminated')
  const lookupSel = sel('runningApplicationWithProcessIdentifier:')
  const activateSel = sel('activateWithOptions:')
  const policySel = sel('activationPolicy')
  const windows = cls('NSWindow')
  const windowAtSel = sel('windowNumberAtPoint:belowWindowWithWindowNumber:')
  const keyFor = layoutLookup(koffi, cf, release)
  let secure
  try {
    const carbon = koffi.load('/System/Library/Frameworks/Carbon.framework/Carbon')
    secure = carbon.func('bool IsSecureEventInputEnabled()')
  } catch {} // The words on the screen still tell where a password goes.
  return {
    trusted: (prompt) => systemPreferences.isTrustedAccessibilityClient(prompt),
    secure,
    close() {
      release(source)
      keyFor.close()
    },
    keyFor,
    foreground() {
      const current = workspace && object(workspace, frontSel)
      return (current && pid(current, pidSel)) || 0
    },
    exists(id) {
      const target = runningApp && lookup(runningApp, lookupSel, id)
      return Boolean(target && !boolMsg(target, terminatedSel))
    },
    activate(id) {
      const target = runningApp && lookup(runningApp, lookupSel, id)
      return Boolean(target && !boolMsg(target, terminatedSel) && activate(target, activateSel, 2))
    },
    /** An app with a symbol in the Dock and a menu bar of its own. */
    regular(id) {
      const target = runningApp && lookup(runningApp, lookupSel, id)
      return Boolean(target && policy(target, policySel) === 0)
    },
    windows: () => windowList(koffi, cg, cf, release),
    windowAt: (pos) => windowAt(windows, windowAtSel, pos, 0),
    // Read physical key downs from HID, independently of the private event source above.
    counter: () => counter(1, 10),
    pressed: (code) => pressed(1, code),
    held: (btn) => held(1, btn),
    ...eventsOf({ source, mouse, wheel, keyboard, unicode, setFlags, setValue, post, release }),
  }
}

/** Sends pointer and key events. */
export function eventsOf({ source, mouse, wheel, keyboard, unicode, setFlags, setValue, post, release }) {
  // A new event holds down the keys that the last event of this source held down: right after
  // Command+S a click would be a Command click. So each event says for itself which keys are down.
  function emit(event, keys, configure) {
    if (!event) throw Error('无法生成系统事件')
    try {
      setFlags(event, keys)
      configure?.(event)
      post(1, event)
    } finally {
      release(event)
    }
  }
  return {
    move(pos, type, btn) {
      emit(mouse(source, type, pos, btn), 0)
    },
    button(type, pos, btn, count) {
      emit(mouse(source, type, pos, btn), 0, (e) => setValue(e, 1, count))
    },
    wheel(dy) {
      emit(wheel(source, 0, 1, -dy, 0, 0), 0)
    },
    key(code, down, flags) {
      emit(keyboard(source, code, down), flags)
    },
    unicode(utf16, length, down) {
      emit(keyboard(source, 0, down), 0, (e) => unicode(e, length, utf16))
    },
  }
}

// The windows on the screen from front to back: whose each one is, its layer and its size.
// Without their names, so macOS asks for no permission.
function windowList(koffi, cg, cf, release) {
  const copyList = cg.func('void *CGWindowListCopyWindowInfo(uint32_t, uint32_t)')
  const toRect = cg.func('bool CGRectMakeWithDictionaryRepresentation(void *, void *)')
  const count = cf.func('long CFArrayGetCount(void *)')
  const item = cf.func('void *CFArrayGetValueAtIndex(void *, long)')
  const entry = cf.func('void *CFDictionaryGetValue(void *, void *)')
  const toNumber = cf.func('bool CFNumberGetValue(void *, long, void *)')
  const [owner, layer, alpha, bounds] = ['OwnerPID', 'Layer', 'Alpha', 'Bounds'].map((name) =>
    koffi.decode(cg.symbol('kCGWindow' + name), 'void *'),
  )
  const data = Buffer.alloc(32)
  const number = (window, key) => {
    const value = entry(window, key)
    return value && toNumber(value, 13, data) ? data.readDoubleLE() : NaN // 13 is a double.
  }
  const list = copyList(1 | 16, 0) // Only what is on the screen, without the desktop.
  if (!list) return []
  try {
    return Array.from({ length: Number(count(list)) }, (_, i) => {
      const window = item(list, i)
      const rect = entry(window, bounds)
      const known = rect && toRect(rect, data)
      const [width, height] = known ? [data.readDoubleLE(16), data.readDoubleLE(24)] : [0, 0]
      return { app: number(window, owner), layer: number(window, layer), alpha: number(window, alpha), width, height }
    })
  } finally {
    release(list)
  }
}

/**
 * Gives the keyboard to the app right behind FreeDive. macOS lets only the app in front do that,
 * so it must happen before FreeDive hides. After that, the Finder may get the keyboard.
 */
export async function giveBack(platform, api = macApi(platform)) {
  const inFront = () => api.foreground() === process.pid
  // Not a menu, a widget, a see-through helper or the window of a small app in the menu bar.
  const normal = (w) => w.layer === 0 && w.alpha > 0 && w.width >= 50 && w.height >= 50 && api.regular(w.app)
  try {
    if (!inFront()) return
    const behind = api.windows().find((w) => w.app !== process.pid && normal(w))
    if (!behind || !api.activate(behind.app)) return
    for (let i = 0; i < 30 && inFront(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
  } finally {
    api.close()
  }
}

// Return the key code that types `char` with Command held on the current
// keyboard layout, null when no key does, or undefined when the layout is unreadable.
export function layoutLookup(koffi, cf, release) {
  let layoutKey = null
  try {
    const carbon = koffi.load('/System/Library/Frameworks/Carbon.framework/Carbon')
    const cfString = cf.func('void *CFStringCreateWithCString(void *, const char *, uint32_t)')
    const dataBytes = cf.func('const void *CFDataGetBytePtr(void *)')
    const currentLayout = carbon.func('void *TISCopyCurrentKeyboardLayoutInputSource()')
    const property = carbon.func('void *TISGetInputSourceProperty(void *, void *)')
    const keyboardType = carbon.func('uint8_t LMGetKbdType()')
    const translate = carbon.func(
      'int32_t UCKeyTranslate(const void *, uint16_t, uint16_t, uint32_t, uint32_t, uint32_t, void *, size_t, void *, void *)',
    )
    layoutKey = cfString(null, 'TISPropertyUnicodeKeyLayoutData', 0x08000100)
    const lookup = (char) => {
      const layoutSource = layoutKey && currentLayout()
      if (!layoutSource) return undefined
      try {
        const data = property(layoutSource, layoutKey)
        const layout = data && dataBytes(data)
        if (!layout) return undefined
        const type = keyboardType()
        const dead = Buffer.alloc(4),
          length = Buffer.alloc(8),
          text = Buffer.alloc(8)
        for (let code = 0; code < 128; code++) {
          dead.fill(0)
          // kUCKeyActionDisplay with the Command modifier and dead keys off.
          if (translate(layout, code, 3, 1, type, 1, dead, 4, length, text) !== 0) continue
          if (length.readBigUInt64LE() === 1n && text.toString('utf16le', 0, 2) === char) return code
        }
        return null
      } finally {
        release(layoutSource)
      }
    }
    lookup.close = () => {
      if (layoutKey) release(layoutKey)
      layoutKey = null
    }
    return lookup
  } catch {
    if (layoutKey) release(layoutKey)
    const unavailable = () => undefined
    unavailable.close = () => {}
    return unavailable
  }
}

export function openMac(platform, _display, api = macApi(platform)) {
  const { screen } = platform
  let closed = false
  let held = null
  let keysCounter = api.counter()
  // The pill opens without this permission. macOS asks when FreeDive first
  // wants to click or type, with the reason right in front of the user.
  let allowed = false
  const permit = () => {
    allowed ||= api.trusted?.(false) ?? true
    if (allowed) return
    api.trusted(true)
    throw Error('请在“隐私与安全性 → 辅助功能”中授权当前应用，然后重试')
  }
  const available = () => {
    if (closed || modifiers.some((c) => api.pressed(c)) || api.pressed(codes.escape)) throw Error(inputError)
    permit()
  }
  const foreground = () => {
    if (closed) return null
    const id = api.foreground()
    return id && id !== process.pid ? id : null
  }
  const guardFocus = (target) => {
    available()
    if (!target || foreground() !== target) throw Error('无法确认目标窗口，已取消输入')
    // Only sample() consumes the counter. Do not erase a real keystroke
    // between polls or during an injected key down/up pair.
    if (api.counter() !== keysCounter) throw Error('检测到手动按键，已取消输入')
  }

  function button(which, down, pos = screen.getCursorScreenPoint(), count = 1) {
    const right = which === 'right'
    if (down) {
      available()
      if (held || api.held(0) || api.held(1)) throw Error('请先松开鼠标按键')
      api.button(right ? 3 : 1, pos, right ? 1 : 0, count)
      held = { which, pos, count }
    } else if (held?.which === which) {
      const current = held
      held = null
      api.button(right ? 4 : 2, pos ?? current.pos, right ? 1 : 0, count ?? current.count)
    }
  }

  return {
    ready: permit,
    foreground,
    /** The number of the window that gets a click at this place. Cocoa counts from the bottom. */
    windowAt(pos) {
      const { height } = screen.getPrimaryDisplay().bounds
      return closed ? 0 : api.windowAt({ x: pos.x + 0.5, y: height - pos.y - 0.5 })
    },
    // An app has asked macOS to protect what is typed, as every password field does.
    secure: () => !closed && api.secure?.() === true,
    activate(id) {
      if (
        closed ||
        !Number.isInteger(id) ||
        id <= 0 ||
        id === process.pid ||
        !api.exists(id) ||
        (foreground() !== id && !api.activate(id))
      ) {
        throw Error('无法确认目标窗口，已取消输入')
      }
    },
    sample() {
      if (closed) throw Error(inputError)
      const pos = screen.getCursorScreenPoint()
      const esc = Boolean(api.pressed(codes.escape))
      const n = api.counter()
      const typing = n !== keysCounter && !esc
      keysCounter = n
      return {
        ...pos,
        esc,
        typing,
        buttons: Number(Boolean(api.held(0))) | (Number(Boolean(api.held(1))) << 2),
      }
    },
    move(pos, dragging) {
      available()
      const right = held?.which === 'right'
      api.move(pos, dragging ? (right ? 7 : 6) : 5, dragging && right ? 1 : 0)
      if (held) held = { ...held, pos }
    },
    button,
    wheel(dy) {
      available()
      api.wheel(dy)
    },
    key(name) {
      if (!keys.has(name)) throw Error('不支持这个按键组合')
      const last = name.split('+').at(-1)
      let code = codes[last]
      if (last.length === 1 && api.keyFor) {
        const found = api.keyFor(last)
        if (found === null) throw Error('当前键盘布局不支持此快捷键')
        if (found !== undefined) code = found
      }
      if (code == null) throw Error('不支持的 Mac 按键')
      guardFocus(foreground())
      // Tabs change with Control. Command+Tab would switch to another app.
      const primary = last === 'tab' ? 1 << 18 : 1 << 20
      const flags = (name.includes('primary+') ? primary : 0) | (name.includes('shift+') ? 1 << 17 : 0)
      try {
        api.key(code, true, flags)
      } finally {
        api.key(code, false, flags)
      }
    },
    async type(text, signal, assertFocus) {
      const target = foreground()
      // Chunk on Unicode code points, never between surrogate pairs.
      const chars = Array.from(text)
      while (chars.length) {
        signal.throwIfAborted()
        guardFocus(target)
        assertFocus?.()
        const chunk = chars.splice(0, 10).join('')
        const utf16 = Buffer.from(chunk, 'utf16le')
        try {
          api.unicode(utf16, chunk.length, true)
        } finally {
          api.unicode(utf16, chunk.length, false)
        }
        if (chars.length) await delay(18, signal)
      }
    },
    close() {
      if (closed) return
      try {
        if (held) button(held.which, false, held.pos, held.count)
      } finally {
        closed = true
        api.close()
      }
    },
  }
}
