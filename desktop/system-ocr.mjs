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

// The Mac returns one box for a line and spreads the words over it evenly, so
// the wide gap between two menu names (“Edit   View”) is lost, and the middle
// of a word can be several pixels off. The picture itself knows better: find
// the empty columns in the line and put the words between them. Returns one
// or more lines. A gap much wider than a space starts a new one.
export function separateWords(words, { gray, width, height }) {
  if (words.length < 2) return words.length ? [words] : []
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
  const gaps = []
  let first = -1,
    last = -1
  for (let x = 0; x < columns; x++) {
    if (ink[x] < visible) continue
    if (first < 0) first = x
    else if (x - last > 1) gaps.push({ from: last + 1, to: x })
    last = x
  }
  if (gaps.length < words.length - 1) return [words]
  const between = gaps
    .sort((a, b) => b.to - b.from - (a.to - a.from))
    .slice(0, words.length - 1)
    .sort((a, b) => a.from - b.from)
  const wide = Math.max(8, (bottom - top) * 0.8)
  const lines = [[]]
  words.forEach((word, i) => {
    const from = left + (i ? between[i - 1].to : first)
    const to = left + (between[i]?.from ?? last + 1)
    if (i && between[i - 1].to - between[i - 1].from > wide) lines.push([])
    lines.at(-1).push({ ...word, x: from, w: to - from })
  })
  return lines.flatMap(withoutIcons)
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

// The columns of Tesseract's own table: one page row, then one row per word.
export function toTsv(lines, width, height) {
  const rows = [[1, 1, 0, 0, 0, 0, 0, 0, width, height, -1, '']]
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
      this.pending.get(data?.id)?.(data.table)
    })
    child.on('exit', () => {
      if (this.child === child) this.fail()
    })
    return (this.child = child)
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
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        resolve(table || null)
      }
      // Do not let a picture that nobody needs any more hold up the next one.
      const abort = () => {
        if (this.child === child) child.postMessage({ type: 'cancel', id })
        finish(null)
      }
      // For its first picture macOS has to prepare its reader. That can take
      // many seconds on an older Mac, and only once after an update.
      const timer = setTimeout(() => this.fail(), this.ready ? this.timeout : this.firstTimeout)
      signal?.addEventListener('abort', abort, { once: true })
      this.pending.set(id, finish)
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
// people without Tesseract. Windows gets the pixels of the screen as they are
// `shown`, and not the smaller picture for the AI models.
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
    screen: (image, signal, language, scale) =>
      read(forSystem(image, scale), signal, language, readBoxes, () => full(image, signal, language, scale)),
    // Another look of Windows, for a name that its first one has missed.
    again: async (image, signal, language) => {
      const table = await bySystem({ ...forSystem(image), again: true }, signal, language)
      if (!table) throw Error('The system cannot read this picture')
      return readBoxes(table)
    },
    strip: (png, signal, language) =>
      read(png, signal, language, (table) => [table], () => narrow(png, signal, language)),
  }
}
