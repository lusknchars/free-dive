// The text recognition that comes with the computer, used before Tesseract.
// Macs have one (mac-ocr.mjs), and so has Windows (windows-ocr.mjs). It runs in
// a helper process of its own. Whenever it cannot answer, Tesseract does the
// work as before.
import { nearZoom, readBoxes, readStrip, recognize } from './ocr.mjs'

// Tesseract's language names, as the system calls them. Anything that is not
// here, or that this computer cannot read, is left to Tesseract.
const languages = {
  eng: 'en',
  chi_sim: 'zh-Hans',
  chi_tra: 'zh-Hant',
  fra: 'fr',
  ita: 'it',
  deu: 'de',
  spa: 'es',
  por: 'pt',
  kor: 'ko',
  jpn: 'ja',
  rus: 'ru',
  ukr: 'uk',
  tha: 'th',
  vie: 'vi',
  ces: 'cs',
  dan: 'da',
  nld: 'nl',
  nor: 'no',
  pol: 'pl',
  ron: 'ro',
  swe: 'sv',
  tur: 'tr',
}

export function languageCodes(language, supported) {
  const codes = String(language)
    .split('+')
    .map((name) => {
      const code = Object.hasOwn(languages, name) ? languages[name] : null
      return code && supported.find((s) => s === code || s.startsWith(code + '-'))
    })
  return codes.every(Boolean) ? codes : null
}

const widestSpace = 1.8 // in letters

// The Mac returns one box for a line and spreads the words over it evenly, so
// the wide gap between two menu names (“Edit   View”) is lost, and the middle
// of a word can be several pixels off. The picture itself knows better: find
// the empty columns in the line and put the words between them. Returns one
// or more lines. A gap much wider than a space starts a new one.
export function separateWords(words, { gray, width, height }) {
  if (!words.length) return []
  const left = Math.max(0, Math.floor(Math.min(...words.map((o) => o.x))) - 2)
  const right = Math.min(width, Math.ceil(Math.max(...words.map((o) => o.x + o.w))) + 2)
  const top = Math.max(0, Math.round(Math.min(...words.map((o) => o.y))))
  const bottom = Math.min(height, Math.round(Math.max(...words.map((o) => o.y + o.h))))
  const columns = right - left
  if (columns < 4 || bottom - top < 4) return [words]
  // How far each column is from the usual shade of its row, which is the paper.
  const rows = Array.from({ length: bottom - top }, (_, i) => {
    const start = (top + i) * width + left
    return gray.subarray(start, start + columns)
  })
  const count = (...parts) => {
    const shades = new Uint32Array(256)
    for (const part of parts) for (const shade of part) shades[shade]++
    return shades
  }
  const middle = (shades, all) => {
    let shade = 0
    for (let seen = shades[0]; seen * 2 < all; ) seen += shades[++shade]
    return shade
  }
  const paper = middle(count(...rows), rows.length * columns)
  const ink = new Uint8Array(columns)
  let strongest = 0
  for (const row of rows) {
    const shades = count(row)
    let usual = middle(shades, columns)
    if (Math.abs(usual - paper) > 32) {
      // Mostly ink. A line under or around the text says nothing about words.
      // Otherwise it is a row through thick letters, on the same paper.
      const filled = shades.subarray(Math.max(0, usual - 32), usual + 33).reduce((a, b) => a + b)
      if (columns - filled <= 6) continue
      usual = paper
    }
    for (let x = 0; x < columns; x++) {
      const contrast = Math.abs(row[x] - usual)
      if (contrast > ink[x]) ink[x] = contrast
      if (contrast > strongest) strongest = contrast
    }
  }
  const visible = Math.max(12, strongest / 4)
  // Text can begin so close to the edge of its window that the box reaches over it. A press there
  // would take hold of the window. Unlike a letter, the edge goes on above and below the line.
  const isEdge = (x) => {
    let [seen, all] = [0, 0]
    for (let y = Math.max(0, top - 4); y < Math.min(height, bottom + 4); y++, all++)
      if (Math.abs(gray[y * width + left + x] - paper) >= visible) seen++
    return seen >= all * 0.9
  }
  let [start, end] = [0, columns]
  while (start < end && isEdge(start)) start++
  while (end > start && isEdge(end - 1)) end--
  const gaps = []
  let first = -1,
    last = -1
  for (let x = start; x < end; x++) {
    if (ink[x] < visible) continue
    if (first < 0) first = x
    else if (x - last > 1) gaps.push({ from: last + 1, to: x })
    last = x
  }
  if (first < 0) return [words]
  gaps.sort((a, b) => b.to - b.from - (a.to - a.from))
  const place = (words) => {
    if (gaps.length < words.length - 1) return null
    const between = gaps.slice(0, words.length - 1).sort((a, b) => a.from - b.from)
    const placed = words.map((word, i) => {
      const from = left + (i ? between[i - 1].to : first)
      return { ...word, x: from, w: left + (between[i]?.from ?? last + 1) - from }
    })
    const sum = (size) => placed.reduce((all, o) => all + size(o), 0)
    const letters = (o) => [...o.text].length
    const letter = sum((o) => o.w) / sum(letters)
    // In the letters of a typewriter or of code, a space is as wide as they are.
    const wide = Math.max(8, (bottom - top) * 0.8, letter * widestSpace)
    const isWide = (i) => i > 0 && between[i - 1].to - between[i - 1].from > wide
    // How badly the places fit the words: a long word in a small place, a short one in a large place.
    const misfit = sum((o) => Math.abs(o.w - letters(o) * letter)) / sum((o) => o.w)
    return { placed, isWide, misfit }
  }
  let found = place(words)
  // The reader can leave out the gap between a name and its field, as in “Save As:notes”. The
  // widest gap would then cut that line after “Save”.
  const cut = words.flatMap(cutAfterName)
  const other = cut.length > words.length ? place(cut) : null
  const isBetter = other && other.misfit < 0.3 && (words.length < 2 || other.misfit * 2 < found.misfit)
  if (isBetter && cut.some((o, i) => o.isField && other.isWide(i))) found = other
  if (!found) return [words]
  const lines = [[]]
  found.placed.forEach(({ isField, ...word }, i) => {
    if (found.isWide(i)) lines.push([])
    lines.at(-1).push(word)
  })
  return lines.flatMap(withoutIcons)
}

