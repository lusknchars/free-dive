// Finds a line or some words of a text on the screen, for the free AI. The model
// names them and says about where they are, the text reader says exactly where.
import { wordPlaces } from './ocr.mjs'

// A reader takes one letter for another and loses small signs, so only letters and
// digits count. A line without any of them, like "}", has to be the same.
export const letters = (text) => {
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
export function unlike(a, b) {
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

// Letters that look the same on a screen: a reader takes "onions" for "onlons" and "milk" for "rnilk".
const plainer = (text) => text.replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/[l1]/g, 'i').replace(/0/g, 'o')
const alike = (read, word) =>
  /\d/.test(word) ? unlike(read, word) : Math.min(unlike(read, word), 0.02 + unlike(plainer(read), plainer(word)))

// A reader may miss one letter of a word, but another number is another number.
export function sameWord(read, word) {
  const [a, b] = [letters(read), letters(word)]
  const [m, n] = [a.replace(/\D/g, ''), b.replace(/\D/g, '')]
  if (!/[\p{L}\p{N}]/u.test(b)) return true
  // A dot alone is only the end of "3.", and the number would stay where it is.
  if (!/[\p{L}\p{N}]/u.test(a)) return false
  if (n && m.length === n.length && m !== n) return false
  const size = Math.max(a.length, b.length)
  return alike(a, b) * size <= Math.max(1, size * 0.34)
}

// How far something is from the model's place. That can be in any part of a line, so another
// row is further away than another word of the same row.
export const far = (o, { x, y }) => Math.abs(o.x - x) + Math.abs(o.y - y) * 20

// The most similar one, and of those that are the same the one nearest to the model's place,
// if it can be in the same window (see readRows in ocr.mjs). “Tea:” is rather “Tea:” than “tea”.
const nearest = (all, place, limit) =>
  all
    .filter((o) => o.score <= limit)
    .sort(
      (a, b) =>
        a.score - b.score ||
        !!a.label.aside - !!b.label.aside ||
        !!b.exact - !!a.exact ||
        far(a, place) - far(b, place),
    )[0]

// The labels that stand on the same paper as this one.
export const around = (labels, label) => labels.filter((o) => !o.aside === !label.aside)

// Text from right to left begins at its other end, and nobody has tried that. So it is not changed.
const isTurned = ({ text }) => /[\p{Script=Hebrew}\p{Script=Arabic}]/u.test(text)

// Where a line ends, or where it begins if something has to go above it. A long line
// fills several rows: its end is in the last one.
export function findLine(labels, { line, x, y }, above, near) {
  const want = letters(line)
  const all = labels.flatMap((label) => {
    const words = wordPlaces(label)
    if (!words.length || isTurned(label)) return []
    const row = letters(words.map((o) => o.text).join(''))
    // “salt” is the line “10. salt”, and two of these six letters are no part of its words.
    const own = isSigned(line) ? row : letters(noSign(words.map((o) => o.text).join(' ')))
    const size = Math.min(row.length, want.length)
    const piece = (text) => (above ? text.slice(0, size) : text.slice(-size))
    const score = Math.min(
      unlike(row, want),
      own === row ? 1 : 0.05 + unlike(own, want),
      size > 5 ? 0.1 + unlike(piece(row), piece(want)) : 1,
    )
    const edge = above
      ? (missedDash(around(labels, label), label) ?? words[0]).left
      : Math.min(1000, words.at(-1).right + 5)
    return { score, x: label.x, y: label.y, edge, label }
  })
  // Of very small letters half can be wrong, as in "- eus" for "- eggs". Then the row at the
  // model's place counts, and nothing gets lost when a new line goes next to another one.
  const here = ({ label }) => Math.abs(label.y - y) * 2 <= label.height && Math.abs(label.x - x) * 2 <= label.width + 60
  const found = want && nearest(near ? all.filter(here) : all, { x, y }, near ? 0.6 : 0.3)
  return found && { x: Math.round(found.edge), y: found.y, label: found.label }
}

// In front of a line of a list stands a sign or a number.
export const isDash = (text) => /^(?:[^\p{L}\p{N}]|\d{1,3}[.)])$/u.test(text)
// Such a sign has another meaning in front of a line: "# Settings" is a heading or a remark.
export const isOdd = (text) => /^[#$%&@/\\{}()[\]<>|"';:!?^]$/.test(text)
const sameRow = (a, b) => Math.abs(a.y - b.y) * 2 < b.height

// Of small letters the reader takes this sign for a label of its own.
function dashApart(labels, label) {
  const before = labels.filter((o) => o !== label && o.x < label.x && sameRow(o, label))
  const words = before.length === 1 ? wordPlaces(before[0]) : []
  const letter = label.width / Math.max(1, label.text.length)
  const near = words.length === 1 && wordPlaces(label)[0].left - words[0].right < 8 * letter
  return near && isDash(words[0].text) ? words[0] : undefined
}

// Or it misses the sign, but sees it in a row of the same list above or below.
function missedDash(labels, label) {
  const [first] = wordPlaces(label)
  if (!first || isDash(first.text)) return
  const apart = dashApart(labels, label)
  if (apart) return apart
  for (const other of labels) {
    if (other === label || Math.abs(other.y - label.y) > 8 * label.height) continue
    const [one, two] = wordPlaces(other)
    const dash = two && isDash(one.text) ? one : dashApart(labels, other)
    if (dash && Math.abs((dash === one ? two : one).left - first.left) <= 4) return dash
  }
}

// The dash or the number that was read in front of a line.
export function ownSign(labels, label) {
  const [one, two] = wordPlaces(label)
  if (two && isDash(one.text)) return one
  return one && !isDash(one.text) ? dashApart(around(labels, label), label) : undefined
}

// Whether the row goes on behind this label, or begins in front of it, as with columns.
export const goesOver = (labels, label, above) =>
  around(labels, label).some(
    (o) => sameRow(o, label) && (above ? o.x < label.x && !dashApart(labels, label) : o.x > label.x),
  )

// A line that begins with a dash, a number or the like.
export const isSigned = (line) => /^\s*(?:[^\p{L}\p{N}\s]|\d{1,3}[.)])\s/u.test(line)
export const noSign = (line) => (isSigned(line) ? String(line).replace(/^\s*\S+\s+/, '') : String(line ?? ''))

