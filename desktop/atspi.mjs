import { createRequire } from 'node:module'
import { sameName } from './accessibility.mjs'

// Linux accessibility tree (AT-SPI) through libatspi, which every desktop
// that runs Electron already has. Runs only in the accessibility helper
// process: libatspi keeps global D-Bus state, and in Electron's main process
// the GLib main loop that this reader pumps belongs to the browser.

// From atspi-constants.h.
const ACTIVE = 1
const SHOWING = 25
const VISIBLE = 30
const COORD_SCREEN = 0

export function openAtspi() {
  const koffi = createRequire(import.meta.url)('koffi')
  const atspi = koffi.load('libatspi.so.0')
  const glib = koffi.load('libglib-2.0.so.0')
  const gobject = koffi.load('libgobject-2.0.so.0')
  const g_free = glib.func('void g_free(void *)')
  const iteration = glib.func('int g_main_context_iteration(void *, int)')
  const unref = gobject.func('void g_object_unref(void *)')
  koffi.disposable('AtspiText', 'str', g_free)
  const Rect = koffi.struct('AtspiRect', { x: 'int', y: 'int', width: 'int', height: 'int' })
  const fn = (signature) => atspi.func(signature)
  const api = {
    init: fn('int atspi_init()'),
    timeout: fn('void atspi_set_timeout(int, int)'),
    desktop: fn('void *atspi_get_desktop(int)'),
    count: fn('int atspi_accessible_get_child_count(void *, void *)'),
    child: fn('void *atspi_accessible_get_child_at_index(void *, int, void *)'),
    parent: fn('void *atspi_accessible_get_parent(void *, void *)'),
    name: fn('AtspiText atspi_accessible_get_name(void *, void *)'),
    role: fn('AtspiText atspi_accessible_get_role_name(void *, void *)'),
    pid: fn('uint atspi_accessible_get_process_id(void *, void *)'),
    states: fn('void *atspi_accessible_get_state_set(void *)'),
    has: fn('int atspi_state_set_contains(void *, int)'),
    component: fn('void *atspi_accessible_get_component_iface(void *)'),
    extents: fn('void *atspi_component_get_extents(void *, int, void *)'),
    clear: fn('void atspi_accessible_clear_cache(void *)'),
  }
  if (api.init() > 1) throw Error('AT-SPI is not available')
  // A hung application must not hold a lookup for long. OCR takes over then.
  api.timeout(400, 2000)

  const pump = () => {
    // Apply queued tree events (menus opening, windows closing) before reading.
    for (let i = 0; i < 500 && iteration(null, 0); i++);
  }
  const stateOf = (node, list) => {
    const states = api.states(node)
    if (!states) return {}
    try {
      return Object.fromEntries(list.map((s) => [s, !!api.has(states, s)]))
    } finally {
      unref(states)
    }
  }
  const rectOf = (node) => {
    const component = api.component(node)
    if (!component) return null
    try {
      const raw = api.extents(component, COORD_SCREEN, null)
      if (!raw) return null
      try {
        return koffi.decode(raw, Rect)
      } finally {
        g_free(raw)
      }
    } finally {
      unref(component)
    }
  }
  const children = (node) => {
    const list = []
    const n = Math.min(api.count(node, null), 400)
    for (let i = 0; i < n; i++) {
      const child = api.child(node, i, null)
      if (child) list.push(child)
    }
    return list
  }

  // The one window marked active, across every accessible application.
  function activeWindow(exclude) {
    const desktop = api.desktop(0)
    if (!desktop) return null
    const found = []
    try {
      for (const app of children(desktop)) {
        const own = exclude != null && api.pid(app, null) === exclude
        for (const win of children(app)) {
          if (stateOf(win, [ACTIVE])[ACTIVE]) found.push({ win, own })
          else unref(win)
        }
        unref(app)
      }
    } finally {
      unref(desktop)
    }
    // FreeDive's own panel, or two windows claiming focus: leave it to OCR.
    const pick = found.length === 1 && !found[0].own ? found[0].win : null
    for (const { win } of found) if (win !== pick) unref(win)
    return pick
  }

  // A toolkit can keep a second, zero-height copy of a menu bar whose entries
  // still report a place on screen. Anything inside an element of no size is
  // not drawn. Checked only for matches, since every size is a D-Bus call.
  function hiddenByAncestor(node, win) {
    const stop = koffi.address(win)
    let current = api.parent(node, null)
    try {
      for (let depth = 0; current && depth < 40; depth++) {
        if (koffi.address(current) === stop) return false
        const rect = rectOf(current)
        if (rect && (rect.width <= 0 || rect.height <= 0)) return true
        const next = api.parent(current, null)
        unref(current)
        current = next
      }
      return false
    } finally {
      if (current) unref(current)
    }
  }

  // Walk only what is on screen: a hidden panel or a closed menu is skipped
  // with everything inside it. `visit` sees each showing element once.
  function walk(root, visit, budget) {
    const stack = [root]
    let seen = 0
    while (stack.length) {
      const node = stack.pop()
      try {
        if (++seen > budget) continue
        if (node !== root) {
          const state = stateOf(node, [SHOWING, VISIBLE])
          if (!(state[SHOWING] && state[VISIBLE])) continue
          visit(node)
        }
        const list = children(node)
        for (let i = list.length - 1; i >= 0; i--) stack.push(list[i])
      } finally {
        if (node !== root) unref(node)
      }
    }
    return seen
  }

  return {
    // Controls in the active window whose accessible name, cleaned the same
    // way as OCR text, equals `name`. Rectangles are in screen pixels.
    find(name, clean, { exclude, budget = 4000 } = {}) {
      pump()
      const win = activeWindow(exclude)
      if (!win) return null
      try {
        api.clear(win)
        const window = rectOf(win)
        const items = []
        const seen = walk(
          win,
          (node) => {
            const label = api.name(node, null)
            if (!label || !sameName(label, name, clean)) return
            const rect = rectOf(node)
            if (rect && rect.width > 0 && rect.height > 0 && !hiddenByAncestor(node, win))
              items.push({ name: label, role: api.role(node, null) ?? '', ...rect })
          },
          budget,
        )
        // A window too large to read completely is left to OCR.
        return seen > budget ? null : { window, items, seen }
      } finally {
        unref(win)
      }
    },
  }
}
