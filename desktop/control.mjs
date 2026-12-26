import { delay, ocrTarget, toPoint, tween, visibleOnly } from '../src/actions.mjs'
import { verifyOcrClick } from './ocr.mjs'
import { viewport } from '../src/viewport.mjs'
import { openX11 } from './x11.mjs'
import { openMac } from './macos.mjs'
import { openWindows } from './windows.mjs'

function contains(rect, p) {
  return p.x >= rect.x && p.x < rect.x + rect.width && p.y >= rect.y && p.y < rect.y + rect.height
}
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
// The smallest rectangle around everything that a step with the pointer touches.
function reach(a, area) {
  const from = toPoint(a, area)
  const to = a.x2 == null ? from : toPoint({ x: a.x2, y: a.y2 }, area)
  return {
    x: Math.min(from.x, to.x),
    y: Math.min(from.y, to.y),
    width: Math.abs(from.x - to.x) + 1,
    height: Math.abs(from.y - to.y) + 1,
  }
}
// What only a person does in a window. It also gets moves that nobody made.
const personal = /^(mouse(Down|Up|Wheel)|pointer(Down|Up)|touch|rawKeyDown|key(Down|Up))/
// A hand that has just clicked in FreeDive still moves the pointer a little.
const RESTING = 40
// FreeDive moves the pointer once that hand has been still for a moment (ms),
// and does not wait longer than this for it.
const STILL = 80
const PATIENCE = 600
// On a Mac the pill's window can take a click for a moment after it was told to let it through (ms).
const GIVES_WAY = 400
// A busy computer can show a move of FreeDive late. For so long it is no hand on the mouse (ms).
const SHOWS = 1000
// A window that comes to the front this soon after a person's click or key is where that
// person works now (ms). A program needs longer to open than a window.
const BRINGS = 3000

export class Control {
  constructor(platform, panel, callbacks, adapter, os = process.platform) {
    this.panel = panel
    this.events = callbacks
    this.os = os
    this.display = platform.screen.getPrimaryDisplay()
    this.screen = platform.screen
    this.area = viewport(this.display.bounds, callbacks.region)
    this.pressed = -Infinity // when a key went down in FreeDive's own window
    this.rest = null // where the pointer was at the last click there
    this.movedAt = -Infinity // when a person last moved the mouse
    this.workedAt = -Infinity // when a person last clicked or typed in another app
    this.working = null // the window that person works in, until FreeDive does something
    const open = adapter ?? { darwin: openMac, linux: openX11, win32: openWindows }[os]
    if (!open) throw Error('此系统暂不支持控制桌面')
    this.driver = open(platform, this.display)
    try {
      this.sample = this.driver.sample()
      const id = this.driver.foreground()
      this.target = this.panelFocused(id) ? null : id
    } catch (e) {
      this.driver.close()
      throw e
    }
    this.timer = setInterval(() => {
      try {
        this.observe()
      } catch {
        callbacks.fault('无法监测本机输入，已停止控制')
      }
    }, 16)
  }

  // Does the pill have the keyboard? After a click the window manager of Linux
  // gives it to the pill, and Electron hears of it a moment later.
  panelFocused(id = this.driver.foreground()) {
    return this.panel.isFocused() || (this.os === 'linux' && !!id && id === this.panel.xid?.())
  }

  /** Where the pointer is, or null while it is on the pill or outside the work area. */
  pointer() {
    return this.onPanel(this.sample) || !contains(this.area, this.sample) ? null : this.sample
  }

  onPanel(p) {
    return this.panel.covers?.(p) ?? contains(this.panel.getBounds(), p)
  }

  /** The window that has the keyboard, or had it before the pill. */
  front() {
    const id = this.driver.foreground()
    return this.panelFocused(id) ? this.target : id
  }

  observe() {
    if (this.closed) return
    const current = this.driver.sample()
    const prior = this.sample
    this.sample = current
    const moved = distance(current, prior) > 1
    const synthetic =
      moved &&
      !!this.synthetic?.some((p) => performance.now() - p.time < SHOWS && distance(p, current) <= 2)
    if (moved && !synthetic) this.movedAt = performance.now()
    this.panel.track?.(current, { moved, ai: synthetic })
    if (current.esc && !prior.esc) {
      this.events.escape()
      return
    }
    if (current.esc) return
    const onPanel = this.onPanel(current)
    const id = this.driver.foreground()
    const inPanel = this.panelFocused(id)
    if (id && !inPanel) this.target = id
    if (this.rest && distance(current, this.rest) > RESTING) this.rest = null
    const unexpected = moved && !synthetic && !this.rest
    const down = current.buttons && !prior.buttons && !this.held
    const typing = current.typing && !inPanel
    if ((down && !onPanel) || typing) this.workedAt = performance.now()
    if (id && !inPanel && performance.now() - this.workedAt < BRINGS) this.working = id
    if (unexpected || (down && !onPanel) || typing) {
      this.events.user({ onPanel, changedFocus: (down && !onPanel) || typing })
    }
  }