// The same. If the reader has missed it, one of another line of that list tells the place.
export const signOf = (labels, label) => ownSign(labels, label) ?? missedDash(around(labels, label), label)

// If the request names these words, or at least one of them: "take the train off the list"
// means "book the train". Nothing is known of a language that has no spaces between its words.
const small =
  /^(?:an?|and|are|at|be|by|can|do|for|from|has|have|her|his|i|in|is|it|its|me|my|no|not|of|off|on|or|our|out|please|save|so|that|the|their|them|then|there|this|to|was|we|with|you|your)$/
export const unspaced = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u
const parts = (text) =>
  (
    text
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((o) => !small.test(o))
// "onion" and "onions" are the same thing.
const more = (a, b) => a === b || (Math.min(a.length, b.length) > 3 && a.slice(0, -1) === b.slice(0, a.length - 1))
const same = (a, b) => more(a, b) || more(b, a)
export function mentions(goal, words, all) {
  if (typeof goal !== 'string' || unspaced.test(goal + words)) return
  const asked = parts(goal)
  const known = parts(words).map((word) => asked.some((o) => same(o, word)))
  return all ? !!known.length && !known.includes(false) : known.includes(true)
}
// Whether the request names this line, too, and not only one with the same words that has gone already.
export function namesToo(goal, words, gone) {
  if (typeof goal !== 'string') return
  const rest = parts(goal)
  for (const word of parts(gone)) {
    const i = rest.findIndex((o) => same(o, word))
    if (i >= 0) rest.splice(i, 1)
  }
  return unspaced.test(goal) ? undefined : mentions(rest.join(' '), words)
}
// The request without the words of the new line, each of them once: in “put a head of lettuce at the
// top” nobody asks for a heading.
export function besides(goal, text) {
  const words = (o) =>
    (typeof o === 'string'
      ? o
          .normalize('NFKC')
          .toLowerCase()
          .match(/[\p{L}\p{N}]+/gu)
      : null) ?? []
  const own = words(text)
  const isOwn = (word) => own.includes(word) && !!own.splice(own.indexOf(word), 1)
  return words(goal)
    .filter((word) => !isOwn(word))
    .join(' ')
}
// The request without the words of the lines that have changed already.
export const without = (goal, lines) =>
  lines.length
    ? parts(goal)
        .filter((word) => !lines.some((line) => parts(line).some((o) => same(o, word))))
        .join(' ')
    : goal

// A small model likes to write a whole text once more to correct one line of it. What it forgets
// would be lost. So this says which line it means: the one that differs, if the request names it.
// Any other difference is a line that the model has forgotten, or that one of them has misread.
const reads = (read, line) => {
  const [a, b] = [letters(read), letters(line)]
  return !!b && a.replace(/\D/g, '') === b.replace(/\D/g, '') && alike(a, b) <= 0.15
}
const sign = /^\s*(?:[^\p{L}\p{N}\s]|\d{1,3}[.)])\s+/u
const bare = (text) => text.replace(sign, '')
const written = (text) => text.split('\n').filter((line) => letters(line))
// Whether one line can be the other one, corrected: at least one longer word stands in both.
const related = (a, b) => parts(a).some((o) => parts(b).includes(o))
// “Add oat milk to the list” asks for one more line, also if there is a line “milk” already.
export const oneMore = (goal, old, line) =>
  /\b(?:add|append|insert|put)\b[^]*\blist\b/i.test(goal) &&
  mentions(goal, line, true) === true &&
  namesToo(goal, old, line) === false
