// Looks again at what the free AI has written or deleted. A small model likes to say too
// early that it is done, so what the text reader finds on the new picture counts.
import { wordPlaces } from './ocr.mjs'
import { around, isDash, letters, signOf, unlike } from './own-places.mjs'

const beside = (a, b) => Math.abs(a - b) <= 6
const joined = (words) => letters(words.map((o) => o.text ?? o).join(''))

// The same row, give or take some letters. A long line goes on in the next one.
const alike = (row, words, limit = 0.3) =>
  unlike(row, words) <= limit || (row.length > 5 && unlike(row, words.slice(0, row.length)) <= 0.2)

// One row of a text: its words, and in front of them the dash of a list.
function rowOf(labels, label) {
  const sign = signOf(labels, label)
  const words = wordPlaces(label).filter((o) => o !== sign)
  return { y: label.y, height: label.height, left: words[0]?.left, sign, words, text: joined(words) }
}

// The rows of the text that this one belongs to, from top to bottom: they begin at the same place.
const rowsOf = (labels, { left, sign }) =>
  labels
    .map((label) => rowOf(labels, label))
    .filter((o) => o.words.length > 1 || (o.words.length && !isDash(o.words[0].text)))
    .filter((o) => [left, sign?.left].some((x) => beside(o.left, x) || beside(o.sign?.left, x)))
    .sort((a, b) => a.y - b.y)
// Another window next to this one does not count.
const paperOf = (labels) => labels.filter((o) => !o.aside)

// How far one row is from the next.
function gapOf(rows, { height }) {
  const gaps = rows.slice(1).map((o, i) => o.y - rows[i].y).filter((gap) => gap > height * 0.8)
  return gaps.length ? Math.min(...gaps) : height * 1.6
}

// Nothing stands right above the first row of a text: without its words it cannot go up into
// another one, so the row below has to come up to it.
export function isFirst(all, label) {
  const labels = around(all, label)
  const line = rowOf(labels, label)
  const rows = rowsOf(labels, line)
  const i = rows.findIndex((o) => o.y === line.y)
  const next = rows[i + 1]
  // Its own dash can be there, and only the reader has missed it.
  if (!next || (next.sign && !line.sign)) return false
  return i < 1 || line.y - rows[i - 1].y > gapOf(rows, line) * 1.5
}

// The words of the line that is at this place, or that ends right in front of it: what is typed
// there goes into that line. Between the rows of a form or a menu there is more room.
export function lineAt(all, { x, y }) {
  const here = (o) => Math.abs(o.y - y) * 2 <= o.height + 6 && Math.abs(o.x - x) * 2 <= o.width + o.height * 4
  const label = all.find((o) => /[\p{L}\p{N}]/u.test(o.text) && here(o))
  if (!label) return
  const labels = around(all, label)
  const line = rowOf(labels, label)
  const rows = rowsOf(labels, line)
  const gap = gapOf(rows, line)
  const close = rows.some((o) => o.y !== line.y && Math.abs(o.y - line.y) < gap * 2.4)
  return close && gap < Math.max(...rows.map((o) => o.height)) * 2.1 ? spoken(line) : undefined
}

// A row that was there before and has to be there still. Where no room was left for it, it
// can have moved out of the window.
function lost(before, old, now, i, moved, gap) {
  const last = old.at(-1)
  const end = Math.min(1000, ...before.filter((o) => o.y > last.y + gap / 2).map((o) => o.y))
  // Of a short row one letter can be wrong, if no other row reads like that.
  const there = (o) => (row) =>
    alike(row.text, o.text) ||
    (unlike(row.text, o.text) * Math.max(row.text.length, o.text.length) <= 1 &&
      !old.some((other) => other !== o && other.text === row.text))
  return old.find((o, j) => {
    if (j === i || Math.abs(j - i) > 2 || now.some(there(o))) return false
    const y = o.y + moved
    return y > now[0].y - gap / 2 && y + gap * 2 < end
  })
}

const wrong = {
  added: (words) => `"${words}" was typed, but it is not in its place on the picture. Look where it went.`,
  stays: (words) => `"${words}" is still on the picture, so that change has not worked.`,
  changed: (words) => `"${words}" was typed, but it is not on the picture. Look what is there now.`,
  lost: (words) =>
    `the line "${words}" was there before the last change and is not on the picture now. If it is gone, take the last change back with the key primary+z.`,
}
// Shown to the person when FreeDive asks before that step.
export const emptyLine = '删除空行'
const spoken = (row) => row.words.map((o) => o.text).join(' ')
// What the text reader has found is told to the model. It misreads small letters, and then it
// takes back what was right, or goes on with the next line.
const right = {
  there: (words) => ({ now: words ? `"${words}" is there now.` : 'it is there now.' }),
  gone: (rows) => {
    const names = rows.filter(Boolean).map((row) => `"${spoken(row).slice(0, 80)}"`)
    const next = names[1] ? `The lines ${names.join(' and ')} next to it are` : `The line ${names[0]} next to it is`
    return { now: 'it is gone.' + (names[0] ? ` ${next} still there.` : '') }
  },
}

