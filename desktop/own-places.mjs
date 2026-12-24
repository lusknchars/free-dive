// Finds a line or some words of a text on the screen, for the free AI. The model
// names them and says about where they are, the text reader says exactly where.
import { wordPlaces } from './ocr.mjs'

// A reader takes one letter for another and loses small signs, so only letters and
// digits count. A line without any of them, like "}", has to be the same.
const letters = (text) => {
  const plain = text.normalize('NFKC').toLowerCase()
  return plain.replace(/[^\p{L}\p{N}]+/gu, '') || plain.trim()
}

// The text cursor looks like a sign at the edge of a word, as in "hall|" or "[Shopping".
// A real sign of this kind has a partner in its row.
function wordsOf(label) {
  const words = wordPlaces(label)
  const sign = words.map((o) => o.text.replace(/[^|[\]]/g, '')).join('')
  if (sign.length !== 1) return words
  const plain = (text) =>
    text.length < 2 ? text : text.startsWith(sign) ? text.slice(1) : text.endsWith(sign) ? text.slice(0, -1) : text
  return words.map((o) => ({ ...o, text: plain(o.text) }))
}

// How many letters have to change to get from one text to the other, from 0 to 1.
function unlike(a, b) {
  if (a === b) return 0
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length] / Math.max(a.length, b.length)
}

// The most similar one, and of those that are the same the one nearest to the model's place.
function nearest(all, { x, y }, limit) {
  const fits = all.filter((o) => o.score <= limit).map((o) => ({ ...o, far: Math.hypot(o.x - x, o.y - y) }))
  return fits.sort((a, b) => a.score - b.score || a.far - b.far)[0]
}

// Where a line ends, or where it begins if something has to go above it. A long line
// fills several rows: its end is in the last one.
export function findLine(labels, { line, x, y }, above) {
  const want = letters(line)
  const all = labels.flatMap((label) => {
    const words = wordPlaces(label)
    if (!words.length) return []
    const row = letters(words.map((o) => o.text).join(''))
    const size = Math.min(row.length, want.length)
    const piece = (text) => (above ? text.slice(0, size) : text.slice(-size))
    const score = Math.min(unlike(row, want), size > 5 ? 0.1 + unlike(piece(row), piece(want)) : 1)
    const edge = above ? (dashApart(labels, label) ?? words[0]).left : Math.min(1000, words.at(-1).right + 5)
    return { score, x: label.x, y: label.y, edge }
  })
  const found = want && nearest(all, { x, y }, 0.3)
  return found && { x: Math.round(found.edge), y: found.y }
}

// In front of a line of a list stands a sign or a number.
export const isDash = (text) => /^(?:[^\p{L}\p{N}]|\d{1,3}[.)])$/u.test(text)
const sameRow = (a, b) => Math.abs(a.y - b.y) * 2 < b.height

// Of small letters the reader takes this sign for a label of its own.
function dashApart(labels, label) {
  const before = labels.filter((o) => o !== label && o.x < label.x && sameRow(o, label))
  const words = before.length === 1 ? wordPlaces(before[0]) : []
  return words.length === 1 && isDash(words[0].text) ? words[0] : undefined
}

// Some words that stand next to each other in one row.
export function findWords(labels, { old, x, y }) {
  const want = old.trim().split(/\s+/)
  const name = want.map(letters).join(' ')
  const all = labels.flatMap((label) => {
    const words = wordsOf(label)
    return words.flatMap((first, i) => {
      const run = words.slice(i, i + want.length)
      if (run.length < want.length) return []
      const score = unlike(run.map((o) => letters(o.text)).join(' '), name)
      const middle = (first.left + run.at(-1).right) / 2
      const here = {
        score,
        x: middle,
        y: label.y,
        label,
        words: run,
        before: words[i - 1],
        after: words[i + want.length],
        dash: i === 1 && isDash(words[0].text) ? words[0] : i ? undefined : dashApart(labels, label),
      }
      // “Ana” in “greet("Ana")”: about there, by the number of its letters.
      const at = want.length === 1 && score ? first.text.toLowerCase().indexOf(old.trim().toLowerCase()) : -1
      if (at < 0) return [here]
      const inside = first.left + ((at + old.trim().length / 2) * (first.right - first.left)) / first.text.length
      return [here, { score: 0.1, x: inside, y: label.y, inside: true }]
    })
  })
  return name && nearest(all, { x, y }, 0.2)
}

// If the reader has seen any words about there. It can miss a row, for example the one
// with the text cursor in it, or see only the dash of a list.
export const seenAt = (labels, { x, y }) =>
  labels.some(
    (o) =>
      /[\p{L}\p{N}]/u.test(o.text) && Math.abs(o.y - y) * 2 <= o.height + 10 && Math.abs(o.x - x) * 2 <= o.width + 150,
  )

// If nothing else stands in the row of these words, or only the dash of a list.
export const wholeRow = (labels, { label, before, after, dash }) =>
  (!before || !!dash) &&
  !after &&
  labels.every((o) => o === label || !sameRow(o, label) || (!!dash && wordPlaces(o)[0] === dash))

export const sameLine = (a, b) => letters(a) === letters(b)