  // A click, tap, scroll or key that went to FreeDive's own window, such as on
  // Approve. The driver may see the same input, and must not take it for typing.
  own(type) {
    if (this.closed || !personal.test(type)) return
    if (/keyDown/i.test(type)) this.pressed = performance.now()
    else if (type === 'keyUp') this.pressed = -Infinity
    else if (type === 'mouseUp') {
      this.rest = this.sample
      this.movedAt = performance.now()
    }
    this.driver.own?.()
  }

  assertDisplay() {
    const d = this.screen.getPrimaryDisplay()
    if (
      this.closed ||
      d.id !== this.display.id ||
      d.scaleFactor !== this.display.scaleFactor ||
      ['width', 'height', 'x', 'y'].some((k) => d.bounds[k] !== this.display.bounds[k])
    ) {
      throw Error('显示器已变化，请重新打开电脑控制')
    }
  }

  // A key that pressed Approve comes up here first, not in the other app.
  isKeyDown() {
    return performance.now() - this.pressed < 1000
  }

  async restore(signal) {
    if (!this.panelFocused()) return
    while (this.isKeyDown()) await delay(10, signal)
    const target = this.target
    if (!target) throw Error('请先切换到需要操作的窗口')
    if (this.os === 'win32') {
      // Activate while the panel still holds Win32 foreground rights; calling
      // blur() first triggers the foreground lock and rejects SetForegroundWindow.
      await this.driver.activate(target)
      // The panel hears of it a moment later. A blur() that is not needed would bring
      // the next window to the front, which may be another one.
      for (let i = 0; i < 10 && this.panel.isFocused(); i++) await delay(10, signal)
      if (this.panel.isFocused()) this.panel.blur()
    } else {
      // The pill's window covers more than the pill, and lets clicks through there once it is told
      // to. Right after blur(), a Mac would do that too late for a click that comes next.
      this.panel.pass?.()
      this.panel.blur()
      this.driver.activate(target)
    }
    // Windows gives the keyboard to the text field a moment after the window
    // comes to the front. A Mac has no focus() and says too early that the window
    // is there: a click would only bring it to the front, and not reach its text.
    const wait = this.os === 'darwin' ? 8 : 0
    let field
    let still = 0
    for (let i = 0; i < 20 + wait; i++) {
      await delay(25, signal)
      const there = !this.panel.isFocused() && this.driver.foreground() === target
      still = there ? still + 1 : 0
      if (!there) continue
      const now = this.driver.focus?.()
      if (now === field && still > wait) return
      field = now
    }
    throw Error('无法确认目标窗口，已取消输入')
  }

  release() {
    const { held } = this
    if (held) {
      this.held = null
      this.driver.button(held.button, false, this.sample, held.count)
    }
  }

  // Nothing is pressed before the system itself shows the pointer on the target.
  // That takes a few milliseconds, or much longer on a busy computer. So look
  // again instead of waiting for the slowest one every time.
  async arrive(end, settle, signal) {
    const latest = performance.now() + 72
    for (let pause = settle; ; pause = 8) {
      await delay(pause, signal)
      this.observe()
      signal.throwIfAborted()
      if (distance(end, this.sample) <= 3) return
      if (performance.now() >= latest) throw Error('指针偏离目标，已停止')
    }
  }

