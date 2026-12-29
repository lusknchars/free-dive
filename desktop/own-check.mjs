// Looks again at what the free AI has written or deleted. A small model likes to say too
// early that it is done, so what the text reader finds on the new picture counts.
import { because } from '../src/actions.mjs'
import { wordPlaces } from './ocr.mjs'
import { around, isDash, isOdd, letters, noSign, ownSign, sameWord, signOf, unlike, unspaced } from './own-places.mjs'

export const undo = { name: 'key', key: 'primary+z', [because]: '上一步没有做对，先撤回' }

const beside = (a, b) => Math.abs(a - b) <= 6
const joined = (words) => letters(words.map((o) => o.text ?? o).join(''))
// How many letters and digits a text has.
const size = (text) => (text.normalize('NFKC').match(/[\p{L}\p{N}]/gu) ?? []).length

// The same row, give or take some letters. A long line goes on in the next one.
const alike = (row, words, limit = 0.3) =>
  unlike(row, words) <= limit || (row.length > 5 && unlike(row, words.slice(0, row.length)) <= 0.2)

// One row of a text: its words, and in front of them the dash of a list.
function rowOf(labels, label) {
  const sign = signOf(labels, label)
  const words = wordPlaces(label).filter((o) => o !== sign)
  const own = ownSign(labels, label)
  return { label, y: label.y, height: label.height, left: words[0]?.left, sign, own, words, text: joined(words) }
}

// Readers tear the number of a line off and give it as a label of its own. Some take "5." for "S.".
const isSign = (text) => isDash(text) || /^\p{L}[.)]$/u.test(text)

// The rows that begin at the same place as this one, from top to bottom.
const rowsOf = (labels, line) =>
  allRows(labels).filter(
    (o) => !isFlat(o, line) && [line.left, line.sign?.left].some((x) => beside(o.left, x) || beside(o.sign?.left, x)),
  )
// The thin line below a menu bar can be read as letters, too: they are far too low for a row of the text.
const isFlat = (o, { height }) => o.height < height * 0.4
const allRows = (labels) =>
  labels
    .map((label) => rowOf(labels, label))
    .filter((o) => o.words.length > 1 || (o.words.length && !isSign(o.words[0].text)))
    .sort((a, b) => a.y - b.y)

// All rows of the text that this one belongs to. A heading and what stands below it do not begin
// at the same place: `apart` are such rows, if nothing else stands beside them, and if they are
// next to a row of the text in all directions. The gap is how far one row is from the next.
function textOf(labels, line) {
  let own = rowsOf(labels, line)
  if (!line.words.length) return { rows: own, gap: gapOf(own, line) }
  const isBeside = (a, b) => Math.abs(a.y - b.y) * 2 < Math.max(a.height, b.height)
  const others = allRows(labels).filter(
    (o) => /\p{L}/u.test(o.text) && !isFlat(o, line) && !own.some((row) => isBeside(o, row)),
  )
  const letter = (line.words.at(-1).right - line.left) / spoken(line).length
  // The reader had perhaps missed the first letters of this row, or it misses them now.
  const same = own.length
    ? undefined
    : others.find((o) => isBeside(o, line) && Math.abs(o.left - line.left) < letter * 3)
  if (same) own = rowsOf(labels, same)
  const near = (a, b) => Math.min(...[a.left, a.sign?.left ?? a.left].map((x) => Math.abs(x - b.left))) < letter * 9
  const column = others.filter((o) => own.some((row) => near(row, o)))
  const gap = gapOf(
    [...own, ...column].sort((a, b) => a.y - b.y),
    line,
  )
  const rows = [...own]
  const isNext = (o) => rows.some((row) => near(row, o) && Math.abs(o.y - row.y) < gap * 1.5)
  for (let next = others; next.length;) {
    next = others.filter((o) => !rows.some((row) => isBeside(row, o)) && isNext(o)).slice(0, 1)
    rows.push(...next.map((o) => ({ ...o, apart: true })))
  }
  return { rows: rows.sort((a, b) => a.y - b.y), gap }
}
// Another window next to this one does not count.
const paperOf = (labels) => labels.filter((o) => !o.aside)
// The rows with exactly this line, with its sign or without it.
export const rowsWith = (labels, text) =>
  size(text) > 1 ? allRows(paperOf(labels)).filter((o) => o.text === letters(noSign(text))) : []

// The rows with words like these, and what they say.
export const rowsLike = (labels, isLike) =>
  allRows(paperOf(labels))
    .map((o) => ({ ...o, line: noSign(spoken(o)).trim() }))
    .filter((o) => isLike(o.line))

// How far one row is from the next.
function gapOf(rows, { height }) {
  const gaps = rows
    .slice(1)
    .map((o, i) => o.y - rows[i].y)
    .filter((gap) => gap > height * 0.8)
  return gaps.length ? Math.min(...gaps) : height * 1.6
}

// The menu bar of a window can stand right above its text. The words of a menu bar are far apart.
function isMenu({ words }) {
  const sum = (value) => words.reduce((all, o) => all + value(o), 0)
  const letter = sum((o) => o.right - o.left) / sum((o) => o.text.length)
  return words.length > 2 && words.slice(1).every((o, i) => o.left - words[i].right > letter * 1.5)
}
// Nothing stands right above the first row of a text: without its words it cannot go up into
// another one, so the row below has to come up to it.
export function isFirst(all, label) {
  const labels = around(all, label)
  const line = rowOf(labels, label)
  const { rows, gap } = textOf(labels, line)
  const i = rows.findIndex((o) => o.y === line.y)
  const next = rows[i + 1]
  // Its own dash can be there, and only the reader has missed it.
  if (!next || (next.sign && !line.sign && beside(next.left, line.left))) return false
  return i < 1 || line.y - rows[i - 1].y > gap * 1.5 || isMenu(rows[i - 1])
}
// A line without a dash or number right above one that has it is the heading of a list.
export function isHeading(all, label) {
  const labels = around(all, label)
  const line = rowOf(labels, label)
  const { rows } = textOf(labels, line)
  return !line.sign && !!rows[rows.findIndex((o) => o.y === line.y) + 1]?.sign
}

export const goesAbove = (a) => /^(?:start|above)$/.test(a.where)

// Whether a line stands right above or below one with these words.
export function isBeside(all, label, text) {
  const labels = around(all, label)
  const { rows } = textOf(labels, rowOf(labels, label))
  const i = rows.findIndex((o) => o.y === label.y)
  return [rows[i - 1], rows[i + 1]].some((o) => o?.text === letters(noSign(text)))
}