// Whether a new line comes in the place of an old one, and is not just one more line or one that was not read.
function instead(goal, row, line) {
  if (!row || !(related(row.text, line) || mentions(goal, line))) return false
  const alike = [0, -1].some((i) => parts(bare(row.text)).at(i) === parts(bare(line)).at(i))
  return alike || !mentions(goal, line, true) || !!mentions(goal, row.text, true)
}
export function rewritten(labels, text, goal, begun) {
  const lines = written(text)
  const rows = labels.filter((o) => !o.aside && letters(o.text)).sort((a, b) => a.y - b.y)
  const at = []
  for (const line of lines) {
    const above = at.findLast(Boolean)?.y ?? -1
    // The number of a line in a list may be another one now, or have gone.
    at.push(rows.find((o) => o.y > above && reads(bare(o.text), bare(line))))
  }
  const kept = at.filter(Boolean)
  if (lines.length < 2 || !kept.length) return
  const left = (o) => o.x - o.width / 2
  const size = Math.max(...kept.map((o) => o.height)) * 8
  const [from, to] = [kept[0].y - size, kept.at(-1).y + size]
  const gone = rows.filter((o) => !at.includes(o) && o.y > from && o.y < to && Math.abs(left(o) - left(kept[0])) < 40)
  // Of two lines with the same word the request rather means the one that it names in full.
  const named = (words) => mentions(goal, words)
  const out = gone.filter((o) => named(o.text))
  const long = (o) => letters(o.text).length
  const full = out.filter((o) => mentions(goal, bare(o.text), true)).sort((a, b) => long(b) - long(a))
  const target = full[0] ?? (out.length === 1 && !begun ? out[0] : undefined)
  const news = lines.filter((_, i) => !at[i])
  for (let i = 0; i <= kept.length; i++) {
    const [above, below] = [kept[i - 1], kept[i]]
    const fresh = lines.slice(above ? at.indexOf(above) + 1 : 0, below ? at.indexOf(below) : undefined)
    const lost = gone.filter((o) => (!above || o.y > above.y) && (!below || o.y < below.y))
    const other = !begun && !out.length && lost.length === 1 && fresh.some((o) => related(o, lost[0].text))
    const row = lost.includes(target) ? target : other ? lost[0] : undefined
    const one = fresh.length === 1 && news.length === 1 && lost.length === 1 && instead(goal, row, fresh[0])
    if (row && (one || !news.length)) {
      const words = fresh.length ? (row.text.match(sign)?.[0] ?? '') + bare(fresh[0]) : ''
      return { name: 'change', old: row.text, new: words.trim(), x: row.x, y: row.y }
    }
    if (!out.length && !lost.length && fresh.length && fresh.every(named)) {
      const [where, next] = above ? ['below', above] : ['above', below]
      return { name: 'newLine', where, line: next.text, x: next.x, y: next.y, text: fresh.join('\n') }
    }
  }
  // Without its dash or its number a line of a list is not the same line any more.
  const unsigned = at.filter((o, i) => o && sign.test(o.text) && !sign.test(lines[i]))
  return { lost: [...gone, ...unsigned].map((o) => o.text), named: rows.some((o) => named(o.text)) }
}
// One line for the place of a whole text: it is meant for the line that it corrects there.
// And no words at all are meant for the line that the model names there.
export function corrected(labels, { what = '', text, x, y }) {
  const [line, more] = written(text)
  if (more) return
  const rows = labels.filter((o) => !o.aside && letters(o.text))
  const left = (o) => o.x - o.width / 2
  const count = (words) => bare(words).trim().split(/\s+/).length
  const isFor = (old) => count(old) === count(line) && related(old, line) && !reads(bare(old), bare(line))
  const row = rows
    .filter((o) => Math.abs(o.y - y) < 40 && Math.abs(o.x - x) < o.width / 2 + 40)
    .filter((o) => (line ? isFor(o.text) : sameLine(o.text, what)))
    .sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y))[0]
  // A field with only one line can be written over as a whole.
  const next = (o) => o !== row && Math.abs(left(o) - left(row)) < 10 && Math.abs(o.y - row.y) < row.height * 4
  if (!row || !rows.some(next)) return
  const now = line ? (row.text.match(sign)?.[0] ?? '') + bare(line).trim() : ''
  return { name: 'change', old: row.text, new: now, x: row.x, y: row.y }
}
// Whether a text has nothing but words that are there already: then the rest would only go away.
export const onlyOld = (labels, text) =>
  written(text).every((line) => labels.some((o) => !o.aside && letters(o.text).includes(letters(line))))

