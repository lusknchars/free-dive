import { ink } from './ink.mjs'
const layer = document.getElementById('ink')
window.overlay.listen((a) => {
  // FreeDive reads the names on the screen without its own marks in the way.
  if (a.name === 'hide') layer.style.visibility = a.on ? 'hidden' : ''
  else ink(layer, a)
})