// “As:notes” becomes “As:” and “notes”.
function cutAfterName(word) {
  const [, name, field] = /^(.*?[\p{L}\p{N}][:：])([\p{L}\p{N}].*)$/u.exec(word.text) ?? []
  return name ? [{ ...word, text: name }, { ...word, text: field, isField: true }] : [word]
}

// An icon beside a label is often read as a sign (“• Autofill”). Keep it
// apart, so that the label has the name a person would say.
function withoutIcons(words) {
  const isText = (o) => /[\p{L}\p{N}]/u.test(o.text)
  const start = words.findIndex(isText)
  if (start < 0) return [words]
  const end = words.findLastIndex(isText) + 1
  return [words.slice(0, start), words.slice(start, end), words.slice(end)].filter((run) => run.length)
}

// The Mac's reader overlooks short names that stand alone on a wide screen, such as those
// of buttons. On our test screens it found 3 to 4 of 10. So it gets the screen in parts, and
// finds more than 9 of 10. They overlap, so that each word is whole in one of them. In wider
// parts it leaves out whole blocks of small numbers now and then.
const largestPart = { width: 640, height: 480 }
const shared = { width: 320, height: 48 }
const mostParts = { width: 6, height: 4 } // More of them would take too long.
const edgeRoom = 10 // A word this near to the edge of a part may be cut.
export function partsOf(width, height, gray) {
  const cut = (side, whole) => {
    if (whole <= largestPart[side]) return [[0, whole]]
    const enough = Math.ceil((whole - shared[side]) / (largestPart[side] - shared[side]))
    const n = Math.min(enough, mostParts[side])
    const size = Math.ceil((whole + shared[side] * (n - 1)) / n)
    return Array.from({ length: n }, (_, i) => [Math.round(((whole - size) * i) / (n - 1)), size])
  }
  const columns = cut('width', width)
  const parts = cut('height', height).flatMap(([y, h]) => columns.map(([x, w]) => ({ x, y, width: w, height: h })))
  if (!gray) return parts
  return parts.map((part) => {
    const bottom = part.y + part.height
    const from = part.y ? betweenRows(gray, width, part, part.y) : 0
    const to = bottom < height ? betweenRows(gray, width, part, bottom) : height
    return { ...part, y: from, height: to - from }
  })
}

