// What is at one point of the screen? A button, a row of a menu and a field each
// have one background colour. Follow that colour to its edges, and the text in it
// is what the control says. This only works with pixels in memory.
import { riskOf } from '../src/risk.mjs'

const apart = (bytes, p, [b, g, r]) =>
  Math.max(Math.abs(bytes[p] - b), Math.abs(bytes[p + 1] - g), Math.abs(bytes[p + 2] - r))
const step = (bytes, p, q) =>
  Math.max(
    Math.abs(bytes[p] - bytes[q]),
    Math.abs(bytes[p + 1] - bytes[q + 1]),
    Math.abs(bytes[p + 2] - bytes[q + 2]),
  )

// The most common colour in a small box. Letters cover less than their paper.
function commonColour({ bytes, width }, { left, right, top, bottom }) {
  const seen = new Map()
  let best = [0]
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const p = (y * width + x) * 4
      const key = ((bytes[p] >> 3) << 10) | ((bytes[p + 1] >> 3) << 5) | (bytes[p + 2] >> 3)
      let sum = seen.get(key)
      if (!sum) seen.set(key, (sum = [0, 0, 0, 0]))
      sum[0]++
      for (let c = 0; c < 3; c++) sum[c + 1] += bytes[p + c]
      if (sum[0] > best[0]) best = sum
    }
  }
  return best.slice(1).map((n) => n / best[0])
}

// All pixels of one background. Neighbours may differ a little, so a soft gradient
// or the blurred picture behind a menu is still one background.
function fill({ bytes, width, height }, paper, first, taken, mark) {
  const area = { left: width, right: -1, top: height, bottom: -1, paper, taken, mark }
  const queue = [first]
  taken[first] = mark
  while (queue.length) {
    const i = queue.pop()
    const x = i % width,
      y = (i - x) / width
    area.left = Math.min(area.left, x)
    area.right = Math.max(area.right, x)
    area.top = Math.min(area.top, y)
    area.bottom = Math.max(area.bottom, y)
    for (const n of [x && i - 1, x < width - 1 && i + 1, y && i - width, y < height - 1 && i + width]) {
      if (n === false || n === 0 || taken[n]) continue
      if (step(bytes, n * 4, i * 4) > 8 || apart(bytes, n * 4, paper) > 48) continue
      taken[n] = mark
      queue.push(n)
    }
  }
  return area
}

// The background around the point of a picture. There is none in a photo, or on an
// icon without any space around it.
function backgroundOf(picture) {
  const { bytes, width, height, scale, x, y } = picture
  for (const [across, down] of [
    [16, 8],
    [40, 18],
  ]) {
    const box = {
      left: Math.max(0, Math.round(x - across * scale)),
      right: Math.min(width - 1, Math.round(x + across * scale)),
      top: Math.max(0, Math.round(y - down * scale)),
      bottom: Math.min(height - 1, Math.round(y + down * scale)),
    }
    const paper = commonColour(picture, box)
    // From the nearest pixel outwards. The inside of an "o" is too small to count.
    const near = []
    for (let row = box.top; row <= box.bottom; row++) {
      for (let col = box.left; col <= box.right; col++) {
        if (apart(bytes, (row * width + col) * 4, paper) <= 16)
          near.push([(col - x) ** 2 + (row - y) ** 2, row * width + col])
      }
    }
    near.sort((a, b) => a[0] - b[0])
    const taken = new Uint8Array(width * height)
    let mark = 0
    for (const [, first] of near) {
      if (taken[first] || mark === 250) continue
      const area = fill(picture, paper, first, taken, ++mark)
      if (area.right - area.left >= 24 * scale && area.bottom - area.top >= 12 * scale) return area
    }
  }
  return null
}

// Everything that is written or drawn on a background, from 0 to 255. What lies
// outside of its edges is left out, so only the control itself remains.
function inkOn({ bytes, width, height }, { left, right, top, bottom, paper, taken, mark }) {
  const ink = new Uint8Array(width * height)
  for (let row = top; row <= bottom; row++) {
    const start = row * width
    let from = left,
      to = right
    while (from <= right && taken[start + from] !== mark) from++
    while (to >= left && taken[start + to] !== mark) to--
    for (let i = start + from; i <= start + to; i++)
      if (taken[i] !== mark) ink[i] = apart(bytes, i * 4, paper)
  }
  return ink
}