// A new line between numbers can stand there without one. Then the row next to it belongs to the list, at
// first the one on the way to that end.
export function signedNear(all, { sign, label }, isEnd) {
  const labels = around(all, label)
  const { rows, gap } = textOf(labels, rowOf(labels, label))
  const i = rows.findIndex((o) => o.y === label.y)
  const isNear = (o) => o?.sign && Math.abs(o.y - label.y) < gap * 1.5
  return sign ? label : (isEnd ? [1, -1] : [-1, 1]).map((n) => rows[i + n]).find(isNear)?.label
}
// Without any signs nobody can tell a list from what stands around it. The line next to this one on the way
// to that end of the text, if it cannot be a heading.
export function nextTo(all, label, isEnd) {
  const labels = around(all, label)
  const { rows, gap } = textOf(labels, rowOf(labels, label))
  const i = rows.findIndex((o) => o.y === label.y)
  const isNear = (a, b) => !!a && !!b && Math.abs(a.y - b.y) < gap * 1.5
  const [next, more] = [1, 2].map((n) => rows[isEnd ? i + n : i - n])
  return i >= 0 && isNear(rows[i], next) && (isEnd || (isNear(next, more) && !isMenu(more))) ? spoken(next) : undefined
}

// Whether another row of the same text stands right below this one.
export function goesFurther(all, label) {
  const labels = around(all, label)
  const line = rowOf(labels, label)
  const { rows, gap } = textOf(labels, line)
  const next = rows[rows.findIndex((o) => o.y === line.y) + 1]
  return !!next && next.y - line.y < gap * 1.5
}

// A step has written a line that was there already, so it is there twice now: a swap or a move is half
// done then. The answer is the place where it was before. The rows never change their order. If the
// request wants the line at one end of its list (`edge`), the other place is the old one.
export async function leftBehind({ did, label, before }, look, edge) {
  const line = did.name === 'newLine' ? did.text : did.new
  const [old, more] = label ? rowsWith(before, line) : []
  const now = label && !more ? rowsWith((await look(label)) ?? [], line) : []
  if (now.length !== 2) return
  // Before the step the reader can have taken one of its letters for another one, as in “call moa”. Then the row
  // that is further away from the place of the step is the old one.
  const isAbove = old
    ? old.y < label.y + (goesAbove(did) ? -0.5 : 0.5) * label.height
    : Math.abs(now[0].y - label.y) > Math.abs(now[1].y - label.y)
  return placeOf(now[(did.name === 'newLine' && edge ? edge === 'end' : isAbove) ? 0 : 1])
}
export const placeOf = ({ y, words }) => ({ x: Math.round((words[0].left + words[0].right) / 2), y: Math.round(y) })

// Whether typed words are on the picture now. Nobody can read the dots of a password, or some letters
// drawn by hand, but they leave something new at their place. Two letters are too few to tell.
export function isTyped({ did, before }, seen) {
  if (letters(did.text).replace(/[^\p{L}\p{N}]/gu, '').length < 3) return true
  const isOld = (o) => (p) =>
    Math.abs(p.x - o.x) < 6 && Math.abs(p.y - o.y) < Math.max(o.height, 12) / 2 && letters(p.text) === letters(o.text)
  const fresh = seen.filter((o) => !before.some(isOld(o)))
  const read = fresh.flatMap((o) => o.text.split(/\s+/)).filter(Boolean)
  const long = did.text.split(/[^\p{L}\p{N}]+/u).filter((o) => letters(o).length > 2)
  const words = long.length ? long : [did.text]
  const isRead = (word) =>
    fresh.some((o) => letters(o.text).includes(letters(word))) || read.some((o) => sameWord(o, word))
  if (words.filter(isRead).length * 2 >= words.length) return true
  const size = (text) => text.replace(/\s/g, '').length
  const near = fresh.filter((o) => Math.abs(o.y - did.y) <= Math.max(o.height, 16) * 2.5)
  return near.reduce((sum, o) => sum + size(o.text), 0) * 2 >= size(did.text)
}

// The words of the line that is at this place, or that ends right in front of it: what is typed
// there goes into that line. Between the rows of a form or a menu there is more room.
export function lineAt(all, { x, y }) {
  const away = (o) => Math.max(0, Math.abs(o.x - x) - o.width / 2)
  const here = (o) => Math.abs(o.y - y) <= o.height && away(o) <= o.height * (x > o.x ? 4 : 2)
  const far = (o) => Math.abs(o.y - y) + away(o)
  const [label] = all.filter((o) => size(o.text) && here(o)).sort((a, b) => far(a) - far(b))
  if (!label) return
  const labels = around(all, label)
  const line = rowOf(labels, label)
  const rows = rowsOf(labels, line)
  const gap = gapOf(rows, line)
  if (Math.abs(line.y - y) * 2 > Math.max(gap, line.height + 6)) return
  const close = rows.some((o) => o.y !== line.y && Math.abs(o.y - line.y) < gap * 2.4)
  return close && gap < Math.max(...rows.map((o) => o.height)) * 2.1 ? spoken(line) : undefined
}

// Whether a line is there as often as before, give or take a letter.
export const isBack = (before, seen, line) => times(seen, line) >= times(before, line)
function times(labels, line) {
  const words = letters(line)
  return paperOf(labels).filter((o) => isAlike(letters(o.text), words)).length
}
function isAlike(read, words) {
  const longer = Math.max(read.length, words.length)
  const isClose = longer > 2 && Math.abs(read.length - words.length) < 2
  return read === words || (isClose && unlike(read, words) * longer < 1.5)
}

// An editor can take back more than the new words: all that was typed since the last click, also by the
// person. This is a line that has gone with them, although those next to it are there. Where a row is
// read in another way than before, nobody knows. The title of a window changes with an undo, so only the
// rows of the same text count.
export function goneToo({ before, label, y }, looks) {
  const line = label ?? paperOf(before).sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0]
  const near = line && around(before, line)
  const mine = near && textOf(near, rowOf(near, line)).rows.flatMap((o) => o.words)
  const isMine = (o) => !mine || wordPlaces(o).some((word) => mine.includes(word))
  const rows = paperOf(before).filter((o) => size(o.text) > 1 && isMine(o))
  const isNew = (o) => size(o.text) > 1 && !times(before, o.text)
  const isGone = (o) => {
    const near = [rows.findLast(({ y }) => y < o.y - o.height / 2), rows.find(({ y }) => y > o.y + o.height / 2)]
    const isAnother = (row) => isNew(row) && Math.abs(row.y - o.y) < o.height * 4
    return looks.every(
      (seen) =>
        !isBack(before, seen, o.text) &&
        near.every((row) => !row || isBack(before, seen, row.text)) &&
        !paperOf(seen).some(isAnother),
    )
  }
  return rows.length > 1 ? rows.find(isGone)?.text : undefined
}

// Whether the text is now as a step wanted it, wherever that is.
export function isReached({ did, label }, seen) {
  const rows = paperOf(seen).map((o) => letters(o.text))
  const has = (row) =>
    rows.some((read) => read === row || (row.length > 5 && (read.includes(row) || unlike(read, row) < 0.1)))
  if (did.name === 'newLine') return did.text.split('\n').every((row) => !size(row) || has(letters(row)))
  const [line, old, now] = [label?.text ?? '', did.old, did.new].map(letters)
  if (line.includes(old) && size(line.replace(old, now))) return has(line.replace(old, () => now))
  const plain = (text) =>
    ` ${text
      .split(/\s+/)
      .map(letters)
      .filter((word) => size(word))
      .join(' ')} `
  return size(now) ? paperOf(seen).some((o) => plain(o.text).includes(plain(did.new))) : !times(seen, line || old)
}

