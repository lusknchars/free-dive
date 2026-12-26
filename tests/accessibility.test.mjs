import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  AccessibilityTree,
  cleanName,
  confirmControl,
  pickControl,
  sameName,
} from '../desktop/accessibility.mjs'
import { toPoint } from '../src/actions.mjs'

const area = { x: 0, y: 0, width: 1440, height: 900 }
const window = { x: 0, y: 0, width: 1440, height: 900 }
const button = (name, x, y, width = 60, height = 30, role = 'push button') => ({
  name,
  role,
  x,
  y,
  width,
  height,
})

test('names compare like OCR text, and a menu ellipsis is not spoken', () => {
  assert.equal(cleanName('  Save  As…'), 'save as')
  assert.equal(cleanName('Export as PDF...'), 'export as pdf')
  assert.equal(cleanName('Rooftop, Friday'), 'rooftop friday')
  assert.equal(cleanName('ＳＴＹＬＥＳ'), 'styles')
})

test('a field named after its label and value answers to the label alone', () => {
  assert.ok(sameName('Font size: 12 px', 'font size'))
  assert.ok(sameName('Bold', 'bold'))
  assert.ok(!sameName('Font size: 12 px', '12 px'))
  assert.ok(!sameName('Font size', 'font'))
  assert.ok(!sameName('Note: the size of the frame is fixed', 'font size'))
})

test('one named control becomes a point at its center, in the 0-1000 work area', () => {
  const found = pickControl({ window, items: [button('Bold', 635, 62, 33, 35, 'toggle button')] }, area)
  assert.deepEqual(found, { x: 453, y: 88, text: 'Bold' })
  const point = toPoint(found, area)
  assert.ok(Math.abs(point.x - 651.5) <= 1 && Math.abs(point.y - 79.5) <= 1, JSON.stringify(point))
})

test('two reports of one menu count once, and the point lies inside both', () => {
  const items = [button('Styles', 293, 21, 63, 29, 'menu'), button('Styles', 273, 21, 60, 24, 'menu')]
  const found = pickControl({ window, items }, area)
  const point = toPoint(found, area)
  for (const r of items)
    assert.ok(point.x >= r.x && point.x < r.x + r.width && point.y >= r.y && point.y < r.y + r.height)
})

test('a container that shares the name is not a target', () => {
  const items = [button('Styles', 293, 21, 63, 29, 'menu'), button('Styles', 1390, 213, 44, 42, 'tool bar')]
  assert.equal(pickControl({ window, items }, area).text, 'Styles')
})

test('with a list open, its entry wins over the same name shown in the combo box field', () => {
  // Figma's font style list, opened while the text is already Bold.
  const field = { ...button('Bold', 1262, 801, 24, 13, 'AXStaticText'), field: true }
  const entry = button('Bold', 1245, 407, 170, 24, 'AXStaticText')
  const found = pickControl({ window, items: [field, entry] }, area)
  assert.equal(found.y, pickControl({ window, items: [entry] }, area).y)
  // The list closed: the field alone is still the target, and opens it.
  assert.equal(pickControl({ window, items: [field] }, area).text, 'Bold')
  // Two entries outside any field stay ambiguous.
  const other = button('Bold', 1245, 638, 170, 24, 'AXStaticText')
  assert.equal(pickControl({ window, items: [field, entry, other] }, area), null)
})

test('after hovering, the approved point is confirmed in place, even when the name shows twice', () => {
  // A font list: the hovered "Regular" is previewed in the style field too.
  const entry = button('Regular', 1365, 435, 170, 24, 'AXStaticText')
  const field = button('Regular', 1382, 901, 41, 13, 'AXStaticText')
  const approved = pickControl({ window, items: [entry] }, area)
  assert.deepEqual(confirmControl({ window, items: [field, entry] }, area, approved), approved)
  // The entry moved away from the approved point, or only a container is left.
  const moved = { ...entry, y: 600 }
  assert.equal(confirmControl({ window, items: [field, moved] }, area, approved), null)
  const panel = button('Regular', 1300, 400, 300, 400, 'AXGroup')
  assert.equal(confirmControl({ window, items: [panel] }, area, approved), null)
  assert.equal(confirmControl(null, area, approved), null)
})

test('OCR decides when the tree is unsure or the control is out of sight', () => {
  const two = [button('OK', 100, 100), button('OK', 600, 400)]
  assert.equal(pickControl({ window, items: two }, area), null)
  assert.equal(pickControl({ window, items: [] }, area), null)
  assert.equal(pickControl(null, area), null)
  // Outside the selected work area, or outside the window it belongs to.
  assert.equal(
    pickControl({ window, items: [button('OK', 100, 100)] }, { x: 400, y: 0, width: 1040, height: 900 }),
    null,
  )
  const small = { x: 500, y: 300, width: 400, height: 300 }
  assert.equal(pickControl({ window: small, items: [button('OK', 100, 100)] }, area), null)
  // A zero-size or 1 px entry is not something a person can click.
  assert.equal(pickControl({ window, items: [button('OK', 100, 100, 1, 20)] }, area), null)
})