// A small model sometimes puts a number of its own before the dash of a line: “3448- onions”.
// It goes, unless something stands there that the reader may only have read wrongly.
// Or it takes a piece of the window behind for the first word of the line: “498a socks”.
const odd = /^\s*\d+\p{L}?\s*(?=[-–—•*]\s+\S)/u
export function withoutOdd(labels, a) {
  const behind = labels.some((o) => o.aside) && /^\s*\S+\s+(?=\S)/.exec(a.old)?.[0]
  const start = odd.exec(a.old)?.[0] ?? behind
  if (!start || findWords(labels, a)) return a
  const plain = { ...a, old: a.old.slice(start.length), new: a.new.replace(odd, '') }
  if (plain.new.startsWith(start)) plain.new = plain.new.slice(start.length)
  const found = findWords(labels, plain)
  if (odd.test(a.old)) return found?.before ? a : plain
  return found && !found.before && !found.label.aside && isBehind(labels, found.label, start) ? plain : a
}
// Whether another window shows these letters right in front of this line.
function isBehind(labels, line, piece) {
  const words = letters(piece)
  const starts = (o) =>
    letters(o.text).length > 1 && (letters(o.text).startsWith(words) || words.startsWith(letters(o.text)))
  return labels.some(
    (o) =>
      o.aside && Math.abs(o.y - line.y) < line.height && o.x < line.x - line.width / 2 && words.length > 1 && starts(o),
  )
}

// The signs of the next lines above and below in the same list. Their words begin where this one does.
function signsBeside(labels, label, first) {
  const rows = around(labels, label).flatMap((other) => {
    const own = other !== label && Math.abs(other.y - label.y) <= 8 * label.height && ownSign(labels, other)
    const [one, two] = wordPlaces(other)
    return own && Math.abs((own === one ? two : one).left - first.left) <= 4 ? [{ y: other.y, own }] : []
  })
  const above = rows.filter((o) => o.y < label.y).toSorted((a, b) => b.y - a.y)[0]?.own
  const below = rows.filter((o) => o.y > label.y).toSorted((a, b) => a.y - b.y)[0]?.own
  return { above, below }
}