// A click that has not worked leaves the text cursor where it was before, and the new words go
// there, into another line. The answer has that line as it was and as it is now. Words that are
// `glued` only count where they touch the words of that line.
export function spoiled({ before, typed, glued }, seen) {
  const lines = paperOf(before).filter((o) => size(o.text) > 1)
  const open = lines.filter((o) => !(glued && opens.test(o.text)))
  const gone = open.filter((o) => !isBack(before, seen, o.text))
  const rows = paperOf(seen).filter((o) => !lines.some(({ text }) => text === o.text))
  // A line that has lost only its first letter still counts as the same line above, but not here.
  const exact = (labels, line) => paperOf(labels).filter((o) => letters(o.text) === line).length
  const changed = open
    .map(({ text }) => ({ text, line: letters(text) }))
    .filter(({ line }) => exact(seen, line) < exact(before, line))
  // The other end of a line that was torn in two: it is in the next row.
  const isTorn = (label, line, piece) =>
    rows.some((o) => {
      const [more, apart] = [letters(o.text), Math.abs(o.y - label.y)]
      const isLine = isAlike(o.y > label.y ? piece + more : more + piece, line)
      return isLine && apart > label.height * 0.8 && apart < label.height * 3
    })
  for (const words of typed.filter((o) => size(o) > 1)) {
    const text = letters(words)
    for (const label of rows) {
      const read = letters(label.text)
      if (read.length <= text.length) continue
      const known = Math.min(unlike(read, text), ...lines.map((o) => unlike(read, letters(o.text))))
      const from = read.indexOf(text)
      const [start, end] = from < 0 ? [] : [read.slice(0, from), read.slice(from + text.length)]
      // A line break has gone there with them, and they have only a part of the line.
      const isPart = (line) =>
        line !== start + end &&
        (start ? !end && line.startsWith(start) : line.endsWith(end)) &&
        (start + end).length > 1
      const torn = known && from >= 0 && !(start && end) && changed.find((o) => isTorn(label, o.line, start + end))
      if (torn) return { words, line: torn.text, now: label.text }
      // One more letter alone can be the text cursor, or a mistake of the reader.
      if (read.length < text.length + 2) continue
      const line = gone.find((o) => {
        const old = letters(o.text)
        const isLike = (whole) => unlike(read, whole) <= 0.12 && unlike(read, whole) < known
        if (known && from >= 0 && (start + end === old || isPart(old))) {
          const edges = [from, from + text.length].filter((at) => at && at < read.length)
          return glued ? edges.some((at) => meets(label, at, true)) : edges.every((at) => meets(label, at))
        }
        const at = isLike(text + old) ? text.length : isLike(old + text) ? old.length : 0
        return at > 0 && meets(label, at, glued)
      })
      if (line) return { words, line: line.text, now: label.text }
    }
  }
}
// Behind these signs a word goes on without a space, as after the prompt of a terminal.
const opens = /[$#>%:=([{/\\"'“‘«@_-]\s*$/
// Whether the letters on both sides of a place in a row belong together. Between the words of two
// windows, that a reader takes for one row, there is more room.
function meets(label, at, glued) {
  if (glued && unspaced.test(label.text)) return false
  const words = wordPlaces(label)
  let count = 0
  const i = words.findIndex((o) => (count += size(o.text)) >= at)
  if (count > at || !words[i + 1]) return true
  return !glued && words[i + 1].left - words[i].right <= label.height
}

export const emptyRow = 'an empty row'
// Some editors take such words back one by one, and then the line break. So what is still there
// of them, in that line or in a row of their own next to `label`?
export function remains({ before, typed, words, line, label, gone }, seen) {
  // The whole text was selected, and has gone with the first letter.
  if (gone && !isBack(before, seen, gone)) return { now: 'another text' }
  // Of several new rows the last one goes first.
  const row = typed.find((o) => size(o) > 1 && times(seen, o) > times(before, o))
  if (row) return { now: row }
  const text = letters(words)
  const rows = paperOf(seen)
  const whole = letters(line ?? '')
  const count = (labels) => labels.filter((o) => letters(o.text) === whole).length
  // Two new rows are as wide together as the line was, and the first one stands in its place.
  const was = line && paperOf(before).find((o) => o.text === line)
  const wide = (o) => {
    const { left, words } = rowOf([o], o)
    return words.length ? words.at(-1).right - left : 0
  }
  const isInTwo = (one, next) =>
    was &&
    ![one, next].some((o) => times(before, o.text) || !size(o.text)) &&
    Math.abs(one.y - was.y) < was.height &&
    Math.abs(wide(one) + wide(next) - wide(was)) < (wide(was) / size(was.text)) * 1.5
  if (line && count(rows) < count(paperOf(before))) {
    const isRest = (read, least) => {
      const more = read.length - whole.length
      if (more < least || more >= text.length) return false
      return [...whole, ''].some((_, i) => whole.slice(0, i) + text.slice(0, more) + whole.slice(i) === read)
    }
    for (const one of rows) {
      if (isRest(letters(one.text), 1)) return { now: one.text }
      const isNext = (o) => o.y > one.y && o.y - one.y < one.height * 3
      // The text cursor stands between them, and the reader takes it for a part of a letter.
      const isTorn = (read) => isRest(read, 0) || isAlike(read, whole)
      const next = rows.find((o) => isNext(o) && (isTorn(letters(one.text) + letters(o.text)) || isInTwo(one, o)))
      if (next) return { now: `${one.text} / ${next.text}` }
    }
    if (!isBack(before, seen, line)) return
  }
  const isPart = (o) =>
    size(o.text) > 1 && text.startsWith(letters(o.text)) && times(seen, o.text) > times(before, o.text)
  const part = !line && rows.find(isPart)
  if (part) return { now: part.text }
  // An empty row: what stands below it is one row lower than before.
  const at = line ? paperOf(before).find((o) => o.text === line) : label
  if (!at) return
  const near = around(before, at)
  const here = rowOf(near, at)
  const [old, now] = [rowsOf(near, here), rowsOf(rows, here)]
  const gap = gapOf(old, here)
  let last
  for (const row of old.filter(({ text }) => text.length > 1 && old.filter((o) => o.text === text).length === 1)) {
    const found = now.filter((o) => o.text === row.text)
    if (found.length !== 1) continue
    const moved = found[0].y - row.y
    const isAbove = (o) => Math.abs(found[0].y - gap - o.y) < gap * 0.4 && size(o.text)
    if (Math.abs(moved - (last ?? 0) - gap) < gap * 0.3 && (last !== undefined || !now.some((o) => isAbove(o))))
      return { now: emptyRow }
    last = moved
  }
}

// While a word is being typed, a Mac shows its own idea for it, most often only with a capital
// letter, in a bubble right below the word. Nobody can read the rows behind it.
function bubbleOf(typed, labels, next, gap) {
  const word = letters(typed.trim().split(/\s+/).at(-1))
  const like = (o) => alike(letters(o.text), word, 0.34)
  if (!word || next?.words.some(like)) return
  const words = (o) => wordPlaces(o).filter(like)
  const here = labels.flatMap((o) => words(o).map(({ left }) => ({ left, y: o.y, height: o.height })))
  const under = (a) => (b) => {
    const down = (b.y - a.y) / gap
    return down > 0.5 && down < 1.7 && Math.abs(b.left - a.left) < a.height
  }
  return here.map((a) => here.find(under(a))).find(Boolean)
}

// If the one or two rows below the word that was typed last are not read: either that bubble was,
// or there is a hole that is just as high as these rows. The hole of a row that has gone is closed.
function isCovered({ did, typed }, old, now, i, gap) {
  const above = did.name === 'newLine' && /^(?:start|above)$/.test(did.where)
  const words = joined([typed?.at(-1) || did.new || ''])
  const rest = old.slice(above ? i : i + 1)
  if (!words || !rest.length) return false
  // The bubble itself can be read as such a row, too.
  const isRow = (o) => (did.name === 'newLine' ? alike(o.text, words) : o.text.includes(words))
  return now.filter(isRow).some((row) => {
    const lower = now.filter((o) => o.y > row.y)
    const find = (o) => lower.find((next) => alike(next.text, o.text))
    const k = rest.findIndex(find)
    if (k < 0) return rest.length < 3
    const down = above ? gap + rest[k].y - old[i].y : rest[k].y - old[i].y
    return k > 0 && k < 3 && Math.abs(find(rest[k]).y - row.y - down) < gap / 2
  })
}

// The reader has missed some words of a row this time. The others have not moved, also not the
// last one, so nothing was taken away between them or before them.
const isPart = (words, all) =>
  words.length &&
  Math.abs(words.at(-1).right - all.at(-1).right) < 4 &&
  words.every((o) => all.some((old) => Math.abs(old.left - o.left) < 4 && sameWord(o.text, old.text)))

// Whether two rows end at the same place.
const isAtEnd = (a, b) => Math.abs(a.words.at(-1).right - b.words.at(-1).right) < 4

// A row that was there before and has to be there still. Where no room was left for it, it
// can have moved out of the window. `mine` is what FreeDive has typed.
function lost({ before, labels, old, now, i, gap, bubble }, moved, mine) {
  const last = old.at(-1)
  const end = Math.min(1000, ...before.filter((o) => o.y > last.y + gap / 2).map((o) => o.y))
  // Of a short row one letter can be wrong, or the reader had only seen its first word, if no
  // other row reads like that.
  // With the first words that the reader had missed, a row still ends at the same place.
  const isWhole = (row, o) => row.text.endsWith(o.text) && isAtEnd(row, o)
  const there = (o) => (row) =>
    alike(row.text, o.text) ||
    isWhole(row, o) ||
    ((unlike(row.text, o.text) * Math.max(row.text.length, o.text.length) <= 1 || row.text.startsWith(o.text)) &&
      !old.some((other) => other !== o && other.text === row.text))
  const isThere = (o) => now.some(there(o))
  const isCut = (o) =>
    labels.some((row) => {
      if (Math.abs(row.y - o.y - moved) > gap * 1.5) return false
      const fits = old.filter((other) => isPart(wordPlaces(row), other.words))
      return fits.length === 1 && fits[0] === o
    })
  // The same row can be read in another way than before. Then a row that nobody knows stands between
  // the same two neighbours, and it is not shorter.
  const isNew = (row) => ![...mine, ...old.map((o) => o.text)].some((text) => alike(row.text, text))
  const isAnother = (o, j) => {
    const from = old.findLastIndex((other, k) => k < j && isThere(other))
    const to = old.findIndex((other, k) => k > j && isThere(other))
    const top = from < 0 ? from : now.findIndex(there(old[from]))
    // A line that moves is there twice after its first step, and so is a line that takes the place of another
    // one. Here the one counts that stands where it was before.
    const far = (row) => Math.abs(row.y - old[to].y - moved)
    const lower = to < 0 ? [] : now.filter((row, n) => n > top && there(old[to])(row))
    const end = now.indexOf(lower.reduce((best, row) => (best && far(best) < far(row) ? best : row), undefined))
    const near = (row) => (top >= 0 && end >= 0) || Math.abs(row.y - o.y - moved) < gap * 1.5
    const others = now.slice(top + 1, end < 0 ? now.length : end).filter((row) => isNew(row) && near(row))
    const missing = old.slice(from + 1, to < 0 ? old.length : to).filter((other) => other !== old[i])
    return others.length >= missing.length && others.some((row) => row.words.at(-1).right > o.words.at(-1).right - 4)
  }
  // The number of a deleted line can be a label of its own, and it goes with its line.
  const isNumberOfIt = (o) =>
    !mine.length && !/\p{L}/u.test(o.text) && Math.abs(o.y - old[i].y) * 2 < gap && o.words.at(-1).right <= old[i].left
  // Where no row was read, nobody can tell which ones are gone.
  if (!now.length) return
  return old.find((o, j) => {
    if (j === i || Math.abs(j - i) > 2 || isThere(o) || isCut(o) || isNumberOfIt(o) || isAnother(o, j)) return false
    const y = o.y + moved
    if (bubble && Math.abs(y - bubble.y) < gap * 1.2) return false
    return y > now[0].y - gap / 2 && y + gap * 2 < end
  })
}

const wrong = {
  added: (words) => `"${words}" was typed, but it is not in its place on the picture. Look where it went.`,
  stays: (words) => `"${words}" is still on the picture, so that change has not worked.`,
  changed: (words) => `"${words}" was typed, but it is not on the picture. Look what is there now.`,
  bare: (words) => `"${words}" is there now, but without the dash or number that belongs in front of it.`,
  lost: (words) =>
    `the line "${words}" was there before the last change and is not on the picture now. If it is gone, take the last change back with the key primary+z.`,
  rest: (line) =>
    `the end of the deleted line is still there, behind the line above it: "${line}". Use change to take it away: old is that whole line, new is the line without it.`,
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

const uncover = [{ name: 'key', key: 'primary+left' }]

// `change` is what the model wanted, the texts that FreeDive has typed for it, the labels from
// before and the one that it was about. The answer is empty if all is as it should be. Else it
// has the steps that mend it or what is wrong, or it says that nobody can tell. A bubble that
// covers some rows goes away when the text cursor moves.
export function judge({ did, typed, before: all, label, mends, shown, closed, system, uncovered, heads, tops }, seen) {
  if (!label || !seen?.length) return { unsure: true }
  const before = around(all, label)
  const labels = paperOf(seen)
  const line = rowOf(before, label)
  const { rows: old, gap } = textOf(before, line)
  const i = old.findIndex((o) => o.y === line.y && o.left === line.left)
  if (i < 0) return { unsure: true }
  // Without this row there can be no other one that begins where it did, as after “10. salt” whose number was not
  // read. Then the rows next to it show where the text is now.
  const others = [old[i + 1], old[i - 1]].map((o) => o && again(allRows(labels), o)).filter(Boolean)
  const { rows: now } = [line, ...others].map((o) => textOf(labels, o)).find(({ rows }) => rows.length) ?? { rows: [] }
  if (system === 'darwin' && !uncovered && isCovered({ did, typed }, old, now, i, gap)) return { uncover }
  const bubble = system === 'darwin' && bubbleOf(typed?.at(-1) || did.new || '', labels, old[i + 1], gap)
  const look = (bubble) =>
    did.name === 'newLine'
      ? added({ did, typed, before, labels, line, old, now, i, gap, mends, shown, system, bubble, heads, tops })
      : changed({ did, before, labels, label, line, old, now, i, gap, mends, shown, closed, bubble })
  const found = look(bubble)
  // If a row can have gone behind the bubble, nobody can tell before it is closed.
  const isHidden = bubble && !uncovered && !found.wrong && !!look().wrong
  return isHidden ? { uncover } : found
}

// The window may still have been on its way when its words were read. Then the line is not
// where it was, and the pointer may have taken another one. The answer is how far it has gone, or
// 0 if nobody can tell where it is.
export function movedBy({ label, before }, seen) {
  const words = letters(label.text)
  const rows = paperOf(seen ?? [])
  const isThere = (o) => Math.abs(o.y - label.y) * 2 < label.height && Math.abs(o.x - label.x) * 2 < label.width
  const other = rows.find((o) => size(o.text) > 1 && letters(o.text) !== words && isThere(o))
  const isOther = !!other && before.some((o) => letters(o.text) === letters(other.text))
  const isSame = (o) => letters(o.text) === words
  const isSure = rows.some(isSame)
  const same = isSure ? isSame : (o) => !o.aside && alike(letters(o.text), words)
  const [there, twin] = rows.filter(same)
  if (!there || twin || before.filter(same).length > 1) return isOther ? 0 : undefined
  const by = there.y - label.y
  return Math.abs(by) * 2 > Math.max(there.height, label.height) ? (isSure ? by : 0) : undefined
}

// Whether a row begins further to the right than another one of its text. Its line begins there, too.
export function isIndented(labels, label) {
  const near = around(labels, label)
  const line = rowOf(near, label)
  const start = (o) => o.sign?.left ?? o.left
  return textOf(near, line).rows.some((o) => start(o) < start(line) - 6)
}

// What stands where a row has just been emptied: its old words, or those of a long line that have come up.
// Then there is no empty row to delete.
export function filledWith({ label }, seen) {
  const isThere = (o) =>
    Math.abs(o.y - label.y) * 2 < label.height && Math.abs(o.x - label.x) * 2 < label.width + o.width
  const row = paperOf(seen ?? []).find((o) => size(o.text) > 1 && isThere(o))
  return row && (alike(letters(row.text), letters(label.text)) ? 'old' : 'new')
}

// The row that was there before, in the new picture.
const again = (now, row, y = row.y) =>
  now.filter((o) => alike(o.text, row.text)).sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0]

const isNumber = (o) => /^\d/.test(o?.text)
// Whether the numbers in front of these rows count them. If they do not, they belong to the words, like
// the day in "7. May". Of less than two numbers nobody knows.
function countsUp(rows) {
  const all = rows.filter((o) => !o.apart && isNumber(o.own)).map((o) => parseInt(o.own.text))
  return all.length < 2 ? undefined : all.some((n, k) => k && n === all[k - 1] + 1)
}
// What stands in front of the lines of the list that this one belongs to: a sign, a number that counts
// them, or nothing that a new line needs, too.
export function listOf(labels, label) {
  const near = around(labels, label)
  const { rows } = textOf(near, rowOf(near, label))
  const sign = signOf(labels, label)
  if (!sign || (isNumber(sign) && countsUp(rows) === false)) return
  return isNumber(sign) ? 'number' : sign.text
}

// The reader can take the number of a line for a dot, or miss it. Its words still begin where those of the
// other lines do, and not where their signs are, like those of a heading. Behind “10.” they begin one letter
// further right than behind “9.”.
const textLeft = (o) => o.words.find((word) => /\p{L}/u.test(word.text))?.left
function isInLine(o, row) {
  if (!row.sign) return false
  const letter = (row.words.at(-1).right - row.words[0].left) / spoken(row).length
  const off = Math.abs(textLeft(o) - textLeft(row))
  const room = textLeft(o) - row.sign.left
  return (off <= 6 && room > off * 2) || (isNumber(row.sign) && off < letter * 1.5 && room > letter * 2)
}
// Whether this line has a sign in front of it that nobody has read: the one right above or below it has one.
export function missesSign(all, label) {
  const labels = around(all, label)
  const { rows, gap } = textOf(labels, rowOf(labels, label))
  const row = rows.find((o) => o.y === label.y)
  return !!row && !row.sign && rows.some((o) => o !== row && Math.abs(o.y - row.y) < gap * 1.5 && isInLine(row, o))
}

// The first or the last line of the list with signs that this line belongs to, or that this heading
// stands above. A row without a sign can be a heading, or the rest of a long line: then it stays open.
// It is a heading when nothing else of the text stands right above it.
export function edgeOf(all, label, isEnd) {
  const labels = around(all, label)
  const { rows, gap } = textOf(labels, rowOf(labels, label))
  const isNear = (a, b) => !!a && !!b && Math.abs(a.y - b.y) < gap * 1.5
  const step = isEnd ? 1 : -1
  // Right above “2.” there is the first line, also when its number was not read or taken for a letter.
  const isSecond = (o) => !isEnd && /^\D*2\D*$/.test(o?.sign?.text ?? '')
  const isIn = (o, next, before) =>
    !!o &&
    (!!o.sign ||
      (isSecond(before) && isSign(o.words[0].text)) ||
      ((textLeft(o) > o.left || !!next?.sign || isSecond(before)) && rows.some((row) => isInLine(o, row))))
  let i = rows.findIndex((o) => o.y === label.y)
  const isPart = (n) => isIn(rows[n], rows[n + step], rows[n - step])
  // Between “4.” and “6.” there is a line that the reader has not seen at all, or it has marked that place.
  const count = (o) => (isNumber(o?.sign) ? parseInt(o.sign.text) : undefined)
  const isOver = (a, b) =>
    !!b && ((count(b) === count(a) + 2 * step && Math.abs(a.y - b.y) < gap * 2.5) || missesRow(a, b, gap))
  if (i >= 0 && !isPart(i)) i++
  if (!isPart(i)) return
  while ((isNear(rows[i], rows[i + step]) || isOver(rows[i], rows[i + step])) && isPart(i + step)) i += step
  if (!isEnd) i = countedUp(rows, i, isNear) ?? i
  const isCounted = !isEnd && countedUp(rows, i, isNear) === i
  const [line, next, more] = [rows[i], rows[i + step], rows[i + 2 * step]]
  if (!isCounted && isNear(line, next) && (isEnd || (isNear(next, more) && !isMenu(more)))) return
  // Above “2.” and “3.” there is one more line, and nobody has read it.
  if (!isEnd && next && !isNear(line, next) && count(line) > 1 && count(rows[i + 1]) === count(line) + 1) return
  const x = Math.round((line.words[0].left + line.words[0].right) / 2)
  // The words of a title can stand by chance where those of a line stand. Its own sign makes a line sure.
  const isOpen = !line.own && !isCounted
  return { text: spoken(line), x, y: line.y, ...hasRoom(line, next, gap), ...(isOpen && { hasRoom: true }) }
}
// “6.” has five lines above it. So the first line is known, also when nobody has read the numbers of those five.
function countedUp(rows, i, isNear) {
  const number = (o) => (isNumber(o?.own) ? parseInt(o.own.text) : undefined)
  const from = rows.findIndex((o, k) => k >= i && number(o))
  const first = from + 1 - number(rows[from])
  if (!(first >= 0 && first <= i) || number(rows[from + 1]) !== number(rows[from]) + 1) return
  const isInList = (o, k) => isNear(o, rows[k + 1]) && !o.own && rows.some((row) => row.own && isInLine(o, row))
  if (rows[first - 1] && isInList(rows[first - 1], first - 1)) return
  return rows.slice(first, i).every((o, k) => isInList(o, first + k)) ? first : undefined
}
// A whole row that the reader has missed leaves room for one, and the text goes on right behind it. `isApart` is
// such room, and not only the usual one below a heading.
function hasRoom(line, next, gap) {
  const far = next ? Math.abs(next.y - line.y) : 0
  const isApart = far > gap * 1.5
  return far && far < gap * 2.6 ? { hasRoom: true, ...(isApart && { isApart }) } : {}
}
// Between these two rows there is one more that nobody has read, see `withUnread` in ocr.mjs.
const missesRow = (a, b, gap) => Math.abs(a.y - b.y) < gap * 2.5 && !!(a.y > b.y ? a : b).label.unread

// The same for a list of short lines without signs. There only the letters tell which row is its heading: it ends
// with a colon, has the name of the list, or begins with a capital letter while no row below it does. If that is
// not clear, two rows can be the first line (`maybe`). `top` is the highest row that counts here.
export function plainEdge(all, label, isEnd, isName) {
  const labels = around(all, label)
  const { rows, gap } = textOf(labels, rowOf(labels, label))
  const isNear = (a, b) => !!a && !!b && (Math.abs(a.y - b.y) < gap * 1.5 || missesRow(a, b, gap))
  let from = rows.findIndex((o) => o.y === label.y)
  let to = from
  if (from < 0) return
  while (isNear(rows[from - 1], rows[from]) && !isMenu(rows[from - 1])) from--
  while (isNear(rows[to], rows[to + 1])) to++
  const room = isEnd ? hasRoom(rows[to], rows[to + 1], gap) : hasRoom(rows[from], rows[from - 1], gap)
  // The text cursor in an empty row looks like a letter.
  while (to > from && size(rows[to].text) < 2) to--
  while (from < to && size(rows[from].text) < 2) from++
  const list = rows.slice(from, to + 1)
  const isLine = (o) => !o.sign && size(o.text) > 1 && o.words.length < 9 && !/[.,;!?]$/.test(spoken(o))
  if (list.length < 2 || !list.every(isLine)) return
  const place = (o) => ({ text: spoken(o), ...placeOf(o), top: Math.round((isEnd ? o : list[0]).y), ...room })
  if (isEnd) return place(list.at(-1))
  // “Packing list” can be a heading, and “write the guest list” is a line.
  const isListed = (text) => /\b(?:list|to[- ]?dos?)$/i.test(text) && !/\b(?:the|an?|this|that)\b/i.test(text)
  const isTitle = (o) => /:$/.test(spoken(o)) || isListed(spoken(o)) || !!isName?.(spoken(o))
  const isLarge = (o) => /^[^\p{L}\p{N}]*\p{Lu}/u.test(spoken(o))
  const title = list.slice(0, -1).slice(0, 3).findIndex(isTitle)
  // The first row that begins with a small letter, if all others below it do so, too.
  const small = list.findIndex((o) => !isLarge(o))
  const isSmall = small > 0 && small < 4 && small + 1 < list.length && !list.slice(small).some(isLarge)
  const firsts = [...new Set([title < 0 ? [] : title + 1, isSmall ? small : []].flat())].sort()
  // Two rows with a capital letter can be two headings, or a heading and the first line.
  if (firsts.length === 1 && title < 0 && small > 1) firsts.unshift(small - 1)
  if (firsts.length === 1) return place(list[firsts[0]])
  return { ...place(list[0]), maybe: (firsts.length ? firsts : [0, 1]).map((i) => spoken(list[i])) }
}

// The same without signs: the first or the last row of this text without a gap, a heading, too.
export function lastRow(all, label, isEnd) {
  const labels = around(all, label)
  const { rows, gap } = textOf(labels, rowOf(labels, label))
  let i = rows.findIndex((o) => o.y === label.y)
  const step = isEnd ? 1 : -1
  while (rows[i] && rows[i + step] && Math.abs(rows[i + step].y - rows[i].y) < gap * 1.5) i += step
  return rows[i] && { text: spoken(rows[i]), ...placeOf(rows[i]) }
}

// How far the words of a row from before have gone to the right.
function shiftOf(o, labels, gap) {
  const rows = allRows(labels).filter((row) => Math.abs(row.y - o.y) * 2 < gap)
  const isSame = (a, b) => size(a.text) && letters(a.text) === letters(b.text)
  const all = rows.flatMap(({ words }) =>
    words.flatMap((b) => o.words.filter((a) => isSame(a, b)).map((a) => b.right - a.right)),
  )
  return all.sort((a, b) => Math.abs(a) - Math.abs(b))[0]
}
// The click of a repair can fail, too. Then the sign goes to the line where the text cursor is: its words go
// to the right, and those that need the sign do not. `rows` are all of them before the repair, `needy`
// those without a sign, and `width` is the room that it takes. An undo can take back a part of it.
function isElsewhere({ rows, needy, width, undone }, labels, gap) {
  const all = rows.map((o) => ({ by: shiftOf(o, labels, gap) / width, own: needy.includes(o) ? 1 : 0 }))
  if (!undone && !all.some(({ by, own }) => own && Math.abs(by) < 0.25)) return false
  return all.some(({ by, own }) => by > own + (undone ? 0.25 : 0.5))
}

function added({ did, typed, before, labels, line, old, now, i, gap, mends, shown, system, bubble, heads, tops }) {
  const { needy, undone = 0, again: isAgain } = shown ?? {}
  if (needy && isElsewhere(shown, labels, gap)) {
    if (undone > 2) return { wrong: wrong.added(typed[0]), stuck: true }
    return { mend: [undo], shown: { ...shown, undone: undone + 1 } }
  }
  const above = /^(?:start|above)$/.test(did.where)
  // The reader had missed the first words of the line next to it, and now it reads them.
  const place = line.y + (above ? gap * typed.length : 0)
  const isWhole = (row) => row.text.endsWith(line.text) && isAtEnd(row, line) && Math.abs(row.y - place) < gap / 2
  const anchor = again(now, line) ?? (size(line.text) > 3 ? now.find(isWhole) : undefined)
  const count = (rows, text) => rows.filter((o) => alike(o.text, text)).length
  if (!anchor) {
    // If all rows of the text have gone, the whole text was selected, and the new words have replaced it.
    const all = typed.every((words) => count(now, letters(words)) > count(old, letters(words)))
    const none = all && !old.some((o) => now.some((row) => alike(row.text, o.text)))
    const words = spoken(line)
    return { wrong: wrong.lost(words), done: all, at: place, ...(none ? { astray: typed[0], gone: words } : {}) }
  }
  const at = now.indexOf(anchor)
  // A click that has not worked leaves the text cursor somewhere else, and the words go there. So no
  // other row may stand between them and the line, only the rest of a line that is a long one.
  const edge = Math.max(...old.map((o) => o.words.at(-1).right))
  const goesOn = (o, next) => !next.sign && o.words.at(-1).right + next.words[0].right - next.words[0].left > edge - 4
  const rest = above ? 0 : old.slice(i + 1).findIndex((o, k) => !goesOn(old[i + k], o))
  const isMine = (o) => typed.some((words) => alike(o.text, letters(words)))
  const others = old.filter((o, k) => (k <= i || k > i + (rest < 0 ? old.length : rest)) && !isMine(o))
  const isInPlace = (row) => {
    const k = now.indexOf(row)
    const between = above ? now.slice(k + 1, at) : now.slice(at + 1, k)
    return (above ? k < at : k > at) && !between.some((o) => others.some((other) => alike(o.text, other.text)))
  }
  const found = typed.map((words, k) => {
    const text = letters(words)
    // Right next to the line one letter more may be wrong.
    const next = now[above ? at - typed.length + k : at + 1 + k]
    const former = old[above ? i - 1 : i + 1]
    const far = next ? unlike(next.text, text) : 1
    if (far <= 0.5 && !(former && unlike(next.text, former.text) < far)) return next
    return count(now, text) > count(old, text) ? now.find((o) => alike(o.text, text) && isInPlace(o)) : undefined
  })
  const missing = typed[found.findIndex((row) => !row)]
  // They can be there all the same, but not next to that line, or even above the title.
  const isMore = (from, to) => count(to, letters(missing)) > count(from, letters(missing))
  const isFar = () => size(missing) > 1 && isMore(allRows(before), allRows(labels))
  const isThere = missing && (isMore(old, now) || isFar())
  if (missing) return { wrong: wrong.added(missing), astray: isThere ? missing : undefined, taken: undone > 0 }
  // An editor that corrects a word when the line ends can take the dash behind it along: "Milk-", and
  // then " bread" without its dash.
  const dashed = (text) => /[-–—~•*·+]$/.test(text.trim())
  const taken = above && line.own && !anchor.own
  if (taken && found.some(({ words }, k) => dashed(words.at(-1).text) && !dashed(typed[k])))
    return { wrong: wrong.added(typed[0]), astray: typed[0] }
  const moved = anchor.y - line.y
  const gone = lost(
    { before, labels, old, now, i, gap, bubble },
    moved,
    found.map((o) => o.text),
  )
  if (gone) {
    const room = above ? gone.y < line.y && -gap : gone.y > line.y && gap
    return { wrong: wrong.lost(spoken(gone)), done: true, at: gone.y + moved + room * typed.length }
  }
  // A word processor puts the dash of a list in front of a new line by itself, a plain text
  // does not: then the words begin where the dash of the line next to them stands. The title of a list has none.
  // But a new line of the list right below its title is the first one there, so the next row tells the sign.
  const under = tops && !above && !line.sign && old[i + 1]
  const isUnder = under?.own && !isNumber(under.own) && under.y - line.y < gap * 1.5
  const [like, spot] = isUnder ? [under, i + 1] : [line, i]
  const { sign } = like
  const width = sign && like.left - sign.left
  if (!sign || heads || width < 4) return right.there()
  // One such line is a heading, several are a list of remarks.
  const isAlone = ![old[spot - 1], old[spot + 1]].some((o) => o?.own?.text === sign.text)
  if (isNumber(sign) ? countsUp(old) === false : isOdd(sign.text) && isAlone) return right.there()
  // If the reader has not seen the number of that line, now or before, the model may know the next
  // one. Else FreeDive counts on from a line above.
  const list = old.filter((o) => !o.apart)
  const own = list.indexOf(old[i])
  const from = list.findLastIndex((o, k) => k <= own && isNumber(o.own))
  const read = [line.own, anchor.own].find(isNumber)
  const number = read ? parseInt(read.text) : from < 0 ? NaN : parseInt(list[from].own.text) + own - from
  // Inside a numbered list the numbers below would have to change too, so only the model knows the
  // new one. What stands far below is another text.
  const next = list[own + 1]
  const isClose = next?.sign && old.slice(i + 1, old.indexOf(next) + 1).every((o, k) => o.y - old[i + k].y < gap * 1.6)
  const inside = isNumber(sign) && (!number || above || isClose)
  const given = did.text.split('\n').map((row) => row.trim().match(/^(\d{1,3}[.)])\s+(.+)/) ?? [])
  // Only rows of the same list tell its usual sign: none that stand further in, and none of another
  // list, below the next title or a free row.
  const isNear = (k, side) =>
    old[k] && Math.abs(old[k].y - old[k - side].y) < gap * 1.6 && (old[k].own || (k && goesOn(old[k - 1], old[k])))
  const near = [old[spot]]
  for (const side of [-1, 1]) for (let k = spot + side; isNear(k, side); k += side) near.push(old[k])
  const level = near.filter(({ own }) => own && Math.abs(own.left - sign.left) * 2 < width)
  const later = now.filter((o) => !found.includes(o) && level.some((row) => alike(o.text, row.text)))
  // “. honey” in a list with numbers is a line whose number was not read, so nobody knows the next one.
  const isUnread = level.filter(({ own }) => isNumber(own)).length * 2 > level.length
  const usual = isUnread ? undefined : usualSign(sign.text, [...level, ...later])
  const signs = typed.map((words, k) => {
    // Words with a sign of their own need no other one: "+ 200 refund" below "- 500 rent".
    if (/^\s*[^\p{L}\p{N}\s]\s/u.test(words)) return
    if (!isNumber(sign)) return usual
    const mine = given.find(([, , text]) => text && letters(text) === letters(words))?.[1]
    return inside || (mine && !read) ? mine : number + 1 + k + sign.text.replace(/\d+/, '')
  })
  const starts = (row) => Math.abs(row.left - sign.left) * 2 < width
  // The reader can have read it together with the first word.
  const isGlued = ({ words: [{ text }] }, given) =>
    /^(?:[-–—~•*·+]|\d{1,3}[.)])./u.test(text) && given.trim()[0] !== text[0]
  const bare = found.filter((row, k) => signs[k] && starts(row) && !isGlued(row, typed[k]))
  if (!bare.length || (mends && !undone)) return right.there()
  if (isAgain) return { wrong: wrong.bare(typed[found.indexOf(bare[0])]), done: true }
  // The text cursor is still in the last new line, if that has only one row. So the last one comes
  // first. A click in front of the words could miss the window, so the others get one into a word.
  const inLast = (!above || system === 'darwin') && !mends && unlike(found.at(-1).text, letters(typed.at(-1))) <= 0.3
  const cursor = (row) => inLast && row === found.at(-1)
  const middle = ({ words: [{ left, right }] }) => Math.round((left + right) / 2)
  return {
    shown: { rows: now, needy: bare, width, again: undone > 0 },
    mend: [...bare]
      .reverse()
      .flatMap((row) => [
        ...(cursor(row) ? [] : [{ name: 'click', x: middle(row), y: row.y }]),
        { name: 'key', key: system === 'darwin' ? 'primary+left' : 'home' },
        { name: 'type', text: signs[found.indexOf(row)] + ' ' },
      ]),
  }
}