// The best place for the upper or lower edge of a part, near `y`: between two rows of text. When
// an edge cuts through a row of numbers, the reader may take the whole part upside down.
function betweenRows(gray, width, part, y) {
  const [reach, room] = [shared.height / 2, 10]
  const ink = Array.from({ length: 2 * (reach + room) }, (_, i) => {
    const row = (y - reach - room + i) * width + part.x
    let changes = 0
    for (let at = row + 1; at < row + part.width; at++) if (Math.abs(gray[at] - gray[at - 1]) > 32) changes++
    return changes
  })
  let best = { cost: Infinity }
  for (let i = 0; i <= 2 * reach; i++) {
    let cost = 0
    for (let j = 0; j < 2 * room; j++) cost += ink[i + j] * (room - Math.abs(j - room + 0.5))
    if (cost < best.cost) best = { cost, y: y - reach + i }
  }
  return best.y
}

const covers = (a, b, from, size) =>
  Math.min(a[from] + a[size], b[from] + b[size]) - Math.max(a[from], b[from]) > 0.3 * Math.min(a[size], b[size])
const sameWord = (a, b) => covers(a, b, 'x', 'w') && covers(a, b, 'y', 'h')

// Puts the lines of all parts together again. `read` has one entry per part, with its lines,
// each word at its place on the whole screen. A line that goes on beyond the edge of a part
// is continued with the words of the next one. When nobody has seen the rest, it is left
// out: half of “Don’t save” must never pass for “save”.
export function joinParts(read, width, height) {
  const joined = []
  for (const { part, lines } of read)
    for (const line of lines) {
      const right = part.x + part.width
      const bottom = part.y + part.height
      const edge = { left: part.x > 0 ? part.x : -Infinity, right: right < width ? right : Infinity }
      const words = line.flatMap((o) => {
        if (o.x - edge.left <= 3 || edge.right - o.x - o.w <= 3) return []
        const room = Math.min(part.y ? o.y - part.y : Infinity, bottom < height ? bottom - o.y - o.h : Infinity)
        // Of a row that the edge cuts through, the reader makes up letters: “667.00” was “AATAA”.
        if (room <= 1 || (room < edgeRoom && o.confidence < 50)) return []
        const beside = Math.min(o.x - edge.left, edge.right - o.x - o.w)
        return [{ ...o, room: Math.min(room / edgeRoom, beside / (1.2 * o.h)) }]
      })
      if (!words.length) continue
      const near = 1.2 * Math.max(...words.map((o) => o.h))
      const next = {
        words,
        openLeft: words[0].x - edge.left < near,
        openRight: edge.right - words.at(-1).x - words.at(-1).w < near,
      }
      const known = joined.find((o) => o.words.some((a) => words.some((b) => sameWord(a, b))))
      if (!known) joined.push(next)
      else join(known, next)
    }
  return joined.filter((o) => !o.openLeft && !o.openRight).map((o) => o.words.map(({ room, ...word }) => word))
}