// `change` is what the model wanted, the texts that FreeDive has typed for it, the labels from
// before and the one that it was about. The answer is empty if all is as it should be. Else it
// has the steps that mend it or what is wrong, or it says that nobody can tell.
export function judge({ did, typed, before: all, label, mends }, seen) {
  if (!label || !seen?.length) return { unsure: true }
  const before = around(all, label)
  const labels = paperOf(seen)
  const line = rowOf(before, label)
  const old = rowsOf(before, line)
  const now = rowsOf(labels, line)
  const i = old.findIndex((o) => o.y === line.y && o.left === line.left)
  const gap = gapOf(old, line)
  if (i < 0) return { unsure: true }
  return did.name === 'newLine'
    ? added({ did, typed, before, labels, line, old, now, i, gap })
    : changed({ did, before, labels, label, line, old, now, i, gap, mends })
}

// The row that was there before, in the new picture.
const again = (now, row, y = row.y) =>
  now.filter((o) => alike(o.text, row.text)).sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0]

function added({ did, typed, before, line, old, now, i, gap }) {
  const above = /^(?:start|above)$/.test(did.where)
  const anchor = again(now, line)
  if (!anchor) return { unsure: true }
  const at = now.indexOf(anchor)
  const count = (rows, text) => rows.filter((o) => alike(o.text, text)).length
  const found = typed.map((words, k) => {
    const text = letters(words)
    // Right next to the line one letter more may be wrong.
    const next = now[above ? at - typed.length + k : at + 1 + k]
    const former = old[above ? i - 1 : i + 1]
    const far = next ? unlike(next.text, text) : 1
    if (far <= 0.5 && !(former && unlike(next.text, former.text) < far)) return next
    return count(now, text) > count(old, text) ? now.find((o) => alike(o.text, text)) : undefined
  })
  const missing = typed[found.findIndex((row) => !row)]
  if (missing) return { wrong: wrong.added(missing) }
  const gone = lost(before, old, now, i, anchor.y - line.y, gap)
  if (gone) return { wrong: wrong.lost(spoken(gone)), done: true }
  // A word processor puts the dash of a list in front of a new line by itself, a plain text
  // does not: then the words begin where the dash of the line next to them stands.
  const { sign } = line
  if (!sign || line.left - sign.left < 4) return right.there()
  const bare = found.filter((row) => !row.sign && Math.abs(row.left - sign.left) * 2 < line.left - sign.left)
  const [number] = sign.text.match(/^\d+/) ?? []
  // The numbers below would have to change too.
  if (!bare.length || (number && (above || old[i + 1]?.sign))) return right.there()
  return {
    mend: bare.flatMap((row) => [
      { name: 'click', x: Math.max(0, Math.round(row.left) - 2), y: row.y },
      { name: 'type', text: (number ? +number + 1 + found.indexOf(row) + sign.text.slice(number.length) : sign.text) + ' ' },
    ]),
  }
}

function changed({ did, before, labels, label, line, old, now, i, gap, mends }) {
  const { words, inside } = did.found
  const to = did.new.replace(/\s+/g, ' ').trim()
  const kept = (side) => wordPlaces(label).filter((o) => o !== line.sign && side(o))
  const rest = [kept((o) => o.right <= words[0].left), kept((o) => o.left >= words.at(-1).right)]
  const part = inside && words[0].text.toLowerCase().replace(did.old.trim().toLowerCase(), to)
  const want = joined([...rest[0], part || to, ...rest[1]])
  const [former, next] = [old[i - 1], old[i + 1]]
  const above = former && again(now, former)
  const moved = above ? above.y - former.y : 0
  const here = now.find((o) => Math.abs(o.y - line.y - moved) * 2 < gap)
  if (want) {
    // Without a small word a long row still reads almost the same.
    const nearer = (o) => unlike(o.text, want) <= unlike(o.text, line.text)
    // The words may go on in the next row now.
    const count = (rows) => rows.map((o) => o.text).join('').split(letters(to)).length
    const there = now.some((o) => alike(o.text, want) && nearer(o)) || (letters(to) && count(now) > count(old))
    if (!there && to) return { wrong: wrong.changed(to) }
    // If the row itself was not read, nobody can tell.
    if (!there) return now.some((o) => alike(o.text, line.text)) ? { wrong: wrong.stays(did.old.trim()) } : { unsure: true }
  } else if (here && alike(here.text, line.text) && !(next && alike(next.text, line.text))) {
    // One more row like it can have come up to its place: then the next one has come up, too.
    const up = next && again(now, next, line.y + moved)
    if (!up || up.y > next.y + moved - gap / 2) return { wrong: wrong.stays(did.old.trim()) }
  }
  const gone = lost(before, old, now, i, moved, gap)
  if (gone) return { wrong: wrong.lost(spoken(gone)), done: true }
  if (to) return right.there(to)
  if (want || !did.row) return right.gone([])
  // The row itself has to go too, with its dash: the one below it takes its place.
  const below = next && again(now, next, line.y + moved)
  const alone = labels.some((o) => {
    const signs = wordPlaces(o)
    return Math.abs(o.y - line.y - moved) * 2 < gap && signs.length === 1 && isDash(signs[0].text)
  })
  const open = below
    ? above
      ? below.y - above.y > next.y - former.y - gap / 2
      : below.y > (next.y + line.y) / 2
    : alone
  // If that does not help, it may be the first row of its text after all.
  const key = below && !alone && mends > 1 ? 'delete' : 'backspace'
  return open ? { mend: [{ name: 'key', key, review: emptyLine }] } : right.gone([former, next])
}
