// The small card under the menu bar icon: the same five entries as the system menu, and the
// same keys. `tray.choose(id)` tells the main process what was chosen, '' closes the card.
import { t } from './language.mjs'
import { shore } from './wave.mjs'

const ENTRIES = [
  ['show', '显示 FreeDive'],
  ['hide', '隐藏'],
  null,
  ['settings', '设置…'],
  ['practice', '练习画布'],
  null,
  ['quit', '退出 FreeDive'],
]

const menu = document.getElementById('menu')
const light = document.createElement('div')
light.className = 'light'
menu.append(light)
const items = []
for (const entry of ENTRIES) {
  const row = document.createElement(entry ? 'button' : 'div')
  row.setAttribute('role', entry ? 'menuitem' : 'separator')
  if (entry) {
    row.tabIndex = -1
    row.textContent = t(entry[1])
    row.style.setProperty('--n', items.length)
    row.onclick = () => choose(entry[0])
    row.onpointermove = () => go(items.indexOf(row))
    items.push(row)
  }
  menu.append(row)
}
const edge = document.createElement('div')
edge.className = 'shore'
menu.append(edge)
shore(edge, 224)

const choose = (id) => window.tray?.choose(id)
let at = -1
function go(next) {
  if (next === at) return
  items[at]?.removeAttribute('data-on')
  // The first light appears in its place, the next ones glide there.
  if (at < 0) light.style.transitionProperty = 'opacity'
  at = next
  light.style.opacity = at < 0 ? 0 : 1
  if (at < 0) return menu.focus()
  items[at].dataset.on = ''
  items[at].focus({ preventScroll: true })
  light.style.translate = `0 ${items[at].offsetTop}px`
  light.offsetTop
  light.style.transitionProperty = ''
}
menu.tabIndex = -1
menu.onpointerleave = () => go(-1)
addEventListener('keydown', (e) => {
  const last = items.length - 1
  const to = { ArrowDown: at < last ? at + 1 : 0, ArrowUp: at > 0 ? at - 1 : last, Home: 0, End: last }[e.key]
  if (e.key === 'Escape') choose('')
  else if (to !== undefined) go(to)
  else if (e.key.length === 1 && e.key !== ' ') {
    // A letter goes to the next entry that starts with it.
    const order = items.map((_, i) => (at + 1 + i + items.length) % items.length)
    const hit = order.find((i) => items[i].textContent.toLowerCase().startsWith(e.key.toLowerCase()))
    if (hit !== undefined) go(hit)
  } else if (e.key !== 'Tab') return
  e.preventDefault()
})
// The window waits out of sight. Each time it opens, the card starts fresh.
window.tray?.listen((place) => {
  go(-1)
  menu.hidden = !place
  if (!place) return
  menu.style.setProperty('--at', place.at - 14 + 'px')
  menu.classList.toggle('up', place.up)
  menu.focus()
})
menu.hidden = !!window.tray
menu.focus()