// Text readers know dark letters on white paper best, whatever the button's colours.
function darkOnWhite(ink, area, width) {
  const bytes = Buffer.alloc(ink.length * 4, 255)
  let strongest = 64
  for (let y = area.top; y <= area.bottom; y++)
    for (let x = area.left; x <= area.right; x++) strongest = Math.max(strongest, ink[y * width + x])
  for (let i = 0; i < ink.length; i++)
    if (ink[i]) bytes.fill(255 - Math.round((ink[i] * 255) / strongest), i * 4, i * 4 + 3)
  return bytes
}

// The empty box to tick, square or round, whose line goes through this place, or nothing.
function boxAround(place, { ink, width, height, scale }) {
  const within = (n, most) => Math.max(0, Math.min(most - 1, Math.round(n)))
  const queue = [],
    seen = new Set()
  const add = (col, row) => {
    const i = row * width + col
    if (col < 0 || row < 0 || col >= width || row >= height || ink[i] <= 40 || seen.has(i)) return
    seen.add(i)
    queue.push([col, row])
  }
  for (let row = within(place.top, height); row <= within(place.bottom, height); row++)
    for (let col = within(place.left, width); col <= within(place.right, width); col++) add(col, row)
  const box = { left: width, right: -1, top: height, bottom: -1 }
  while (queue.length) {
    const [col, row] = queue.pop()
    box.left = Math.min(box.left, col)
    box.right = Math.max(box.right, col)
    box.top = Math.min(box.top, row)
    box.bottom = Math.max(box.bottom, row)
    if (box.right - box.left > 26 * scale || box.bottom - box.top > 26 * scale) return null
    for (let down = -1; down <= 1; down++) for (let on = -1; on <= 1; on++) add(col + on, row + down)
  }
  const wide = box.right - box.left + 1,
    high = box.bottom - box.top + 1
  if (wide < 9 * scale || Math.abs(wide - high) > 2 * scale) return null
  // A box stands apart from its name. Right beside other letters it is an O, a C or a D.
  const apart = Math.round(Math.max(2.5 * scale, wide / 5))
  for (let row = box.top; row <= box.bottom; row++)
    for (let col = Math.max(0, box.left - apart); col <= Math.min(width - 1, box.right + apart); col++)
      if ((col < box.left || col > box.right) && ink[row * width + col] > 40) return null
  for (let row = Math.ceil(box.top + high / 4); row <= box.bottom - high / 4; row++)
    for (let col = Math.ceil(box.left + wide / 4); col <= box.right - wide / 4; col++)
      if (ink[row * width + col] > 40) return null
  return box
}

