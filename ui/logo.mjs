// The logo: the mouse pointer, which is what FreeDive moves, stands in the wave. It is a map
// of squares. One sign is one square: 0 to f are the 16 colours, a dot is empty.
// `big` is for large pictures. `small` has a bolder pointer for the round button and small
// icons. `bar` is for the menu bar, where the system picks the one colour.
import { LIGHT, VIVID } from './wave.mjs'

const ALL = [...VIVID, ...LIGHT]
const rows = (text) => text.trim().split(/\s+/)

export const LOGO = {
  big: rows(`
    ................
    .....1..........
    .....11.........
    .....191........
    .....1980.......
    .....08880......
    .....088880.....
    .....0888f87....
    .....78ffff77...
    .....7fffff777..
    .....7ff7ff7....
    .4...7f..6ee6..5
    4.4.566..6ee6.5.
    .c.4.5.5..66.5.4
    c4cc4d5d5d5d5dc4
    4cccccddddddcccc`),
  small: rows(`
    ..1.........
    ..11........
    ..191.......
    ..1980......
    ..08880.....
    ..088880....
    ..0888877...
    ..08887777..
    ..08877.....
    ..77.77.....
    ..7..777....
    45.4..77.454`),
  bar: rows(`
    ....0...........
    ....00..........
    ....000.........
    ....0000........
    ....00000.......
    ....000000......
    ....0000000.....
    ....00000000....
    ....000000......
    ....000.00......
    ....00..000.....
    ....0....00.....
    ................
    .0...0...0...0..
    000.000.000.000.
    ................`),
}

/** The squares of a map as SVG, one path for each colour. */
export function squares(map, { cell = 1, dot = cell, x = 0, y = 0, colour } = {}) {
  const ways = new Map()
  map.forEach((row, r) =>
    [...row].forEach((sign, c) => {
      if (sign === '.') return
      const fill = colour ?? ALL[parseInt(sign, 16)]
      const inset = (cell - dot) / 2
      const way = `M${x + c * cell + inset} ${y + r * cell + inset}h${dot}v${dot}h-${dot}z`
      ways.set(fill, (ways.get(fill) ?? '') + way)
    }),
  )
  return [...ways].map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join('')
}

/** The bare logo for the round button: 12 x 12 squares, sharp at 12, 24 or 36 px. */
export const mark = () =>
  `<svg viewBox="0 0 12 12" aria-hidden="true" shape-rendering="crispEdges">${squares(LOGO.small)}</svg>`

/** The menu bar icon: black squares with one pixel of air around them, 18 px or a multiple. */
export const bar = (size) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-1 -1 18 18" shape-rendering="crispEdges">${squares(LOGO.bar, { colour: '#000' })}</svg>`

/** The app icon. Small sizes use whole pixels and the bolder pointer. */
export function icon(size) {
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 `
  const small = { 16: [0, 4, 1, 2], 32: [1, 7, 2, 4], 48: [2, 11, 3, 6] }[size]
  if (small) {
    const [space, corner, cell, at] = small
    const wide = size - space * 2
    return (
      open +
      `${size} ${size}"><rect x="${space + 0.5}" y="${space + 0.5}" width="${wide - 1}" height="${wide - 1}" rx="${corner}" fill="#1c1c1c" stroke="#3b3b3b"/>` +
      `<g shape-rendering="crispEdges">${squares(LOGO.small, { cell, x: at, y: at })}</g></svg>`
    )
  }
  if (size === 64)
    return (
      open +
      `64 64"><defs><clipPath id="tile"><rect x="3" y="3" width="58" height="58" rx="14"/></clipPath></defs>` +
      `<rect x="3" y="3" width="58" height="58" rx="14" fill="#1c1c1c"/>` +
      `<g clip-path="url(#tile)" shape-rendering="crispEdges">${squares(LOGO.big, { cell: 4, dot: 3 })}</g>` +
      `<rect x="3.5" y="3.5" width="57" height="57" rx="13.5" fill="none" stroke="#3b3b3b"/></svg>`
    )
  // 912 of 1024 with corners of 224, as before. The tile cuts off the wave.
  const art = { cell: 57, dot: 45, x: 56, y: 56 }
  return (
    open +
    `1024 1024"><defs><clipPath id="tile"><rect x="56" y="56" width="912" height="912" rx="224"/></clipPath>` +
    `<filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="62"/></filter></defs>` +
    `<rect x="56" y="56" width="912" height="912" rx="224" fill="#1c1c1c"/><g clip-path="url(#tile)">` +
    `<g filter="url(#glow)" opacity=".42">${squares(LOGO.big, { ...art, dot: 57 })}</g>${squares(LOGO.big, art)}</g>` +
    `<rect x="60" y="60" width="904" height="904" rx="220" fill="none" stroke="#3b3b3b" stroke-width="8"/></svg>`
  )
}
