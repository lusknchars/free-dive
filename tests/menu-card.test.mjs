import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { CARD, cardPlace, createMenuCard } from '../desktop/menu-card.mjs'

const area = { x: 0, y: 38, width: 1440, height: 862 }

test('the menu card stands under a menu bar icon and stays on the screen', () => {
  const middle = cardPlace({ x: 700, y: 0, width: 30, height: 38 }, area)
  assert.deepEqual(middle, { x: 589, y: 38, ...CARD, at: 126, up: false })
  // The last icon in the corner: the card moves in, and still grows out of its icon.
  const corner = cardPlace({ x: 1400, y: 0, width: 30, height: 38 }, area)
  assert.equal(corner.x + corner.width, 1440)
  assert.equal(corner.x + corner.at, 1415)
  // A second screen to the left of the first one.
  const left = cardPlace({ x: -1910, y: 5, width: 30, height: 24 }, { x: -1920, y: 30, width: 1920, height: 1050 })
  assert.equal(left.x, -1920)
  assert.equal(left.y, 30)
})

test('the menu card stands above a taskbar icon at the bottom', () => {
  const place = cardPlace({ x: 1700, y: 1040, width: 24, height: 40 }, { x: 0, y: 0, width: 1920, height: 1040 })
  assert.equal(place.up, true)
  assert.equal(place.y + place.height, 1040)
  // An icon in the small box over the taskbar.
  const box = cardPlace({ x: 1700, y: 960, width: 32, height: 32 }, { x: 0, y: 0, width: 1920, height: 1040 })
  assert.equal(box.y + box.height, 960)
})

function setup() {
  const made = []
  const ipcMain = new EventEmitter()
  const done = []
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super()
      this.options = options
      this.sent = []
      this.visible = false
      this.webContents = Object.assign(new EventEmitter(), { send: (...args) => this.sent.push(args) })
      for (const name of ['setAlwaysOnTop', 'setVisibleOnAllWorkspaces', 'focus']) this[name] = () => {}
      made.push(this)
    }
    loadFile = async (page, { query }) => (this.loaded = [page, query.lang])
    setBounds = (bounds) => (this.bounds = bounds)
    show = () => (this.visible = true)
    hide = () => (this.visible = false)
    isDestroyed = () => !!this.gone
    destroy = () => (this.gone = true)
  }
  const actions = {}
  for (const id of ['show', 'hide', 'settings', 'quit']) actions[id] = () => done.push(id)
  const card = createMenuCard({
    BrowserWindow,
    ipcMain,
    screen: { getDisplayMatching: () => ({ workArea: area }) },
    tray: { getBounds: () => ({ x: 700, y: 0, width: 30, height: 38 }) },
    page: 'menu.html',
    webPreferences: {},
    restrict: (w) => (w.restricted = true),
    actions,
  })
  const choose = (id, from = made.at(-1).webContents) => ipcMain.emit('menu', { sender: from }, id)
  return { card, made, done, choose }
}

test('a click on the icon opens the card, and one choice does one thing and closes it', async () => {
  const { card, made, done, choose } = setup()
  await card.prepare('en')
  assert.equal(made.length, 1)
  assert.equal(made[0].visible, false)
  assert.equal(made[0].restricted, true)
  choose('quit')
  assert.deepEqual(done, [], 'A card that nobody sees chooses nothing.')
  await card.toggle('en')
  assert.equal(made.length, 1)
  assert.equal(made[0].visible, true)
  assert.deepEqual(made[0].sent.at(-1), ['menu', { at: 126, up: false }])
  choose('quit', {})
  choose('constructor')
  assert.deepEqual(done, [])
  assert.equal(made[0].visible, false)
})

test('the card closes when the person goes elsewhere, and the same click does not open it again', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 10_000 })
  const { card, made, done, choose } = setup()
  await card.toggle('en')
  made[0].emit('blur')
  assert.equal(made[0].visible, false)
  assert.deepEqual(made[0].sent.at(-1), ['menu', null])
  await card.toggle('en')
  assert.equal(made[0].visible, false)
  t.mock.timers.tick(400)
  await card.toggle('en')
  assert.equal(made[0].visible, true)
  choose('settings')
  assert.deepEqual(done, ['settings'])
  assert.equal(made[0].visible, false)
  // Another language is another page.
  t.mock.timers.tick(400)
  await card.toggle('zh')
  assert.equal(made[0].gone, true)
  assert.deepEqual(made[1].loaded, ['menu.html', 'zh'])
  card.destroy()
  assert.equal(made[1].gone, true)
})

test('the card fits into its window, with its shadow', () => {
  const style = readFileSync(new URL('../ui/menu.css', import.meta.url), 'utf8')
  const page = readFileSync(new URL('../ui/menu.mjs', import.meta.url), 'utf8')
  const rule = (name) => style.slice(style.indexOf(name + ' {')).split('}')[0]
  const sizes = (name, key) => rule(name).match(new RegExp(`\\n  ${key}: ([^;]+);`))[1].split(' ').map(parseFloat)
  const [above, beside, below] = sizes('body', 'padding')
  const [top, , foot] = sizes('#menu', 'padding')
  const [width] = sizes('#menu', 'width')
  assert.match(rule('#menu'), /box-sizing: border-box;/, 'The padding is a part of the width.')
  assert.equal(beside + width + beside, CARD.width)
  assert.equal(+page.match(/shore\(edge, (\d+)\)/)[1], width, 'The wave is as wide as the card.')
  const rows = page.match(/^  \['/gm).length * sizes("#menu [role='menuitem']", 'height')[0]
  const [line, gap] = [...sizes("#menu [role='separator']", 'height'), ...sizes("#menu [role='separator']", 'margin')]
  const lines = page.match(/^  null,/gm).length * (gap + line + gap)
  assert.equal(above + top + rows + lines + foot + below, CARD.height)
})

test('the card has the same entries as the system menu', () => {
  const page = readFileSync(new URL('../ui/menu.mjs', import.meta.url), 'utf8')
  const main = readFileSync(new URL('../desktop/main.mjs', import.meta.url), 'utf8')
  const entries = [...page.matchAll(/^  \['(\w+)', '([^']+)'\]/gm)].map((m) => [m[1], m[2]])
  assert.equal(entries.length, 4)
  const system = [...main.matchAll(/label: zh \? '([^']+)' : '[^']+', click: trayActions\.(\w+)/g)].map((m) => [m[2], m[1]])
  assert.deepEqual(entries, system)
})