test('a wide row is clicked near its words, and never under the control bar', () => {
  const row = button('Title', 250, 230, 500, 28, 'radio menu item')
  // Near the start of the row, where OCR would find the word, not the middle.
  const near = toPoint(pickControl({ window, items: [row] }, area), area)
  assert.ok(near.x >= row.x + 20 && near.x <= row.x + 2 * row.height + 1, JSON.stringify(near))
  // That spot is covered: another part of the row is used.
  const panel = { x: 200, y: 150, width: 200, height: 200 }
  const moved = toPoint(pickControl({ window, items: [row] }, area, 1, [panel]), area)
  assert.ok(moved.x >= panel.x + panel.width && moved.x < row.x + row.width, JSON.stringify(moved))
  // Fully covered: leave it to OCR, which will report the overlap.
  assert.equal(
    pickControl({ window, items: [row] }, area, 1, [{ x: 200, y: 200, width: 700, height: 100 }]),
    null,
  )
  // A small button keeps its center.
  assert.deepEqual(pickControl({ window, items: [button('Bold', 635, 62, 33, 35)] }, area), {
    x: 453,
    y: 88,
    text: 'Bold',
  })
})

test('physical pixels on a scaled screen are converted to screen points', () => {
  const found = pickControl(
    { window: { x: 0, y: 0, width: 2880, height: 1800 }, items: [button('Bold', 1270, 124, 66, 70)] },
    area,
    2,
  )
  const point = toPoint(found, area)
  assert.ok(Math.abs(point.x - 651.5) <= 1 && Math.abs(point.y - 79.5) <= 1, JSON.stringify(point))
})

// A stand-in for the helper process: replies when told to.
function fakeHelper() {
  const sent = []
  const children = []
  const start = () => {
    const child = new EventEmitter()
    child.postMessage = (message) => sent.push(message)
    child.kill = () => {
      child.killed = true
      child.emit('exit', 0)
    }
    children.push(child)
    return child
  }
  return { sent, children, start }
}

test('a lookup returns the helper reply, and a late reply is not waited for', async () => {
  const h = fakeHelper()
  const tree = new AccessibilityTree(h.start, { timeout: 30 })
  const first = tree.find('Bold', undefined, { exclude: 7 })
  assert.deepEqual(h.sent[0], { type: 'find', id: 1, label: 'Bold', exclude: 7 })
  h.children[0].emit('message', { id: 1, result: { window, items: [] } })
  assert.deepEqual(await first, { window, items: [] })

  const slow = tree.find('Bold')
  assert.equal(await slow, null)
  // Still busy with the timed-out request: skip, don't queue behind it.
  assert.equal(await tree.find('Bold'), null)
  assert.equal(h.sent.length, 2)
  h.children[0].emit('message', { id: 2, result: { window, items: [] } })
  const next = tree.find('Bold')
  h.children[0].emit('message', { id: 3, result: { window, items: [] } })
  assert.deepEqual(await next, { window, items: [] })
})

test('a reader that keeps missing is replaced, and one that is unavailable rests', async () => {
  const h = fakeHelper()
  let now = 0
  const tree = new AccessibilityTree(h.start, { timeout: 5, retryAfter: 1000, now: () => now })
  for (let i = 0; i < 3; i++) {
    assert.equal(await tree.find('Bold'), null)
    // The late reply arrives before the next lookup.
    h.children.at(-1).emit('message', { id: h.sent.at(-1).id })
  }
  assert.equal(h.children[0].killed, true)
  const lookup = tree.find('Bold')
  assert.equal(h.children.length, 2)
  h.children[1].emit('message', { id: h.sent.at(-1).id, unavailable: true })
  assert.equal(await lookup, null)
  assert.equal(await tree.find('Bold'), null)
  assert.equal(h.sent.length, 4)
  now = 1001
  tree.find('Bold')
  assert.equal(h.sent.length, 5)
})

test('a stopped command or an exiting helper ends the lookup at once', async () => {
  const h = fakeHelper()
  const tree = new AccessibilityTree(h.start, { timeout: 10000 })
  const stop = new AbortController()
  const pending = tree.find('Bold', stop.signal)
  stop.abort()
  assert.equal(await pending, null)
  const other = tree.find('Bold')
  h.children[0].emit('exit', 1)
  assert.equal(await other, null)
  tree.close()
  assert.equal(await tree.find('Bold'), null)
})

// The real helper, as a Node child. Without a reader (no permission, no
// accessibility bus, or Windows) it must still answer, so FreeDive moves on to OCR.
test(
  'the helper process always answers',
  { skip: process.platform === 'linux' && !process.env.DBUS_SESSION_BUS_ADDRESS },
  async () => {
    const child = fork(fileURLToPath(new URL('../desktop/accessibility-helper.mjs', import.meta.url)), [], {
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    try {
      const reply = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('no reply')), 8000)
        child.on('message', (data) => {
          clearTimeout(timer)
          resolve(data)
        })
        child.send({
          type: 'find',
          id: 1,
          label: 'FreeDive test label that matches nothing',
          exclude: process.pid,
        })
      })
      assert.equal(reply.id, 1)
      assert.ok(
        reply.unavailable || reply.error || reply.result === null || Array.isArray(reply.result.items),
      )
    } finally {
      child.kill()
    }
  },
)
