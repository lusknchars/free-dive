// Compares a click of the free AI with the words that it names for it: a small model can read
// “Documentation” and point beside it. The text reader knows where these words really stand.
import { wordPlaces } from './ocr.mjs'
import { letters, sameWord } from './own-places.mjs'

// A small model names the thing that it wants to click, but it can point at another one. The name is
// what stands in quotes, or all of it without what kind of thing that is.
const quoted = /(?:^|[\s(])["'“‘„«「]([\p{L}\p{N}][^\n]{0,58}?)["'”’“»」](?=$|[\s.,;:)])/u
const kind =
  /^(?:the|an?)\s+|(?:\s+(?:button|link|tab|menu|item|option|icon|field|bar|box|label|heading|entry|drop-?down|combo\s?box|input|switch|toggle|slider|check\s?box|radio|picker|text|title|logo|image|section|list|row|cell|column|folder|file|directory|page))+$/gi
// “the box for 'Milk'” is not the place of this word, only the same row.
const belongs = /\b(?:for|of|to|by|with|beside|near|under|above|below|behind|after|before)\s+(?:the\s+)?["'“‘„«「]/iu
// Things that have their name beside them.
const beside = /\b(?:drop-?down|select\w*|combo\s?box|field|input|switch|toggle|slider|check\s?box|radio|picker|box)\b/i
const drawn = /\b(?:box|check\s?box|radio|icon|switch|toggle|arrow|circle|button)\b/i
const plain = (text) => letters(text).replace(/[^\p{L}\p{N}]+/gu, '')
const tall = (o) => Math.max(o.height, 12)

// The words around the ones from i to j, without a gap between them: “View history” for “history”.
// A line or a dot between two links keeps them apart.
const apart = /^[|¦·•∙/\\<>‹›«»–—-]+$/u
function phrase(words, i, j) {
  const isNext = (a, b) =>
    !apart.test(a.text) && !apart.test(b.text) && b.left - a.right < ((a.right - a.left) / a.text.length) * 1.5
  const first = i
  const last = j
  while (i > 0 && first - i < 3 && isNext(words[i - 1], words[i])) i--
  while (j + 1 < words.length && j - last < 3 && isNext(words[j], words[j + 1])) j++
  return words
    .slice(i, j + 1)
    .map((o) => o.text)
    .join(' ')
}

// Where these words stand, each time as whole words of one row.
function standing(labels, name) {
  const target = plain(name)
  return labels.flatMap((label) => {
    const words = wordPlaces(label)
    const found = []
    for (let i = 0; i < words.length; i++) {
      let read = plain(words[i].text)
      if (!read) continue
      let j = i
      while (read.length < target.length && j + 1 < words.length) read += plain(words[++j].text)
      if (read !== target) continue
      const [left, right] = [words[i].left, words[j].right]
      const text = phrase(words, i, j)
      found.push({ label, text, left, right, y: label.y, height: label.height, letter: (right - left) / target.length })
    }
    return found
  })
}

// The word right at this place. A single letter can be a picture that the reader takes for one.
const wordUnder = (labels, { x, y }) =>
  labels
    .flatMap((label) =>
      wordPlaces(label).map((o, i, all) => ({ ...o, label, all: phrase(all, i, i), y: label.y, height: label.height })),
    )
    .filter((o) => {
      const letter = (o.right - o.left) / o.text.length
      return (
        plain(o.text).length > 1 && x > o.left - letter && x < o.right + letter && Math.abs(o.y - y) <= tall(o) * 0.8
      )
    })
    .sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0]

// The words of a small box or circle can do nothing when they are clicked. It is left of them, and
// the reader can take it for signs of its own: “(_) Milk” or “O Small”.
const sign = /^(?:[^\p{L}\p{N}]+|[oOQD0]|[[({|]\p{L}[\])}|]?|[CDJLOU][\])}|])$/u
export function boxBeside(labels, at) {
  const under = wordUnder(labels, at)
  if (!under) return
  const words = wordPlaces(under.label)
  const letter = (under.right - under.left) / under.text.length
  const isNear = (i, gap) => i > 0 && words[i].left - words[i - 1].right < letter * gap
  let i = words.findIndex((o) => o.left === under.left)
  while (isNear(i, 1.5)) i--
  const isSign = (o) => sign.test(o.text)
  const box = isSign(words[i]) ? words[i++] : isNear(i, 4) && isSign(words[i - 1]) ? words[i - 1] : undefined
  const x = box ? (box.left + box.right) / 2 : words[i].left - letter * 1.6
  return { text: phrase(words.slice(i), 0, 0), x: Math.max(0, Math.round(x)), y: Math.round(under.y) }
}

