import { ink } from './ink.mjs'
const layer = document.getElementById('ink')
window.overlay.listen((a, area) => {
  // The window can be smaller than the screen that the marks are for.
  for (const side in area) layer.style[side] = area[side] + 'px'
  // FreeDive reads the names on the screen without its own marks in the way.
  if (a.name === 'hide') layer.style.visibility = a.on ? 'hidden' : ''
  else ink(layer, a)
})
