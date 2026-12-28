// Design apps such as Figma pick tools with a bare letter (F frame, T text)
// and Shift+letter (Shift+A auto layout). These keys type nothing a type
// action could not, so they join the list without a modifier like Ctrl or Alt.
const letters = 'abcdefghijklmnopqrstuvwxyz'
export const toolKeys = [...letters, ...'0123456789', ...[...letters].map((c) => 'shift+' + c)]

// The planner speaks in thousandths of the visible viewport, including both edges.
export const keys = new Set([
  'enter',
  'tab',
  'space',
  'escape',
  'backspace',
  'delete',
  'left',
  'right',
  'up',
  'down',
  'home',
  'end',
  'pageup',
  'pagedown',
  'shift+tab',
  'primary+a',
  'primary+c',
  'primary+left',
  'primary+right',
  'primary+z',
  'primary+shift+z',
  'primary+f',
  'primary+b',
  'primary+i',
  'primary+u',
  'primary+s',
  'primary+l',
  'primary+t',
  'primary+shift+t',
  'primary+n',
  'primary+tab',
  'primary+shift+tab',
  ...toolKeys,
])

// Only local code can bind an OCR observation to a click. Symbol keys survive
// validation here but never enter JSON model prompts or saved task history.
export const ocrTarget = Symbol('OCR target')
// Set when the accessibility tree, not OCR, found the label. The check after
// hovering then asks the same source, so the two readings are comparable.
export const treeTarget = Symbol('accessibility target')
// Why this step needs its own yes: a key of `reasons`. Set when the screen shows a
// risky question, or when a check of the step found a risk.
export const caution = Symbol('caution')
// Why FreeDive adds a step of its own. The question shows it, and it makes no step risky.
export const because = Symbol('because')
// A step that only repeats the ones before it stops the task with these words.
export const repeatedStep = '检测到连续重复的动作，请接管或换个说法'
// What the card says about a step that needs its own yes. The session needs these
// texts in the browser too, where the long word lists of risk.mjs do not belong.
export const reasons = {
  pay: '可能会花钱',
  delete: '可能会删除内容',
  send: '可能会发送内容',
  secret: '涉及密码或验证码',
  confirm: '这会确认某件事',
  unknown: 'FreeDive 看不出这里是什么',
  moved: '这个位置已经变了',
  window: '现在是另一个窗口',
  start: '同意后，只有有风险的步骤才会再问',
  replace: '这会替换全部文字',
  over: '这会改写那里的文字',
  key: '这个按键可能会发送、删除或确认',
  drag: '拖动可能会移动或删除内容',
}

export const visibleOnly = new Set(['mark', 'arrow', 'draw', 'clear', 'wait', 'done'])
const pointerActions = new Set(['move', 'click', 'doubleClick', 'rightClick', 'drag', 'mark', 'arrow'])
const colors = new Set(['blue', 'red', 'green', 'amber', 'white', 'black'])
function number(n, min = 0, max = 1000) {
  if (!Number.isFinite(n) || n < min || n > max) throw Error('动作坐标或数值超出范围')
  return Math.round(n)
}
function string(s, max) {
  if (typeof s !== 'string' || !s.length || s.length > max || /[\u0000-\u001f\u007f]/.test(s)) {
    throw Error('文字为空、过长或含有控制字符')
  }
  return s
}

export function action(input) {
  if (!input || typeof input !== 'object' || typeof input.name !== 'string') throw Error('动作格式无效')
  const a = { name: input.name }
  if (pointerActions.has(a.name)) {
    a.x = number(input.x)
    a.y = number(input.y)
  }
  switch (a.name) {
    case 'move':
    case 'click':
    case 'doubleClick':
    case 'rightClick':
    case 'clear':
      break
    case 'drag':
    case 'arrow':
      a.x2 = number(input.x2)
      a.y2 = number(input.y2)
      break
    case 'draw':
      if (!Array.isArray(input.points) || input.points.length < 2 || input.points.length > 100) {
        throw Error('线条需要 2 到 100 个点')
      }
      a.points = input.points.map((p) => {
        if (!Array.isArray(p) || p.length !== 2) throw Error('动作格式无效')
        return [number(p[0]), number(p[1])]
      })
      break
    case 'mark':
      a.width = number(input.width ?? 110, 4)
      a.height = number(input.height ?? 100, 4)
      a.shape = ['box', 'label'].includes(input.shape) ? input.shape : 'circle'
      break
    case 'scroll':
      a.dy = number(input.dy, -1200, 1200)
      if (!a.dy) throw Error('滚动距离不能为零')
      if (input.x != null || input.y != null) {
        a.x = number(input.x)
        a.y = number(input.y)
      }
      break
    case 'type':
      a.text = string(input.text, 500)
      break
    case 'key':
      if (!keys.has(input.key)) throw Error('不支持这个按键组合')
      a.key = input.key
      break
    case 'wait':
      a.ms = number(input.ms ?? 450, 50, 3000)
      break
    case 'done':
      a.text = string(input.text || '已完成', 600)
      break
    default:
      throw Error('未知的动作类型')
  }
  if (['mark', 'arrow', 'draw'].includes(a.name)) {
    a.color = colors.has(input.color) ? input.color : 'blue'
    if (input.label) a.label = string(input.label, 100)
  }
  if (input.expectedEffect && !visibleOnly.has(a.name)) a.expectedEffect = string(input.expectedEffect, 240)
  if (input.review) a.review = string(input.review, 160)
  if (input[ocrTarget]) a[ocrTarget] = input[ocrTarget]
  if (input[treeTarget]) a[treeTarget] = true
  if (input[caution]) a[caution] = input[caution]
  if (input[because]) a[because] = input[because]
  return a
}

