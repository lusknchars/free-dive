// Finds a spoken control ("click Styles") through the operating system's
// accessibility tree: the list of buttons, menus and fields, with their names
// and positions, that every app publishes for screen readers. Reading it takes
// a few dozen milliseconds, where a full-screen OCR pass takes half a second
// or more. When the tree is missing, slow, or not sure, OCR is used as before.

// Same comparison as OCR text, plus a trailing "…" that menus add to items
// that open a dialog: "Save As…" is spoken as "save as". Nobody says a comma.
export const cleanName = (text) =>
  String(text)
    .normalize('NFKC')
    .replace(/(?:\.\.\.|…)\s*$/, '')
    .trim()
    .replace(/,?\s+/g, ' ')
    .toLowerCase()

// Web apps often name a field after its label and value together ("Font size:
// 12 px"), so the label before the colon also counts as the field's name.
export const sameName = (name, target, clean = cleanName) => {
  if (clean(name) === target) return true
  const colon = String(name).indexOf(': ')
  return colon > 0 && colon <= 40 && clean(String(name).slice(0, colon)) === target
}

// Roles a person can point at by their visible name. Containers such as a
// toolbar or a panel can carry the same name as a button inside them.
const clickable = new Set([
  // Linux (AT-SPI role names)
  'push button',
  'toggle button',
  'check box',
  'radio button',
  'menu',
  'menu item',
  'check menu item',
  'radio menu item',
  'page tab',
  'list item',
  'table cell',
  'tree item',
  'combo box',
  'link',
  'label',
  'static',
  'icon',
  'entry',
  'text',
  'spin button',
  'push button menu',
  // macOS (AX roles)
  'AXButton',
  'AXMenuBarItem',
  'AXMenuItem',
  'AXCheckBox',
  'AXRadioButton',
  'AXPopUpButton',
  'AXMenuButton',
  'AXComboBox',
  'AXLink',
  'AXStaticText',
  'AXCell',
  'AXRow',
  'AXTextField',
  'AXDisclosureTriangle',
])

const inside = (r, x, y) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height
function overlap(a, b) {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y)
  const width = Math.min(a.x + a.width, b.x + b.width) - x
  const height = Math.min(a.y + a.height, b.y + b.height) - y
  return width > 0 && height > 0 ? { x, y, width, height } : null
}

// Picks the one control a reply describes, as a point in the 0–1000 work-area
// space used by OCR labels and model actions. Returns null, so that OCR decides,
// unless exactly one on-screen control has the name. Two toolkits can report
// the same menu twice; entries that mostly overlap count as one control, and
// the point is placed where they overlap, inside every reported rectangle.
// On a wide row (a menu item, a list entry) the point sits near the start,
// where its words are and where OCR would have clicked, not in the empty
// middle. It also keeps out of `avoid` (FreeDive's own control bar).
// A combo box shows its current value inside its own outline (`field`); with
// its list open, the same name in the list is the one meant.
export function pickControl(result, area, scale = 1, avoid = []) {
  if (!result?.items?.length || !area?.width || !area?.height) return null
  const window = result.window && {
    x: result.window.x / scale,
    y: result.window.y / scale,
    width: result.window.width / scale,
    height: result.window.height / scale,
  }
  const groups = []
  for (const item of result.items) {
    if (!clickable.has(item.role)) continue
    const rect = {
      x: item.x / scale,
      y: item.y / scale,
      width: item.width / scale,
      height: item.height / scale,
    }
    if (!(rect.width >= 3 && rect.height >= 3)) continue
    const cx = rect.x + rect.width / 2,
      cy = rect.y + rect.height / 2
    // Only what OCR could have seen: inside the window and the work area.
    if (!inside(area, cx, cy) || (window && !inside(window, cx, cy))) continue
    const group = groups.find((g) => {
      const shared = overlap(g, rect)
      const smaller = Math.min(g.width * g.height, rect.width * rect.height)
      return shared && shared.width * shared.height >= smaller / 2
    })
    if (group) Object.assign(group, overlap(group, rect), { field: group.field && !!item.field })
    else groups.push({ ...rect, name: item.name, field: !!item.field })
  }
  const listed = groups.filter((g) => !g.field)
  const picks = listed.length && listed.length < groups.length ? listed : groups
  if (picks.length !== 1) return null
  const [g] = picks
  const cy = g.y + g.height / 2
  const cx = [Math.min(g.width / 2, g.height * 2), ...[0.5, 0.25, 0.75, 0.125, 0.875].map((f) => g.width * f)]
    .map((dx) => g.x + dx)
    .find(
      (x) =>
        x - g.x >= 2 &&
        g.x + g.width - x >= 2 &&
        inside(area, x, cy) &&
        (!window || inside(window, x, cy)) &&
        !avoid.some((r) => r && inside(r, x, cy)),
    )
  if (cx == null) return null
  const point = (v, start, size) => Math.round(((v - start) / (size - 1)) * 1000)
  const x = point(cx, area.x, area.width)
  const y = point(cy, area.y, area.height)
  if (!(x >= 0 && x <= 1000 && y >= 0 && y <= 1000)) return null
  return { x, y, text: g.name }
}