// The reader can take the dash of a row for another sign, as in "~ milk" or "• milk". So the one that
// most rows of that list have counts, and of two that are as frequent the plain dash.
const dashes = /^[-–—~_=•·.]$/
function usualSign(sign, rows) {
  if (!dashes.test(sign)) return sign
  const all = rows.map((row) => row.own?.text).filter((text) => dashes.test(text))
  const count = (text) => all.filter((o) => o === text).length
  return all.reduce((best, text) => (count(text) > count(best) ? text : best), count('-') ? '-' : sign)
}

function changed({ did, before, labels, label, line, old, now, i, gap, mends, shown, closed, bubble }) {
  const { words, inside } = did.found
  const to = did.new.replace(/\s+/g, ' ').trim()
  const kept = (side) => wordPlaces(label).filter((o) => o !== line.sign && side(o))
  const rest = [kept((o) => o.right <= words[0].left), kept((o) => o.left >= words.at(-1).right)]
  const part = inside && words[0].text.toLowerCase().replace(did.old.trim().toLowerCase(), to)
  // The texts of the rows are without the number of a line, so it is taken off here, too.
  const number = rest[0].length ? undefined : to.match(/^\d{1,3}[.)](?=\s|$)/)?.[0]
  const plain = number ? to.slice(number.length).trim() : to
  // Only signs, like a colon that the reader makes of a speck, are no words that stay. Of a whole row
  // nothing stays, also not a number that the reader has taken for a letter.
  const stays = !did.row && rest.flat().some((o) => size(o.text))
  const want = to || stays ? joined([...rest[0], part || plain, ...rest[1]]) : ''
  const [former, next] = [old[i - 1], old[i + 1]]
  const above = former && again(now, former)
  const moved = above ? above.y - former.y : 0
  const here = now.find((o) => Math.abs(o.y - line.y - moved) * 2 < gap)
  // The key for the empty row has taken a letter from the row above, so there was none.
  if (mends && !closed && above && shown?.startsWith(above.text) && above.text !== shown)
    return { mend: [undo], last: true }
  if (want) {
    // Without a small word a long row still reads almost the same.
    const nearer = (o) => unlike(o.text, want) <= unlike(o.text, line.text)
    // The words may go on in the next row now.
    const count = (rows) =>
      rows
        .map((o) => o.text)
        .join('')
        .split(letters(plain)).length
    // Another number has to be there as well, not the one from before.
    const isOld = (o) => number && line.own && line.own.text !== number && o.own?.text === line.own.text
    const there =
      now.some((o) => alike(o.text, want) && nearer(o) && !isOld(o)) || (letters(plain) && count(now) > count(old))
    if (!there && to) return { wrong: wrong.changed(to) }
    if (!there && now.some((o) => alike(o.text, line.text))) return { wrong: wrong.stays(did.old.trim()) }
    if (!there)
      return {
        wrong: wrong.lost(
          rest
            .flat()
            .map((o) => o.text)
            .join(' '),
        ),
        done: true,
        at: line.y + moved,
      }
  } else if (here && alike(here.text, line.text) && !(next && alike(next.text, line.text))) {
    // One more row like it can have come up to its place: then the next one has come up, too.
    const up = next && again(now, next, line.y + moved)
    if (!up || up.y > next.y + moved - gap / 2) return { wrong: wrong.stays(did.old.trim()) }
  }
  const gone = lost({ before, labels, old, now, i, gap, bubble }, moved, want ? [want] : [])
  if (gone)
    return { wrong: wrong.lost(spoken(gone)), done: true, at: gone.y + moved - (!want && gone.y > line.y && gap) }
  if (to) return right.there(to)
  // The reader can miss the last letters of a word. They stay, and stand behind the row above then.
  const left = above?.text.startsWith(former.text) ? above.text.slice(former.text.length) : ''
  if (left && !want && letters(did.old).endsWith(left) && !/^[il1]$/.test(left))
    return { wrong: wrong.rest(spoken(above)), done: true }
  if (want || !did.row) return right.gone([])
  if (closed) return right.gone([former, next])
  // The row itself has to go too, with its dash: the one below it takes its place.
  const below = next && again(now, next, line.y + moved)
  // A sign with words behind it is the number of the row that has come up.
  const hasWords = (labels, sign) =>
    labels.some((o) => !o.aside && o.x > sign.x && Math.abs(o.y - sign.y) * 2 < gap && size(o.text) > 1)
  const signAt = (labels, y) =>
    labels.find(
      (o) =>
        Math.abs(o.y - y) * 2 < gap &&
        wordPlaces(o).length === 1 &&
        isDash(wordPlaces(o)[0].text) &&
        !hasWords(labels, o),
    )
  // A row with only a sign, such as "}", can have stood below it, and come up.
  const lower = signAt(before, line.y + gap)
  const isUp = lower && !signAt(labels, lower.y + moved)
  const alone = !isUp && signAt(labels, line.y + moved)
  // The rows between them were perhaps not read before, so the new picture may show a smaller gap.
  const open = below
    ? below.y > next.y + moved - Math.min(gap, textOf(labels, below).gap) / 2
    : alone || (lower && !isUp)
  // If that does not help, it may be the first row of its text after all.
  const key = below && !alone && mends > 1 ? 'delete' : 'backspace'
  return open ? { mend: [{ name: 'key', key, review: emptyLine }], shown: above?.text } : right.gone([former, next])
}