// Resolve both the streamed proposal and the final plan against the same
// local observation. A supplied control ID takes precedence over any x/y.
export function modelAction(input, controls) {
  if (!controls || input?.target == null || !['click', 'doubleClick', 'rightClick', 'mark'].includes(input.name))
    return action(input)
  const control = typeof input.target === 'string' && Object.hasOwn(controls, input.target) && controls[input.target]
  if (!control || !Number.isFinite(control.x) || !Number.isFinite(control.y))
    throw Error('模型返回了未知的画布控件')
  return action({ ...input, x: control.x, y: control.y })
}

export function parseResult(response, controls) {
  const raw = String(response)
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    throw Error('模型没有返回有效的 JSON 动作，已停止')
  }
  if (!Array.isArray(data?.actions) || !data.actions.length || data.actions.length > 8) {
    throw Error('每次必须返回 1 到 8 个动作')
  }
  const list = data.actions.map((input) => modelAction(input, controls))
  if (list.slice(0, -1).some((a) => a.name === 'done')) throw Error('结束动作必须排在最后')
  return list
}

export function toPoint({ x, y }, rect) {
  return {
    x: Math.round(rect.x + (x / 1000) * (rect.width - 1)),
    y: Math.round(rect.y + (y / 1000) * (rect.height - 1)),
  }
}

const verbs = {
  click: '点击',
  doubleClick: '双击',
  rightClick: '右击',
  move: '移动',
  drag: '拖动',
  mark: '标注',
  arrow: '画箭头',
  draw: '绘制',
  clear: '清除标注',
  wait: '等待',
}

export function describe(a) {
  if (a.name === 'type') return '输入 “' + a.text + '”'
  if (a.name === 'key') return '按下 ' + a.key
  if (a.name === 'scroll') return a.dy > 0 ? '向下滚动' : '向上滚动'
  if (a.name === 'done') return a.text
  return (
    verbs[a.name] +
    (a.x == null ? '' : ' (' + a.x + ', ' + a.y + ')') +
    (a.x2 == null ? '' : ' → (' + a.x2 + ', ' + a.y2 + ')') +
    (a.label ? ' · ' + a.label : '')
  )
}

// What a step does, also when its name has still to be found on the screen.
export const gesture = (a) => (a.name === 'locate' ? a.gesture : a.name)

// One line in the question about a list. A name says more than a position. `seen`
// is the name that stands at that position now.
export function stepText(a, seen = '') {
  const name = a.name === 'locate' ? a.label : a[ocrTarget] || seen
  if (!name || a.x2 != null) return describe(a)
  return verbs[gesture(a)] + ' “' + (name.length > 40 ? name.slice(0, 39).trimEnd() + '…' : name) + '”'
}

// Every click and key needs a yes. Scrolling and moving the pointer change nothing.
export function needsReview(a, config) {
  if (!config.desktop || visibleOnly.has(a.name)) return false
  return !!a.review || ['click', 'key', 'type', 'drag', 'rightClick', 'doubleClick'].includes(a.name)
}

/** The name is not where it was found any more, and nothing has been pressed yet. */
export class TargetMoved extends Error {}

export function delay(ms, signal) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    function cancel() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

// Editing and caret keys act inside the focused field. They never open or
// close a window, so the step after them needs no wait for focus to settle.
export const staysInWindow = new Set([
  'tab',
  'shift+tab',
  'backspace',
  'delete',
  'left',
  'right',
  'up',
  'down',
  'home',
  'end',
  'pageup',
  'pagedown',
  'primary+a',
  'primary+c',
  'primary+left',
  'primary+right',
])

// A shortcut such as Ctrl+S can open a dialog a moment after the key. Wait
// until the focused window has stayed the same for `quiet` ms (at most
// `limit` ms), so the next step is proposed for, and approved against, the
// window that will actually receive it. Once the focus has moved, the new
// window has appeared, and a shorter `moved` quiet period is enough.
// Never skips a check, only waits.
export async function settleFocus(read, signal, { quiet = 500, moved = 250, limit = 2000, step = 40, now = () => performance.now(), wait = delay } = {}) {
  const end = now() + limit
  let last = read(),
    since = now(),
    changed = false
  while (now() < end) {
    await wait(step, signal)
    const current = read()
    if (current !== last) {
      last = current
      since = now()
      changed = true
    } else if (now() - since >= (changed ? moved : quiet)) return current
  }
  return last
}

export async function tween(from, to, speed, signal, move) {
  const distance = Math.hypot(to.x - from.x, to.y - from.y)
  // A long glide at normal speed used to take most of a click. It stays
  // visible, but ends within 600 ms; slow keeps the full 1.4 s.
  const duration = Math.min(
    speed === 'slow' ? 1400 : 600,
    Math.max(90, distance * ({ slow: 1.8, normal: 0.7, fast: 0.25 }[speed] ?? 0.7)),
  )
  const start = performance.now()
  for (;;) {
    signal.throwIfAborted()
    const u = Math.min(1, (performance.now() - start) / duration)
    const f = u * u * (3 - 2 * u)
    move({ x: Math.round(from.x + f * (to.x - from.x)), y: Math.round(from.y + f * (to.y - from.y)) })
    if (u === 1) return
    await delay(14, signal)
  }
}
