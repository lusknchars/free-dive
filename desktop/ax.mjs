import { createRequire } from 'node:module'
import { sameName } from './accessibility.mjs'

// macOS accessibility tree (AXUIElement), through the same Accessibility
// permission FreeDive already needs to press keys. Runs only in the
// accessibility helper process, so a slow app never blocks the main process.

const AX_POINT = 1
const AX_SIZE = 2
const UTF8 = 0x08000100
const attributes = [
  'AXRole',
  'AXTitle',
  'AXDescription',
  'AXValue',
  'AXPosition',
  'AXSize',
  'AXChildren',
  'AXSelected',
]

export function openAx() {
  const koffi = createRequire(import.meta.url)('koffi')
  const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
  const ax = koffi.load('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices')
  if (!ax.func('bool AXIsProcessTrusted()')()) throw Error('Accessibility permission is not granted')
  const release = cf.func('void CFRelease(void *)')
  const typeOf = cf.func('unsigned long CFGetTypeID(void *)')
  const stringType = cf.func('unsigned long CFStringGetTypeID()')()
  const arrayType = cf.func('unsigned long CFArrayGetTypeID()')()
  const booleanType = cf.func('unsigned long CFBooleanGetTypeID()')()
  const createString = cf.func('void *CFStringCreateWithCString(void *, const char *, uint32_t)')
  const stringLength = cf.func('long CFStringGetLength(void *)')
  const readString = cf.func('bool CFStringGetCString(void *, void *, long, uint32_t)')
  const count = cf.func('long CFArrayGetCount(void *)')
  const at = cf.func('void *CFArrayGetValueAtIndex(void *, long)')
  const retain = cf.func('void *CFRetain(void *)')
  const createArray = cf.func('void *CFArrayCreate(void *, void **, long, void *)')
  const isTrue = cf.func('bool CFBooleanGetValue(void *)')
  const callbacks = cf.symbol('kCFTypeArrayCallBacks', koffi.opaque('CFArrayCallBacks'))
  const application = ax.func('void *AXUIElementCreateApplication(int)')
  const systemWide = ax.func('void *AXUIElementCreateSystemWide()')
  const copy = ax.func('int AXUIElementCopyAttributeValue(void *, void *, _Out_ void **)')
  const copyMany = ax.func('int AXUIElementCopyMultipleAttributeValues(void *, void *, int, _Out_ void **)')
  const pidOf = ax.func('int AXUIElementGetPid(void *, _Out_ int *)')
  const messagingTimeout = ax.func('int AXUIElementSetMessagingTimeout(void *, float)')
  const valueType = ax.func('unsigned long AXValueGetTypeID()')()
  const valueKind = ax.func('int AXValueGetType(void *)')
  const readValue = ax.func('bool AXValueGetValue(void *, int, void *)')
  const setAttribute = ax.func('int AXUIElementSetAttributeValue(void *, void *, void *)')
  const yes = koffi.decode(cf.symbol('kCFBooleanTrue', 'void *'), 'void *')

  const name = (text) => createString(null, text, UTF8)
  const keys = Object.fromEntries(
    ['AXFocusedApplication', 'AXFocusedWindow', 'AXMenuBar', 'AXChildren', 'AXManualAccessibility'].map(
      (k) => [k, name(k)],
    ),
  )
  // Electron and Chromium apps (Figma, Slack, VS Code) publish only their window
  // frame until a screen reader asks for more. This flag asks for the full tree;
  // other apps reject it, which is harmless. The tree is built in the background,
  // so the first lookup in such an app can still fall back to OCR.
  const awake = new Set()
  const wake = (app, pid) => {
    if (awake.has(pid)) return
    awake.add(pid)
    setAttribute(app, keys.AXManualAccessibility, yes)
  }
  const list = attributes.map(name)
  const wanted = createArray(null, list, list.length, callbacks)

  const text = (ref) => {
    if (!ref || typeOf(ref) !== stringType) return ''
    const size = stringLength(ref) * 4 + 1
    const buffer = Buffer.alloc(size)
    return readString(ref, buffer, size, UTF8) ? buffer.toString('utf8', 0, buffer.indexOf(0)) : ''
  }
  const pair = (ref, kind) => {
    if (!ref || typeOf(ref) !== valueType || valueKind(ref) !== kind) return null
    const buffer = Buffer.alloc(16)
    return readValue(ref, kind, buffer) ? [buffer.readDoubleLE(0), buffer.readDoubleLE(8)] : null
  }
  const attribute = (element, key) => {
    const out = [null]
    return copy(element, key, out) === 0 ? out[0] : null
  }

  // One round trip per element for everything the search needs.
  function read(element) {
    const out = [null]
    if (copyMany(element, wanted, 0, out) !== 0 || !out[0]) return null
    const values = out[0]
    try {
      const get = (i) => at(values, i)
      const role = text(get(0))
      const position = pair(get(4), AX_POINT)
      const size = pair(get(5), AX_SIZE)
      const kids = get(6)
      const children = []
      if (kids && typeOf(kids) === arrayType)
        for (let i = 0, n = Math.min(count(kids), 400); i < n; i++) children.push(retain(at(kids, i)))
      const selected = get(7)
      return {
        role,
        name: text(get(1)) || text(get(2)) || (role === 'AXStaticText' ? text(get(3)) : ''),
        rect: position && size && { x: position[0], y: position[1], width: size[0], height: size[1] },
        children,
        selected: !!selected && typeOf(selected) === booleanType && isTrue(selected),
      }
    } finally {
      release(values)
    }
  }

  const meets = (a, b) =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  // The middle of `a` lies within `b`.
  const centered = (a, b) => {
    const x = a.x + a.width / 2,
      y = a.y + a.height / 2
    return x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height
  }
  const clipTo = (a, b) => {
    const x = Math.max(a.x, b.x),
      y = Math.max(a.y, b.y)
    return {
      x,
      y,
      width: Math.min(a.x + a.width, b.x + b.width) - x,
      height: Math.min(a.y + a.height, b.y + b.height) - y,
    }
  }

  return {
    // Controls of the target app's focused window, its menu bar and any open
    // menu, whose name equals `name`. Rectangles are in screen points.
    find(target, clean, { pid, exclude, budget = 3000, limit = 450 } = {}) {
      const started = performance.now()
      let app
      if (pid) app = application(pid)
      else {
        const wide = systemWide()
        app = attribute(wide, keys.AXFocusedApplication)
        release(wide)
      }
      if (!app) return null
      const owner = [0]
      if (pidOf(app, owner) !== 0 || owner[0] === exclude) {
        release(app)
        return null
      }
      messagingTimeout(app, 0.25)
      wake(app, owner[0])
      const roots = []
      try {
        const win = attribute(app, keys.AXFocusedWindow)
        if (!win) return null
        const info = read(win)
        if (!info?.rect) {
          release(win)
          return null
        }
        info.children.forEach(release)
        roots.push({ element: win, clip: info.rect, window: true })
        // Menu bar titles are always visible; a menu's items only while it is open.
        const bar = attribute(app, keys.AXMenuBar)
        if (bar) roots.push({ element: bar, clip: null, menu: true })
        // A context menu hangs from the application itself.
        const top = attribute(app, keys.AXChildren)
        if (top && typeOf(top) === arrayType)
          for (let i = 0, n = count(top); i < n; i++)
            roots.push({ element: retain(at(top, i)), clip: null, popup: true })
        if (top) release(top)

        const items = []
        let seen = 0,
          complete = true
        const stack = roots.map((r) => ({ ...r, depth: 0 }))
        while (stack.length) {
          const { element, clip, menu, popup, window, depth, box } = stack.pop()
          try {
            if (++seen > budget || performance.now() - started > limit) {
              complete = false
              continue
            }
            const node = read(element)
            if (!node) continue
            const { role, rect } = node
            let skip = popup && depth === 0 && role !== 'AXMenu'
            // Off-screen or scrolled-out content: OCR could not see it either.
            // Web apps can report a layout wrapper with no size at all (Figma's
            // whole right sidebar); that says nothing about what is drawn inside,
            // so its children are checked one by one instead.
            if (!window && rect && clip && rect.width > 0 && rect.height > 0 && !meets(rect, clip))
              skip = true
            // Closed menus: keep the bar titles, drop the items under them.
            if (menu && role === 'AXMenuBarItem' && !node.selected) {
              if (node.name && sameName(node.name, target, clean) && rect)
                items.push({ name: node.name, role, ...rect })
              skip = true
            }
            if (skip) {
              node.children.forEach(release)
              continue
            }
            if (!window && node.name && rect && sameName(node.name, target, clean)) {
              // The current value drawn inside a combo box. Its open list can
              // sit under it in the tree too, but outside its outline.
              const field = box && centered(rect, box)
              items.push({ name: node.name, role, ...rect, ...(field && { field: true }) })
            }
            const inner =
              rect && clip && ['AXScrollArea', 'AXWindow'].includes(role) ? clipTo(rect, clip) : clip
            const outline =
              rect && rect.width > 0 && rect.height > 0 && ['AXComboBox', 'AXPopUpButton'].includes(role)
                ? rect
                : box
            for (let i = node.children.length - 1; i >= 0; i--)
              stack.push({ element: node.children[i], clip: inner, menu, depth: depth + 1, box: outline })
          } finally {
            release(element)
          }
        }
        return complete ? { window: roots[0].clip, items, seen } : null
      } finally {
        release(app)
      }
    },
  }
}