// The place that the model means with its name for a thing. Undefined if there is nothing to say:
// the words are there, or nobody can tell. `sure` places need no question to the model.
export function pointed(labels, { what = '', x, y }) {
  const quote = quoted.exec(what)?.[1]
  const name = (quote ?? what.replace(kind, '')).trim()
  if (plain(name).length < 2) return
  const isWhole = (o) => plain(o.text) === plain(name)
  const spot = (o) => ({
    x: Math.round((o.left + o.right) / 2),
    y: Math.round(o.y),
    ...(!isWhole(o) && { text: o.text }),
  })
  const under = wordUnder(labels, { x, y })
  const rows = (o) => Math.abs(o.y - y) / tall(o)
  const all = standing(labels, name)
    .map((o) => ({ ...o, dx: Math.max(0, o.left - x, x - o.right) / o.letter, dy: rows(o) }))
    .sort((a, b) => a.dx / 2.5 + a.dy - (b.dx / 2.5 + b.dy))
  const [one] = all
  // A link is only as wide as its words. So a click right beside them, or on the line between two
  // links, goes to the middle of the words.
  const row = one ? labels.filter((o) => Math.abs(o.y - one.y) * 2 < tall(o)).flatMap(wordPlaces) : []
  const isApart = (o) => apart.test(o.text) && o.right > x - one.letter * 3 && o.left < x + one.letter * 3
  const isOn = row.some((o) => x >= o.left && x <= o.right && !apart.test(o.text))
  const near = one?.dx > 0 && (one.dx <= 0.7 || (one.dx <= 3 && row.some(isApart)))
  if (near && one.dy <= 0.8 && !isOn && !drawn.test(what) && !belongs.test(what))
    return { name, places: [spot(one)], sure: true }
  // On the words, unless another row is nearer.
  if (all.some((o) => o.dx <= 2 && o.dy <= 1 && (!under || o.dy <= rows(under) + 0.25))) return
  if (under) {
    const word = plain(under.text)
    const isPart = plain(name).includes(word) || word.includes(plain(name))
    if (isPart || name.split(/\s+/).some((o) => plain(o).length > 2 && sameWord(under.text, o))) return
    // “Search” and “Wikipedia” in the same field.
    const between = (o) =>
      wordPlaces(o.label).filter(
        (w) => w.left >= Math.min(o.right, under.right) && w.right <= Math.max(o.left, under.left),
      )
    if (all.some((o) => o.label === under.label && o.dx <= 12 && between(o).every((w) => plain(w.text)))) return
  }
  if (quote && belongs.test(what) && (!one || one.dy <= 2.5)) return
  if (one && beside.test(what) && one.dx <= 40 && one.dy <= 3) return
  // A place where nothing else belongs to these words comes first, “View history” is another link.
  const places = all
    .toSorted((a, b) => isWhole(b) - isWhole(a))
    .slice(0, 3)
    .map(spot)
  if (!under) {
    // Next to the words can be a thing that belongs to them.
    return !one || (one.dx <= 25 && one.dy <= 4) ? undefined : { name, places }
  }
  // Only the exact words of a thing can be missing, not a description of it.
  const isExact = quote || (/^(?!The\s)[\p{Lu}\p{N}]/u.test(what) && name.split(/\s+/).length < 5)
  if (one || (isExact && labels.length > 3)) return { name, places, under: under.all }
}