function join(line, next) {
  const end = (o) => o.words.at(-1).x + o.words.at(-1).w
  const [left, right] = [line.words[0].x - next.words[0].x, end(next) - end(line)]
  const alike = line.words[0].h / 2
  if (Math.abs(left) < alike) line.openLeft &&= next.openLeft
  else if (left > 0) line.openLeft = next.openLeft
  if (Math.abs(right) < alike) line.openRight &&= next.openRight
  else if (right > 0) line.openRight = next.openRight
  // A word that the edge of one part cuts loses its end there: “19.5%” was “19.”. So of the
  // words that both parts show, those with more room around them count.
  const same = []
  for (const word of [...line.words, ...next.words].sort((a, b) => a.x - b.x)) {
    const known = same.find((o) => o.some((other) => sameWord(other, word)))
    if (known) known.push(word)
    else same.push([word])
  }
  // But words that the reader is not sure of do not count at all later.
  const room = (words) => Math.min(...words.map((o) => (o.confidence < 45 ? 0 : o.room)))
  line.words = same.flatMap((words) => {
    const [mine, theirs] = [line, next].map((o) => words.filter((word) => o.words.includes(word)))
    return !theirs.length || (mine.length && room(mine) >= room(theirs)) ? mine : theirs
  })
}

// One part can show a name and its field as two lines, and the next part as one. Cut in two,
// that line gives the field a second time. The one that the reader is more sure of stays.
export function once(lines) {
  const same = (a, b) => a.length === b.length && a.every((o, i) => o.text === b[i].text && sameWord(o, b[i]))
  const sure = (line) => Math.min(...line.map((o) => o.confidence))
  return lines
    .filter((line, i) => !lines.slice(0, i).some((other) => same(other, line)))
    .map((line) => lines.filter((o) => same(o, line)).reduce((best, o) => (sure(o) > sure(best) ? o : best)))
}

// The columns of Tesseract's own table: one page row, which can have a note, then one row per word.
export function toTsv(lines, width, height, note = '') {
  const rows = [[1, 1, 0, 0, 0, 0, 0, 0, width, height, -1, note]]
  lines.forEach((words, line) =>
    words.forEach((o, i) =>
      rows.push([
        5,
        1,
        line + 1,
        1,
        1,
        i + 1,
        Math.max(0, Math.round(o.x)),
        Math.max(0, Math.round(o.y)),
        Math.max(1, Math.round(o.w)),
        Math.max(1, Math.round(o.h)),
        o.confidence,
        o.text,
      ]),
    ),
  )
  return rows.map((row) => row.join('\t')).join('\n')
}

// Asks the helper process for the text in a picture. The answer is a table
// like Tesseract's, or null when this computer cannot do it. `start` returns
// an Electron UtilityProcess or a compatible object: postMessage(),
// on('message' | 'exit'), kill().
export class SystemOcr {
  constructor(
    start,
    { timeout = 4000, firstTimeout = 30000, retryAfter = 60000, now = () => performance.now() } = {},
  ) {
    this.start = start
    this.timeout = timeout
    this.firstTimeout = firstTimeout
    this.retryAfter = retryAfter
    this.now = now
    this.pending = new Map()
    this.next = 0
    this.failures = 0
  }

  usable() {
    return !this.closed && !(this.offUntil > this.now())
  }

  // The first picture after the start takes twice as long. Let a tiny one pay
  // for that while nobody is waiting yet.
  warm() {
    if (this.usable()) this.helper()?.postMessage({ type: 'warm' })
  }

  helper() {
    if (this.child) return this.child
    let child
    try {
      child = this.start()
    } catch {
      this.fail()
      return null
    }
    this.ready = false
    child.on('message', (data) => {
      if (this.child !== child) return
      if (data?.unavailable) return this.fail(true)
      this.ready = true
      this.failures = 0
      if (!data?.busy) this.pending.get(data?.id)?.(data.table)
      this.watch()
    })
    child.on('exit', () => {
      if (this.child === child) this.fail()
    })
    return (this.child = child)
  }

  // A Mac reads a screen in parts and gives a sign of life after each one. Together they
  // can take many seconds on an old one. Only a helper that has gone silent has failed.
  watch() {
    clearTimeout(this.timer)
    // For its first picture macOS has to prepare its reader. That can take
    // many seconds on an older Mac, and only once after an update.
    const wait = this.ready ? this.timeout : this.firstTimeout
    this.timer = this.pending.size ? setTimeout(() => this.fail(), wait) : null
  }

