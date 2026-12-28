import { createRequire } from 'node:module'
import { delay, keys } from '../src/actions.mjs'

const GUI_THREAD_INFO_SIZE = 72 // Win64 GUITHREADINFO
const MOVE_POINT_SIZE = 24 // Win64 MOUSEMOVEPOINT
const MOVE_POINTS = 64 // the most that Windows keeps
const GWL_STYLE = -16
const ES_PASSWORD = 0x20

export const SM_XVIRTUALSCREEN = 76
export const SM_YVIRTUALSCREEN = 77
export const SM_CXVIRTUALSCREEN = 78
export const SM_CYVIRTUALSCREEN = 79

export function readGuiFocus(guiThread, gui = Buffer.alloc(GUI_THREAD_INFO_SIZE)) {
  gui.fill(0)
  gui.writeUInt32LE(GUI_THREAD_INFO_SIZE, 0)
  return guiThread(0, gui) ? gui.readBigUInt64LE(16) : null
}

// All monitors together, in physical pixels. The origin is negative when a
// monitor stands to the left of or above the primary one.
export function readVirtualScreen(metric) {
  if (typeof metric !== 'function') return null
  const [left, top, width, height] = [
    SM_XVIRTUALSCREEN,
    SM_YVIRTUALSCREEN,
    SM_CXVIRTUALSCREEN,
    SM_CYVIRTUALSCREEN,
  ].map((index) => metric(index))
  if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null
  return { left, top, width, height }
}

// SendInput takes absolute positions as 0 to 65535 across that area.
export function virtualMousePoint(x, y, bounds) {
  if (!bounds || !Number.isFinite(x) || !Number.isFinite(y)) return null
  const { left, top, width, height } = bounds
  if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return null
  const normal = (offset, size) =>
    size <= 1 ? 0 : Math.max(0, Math.min(65535, Math.round((offset * 65535) / (size - 1))))
  return { dx: normal(x - left, width), dy: normal(y - top, height) }
}

// Bind only when opening desktop control on Windows. The practice canvas and
// other operating systems never load user32 or look up any of these symbols.
function user32() {
  if (process.platform !== 'win32' || !['x64', 'arm64'].includes(process.arch))
    throw Error('此系统暂不支持控制桌面')
  const koffi = createRequire(import.meta.url)('koffi')
  const lib = koffi.load('user32.dll')
  const owner = lib.func('uint32_t GetWindowThreadProcessId(uintptr_t, _Out_ uint32_t *)')
  const lastInput = lib.func('int GetLastInputInfo(void *)')
  const guiThread = lib.func('int GetGUIThreadInfo(uint32_t, void *)')
  const className = lib.func('int GetClassNameW(uintptr_t, void *, int)')
  const style = lib.func('int GetWindowLongW(uintptr_t, int)')
  const cursorPos = lib.func('int GetCursorPos(void *)')
  const history = lib.func('int GetMouseMovePointsEx(uint32_t, void *, void *, int, uint32_t)')
  const ask = lib.func('intptr_t SendMessageTimeoutW(uintptr_t, uint32_t, uintptr_t, void *, uint32_t, uint32_t, void *)')
  const front = lib.func('int SetForegroundWindow(uintptr_t)')
  const gui = Buffer.alloc(GUI_THREAD_INFO_SIZE)
  const name = Buffer.alloc(512)
  const spot = Buffer.alloc(8)
  const from = Buffer.alloc(MOVE_POINT_SIZE)
  const points = Buffer.alloc(MOVE_POINT_SIZE * MOVE_POINTS)
  const info = Buffer.alloc(8)
  info.writeUInt32LE(info.length)
  return {
    current: lib.func('uintptr_t GetForegroundWindow()'),
    // Not on this thread: Windows would tell the pill right inside this call that it loses the keyboard.
    // JavaScript would answer on the small stack of koffi, and when it needs memory there, the app ends.
    activate: (hwnd) =>
      new Promise((resolve, reject) => front.async(hwnd, (error, done) => (error ? reject(error) : resolve(done)))),
    state: lib.func('int16_t GetAsyncKeyState(int)'),
    cursor: lib.func('int SetCursorPos(int, int)'),
    metric: lib.func('int GetSystemMetrics(int)'),
    send: lib.func('uint32_t SendInput(uint32_t, const void *, int)'),
    // Put text where the cursor is, as pasting does, but without the clipboard. It can be undone.
    insert(hwnd, text) {
      return Boolean(
        ask(hwnd, EM_REPLACESEL, 1, Buffer.from(text + '\0', 'utf16le'), SMTO_WAIT, 2000, Buffer.alloc(8)),
      )
    },
    kind: (hwnd) => name.toString('utf16le', 0, className(hwnd, name, name.length / 2) * 2),
    style: (hwnd) => style(hwnd, GWL_STYLE),
    // Both coordinates as one number, only to see whether the pointer has moved.
    pointer: () => (cursorPos(spot), spot.readBigInt64LE()),
    // Whether the mouse moved at this time. A hand that rests on it often moves
    // it by less than a pixel, and then the pointer stays where it is.
    moved(tick) {
      cursorPos(spot)
      from.writeInt32LE(spot.readInt32LE(0) & 0xffff, 0)
      from.writeInt32LE(spot.readInt32LE(4) & 0xffff, 4)
      const found = history(MOVE_POINT_SIZE, from, points, MOVE_POINTS, 1)
      for (let i = 0; i < found; i++) if (points.readUInt32LE(i * MOVE_POINT_SIZE + 8) === tick) return true
      return false
    },
    owner(hwnd) {
      const pid = [0]
      return owner(hwnd, pid) ? pid[0] : 0
    },
    focus() {
      return readGuiFocus(guiThread, gui)
    },
    lastInput() {
      if (!lastInput(info)) throw Error('无法监测本机输入，已停止控制')
      return info.readUInt32LE(4)
    },
  }
}