// The numbers of the lines next to it tell the number of a line that the reader has missed.
function isCounted(labels, label, sign) {
  if (ownSign(labels, label)) return false
  const { above, below } = signsBeside(labels, label, wordPlaces(label)[0])
  const fits = (own, k) => !own || own.text === sign.replace(/\d+/, (n) => +n + k)
  return !!(above ?? below) && fits(above, -1) && fits(below, 1)
}

// The reader can take a number for something else, as in "S. eggs" for "5. eggs", or miss its dot. The
// other numbers of that list tell where it stands, and whether one is missing there at all.
function isNumberOf(labels, label, word, first) {
  if (!/^(?:\d{1,3}|[\p{L}\p{N}]{1,3}[.,:)])$/u.test(word.text)) return false
  const { above, below } = signsBeside(labels, label, first)
  const next = above ?? below
  if (!next || !/\d/.test(next.text)) return false
  if (Math.min(Math.abs(word.left - next.left), Math.abs(word.right - next.right)) > 4) return false
  return !above || !below || parseInt(below.text) - parseInt(above.text) > 1
}

// The words of a line, if the reader has given its dash or its number apart from them, or missed it.
export function findApart(labels, a) {
  const [sign, ...rest] = a.old.trim().split(/\s+/)
  const found = rest[0] && isDash(sign) && findWords(labels, { ...a, old: rest.join(' ') })
  if (!found) return
  // Then the words have to begin the line, and it is another line if it has another number.
  const there = found.before ?? signOf(labels, found.label)
  if (there && !isDash(there.text)) return
  if (/\d/.test(sign) && there?.text !== sign && !isCounted(labels, found.label, sign)) return
  return found
}

// The text cursor right behind a word looks like one more letter, as in "socksl".
function hasCursor({ cursor }, { text, left, right }, word) {
  const [all, own] = [text.toLowerCase(), word.toLowerCase()]
  const at = cursor > 0 ? all.indexOf(own) : -1
  if (at < 0 || !/^[ijlt1]$/.test(all.slice(0, at) + all.slice(at + own.length))) return false
  // The reader makes the place of such a letter wider than the cursor is.
  return Math.abs((at ? left : right) - cursor) < ((right - left) / text.length) * 1.5
}