// Icons and torn words are read as a few short letters: "BB GG". Few names are.
const short = new Set(
  (
    'new tab all fit end top map day row box pen red hue pdf csv tag men art fun app see bar lab web api faq url rgb ' +
    'hex add set to bcc go up'
  ).split(' '),
)
function nameRisk(text) {
  const risk = riskOf(text)
  if (risk) return risk
  const parts = text.toLowerCase().match(/\p{L}+/gu) ?? []
  const clear = (part) =>
    part.length > 3 || short.has(part) || !/[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(part)
  return parts.some(clear) ? '' : 'unknown'
}
const worst = (boxes) => boxes.map((o) => riskOf(o.text)).find((risk) => risk && risk !== 'unknown')
const middle = (o) => (o.left + o.right) / 2
const tall = (o) => o.bottom - o.top
const joined = (boxes) =>
  [...boxes]
    .sort((a, b) => (a.bottom <= b.top ? -1 : b.bottom <= a.top ? 1 : a.left - b.left))
    .map((o) => o.text)
    .join(' ')

// Why a click on the point of a picture needs its own yes, or '', and what is
// written there. `inside` are the words that were read in the control alone,
// `around` those of the whole picture, as boxes in its pixels.
function judge(picture, { area, ink, inside: read, around }) {
  const { bytes, width, height, scale, x, y, edge = {}, hidden = [] } = picture
  const nothing = { risk: 'unknown', name: '' }
  if (!area) return nothing
  // Readers take the line of an empty box to tick for a sign, such as “•” or “_”, and often
  // only one side of it. The sign stands for the whole box, so no word is missing there.
  const boxed = (o) => ({ ...o, ...boxAround(o, { ink, width, height, scale }) })
  const inside = read.map((o) => (/[\p{L}\p{N}]/u.test(o.text) ? o : boxed(o)))
  const closed = (area.left > 0 || edge.left) && (area.right < width - 1 || edge.right)
  const low =
    (area.top > 0 || edge.top) &&
    (area.bottom < height - 1 || edge.bottom) &&
    area.bottom - area.top <= 64 * scale
  const button = low && closed
  const top = button ? area.top : Math.max(area.top, Math.round(y - 8 * scale))
  const bottom = button ? area.bottom : Math.min(area.bottom, Math.round(y + 8 * scale))
  // The pill lies on a part of it, and nobody knows what is below.
  const covers = ([left, high, wide, deep]) =>
    left <= area.right + 2 && left + wide >= area.left - 2 && high <= bottom + 2 && high + deep >= top - 2
  if (hidden.some(covers)) return nothing

  // Text on another button in the same row does not belong to this place.
  const own = (o) => {
    const pad = Math.ceil(1.5 * scale)
    const box = [o.left - pad, o.right + pad, o.top - pad, o.bottom + pad].map(Math.round)
    let on = 0,
      all = 0
    const count = (col, row) => {
      if (col < 0 || row < 0 || col >= width || row >= height) return
      all++
      if (area.taken[row * width + col] === area.mark) on++
    }
    for (let col = box[0]; col <= box[1]; col++) for (const row of [box[2], box[3]]) count(col, row)
    for (let row = box[2]; row <= box[3]; row++) for (const col of [box[0], box[1]]) count(col, row)
    return on > all * 0.4
  }
  // The line of text at this height. The next row of a menu must not count, but at
  // the border of two rows both do. A button is one thing, even with two lines.
  const line = (boxes) => {
    const level = (o) => Math.abs((o.top + o.bottom) / 2 - y)
    const found = boxes.filter((o) => o.bottom > top && o.top < bottom && own(o))
    const best = Math.min(...found.map(level))
    return button ? found : found.filter((o) => level(o) <= best + 0.35 * tall(o))
  }
  const across = (o, col = x) => Math.max(o.left - col, col - o.right)
  // The text right behind a box to tick is its name, wherever the box is clicked.
  const side = tickBox()
  const ticks = (o) => side && o.left >= side && o.left - side <= 1.2 * tall(o)
  const here = (boxes) => line(boxes).filter((o) => closed || across(o) <= 1.5 * tall(o) || ticks(o))
  const words = here(inside)
  const name = joined(words)
  // In the whole picture, two buttons can be read as one line, and the edge between them as
  // a sign: "Send | Save draft". Then only the part with the name of this one counts.
  const edges = /(?:^|\s+)[|¦[\](){}]+(?:\s+|$)/
  const shared = (o) =>
    closed && name && (o.left < area.left || o.right > area.right) && o.text.split(edges).includes(name)
  const risk = worst([...words, ...here(around).filter((o) => !shared(o))])
  if (risk) return { risk, name }

  const inked = (col, from, to) => {
    for (let row = Math.max(0, from); row <= Math.min(height - 1, to); row++)
      if (ink[row * width + col] > 40) return true
    return false
  }
  // The first column with something in it that nobody has read. The box of a word can end
  // a little too early, in the soft edge of its last letter.
  const unread = (from, to, high = top, deep = bottom) => {
    const on = (o, col) => col >= o.left - 1.5 * scale && col <= o.right + 1.5 * scale
    const read = (col) => inside.some((o) => o.bottom > high && o.top < deep && on(o, col))
    for (let col = Math.max(0, Math.round(from)); col <= Math.min(width - 1, to); col++)
      if (!read(col) && inked(col, high, deep)) return col
    return -1
  }
  if (words.length) {
    if (behind()) return nothing
    // A word right beside the known ones that was not read could change them all.
    // A thin line that goes on above and below is only a border.
    const torn = (from, to, o) => {
      const col = unread(from, to, Math.round(o.top), Math.round(o.bottom))
      const over = Math.round(3 * scale)
      const beyond = (row) => inked(col, row, row)
      return col >= 0 && !(beyond(Math.round(o.top) - over) && beyond(Math.round(o.bottom) + over))
    }
    const whole = (o) =>
      !torn(o.left - 0.4 * tall(o), o.left, o) && !torn(o.right, o.right + 0.4 * tall(o), o)
    return { risk: words.every(whole) && words.some((o) => !nameRisk(o.text)) ? '' : 'unknown', name }
  }

  const reach = 24 * scale
  const first = closed ? unread(area.left, area.right) : unread(x - reach, x + reach)
  if (first >= 0) return drawing()
  // An empty place. The name of a wide row can be further away. A row or an icon is
  // often taller than what is drawn in it, so this may still be the edge of one.
  const texts = [...inside, ...around]
  const high = low ? area.top : Math.max(area.top, Math.round(y - 22 * scale))
  const deep = low ? area.bottom : Math.min(area.bottom, Math.round(y + 22 * scale))
  const near = texts.filter((o) => o.bottom > high && o.top < deep && own(o))
  const icon = (o) => across(o) <= reach && !/\d/.test(o.text) && nameRisk(o.text) === 'unknown'
  if (!button && (near.some(icon) || drawn())) return { ...nothing, name }
  // The name of a large icon is below.
  const below = (o) => across(o) <= 40 * scale && o.top - y <= 80 * scale && o.bottom > y
  const names = line(texts)
  return { risk: worst(names.length ? names : [...near, ...texts.filter(below)]) ?? '', name }

  // The right side of the empty box or circle around the point, or 0. Its line is closed,
  // so the background inside of it is not that of the text.
  function tickBox() {
    const mark = area.taken[y * width + x]
    if (!mark || mark === area.mark) return 0
    let left = width,
      right = 0,
      high = height,
      deep = 0,
      all = 0
    area.taken.forEach((own, i) => {
      if (own !== mark) return
      const col = i % width,
        row = (i - col) / width
      left = Math.min(left, col)
      right = Math.max(right, col)
      high = Math.min(high, row)
      deep = Math.max(deep, row)
      all++
    })
    const wide = right - left + 1,
      long = deep - high + 1
    const square = Math.abs(wide - long) <= 2 * scale && wide >= 8 * scale && wide <= 24 * scale
    return square && all >= 0.7 * wide * long ? right : 0
  }

  // Whether something is drawn close to the point, such as the edge of a button. A
  // line from one side to the other is only a border.
  function drawn() {
    const from = Math.max(area.left, x - reach),
      to = Math.min(area.right, x + reach)
    const known = (col, row) =>
      near.some((o) => row >= o.top - scale && row <= o.bottom + scale && across(o, col) <= scale)
    for (let row = high; row <= deep; row++) {
      let all = true,
        some = false
      for (let col = from; col <= to; col++) {
        const i = row * width + col
        if (area.taken[i] === area.mark || apart(bytes, i * 4, area.paper) <= 40 || known(col, row))
          all = false
        else some = true
      }
      if (some && !all) return true
    }
    return false
  }

  // The drawing at the point or up to `far` beside it. Its parts are close together.
  function shape(far) {
    const gap = 5 * scale
    const nearest = (from, to, by) => {
      for (let col = Math.round(from); by > 0 ? col <= to : col >= to; col += by)
        if (col >= 0 && col < width && inked(col, top, bottom)) return col
    }
    const start = [nearest(x, x + far, 1), nearest(x, x - far, -1)].filter((col) => col !== undefined)
    if (!start.length) return null
    let [left] = start.sort((a, b) => Math.abs(a - x) - Math.abs(b - x))
    let right = left
    for (let col; (col = nearest(left - 1, left - gap, -1)) !== undefined;) left = col
    for (let col; (col = nearest(right + 1, right + gap, 1)) !== undefined;) right = col
    return { left, right }
  }

  // Whether the point is on a small drawing behind the words, such as the cross that
  // removes a label. That is a button of its own. In front of words it is their icon.
  function behind() {
    const icon = shape(3 * scale)
    if (!icon || icon.right - icon.left > 26 * scale) return false
    const before = (o) => o.left < icon.left - 5 * scale
    if (!words.some(before) || words.some((o) => o.right > icon.right + 5 * scale)) return false
    // A reader often takes a cross for an “x”. A real word there is no drawing.
    const read = words.find((o) => o.right > icon.left && o.left < icon.right)
    const last = read && (before(read) ? read.text.trim().split(/\s+/).at(-1) : read.text)
    return !last || nameRisk(last) === 'unknown'
  }

  // An icon says nothing, unless its name stands right below it.
  function drawing() {
    const icon = shape(reach)
    if (!icon) return nothing
    const { left, right } = icon
    if (right - left > 72 * scale) return nothing
    const filled = (row) => {
      for (let col = left; col <= right; col++) if (ink[row * width + col] > 40) return true
      return false
    }
    let end = y
    for (let row = y, free = 0; row < height && free < 2 * scale; row++) {
      free = filled(row) ? 0 : free + 1
      if (!free) end = row
    }
    const label = [...inside, ...around]
      .filter((o) => o.top >= end - 2 * scale && o.top - end <= 14 * scale && own(o))
      .filter((o) => Math.abs(middle(o) - (left + right) / 2) <= 5 * scale)
      .filter((o) => o.right - o.left <= 120 * scale)
    if (!label.length) return nothing
    return { risk: worst(label) ?? nameRisk(label[0].text), name: label[0].text }
  }
}

// Looks at the place around one point. `picture` is { bytes, width, height, scale,
// x, y, edge, hidden }: four bytes per pixel, `scale` pixels per point of the
// screen, the point itself, which sides are sides of the screen too, and what the
// pill covers. `read(bytes)` returns the words in such a picture as boxes { text,
// left, right, top, bottom }. `again(bytes)` does the same from closer, for a name that the
// first look has missed. The answer says why a click there needs its own yes, or '', what is
// written there, and which words are around.
export async function lookAt(picture, read, again) {
  const area = backgroundOf(picture)
  const ink = area && inkOn(picture, area)
  const alone = area && darkOnWhite(ink, area, picture.width)
  async function look(read) {
    const [inside, around] = await Promise.all([alone ? read(alone) : [], read(picture.bytes)])
    const words = [...inside, ...around].map((o) => o.text)
    return { ...judge(picture, { area, ink, inside, around }), words, area, picture }
  }
  const found = await look(read)
  if (!again || !area || found.name || found.risk !== 'unknown') return found
  const closer = await look(again)
  // Each look can see a risky question that the other one has missed.
  return closer.name ? { ...closer, words: [...found.words, ...closer.words] } : found
}

// Whether a place still looks exactly as it did in that earlier look.
export function sameLook({ area, picture }, now) {
  if (!area) return false
  const { bytes, width, height, scale, x, y } = picture
  if (width !== now.width || height !== now.height || x !== now.x || y !== now.y) return false
  if (now.hidden?.length || picture.hidden?.length) return false
  const from = Math.max(0, area.left - 2) * 4,
    to = Math.min(width, area.right + 3) * 4
  const last = Math.min(height - 1, area.bottom + 2, Math.round(y + 80 * scale))
  for (let row = Math.max(0, area.top - 2, Math.round(y - 32 * scale)); row <= last; row++) {
    const start = row * width * 4
    if (
      Buffer.compare(bytes.subarray(start + from, start + to), now.bytes.subarray(start + from, start + to))
    )
      return false
  }
  return true
}