const vk = {
  primary: 0x11,
  shift: 0x10,
  backspace: 0x08,
  tab: 0x09,
  enter: 0x0d,
  escape: 0x1b,
  space: 0x20,
  pageup: 0x21,
  pagedown: 0x22,
  end: 0x23,
  home: 0x24,
  left: 0x25,
  up: 0x26,
  right: 0x27,
  down: 0x28,
  delete: 0x2e,
}
const modifiers = [vk.shift, vk.primary, 0x12, 0x5b, 0x5c]
const KEY_UP = 2,
  UNICODE = 4,
  EXTENDED_KEY = 1
const MOUSE_MOVE = 1,
  LEFT_DOWN = 2,
  LEFT_UP = 4,
  RIGHT_DOWN = 8,
  RIGHT_UP = 16,
  WHEEL = 0x800,
  VIRTUAL_DESK = 0x4000,
  ABSOLUTE = 0x8000
const MOVE_VIRTUAL = MOUSE_MOVE | ABSOLUTE | VIRTUAL_DESK
const inputError = 'Windows 未接受输入，请检查窗口和权限'
const keyError = '检测到手动按键，已取消输入'
const SYNTHETIC_GRACE_MS = 50
// Windows tells when the last input was, but not what it was. For a press on a
// mouse button this time changes a little before the button shows as down. So
// the mouse, a button or Esc gets this long to explain a new time. If nothing
// does, it was a key.
const EXPLAIN_MS = 30
const EM_REPLACESEL = 0x00c2
// SMTO_BLOCK and SMTO_ABORTIFHUNG: no message for a window of FreeDive comes in while this waits.
const SMTO_WAIT = 1 | 2
const NOTEPAD_FIELD = 'RichEditD2DPT'

// Win64 INPUT is 40 bytes. The first DWORD identifies the event type and
// the union begins at byte 8. Leave time and dwExtraInfo at the system defaults.
const INPUT_SIZE = 40
function keyboard(code, flags = 0, scan = 0) {
  const packet = Buffer.alloc(INPUT_SIZE)
  packet.writeUInt32LE(1)
  packet.writeUInt16LE(code, 8)
  packet.writeUInt16LE(scan, 10)
  packet.writeUInt32LE(flags, 12)
  return packet
}

function mouse(flags, delta = 0, dx = 0, dy = 0) {
  const packet = Buffer.alloc(INPUT_SIZE)
  packet.writeInt32LE(dx, 8)
  packet.writeInt32LE(dy, 12)
  packet.writeInt32LE(delta, 16)
  packet.writeUInt32LE(flags, 20)
  return packet
}