// The check after the pointer hovers an approved point: a control with the
// name must still be under it. Hovering can change the screen elsewhere (a
// font list previews the hovered style in its field, so the name shows
// twice), so only the approved point counts, and it is never moved.
export function confirmControl(result, area, near, scale = 1) {
  if (!result?.items?.length || !area?.width || !area?.height || !near) return null
  const x = area.x + (near.x / 1000) * (area.width - 1)
  const y = area.y + (near.y / 1000) * (area.height - 1)
  // One point of slack for the rounding to the 0–1000 space.
  const hit = result.items.find(
    (item) =>
      clickable.has(item.role) &&
      inside(
        {
          x: item.x / scale - 1,
          y: item.y / scale - 1,
          width: item.width / scale + 2,
          height: item.height / scale + 2,
        },
        x,
        y,
      ),
  )
  return hit ? { x: near.x, y: near.y, text: hit.name } : null
}

// Runs the platform reader in a helper process and answers within `timeout`
// ms or not at all. `start` returns an Electron UtilityProcess or a compatible
// object: postMessage(), on('message' | 'exit'), kill().
export class AccessibilityTree {
  constructor(start, { timeout = 600, retryAfter = 60000, now = () => performance.now() } = {}) {
    this.start = start
    this.timeout = timeout
    this.retryAfter = retryAfter
    this.now = now
    this.pending = new Map()
    this.next = 0
    this.misses = 0
  }

  // Start the helper ahead of the first command, so its start-up is not paid
  // while someone waits for a click.
  warm() {
    if (this.usable()) this.helper()?.postMessage({ type: 'warm' })
  }

  usable() {
    return !this.closed && !(this.offUntil > this.now())
  }

  helper() {
    if (this.child) return this.child
    let child
    try {
      child = this.start()
    } catch {
      this.offUntil = this.now() + this.retryAfter
      return null
    }
    child.on('message', (data) => {
      if (data?.unavailable) this.offUntil = this.now() + this.retryAfter
      this.pending.get(data?.id)?.(data)
    })
    child.on('exit', () => {
      if (this.child !== child) return
      this.child = null
      for (const finish of [...this.pending.values()]) finish(null)
    })
    return (this.child = child)
  }

  // Resolves to the helper's { window, items } or null. Never rejects.
  find(label, signal, options = {}) {
    // One lookup at a time. A reader still busy with an earlier, timed-out
    // request is skipped instead of queued behind.
    if (!this.usable() || this.pending.size || signal?.aborted) return Promise.resolve(null)
    const child = this.helper()
    if (!child) return Promise.resolve(null)
    const id = ++this.next
    return new Promise((resolve) => {
      let timer
      const finish = (data) => {
        if (!this.pending.has(id)) return
        this.pending.delete(id)
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        if (data?.result) this.misses = 0
        resolve(data?.result ?? null)
      }
      const abort = () => finish(null)
      timer = setTimeout(() => {
        // Keep the request pending until the late reply arrives, so the next
        // lookup is skipped, and replace a reader that keeps missing.
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        resolve(null)
        if (++this.misses >= 3) this.restart()
      }, this.timeout)
      signal?.addEventListener('abort', abort, { once: true })
      this.pending.set(id, finish)
      try {
        child.postMessage({ type: 'find', id, label, ...options })
      } catch {
        finish(null)
      }
    })
  }

  restart() {
    const child = this.child
    this.child = null
    this.misses = 0
    this.pending.clear()
    try {
      child?.kill()
    } catch {}
  }

  close() {
    this.closed = true
    this.restart()
  }
}