  async perform(a, cfg, signal, assertFocus, beforePress) {
    signal.throwIfAborted()
    this.assertDisplay()
    if (visibleOnly.has(a.name)) {
      this.events.overlay(a)
      return
    }
    if (cfg.guide) throw Error('仅标注模式不能控制鼠标和键盘')
    // Scrolling and moving the pointer never ask, so they do not open the window that a
    // person works in for the next click.
    if (a.name !== 'scroll' && a.name !== 'move') {
      this.workedAt = -Infinity
      this.working = null
    }
    while (this.isKeyDown()) await delay(10, signal)
    if (a.name === 'key' || a.name === 'type') {
      await this.restore(signal)
      await this.driver.settle?.(signal)
      signal.throwIfAborted()
      if (this.panelFocused() || !this.driver.foreground()) throw Error('无法确认输入焦点')
      assertFocus?.()
      if (a.name === 'key') this.driver.key(a.key)
      else await this.driver.type(a.text, signal, assertFocus)
      return
    }
    // On a Mac, red buttons such as Replace, and texts, take no click while another window has the
    // keyboard. After a click on Approve the pill has it, so the app before comes to the front first.
    const presses = a.name !== 'scroll' && a.name !== 'move'
    if (this.os === 'darwin' && presses && this.panelFocused()) {
      await this.restore(signal).catch(() => {}) // Most clicks work without it. A stop ends it below.
    }
    // The card with the question can still be over that place while it closes.
    while (a.x != null && this.panel.closes?.(reach(a, this.area))) await delay(16, signal)
    // While FreeDive moves the pointer, the last bit of movement after a click on
    // Approve looks like a person who takes over. Let that hand come to rest first.
    const patience = performance.now() + PATIENCE
    while (this.rest && performance.now() - this.movedAt < STILL && performance.now() < patience) {
      await delay(10, signal)
    }
    // The pointer can rest on the pill, such as after a click on Approve.
    this.panel.pass?.()
    const guard = (p) => {
      if (contains(this.panel.getBounds(), p)) throw Error('操作位置被控制条遮挡，请拖动控制条后重试')
      if (!contains(this.area, p)) throw Error('请将鼠标移回工作区')
    }
    const direct = cfg.speed === 'fast' && a.name !== 'drag'
    const move = async (dest, dragging) => {
      const end = toPoint(dest, this.area)
      guard(end)
      const emit = (p) => {
        this.observe()
        signal.throwIfAborted()
        if (dragging) guard(p)
        this.synthetic = [...(this.synthetic ?? []).slice(-5), { ...p, time: performance.now() }]
        this.driver.move(p, dragging)
      }
      if (direct) emit(end)
      else await tween(this.sample, end, cfg.speed, signal, emit)
      // The app under the pointer can change its look before the last check of a name.
      await this.arrive(end, !direct ? 36 : a[ocrTarget] ? 18 : 8, signal)
    }
    if (a.x != null) await move(a, false)
    if (a.name === 'move') return
    // A Mac can say which window will get the click. It must never be the pill's.
    const late = performance.now() + GIVES_WAY
    while (presses && this.panel.takes?.(this.driver.windowAt?.(this.sample))) {
      if (performance.now() >= late) throw Error('操作位置被控制条遮挡，请拖动控制条后重试')
      await delay(8, signal)
    }
    if (a.name === 'click' && beforePress) {
      await beforePress()
      signal.throwIfAborted()
      this.observe()
      if (distance(toPoint(a, this.area), this.sample) > 3) throw Error('指针偏离目标，已停止')
    }
    if (a[ocrTarget]) {
      // The preview was cleared before the pointer animation. Re-read after
      // hover and settling, then check for takeover during the OCR pass.
      await verifyOcrClick(a, this.events.locate, signal)
      this.observe()
      signal.throwIfAborted()
      if (distance(toPoint(a, this.area), this.sample) > 3) throw Error('指针偏离目标，已停止')
    }
    signal.throwIfAborted()
    this.assertDisplay()
    guard(this.sample)
    // Pointer travel, OCR and a second click can outlive the approved
    // foreground window. Recheck immediately before sending each event.
    if (a.name === 'scroll') {
      assertFocus?.()
      return this.driver.wheel(a.dy)
    }
    if (a.name === 'click' && process.env.FREEDIVE_LAB_LOSE) {
      const count = (globalThis.labClicks = (globalThis.labClicks ?? 0) + 1)
      const isLost = (count * 0.6180339887) % 1 < Number(process.env.FREEDIVE_LAB_LOSE)
      const { appendFileSync } = await import('node:fs')
      appendFileSync(process.env.FREEDIVE_LAB_ROWS + '.clicks.txt', `${Date.now()} ${count} ${isLost ? 'LOST' : 'made'} ${a.x} ${a.y}\n`)
      if (isLost) return
    }
    const button = a.name === 'rightClick' ? 'right' : 'left'
    for (let count = 1; count <= (a.name === 'doubleClick' ? 2 : 1); count++) {
      signal.throwIfAborted()
      if (this.sample.buttons) throw Error('请先松开鼠标按键')
      assertFocus?.()
      this.held = { button, count }
      try {
        this.driver.button(button, true, this.sample, count)
        if (a.name === 'drag') await move({ x: a.x2, y: a.y2 }, true)
        else await delay(direct && a.name === 'click' ? 16 : 38, signal)
      } finally {
        this.release()
      }
      if (a.name === 'doubleClick' && count === 1) {
        await delay(55, signal)
        this.observe()
        signal.throwIfAborted()
      }
    }
  }

  close() {
    if (this.closed) return
    this.closed = true
    clearInterval(this.timer)
    try {
      this.release()
    } finally {
      this.driver.close()
    }
  }
}