export function openWindows({ screen }, _display, api = user32(), now = () => performance.now()) {
  let held = null
  let closed = false
  let seen // the pointer, its buttons and Esc at the last look
  let last = api.lastInput()
  let pendingSynthetic = false
  let syntheticUntil = 0
  let doubt = null // an input that nothing explains yet
  let explainedUntil = -Infinity
  let typed = 0 // keys of the person so far
  let reported = 0 // how many of them sample() has told
  const down = (code) => Boolean(api.state(code) & 0x8000)
  const available = () => {
    if (closed || modifiers.some(down) || down(vk.escape)) throw Error(inputError)
  }
  const consumeSynthetic = (tick) => {
    if (!pendingSynthetic) return false
    if (now() > syntheticUntil) {
      pendingSynthetic = false
      return false
    }
    if (tick === last) return false
    pendingSynthetic = false
    last = tick
    return true
  }
  const syncAfterSend = (before) => {
    const after = api.lastInput()
    if (after !== before) {
      last = after
      pendingSynthetic = false
    } else {
      // SendInput updates GetLastInputInfo asynchronously on the Raw Input Thread.
      // Allow the first delayed tick bump within a short window without self-takeover.
      pendingSynthetic = true
      syntheticUntil = now() + SYNTHETIC_GRACE_MS
    }
  }
  const read = () => ({
    pointer: api.pointer(),
    buttons: Number(down(1)) | (Number(down(2)) << 1) | (Number(down(4)) << 2),
    esc: down(vk.escape),
  })
  const explain = () => {
    doubt = null
    explainedUntil = now() + EXPLAIN_MS
  }
  // Only sample aggregate interaction time, Esc, and the pointer with its buttons.
  // No keyboard hooks, key histories or clipboard access.
  const look = () => {
    const tick = api.lastInput()
    const current = read()
    const at = now()
    consumeSynthetic(tick)
    if (doubt && !doubt.mixed && api.moved(doubt.tick)) doubt = null
    if (!seen || current.esc || Object.keys(seen).some((k) => current[k] !== seen[k])) explain()
    else if (doubt) {
      if (++doubt.looks > 1 && at - doubt.since >= EXPLAIN_MS) {
        doubt = null
        typed++
      }
    } else if (tick !== last && at >= explainedUntil && !api.moved(tick)) doubt = { tick, since: at, looks: 0 }
    last = tick
    seen = current
    return current
  }
  // Whether every input so far has an explanation. It fails if one was a key.
  const clear = (known = reported) => {
    look()
    if (typed !== known) throw Error(keyError)
    return !doubt
  }
  async function settle(signal, known = reported) {
    while (!clear(known)) await delay(8, signal)
  }
  const windowId = (hwnd) => {
    const pid = hwnd && api.owner(hwnd)
    return pid && pid !== process.pid ? String(hwnd) + ':' + pid : null
  }
  const foreground = () => (closed ? null : windowId(api.current()))
  const guardFocus = (target, child) => {
    available()
    // GetGUIThreadInfo returns hwndFocus === 0n on success for UWP/WinUI/Terminal
    // and top-level windows without a child focus handle; null means the call failed.
    if (!target || child == null || foreground() !== target || api.focus() !== child)
      throw Error('无法确认目标窗口，已取消输入')
  }

  function send(packets, kind, heldAfter = held) {
    const typing = kind === 'text' || kind === 'shortcut'
    const count = packets.length
    const data = Buffer.concat(packets)
    // The last look before typing. An input in doubt could be a key.
    if (typing && !clear()) {
      if (kind === 'text') return false
      throw Error(keyError)
    }
    if (!typing) look()
    const before = last
    const sent = api.send(count, data, INPUT_SIZE)
    if (sent !== count) {
      // Only release keys whose down event reached the system. Never replay
      // any part of a failed batch or retry with different privileges.
      if (sent > 0 && sent < count) {
        const releases =
          kind === 'shortcut' ? packets.slice(-Math.min(sent, count - sent)) : sent % 2 ? [packets[sent]] : []
        if (releases.length) api.send(releases.length, Buffer.concat(releases), INPUT_SIZE)
      }
      if (sent > 0) syncAfterSend(before)
      throw Error(inputError)
    }
    held = heldAfter
    syncAfterSend(before)
    if (typing) return true
    // FreeDive's own moves and presses must not explain a key of the person.
    seen = read()
    if (doubt?.tick === last) doubt.mixed = true
  }

  function button(which, pressed) {
    const right = which === 'right'
    if (pressed) {
      available()
      if (held || down(1) || down(2) || down(4)) throw Error('请先松开鼠标按键')
      send([mouse(right ? RIGHT_DOWN : LEFT_DOWN)], 'mouse', which)
    } else if (held === which) {
      send([mouse(right ? RIGHT_UP : LEFT_UP)], 'mouse', null)
    }
  }

  return {
    foreground,
    focus: () => (closed ? null : api.focus()),
    // The password fields of Windows itself. Browsers and new apps draw their own.
    secure() {
      const field = !closed && api.focus()
      return !!field && /edit/i.test(api.kind(field)) && !!(api.style(field) & ES_PASSWORD)
    },
    async activate(target) {
      const hwnd = BigInt(target.split(':')[0])
      // A stale window handle can be reused by a different process.
      if (closed || windowId(hwnd) !== target || (foreground() !== target && !(await api.activate(hwnd))))
        throw Error('无法确认目标窗口，已取消输入')
      // Control.restore also waits for an exact foreground match before typing.
    },
    sample() {
      if (closed) throw Error(inputError)
      const { x, y } = screen.getCursorScreenPoint()
      const { esc, buttons } = look()
      const typing = typed !== reported
      reported = typed
      return { x, y, esc, buttons, typing }
    },
    settle,
    // A click, tap, scroll or key that went to FreeDive's own window.
    own() {
      last = api.lastInput()
      explain()
    },
    move(pos) {
      available()
      const { x, y } = screen.dipToScreenPoint(pos)
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error(inputError)
      const mapped = virtualMousePoint(x, y, readVirtualScreen(api.metric))
      if (mapped) {
        // Real move events, unlike SetCursorPos: programs see the drag while the
        // controller holds the button, also across monitors of different scale.
        send([mouse(MOVE_VIRTUAL, 0, mapped.dx, mapped.dy)], 'mouse')
        return
      }
      look()
      const before = last
      if (!api.cursor(x, y)) throw Error(inputError)
      const after = api.lastInput()
      if (after !== before) {
        last = after
        pendingSynthetic = false
      }
      seen = read()
    },
    button,
    wheel(dy) {
      available()
      const detents = -Math.sign(dy) * Math.max(1, Math.round(Math.abs(dy) / 90))
      send([mouse(WHEEL, 120 * detents)])
    },
    key(name) {
      if (!keys.has(name)) throw Error('不支持这个按键组合')
      const codes = name.split('+').map((part) => vk[part] ?? part.toUpperCase().charCodeAt(0))
      const event = (code, flags) => keyboard(code, flags | (code >= 0x21 && code <= 0x2e ? EXTENDED_KEY : 0))
      const press = codes.map((code) => event(code, 0))
      const release = codes.reverse().map((code) => event(code, KEY_UP))
      guardFocus(foreground(), api.focus())
      send([...press, ...release], 'shortcut')
    },
    async type(text, signal, assertFocus) {
      const target = foreground()
      const child = api.focus()
      // Notepad on Windows 11 mixes up letters that arrive one by one, because
      // its spell check works in between. It takes the whole text in one piece.
      const whole = child && api.kind(child) === NOTEPAD_FIELD
      const chars = Array.from(text)
      const known = reported
      const ready = async () => {
        await settle(signal, known)
        signal.throwIfAborted()
        guardFocus(target, child)
        assertFocus?.()
      }
      if (whole) {
        do await ready()
        while (!clear(known))
        if (!api.insert(child, text)) throw Error(inputError)
        return
      }
      for (let i = 0; i < chars.length; i += 12) {
        // Split on code points, then send UTF-16 units as paired VK_PACKET events.
        const chunk = chars.slice(i, i + 12).join('')
        const units = Array.from({ length: chunk.length }, (_, j) => chunk.charCodeAt(j))
        const packets = units.flatMap((unit) => [keyboard(0, UNICODE, unit), keyboard(0, UNICODE | KEY_UP, unit)])
        do await ready()
        while (!send(packets, 'text'))
        if (i + 12 < chars.length) await delay(18, signal)
      }
    },
    close() {
      if (closed) return
      closed = true
      if (held) {
        const current = held
        held = null
        try {
          send([mouse(current === 'right' ? RIGHT_UP : LEFT_UP)], 'mouse', null)
        } catch {
          // Best-effort release during teardown; UIPI can reject SendInput.
        }
      }
    },
  }
}