  read(bytes, signal, language) {
    return this.ask({ type: 'read', bytes, language }, signal)
  }

  // Does this computer know the language? Windows only has those of its user.
  async reads(language) {
    return !!(await this.ask({ type: 'reads', language }))
  }

  ask(question, signal) {
    if (signal?.aborted || !this.usable()) return Promise.resolve(null)
    const child = this.helper()
    if (!child) return Promise.resolve(null)
    const id = ++this.next
    return new Promise((resolve) => {
      const finish = (table) => {
        if (!this.pending.delete(id)) return
        if (!this.pending.size) this.watch()
        signal?.removeEventListener('abort', abort)
        resolve(table || null)
      }
      // Do not let a picture that nobody needs any more hold up the next one.
      const abort = () => {
        if (this.child === child) child.postMessage({ type: 'cancel', id })
        finish(null)
      }
      signal?.addEventListener('abort', abort, { once: true })
      this.pending.set(id, finish)
      if (!this.timer) this.watch()
      try {
        child.postMessage({ ...question, id })
      } catch {
        finish(null)
      }
    })
  }

  // The next picture gets a new helper. When that one fails as well, the work is
  // left to Tesseract for a while.
  fail(lasting = ++this.failures > 1) {
    if (lasting) this.offUntil = this.now() + this.retryAfter
    const child = this.child
    this.child = null
    for (const finish of [...this.pending.values()]) finish(null)
    try {
      child?.kill()
    } catch {}
  }

  close() {
    this.closed = true
    this.fail()
  }
}

// The two reads FreeDive needs: a whole screen, and the narrow strip that is
// checked again right before a click. The system's reader goes first. An Intel
// Mac has no fast chip for it and can take seconds. There it goes `last`, for
// people without Tesseract. It gets the pixels of the screen as they are `shown`,
// and not the smaller picture for the AI models.
export function textReaders(system, { full = recognize, narrow = readStrip, last = false, shown = null } = {}) {
  const forSystem = (image, scale) =>
    shown ? { ...shown(image), ...(scale && { scale }) } : Buffer.from(image.slice(image.indexOf(',') + 1), 'base64')
  let own = !!system && !last // The system's reader has done the latest work.
  async function bySystem(bytes, signal, language) {
    const table = await system?.read(bytes, signal, language)
    signal.throwIfAborted()
    return table
  }
  async function read(bytes, signal, language, convert, tesseract) {
    if (!system || !last) {
      const table = await bySystem(bytes, signal, language)
      own = !!table
      return table ? convert(table) : tesseract()
    }
    try {
      const found = await tesseract()
      own = false
      return found
    } catch (error) {
      signal.throwIfAborted()
      own = true
      const table = await bySystem(bytes, signal, language)
      if (!table) throw error
      return convert(table)
    }
  }
  const look = (bytes, image, signal, language, scale) =>
    read(bytes, signal, language, readBoxes, () => full(image, signal, language, scale))
  return {
    get own() {
      return own
    },
    // Measured on 200 labels for the Mac's reader and on 540 for that of Windows:
    // enlarging the strip twice is best. More finds no more. Tesseract likes three.
    get zoom() {
      return own ? 2 : nearZoom
    },
    // Too slow for a look that only helps a little.
    get slow() {
      return own && last
    },
    screen: (image, signal, language, scale) => look(forSystem(image, scale), image, signal, language, scale),
    // For an AI model that works with the words and needs every row. At its usual look the Mac's
    // reader misses some short ones of small letters.
    every: (image, signal, language) => look({ ...forSystem(image), again: true }, image, signal, language),
    // Another look of Windows or a Mac, for a name that the first one has missed.
    again: async (image, signal, language) => {
      const table = await bySystem({ ...forSystem(image), again: true }, signal, language)
      if (!table) throw Error('The system cannot read this picture')
      return readBoxes(table)
    },
    strip: (png, signal, language) =>
      read(png, signal, language, (table) => [table], () => narrow(png, signal, language)),
  }
}