// Some words that stand next to each other in one row.
export function findWords(labels, { old, x, y }) {
  const want = old.trim().split(/\s+/)
  const name = want.map(letters).join(' ')
  const solid = name.replaceAll(' ', '')
  const digits = (text) => text.replace(/\D/g, '')
  const all = labels.flatMap((label) => {
    if (isTurned(label)) return []
    const words = wordsOf(label)
    const dashOf = (i) => {
      if (!i) return missedDash(around(labels, label), label)
      const [one, two] = words
      return i === 1 && (isDash(one.text) || isNumberOf(labels, label, one, two)) ? one : undefined
    }
    // The reader can also take one word for several, as in "on Lon s", or two for one.
    const torn = (first, i) =>
      words.slice(i, solid.length < 4 || want.some(isDash) ? i : i + want.length + 3).flatMap((last, k) => {
        const run = words.slice(i, i + k + 1)
        const text = run.map((o) => o.text).join('')
        const read = letters(text)
        if (run.length === want.length || !sameWord(read, solid) || digits(read) !== digits(solid)) return []
        if (!/[\p{L}\p{N}]/u.test(first.text)) return []
        const word = { text, left: first.left, right: last.right }
        const place = { x: (first.left + last.right) / 2, y: label.y, label, words: [word], torn: true }
        const next = { before: words[i - 1], after: words[i + k + 1], dash: dashOf(i) }
        return [{ ...place, ...next, score: 0.03 + alike(read, solid) }]
      })
    return words.flatMap((first, i) => {
      const run = words.slice(i, i + want.length)
      if (run.length < want.length) return torn(first, i)
      const read = run.map((o, k) => (hasCursor(label, o, want[k]) ? want[k] : o.text))
      const same = read.every((text, k) => sameWord(text, want[k]))
      const score = same ? alike(read.map(letters).join(' '), name) : 1
      const middle = (first.left + run.at(-1).right) / 2
      const here = {
        score,
        exact: run
          .map((o) => o.text)
          .join(' ')
          .includes(want.join(' ')),
        x: middle,
        y: label.y,
        label,
        words: run,
        before: words[i - 1],
        after: words[i + want.length],
        dash: dashOf(i),
      }
      // “Ana” in “greet("Ana")”: about there, by the number of its letters.
      const at = want.length === 1 && score ? first.text.toLowerCase().indexOf(old.trim().toLowerCase()) : -1
      if (at < 0) return score ? [here, ...torn(first, i)] : [here]
      const inside = first.left + ((at + old.trim().length / 2) * (first.right - first.left)) / first.text.length
      return [here, { score: 0.1, x: inside, y: label.y, label, words: run, inside: true }]
    })
  })
  const found = name && nearest(all, { x, y }, 0.2)
  if (!found) return
  // The place is at another line. Do the words belong there, and the reader has only missed a
  // letter or the whole line? Then nobody can tell yet which one it is.
  const here = (o) => Math.abs(o.y - y) < o.label.height * 0.8
  const others = all
    .filter((o) => o.score <= (here(o) ? 0.5 : 0.2) && !o.label.aside === !found.label.aside)
    .filter((o) => Math.abs(o.y - found.y) > found.label.height / 2)
    .sort((a, b) => far(a, { x, y }) - far(b, { x, y }))
  const missed = !here(found) && (others.some(here) || lineMissed(labels, found.label, y))
  const away = missed || (!here(found) && (others.length > 0 || Math.abs(found.y - y) > found.label.height * 2.5))
  // Another word that only looks like it, in another row: the reader can have missed the right one.
  const vague = !here(found) && found.score > 0.05
  return { ...found, off: !here(found), vague, ...(away && { away, missed, other: others[0]?.label }) }
}

// Nothing was read at this height, but a whole line fits in between the lines above and below:
// the reader has missed it, and the same words in the next line are not the ones that are meant.
function lineMissed(labels, label, y) {
  const column = around(labels, label).filter((o) => Math.abs(o.x - label.x) * 2 < o.width + label.width)
  const free = (o) => Math.abs(o.y - y) > Math.max(o.height, label.height)
  return column.every(free) && column.some((o) => o.y < y) && column.some((o) => o.y > y)
}

// If the reader has seen any words about there. It can miss a row, for example the one
// with the text cursor in it, or see only the dash of a list.
export const seenAt = (labels, { x, y }) =>
  labels.some(
    (o) =>
      /[\p{L}\p{N}]/u.test(o.text) && Math.abs(o.y - y) * 2 <= o.height + 10 && Math.abs(o.x - x) * 2 <= o.width + 150,
  )

// How high the row of these words is, from the top of a "b" to the end of a "g". The box of a word
// without such letters is lower: "cocoa" is only half as high as the "8g" next to it.
const fullHeight = ({ text, height }) =>
  height * (/[\p{Lu}\p{Lo}\p{N}bdfhijklt]/u.test(text) ? 1 : 1.4) * (/[\p{Lo}gjpqy]/u.test(text) ? 1 : 1.4)

// If nothing else stands in the row of these words, or only the dash or the number of a list. A sign
// that is higher than the row is no part of it, like the pointer of a computer that is busy.
export function wholeRow(labels, { label, before, after, dash }) {
  const [first] = wordPlaces(label)
  const isIts = ([one, more]) => !!dash && (one === dash || (!more && isNumberOf(labels, label, one, first)))
  const isPointer = (o) => o.text.length < 3 && o.height > fullHeight(label) * 1.3
  const isFree = (o) => o === label || !sameRow(o, label) || isPointer(o) || isIts(wordPlaces(o))
  return (!before || !!dash) && !after && around(labels, label).every(isFree)
}

export const sameLine = (a, b) => letters(noSign(a)) === letters(noSign(b))
