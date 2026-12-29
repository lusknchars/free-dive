import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { posix, win32 } from 'node:path'
import { caution, ocrTarget, TargetMoved, treeTarget } from '../src/actions.mjs'
import { riskyQuestion } from '../src/risk.mjs'
import { rightSigns } from './numbers.mjs'

// Apps opened from the Dock, Start menu or a desktop launcher get a short PATH
// that misses common Tesseract installs, so also look in the usual places.
// FREEDIVE_TESSERACT, set by the user, names the program directly.
export function findTesseract({ env = process.env, platform = process.platform, exists = existsSync } = {}) {
  if (env.FREEDIVE_TESSERACT) return env.FREEDIVE_TESSERACT
  const windows = platform === 'win32'
  const path = windows ? win32.join : posix.join
  const name = windows ? 'tesseract.exe' : 'tesseract'
  const extra = windows
    ? [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path(env.LOCALAPPDATA, 'Programs')]
        .filter(Boolean)
        .map((dir) => path(dir, 'Tesseract-OCR'))
    : platform === 'darwin'
      ? ['/opt/homebrew/bin', '/usr/local/bin', '/opt/local/bin']
      : ['/usr/bin', '/usr/local/bin', '/snap/bin']
  const dirs = [...String(env.PATH || env.Path || '').split(windows ? ';' : ':'), ...extra]
  for (const dir of dirs) if (dir && exists(path(dir, name))) return path(dir, name)
  return 'tesseract'
}

// Environment for the Tesseract child. Windows programs need SystemRoot, and
// Tesseract keeps the picture in the temporary folder while it reads it there.
export function tesseractEnv(env = process.env) {
  return {
    PATH: env.PATH ?? env.Path,
    PATHEXT: env.PATHEXT,
    SystemRoot: env.SystemRoot,
    windir: env.windir ?? env.WINDIR,
    TEMP: env.TEMP,
    TMP: env.TMP,
    LD_LIBRARY_PATH: env.LD_LIBRARY_PATH,
    TESSDATA_PREFIX: env.TESSDATA_PREFIX,
  }
}

let tesseract

// How wide a letter of these words is, and if all are about equally wide, as in a typewriter font.
function lettersOf(words) {
  const count = (o) => [...o.text].length
  const all = (part) => words.reduce((sum, o) => sum + part(o), 0)
  const wide = words.filter((o) => count(o) > 1).map((o) => o.w / count(o))
  return { letter: all((o) => o.w) / all(count), even: Math.max(...wide) < Math.min(...wide) * 1.3 }
}

// How wide a gap must be to stand between two names, and not between two words of one
// name: wider than a capital letter is high, and than one and a half letters. Without a
// high letter there is no telling. Where all letters are about equally wide, it may be a
// typewriter font with its wide spaces, so the gap must be two letters wide.
function nameGap(words) {
  const { letter, even } = lettersOf(words)
  if (even) return letter * 2
  const high = words.filter((o) => /[\p{Lu}\p{N}bdfhklt]/u.test(o.text)).map((o) => o.h)
  return Math.max(Math.min(...high) * 1.1, letter * 1.5)
}

// Parts the words of a line wherever the gap is wide.
function parts(words, wide) {
  const runs = []
  for (const word of words) {
    const prev = runs.at(-1)?.at(-1)
    if (prev && word.x - prev.x - prev.w <= wide(prev)) runs.at(-1).push(word)
    else runs.push([word])
  }
  return runs
}

// The number of a row in a list and its dot are one word, also when the reader takes them apart.
function withNumber(words) {
  const [number, dot, ...rest] = words
  if (!/^\d{1,3}$/.test(number.text) || !/^[.)]$/.test(dot?.text)) return words
  if (dot.x - number.x - number.w >= number.h) return words
  const y = Math.min(number.y, dot.y)
  const [w, h] = [dot.x + dot.w - number.x, Math.max(number.y + number.h, dot.y + dot.h) - y]
  return [{ text: number.text + dot.text, x: number.x, y, w, h }, ...rest]
}

// Where each word of a label begins and ends. It stays in this process: AI apps get
// the labels only.
const places = new WeakMap()
export const wordPlaces = (label) => places.get(label) ?? []
// Enough for a large screen full of small text.
const mostLabels = 400

// The note of a reader that knows the widths of the words only roughly.
export const roughly = 'roughly'

// Local OCR reduces a frame to labeled boxes. Nothing from the child process
// is persisted, and the model cannot supply a command or a file path.
export function readBoxes(tsv) {
  let width = 0,
    height = 0,
    exact = true
  const groups = new Map()
  for (const row of tsv.split('\n')) {
    const fields = row.split('\t')
    const [level, , block, para, line, , x, y, w, h, confidence] = fields.slice(0, 11).map(Number)
    if (level === 1) {
      width = w
      height = h
      exact = fields[11]?.trim() !== roughly
    }
    if (
      level !== 5 ||
      confidence < 45 ||
      !fields[11]?.trim() ||
      ![x, y, w, h, confidence].every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      w <= 0 ||
      h <= 0
    )
      continue
    const id = [block, para, line].join('/')
    const words = groups.get(id) ?? []
    words.push({ text: fields[11].trim(), x, y, w, h })
    groups.set(id, words)
  }
  if (![width, height].every((n) => Number.isFinite(n) && n > 0))
    throw Error('OCR did not return image dimensions')
  rightSigns([...groups.values()].flat(), exact)
  function box(words) {
    const left = Math.min(...words.map((o) => o.x)),
      top = Math.min(...words.map((o) => o.y))
    const right = Math.max(...words.map((o) => o.x + o.w)),
      bottom = Math.max(...words.map((o) => o.y + o.h))
    const label = {
      text: words
        .map((o) => o.text)
        .join(' ')
        .slice(0, 128),
      x: Math.round(((left + right) * 500) / width),
      y: Math.round(((top + bottom) * 500) / height),
      width: Math.round(((right - left) * 1000) / width),
      height: Math.round(((bottom - top) * 1000) / height),
    }
    const at = (x) => (x * 1000) / width
    places.set(label, words.map((o) => ({ text: o.text, left: at(o.x), right: at(o.x + o.w) })))
    return label
  }
  // The names in a menu bar can stand so close together that they look like one label.
  function label(words) {
    const gap = nameGap(words)
    const names = parts(words, () => gap)
    const whole = box(words)
    if (names.length > 1) whole.names = names.map(box)
    return whole
  }
  return [...groups.values()]
    .flatMap((words) => parts(withNumber(words), (prev) => Math.max(18, prev.h * 1.8)).map(label))
    .slice(0, mostLabels)
}

// Sparse text finds table cells and placeholders. Automatic page layout
// recovers labels that the sparse pass misses on solid-colour buttons.
// Both passes read the very same cropped frame. Never mix observations.
export function mergeBoxes(sparse, page) {
  return [...sparse, ...page.filter((b) => !sparse.some((a) => overlaps(a, b)))].slice(0, mostLabels)
}

const overlaps = (a, b) =>
  Math.abs(a.x - b.x) * 2 < a.width + b.width && Math.abs(a.y - b.y) * 2 < a.height + b.height

// A closer look finds what the first one has missed. But where it has read only a piece of the
// words, such as the "e" of "leek", the first look was the better one.
export function closerBoxes(closer, labels) {
  const letters = (boxes) =>
    boxes.map((box) => box.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).join('')
  const words = (boxes) => boxes.flatMap((box) => box.text.split(/\s+/).map((text) => letters([{ text }])))
  const pieces = new Set()
  for (const label of labels) {
    const over = closer.filter((box) => overlaps(box, label))
    const whole = letters([label])
    if (!whole) continue
    // It can also lose a whole word: “For the market” was “the market” from near, and looked like a line of the list.
    const [all, read] = [words([label]), words(over)]
    const isShorter = read.every((word) => all.includes(word)) && all.some((word) => word.length > 1 && !read.includes(word))
    if (!isShorter && letters(over).length * 2 > whole.length) continue
    for (const box of over) if (whole.includes(letters([box]))) pieces.add(box)
  }
  return mergeBoxes(
    closer.filter((box) => !pieces.has(box)),
    labels,
  )
}

// `clear` is a better picture of the same screen, just for reading (sharp.mjs).
export async function recognize(image, signal, language = 'eng', clear = null) {
  const bytes = clear ?? Buffer.from(image.slice(image.indexOf(',') + 1), 'base64')
  const [sparse, page] = await Promise.all(
    ['11', '3'].map(async (mode) => readBoxes(await readTsv(bytes, signal, language, mode))),
  )
  return mergeBoxes(sparse, page)
}

// Always capture a new, masked frame. Only the most recent frame's digest and
// OCR output may survive for a few seconds. Never reuse a model plan or a click.
export function createOcrReader(read = recognize, ttl = 3500) {
  let generation = 0,
    last,
    timer
  function clear() {
    ++generation
    last = null
    clearTimeout(timer)
  }
  const digestOf = (image) => createHash('sha256').update(image).digest('hex')
  const fresh = (digest, language) =>
    last?.digest === digest && last.language === language && performance.now() < last.until
  // The words in this very picture, if it was the last one and read a moment ago.
  const recall = (image, language = 'eng') => (last && fresh(digestOf(image), language) ? last.boxes : null)
  async function scan(image, signal, language = 'eng') {
    signal.throwIfAborted()
    const digest = digestOf(image)
    if (fresh(digest, language)) return last.boxes
    clear()
    const turn = generation
    const boxes = await read(image, signal, language)
    signal.throwIfAborted()
    if (turn === generation) {
      last = { digest, language, boxes, until: performance.now() + ttl }
      timer = setTimeout(clear, ttl)
      timer.unref()
    }
    return boxes
  }
  return { scan, recall, clear }
}

export function readTsv(bytes, signal, language, mode) {
  signal.throwIfAborted()
  if (!/^[a-zA-Z0-9_+]{2,60}$/.test(language)) throw Error('Invalid OCR language')
  return new Promise((resolve, reject) => {
    // Someone may install it while FreeDive runs, so only a place that is found stays.
    if (!tesseract || tesseract === 'tesseract') tesseract = findTesseract()
    const child = execFile(
      tesseract,
      ['stdin', 'stdout', '-l', language, '--psm', mode, 'tsv'],
      {
        signal,
        timeout: 6500,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
        env: { ...tesseractEnv(), LANG: 'C.UTF-8', OMP_THREAD_LIMIT: '1' },
      },
      (err, out) => {
        if (err)
          return reject(Error('Local OCR unavailable. Install Tesseract and the configured language pack.'))
        resolve(out)
      },
    )
    child.stdin.on('error', () => {})
    child.stdin.end(bytes)
  })
}

// “Don’t save” is written with several signs that look the same.
const cleanText = (text) => text.replace(/[’‘ʼ`´]/g, "'").normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()

// Nobody says the dots of "Save As…", a comma, or the icon in front of a name that was read
// as a sign: "@ Home". And readers lose a space now and then.
const spoken = (text) =>
  cleanText(text)
    .replace(/^(?:[^\p{L}\p{N}\s]{1,3} )+|(?: ?[.:]+| [^\p{L}\p{N}\s]{1,3})+$/gu, '')
    .replace(/,? /g, '')

// The very same name counts most, and then a whole label more than a part of one.
export function matchingLabels(label, labels) {
  const parts = labels.flatMap((b) => b.names ?? [])
  for (const plain of [cleanText, spoken]) {
    const name = plain(label)
    for (const group of [labels, parts]) {
      const found = name ? group.filter((b) => plain(b.text) === name) : []
      if (found.length) return found
    }
  }
  return []
}

// Hovering a menu item or button often paints it as light text on a strong
// highlight colour, and full-frame OCR can then miss a label it read a moment
// earlier. This strip covers only the approved center, so a re-read can
// confirm the label in place but can never find a different target.
export const nearZoom = 3
export function nearRect({ x, y }, label, width, height) {
  const w = Math.min(width, Math.max(160, [...label].length * 22 + 96))
  const h = Math.min(height, 40)
  const left = Math.min(Math.max((x * width) / 1000 - w / 2, 0), width - w)
  const top = Math.min(Math.max((y * height) / 1000 - h / 2, 0), height - h)
  return { x: Math.round(left), y: Math.round(top), width: Math.round(w), height: Math.round(h) }
}

// Word runs on one OCR line whose text equals the label, in strip pixels. A run
// with another word right beside it is a part of a longer name: the “Save” in
// “Don’t Save” does not count. Signs beside it are only icons.
export function labelRuns(tsv, label) {
  const said = (o) => /[\p{L}\p{N}]/u.test(o.text)
  const joined = (a, b, space) => a && b && said(a) && said(b) && b.x - a.x - a.w < space
  const lines = new Map()
  for (const row of tsv.split('\n')) {
    const fields = row.split('\t')
    const [level, , block, para, line, , x, y, w, h, confidence] = fields.slice(0, 11).map(Number)
    const text = fields[11]?.trim()
    if (level !== 5 || confidence < 45 || !text || ![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0)
      continue
    const id = [block, para, line].join('/')
    lines.set(id, [...(lines.get(id) ?? []), { text, x, y, w, h }])
  }
  function runs(plain) {
    const name = plain(label)
    const found = []
    for (const words of name ? lines.values() : []) {
      const gap = nameGap(words)
      for (let start = 0; start < words.length; start++) {
        for (let end = start + 1; end <= words.length; end++) {
          const run = words.slice(start, end)
          if (plain(run.map((o) => o.text).join(' ')) !== name) continue
          // With and without the icon it is the same name, and not found twice.
          if (plain === spoken && !(said(run[0]) && said(run.at(-1)))) continue
          const space = Math.min(Math.max(...run.map((o) => o.h)) * 1.5, gap)
          if (joined(words[start - 1], run[0], space) || joined(run.at(-1), words[end], space)) continue
          const left = Math.min(...run.map((o) => o.x)),
            top = Math.min(...run.map((o) => o.y))
          found.push({
            left,
            top,
            right: Math.max(...run.map((o) => o.x + o.w)),
            bottom: Math.max(...run.map((o) => o.y + o.h)),
          })
        }
      }
    }
    return found
  }
  const same = runs(cleanText)
  return same.length ? same : runs(spoken)
}

// Gray, by plain channel average. Tesseract thresholds colour per channel,
// which loses white text on a saturated highlight.
export function grayscale(pixels) {
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const v = Math.round((pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3)
    pixels[i] = pixels[i + 1] = pixels[i + 2] = v
    pixels[i + 3] = 255
  }
  return pixels
}

// Tesseract reads a strip in two ways at the same time: as a single line, and
// as a small block in case a part of the line above or below is in it too.
export const readStrip = (png, signal, language) =>
  Promise.all(['7', '6'].map((mode) => readTsv(png, signal, language, mode)))

// A part of a picture, enlarged and in gray.
function enlarge(source, rect, zoom) {
  const zoomed = source.crop(rect).resize({
    width: rect.width * zoom,
    height: rect.height * zoom,
    quality: 'best',
  })
  const size = zoomed.getSize()
  const pixels = grayscale(zoomed.toBitmap({ scaleFactor: 1 }))
  return pixels.length === size.width * size.height * 4 ? { size, pixels } : null
}

// The most common gray around a place is the paper that its text stands on.
function paperAt(pixels, { width, height }, { x, y }) {
  const seen = new Uint32Array(32)
  for (let row = Math.max(0, y - 60); row < Math.min(height, y + 60); row++)
    for (let col = Math.max(0, x - 180); col < Math.min(width, x + 180); col++)
      seen[pixels[(row * width + col) * 4] >> 3]++
  return seen.indexOf(Math.max(...seen)) * 8 + 4
}

// From where to where something goes on around a place, over gaps that are no larger than this.
function reach(length, from, gap, share) {
  const shares = Float32Array.from({ length }, (_, i) => share(i))
  let start = -1
  shares.forEach((v, i) => {
    if (v >= 0.5 && (start < 0 || Math.abs(i - from) < Math.abs(start - from))) start = i
  })
  if (start < 0) return [0, length]
  const last = (step) => {
    let edge = start
    for (let i = start; i >= 0 && i < length && Math.abs(i - edge) <= gap; i += step)
      if (shares[i] >= 0.2) edge = i
    return edge
  }
  return [last(-1), last(1) + 1]
}

// How far this paper goes: where nothing of it follows for a while, another window can begin.
// `one` is the size of a pixel of the screen here. A row that is selected is no end.
export function paperArea(pixels, { width, height }, place, one = 1) {
  const paper = paperAt(pixels, { width, height }, place)
  const isPaper = (row, col) => Math.abs(pixels[(row * width + col) * 4] - paper) <= 8
  const [left, right] = reach(width, place.x, 24 * one, (col) => {
    let sum = 0
    for (let row = 0; row < height; row += one) sum += isPaper(row, col)
    return (sum * one) / height
  })
  const [top, bottom] = reach(height, place.y, 48 * one, (row) => {
    let sum = 0
    for (let col = left; col < right; col += one) sum += isPaper(row, col)
    return (sum * one) / (right - left)
  })
  return { paper, left, right, top, bottom }
}

// The first and the last row of the screen with this paper. A window above or below this one can
// begin far away from the place, and its rows can stand right under those of this text.
// `begins` tells where the signs of a row begin that stand on it, up to this place.
function paperRows(source, { paper, left, right }, y, zoom) {
  const { height } = source.getSize()
  const x = Math.floor(left / zoom)
  const column = enlarge(source, { x, y: 0, width: Math.max(1, Math.ceil(right / zoom) - x), height }, 1)
  if (!column) return { first: 0, last: height, begins: () => [] }
  const { pixels, size } = column
  const cols = Math.ceil(size.width / 3)
  const away = (row, col) => Math.abs(pixels[(row * size.width + col) * 4] - paper)
  const [first, last] = reach(size.height, Math.round(y), 48, (row) => {
    let sum = 0
    for (let col = 0; col < size.width; col += 3) sum += away(row, col) <= 8
    return sum / cols
  })
  const begins = (label, to) => {
    const [from, end] = [-1, 1].map((side) => Math.round(((label.y + (side * label.height) / 2) * height) / 1000))
    const isInk = (col) => {
      for (let row = Math.max(0, from); row < Math.min(height, end); row++) if (away(row, col) > 100) return true
      return false
    }
    const all = []
    for (let col = 0, ink = false; col < Math.min(size.width, to - x); col++) {
      if (isInk(col) && !ink) all.push(x + col)
      ink = isInk(col)
    }
    return all
  }
  return { first, last, begins }
}

// Dark letters on white paper are read best. So the paper becomes white, and so does everything
// that is even less like a letter. Other windows go away: next to a dark one, Tesseract
// misses whole rows of a light one.
export function whitePaper(pixels, size, place, area = { paper: paperAt(pixels, size, place) }) {
  const { paper, left = 0, right = size.width, top = 0, bottom = size.height } = area
  const dark = paper < 128
  const brighter = 255 / (dark ? 255 - paper : paper)
  for (let row = 0, i = 0; row < size.height; row++)
    for (let col = 0; col < size.width; col++, i += 4) {
      const here = row >= top && row < bottom && col >= left && col < right
      const v = here ? Math.min(255, Math.round((dark ? 255 - pixels[i] : pixels[i]) * brighter)) : 255
      pixels[i] = pixels[i + 1] = pixels[i + 2] = v
    }
  return pixels
}

// Tesseract misses many small letters when it reads a whole screen. So it reads the rows
// around one place of this frame once more, enlarged and by themselves. What it finds
// there takes the place of the labels from the first time.
const readBlock = (png, signal, language) =>
  Promise.all(['6', '11'].map((mode) => readTsv(png, signal, language, mode)))

// The text cursor makes the word in front of it unreadable. It is the only thin stroke that begins
// above all letters of its row, and it ends below those next to it. Returns where it was.
function withoutCursor(pixels, { width, height }, { left, right }, one, tall) {
  const isDark = (col, y) => pixels[(y * width + col) * 4] < 150
  const strokes = []
  for (let col = left; col < right; col++)
    for (let y = 0, from = -1; y <= height; y++) {
      if (y < height && isDark(col, y)) from = from < 0 ? y : from
      else if (from >= 0) {
        const former = strokes.findLast((o) => o.right === col && Math.abs(o.top - from) + Math.abs(o.bottom - y) <= one)
        if (former) former.right = col + 1
        else if (y - from > tall * 0.75 && y - from < tall * 2.5) strokes.push({ left: col, right: col + 1, top: from, bottom: y })
        from = -1
      }
    }
  return strokes.filter(({ left: from, right: to, top, bottom }) => {
    if (to - from > 3 * one) return false
    const isFree = (y, far) => {
      for (let d = one; d < far; d++)
        if ((from - d >= left && isDark(from - d, y)) || (to - 1 + d < right && isDark(to - 1 + d, y))) return false
      return true
    }
    const edge = Array.from({ length: Math.max(1, Math.round(one * 0.75)) }, (_, k) => k)
    if (!edge.every((k) => isFree(top + k, right - left) && isFree(bottom - 1 - k, tall * 1.5))) return false
    for (let y = Math.max(0, top - one); y < Math.min(height, bottom + one); y++)
      pixels.fill(255, (y * width + Math.max(0, from - 1)) * 4, (y * width + Math.min(width, to + 1)) * 4)
    return true
  })
}

// Readers like to miss the dash in front of a line of a list. It is a short stroke at half the
// height of the letters, about a space before them, and nothing stands right in front of it.
// Of a star or a number only the place is known (`mark`), not what it says.
// `row` is where the letters begin, and `tall` how high they are in this text.
function signBefore(pixels, { width, height }, row, tall, one) {
  const from = Math.max(0, Math.round(row.top - tall * 0.2))
  const to = Math.min(height, Math.round(row.bottom + tall * 0.2))
  const strokes = []
  let open = null
  for (let col = Math.max(0, Math.round(row.left - tall * 4.5)); col < Math.min(width, row.left + tall); col++) {
    let [top, bottom] = [height, 0]
    for (let y = from; y < to; y++) if (pixels[(y * width + col) * 4] < 190) (top = Math.min(top, y)), (bottom = y + 1)
    if (!bottom) open = null
    else if (!open) strokes.push((open = { left: col, right: col + 1, top, bottom }))
    else Object.assign(open, { right: col + 1, top: Math.min(open.top, top), bottom: Math.max(open.bottom, bottom) })
  }
  const flat = ({ left, right, top, bottom }) => {
    const middle = ((top + bottom) / 2 - row.top) / (row.bottom - row.top)
    const thin = bottom - top <= Math.max(3 * one, tall * 0.25) && right - left >= (bottom - top) * 1.5
    return thin && right - left > tall * 0.2 && right - left < tall * 1.3 && middle > 0.15 && middle < 0.8
  }
  // The text cursor is no sign.
  const signs = strokes.filter((o) => o.right - o.left > 3 * one || o.bottom - o.top < tall * 0.7)
  const at = signs.findIndex((o) => o.right > row.left && !flat(o))
  const [former, dash] = [signs[at - 2], signs[at - 1]]
  if (dash && flat(dash)) {
    const isApart = !former || dash.left - former.right >= tall
    return isApart && signs[at].left - dash.right <= tall * 2 ? { dash } : {}
  }
  const before = at < 0 ? [] : strokes.filter((o) => o.right <= signs[at].left)
  const last = before.at(-1)
  const room = last ? signs[at].left - last.right : 0
  if (room < tall * 0.2 || room > tall * 2) return {}
  const first = before.findLast((o, i) => !i || o.left - before[i - 1].right > tall * 0.35)
  const next = before[before.indexOf(first) - 1]
  if (last.right - first.left > tall * 2.5 || (next && first.left - next.right < tall)) return {}
  return { mark: { left: first.left, right: last.right } }
}

// How high the letters of this text are.
function tallOf(labels, size, inPart) {
  const own = labels.filter((o) => !o.aside && inPart(o).top >= 0 && inPart(o).bottom <= size.height)
  const heights = own.map((o) => inPart(o).bottom - inPart(o).top).sort((a, b) => a - b)
  return { own, tall: heights[Math.floor(heights.length * 0.75)] }
}

// These rows with the dashes that the reader has missed.
function withDashes(labels, pixels, size, inPart) {
  const { own, tall } = tallOf(labels, size, inPart)
  const signs = own.map((label) => {
    const words = wordPlaces(label)
    if (!words.length) return {}
    const { one, top, bottom, across } = inPart(label)
    const row = { left: words[0].left * across, top, bottom }
    if (words[1] && /^(?:[^\p{L}\p{N}]|\d{1,3}[.)])$/u.test(words[0].text))
      return { row, words, mark: { left: row.left }, start: words[1].left * across }
    if (!/[\p{L}\p{N}]/u.test(words[0].text)) return {}
    return { row, words, start: row.left, ...signBefore(pixels, size, row, tall, one), isMissed: true }
  })
  // Only a list has one in front of more than one row.
  const isNear = (a, b) => Math.abs(a - b) < tall * 0.4
  const isList = (o) => (other) => other !== o && other.mark && isNear(other.mark.left, o.mark.left) && isNear(other.start, o.start)
  const all = labels.map((label) => {
    const found = signs[own.indexOf(label)] ?? {}
    const { words, dash, mark, isMissed } = found
    const { across } = inPart(label)
    if (mark && isMissed && signs.some(isList(found))) label.mark = { left: mark.left / across, right: mark.right / across }
    if (!dash) return label
    const [left, right] = [dash.left / across, label.x + label.width / 2]
    const more = { ...label, text: '- ' + label.text, x: Math.round((left + right) / 2), width: Math.round(right - left) }
    places.set(more, [{ text: '-', left, right: dash.right / across }, ...words])
    return more
  })
  // The reader can also have taken a dash for a label of its own.
  const added = all.filter((o, i) => o !== labels[i])
  const inside = (o) => added.some((row) => Math.abs(row.x - o.x) * 2 < row.width && Math.abs(row.y - o.y) * 2 < row.height)
  return added.length ? all.filter((o) => added.includes(o) || /[\p{L}\p{N}]/u.test(o.text) || !inside(o)) : labels
}

// A reader can miss a whole row in the middle of a text. Then there are letters in the room between the rows
// above and below it, and the lower one is marked (`unread`).
function withUnread(labels, pixels, size, inPart) {
  for (const label of labels) delete label.unread
  const { own, tall } = tallOf(labels, size, inPart)
  const rows = own.flatMap((label) => {
    const words = wordPlaces(label)
    const { top, bottom, across } = inPart(label)
    return words.length ? [{ label, top, bottom, left: words[0].left * across, right: words.at(-1).right * across }] : []
  })
  for (const { label, left, top } of rows) {
    const above = rows.filter((o) => o.bottom <= top && Math.abs(o.left - left) < tall * 2)
    const from = Math.round(Math.max(...above.map((o) => o.bottom)))
    const [begin, end] = [Math.max(0, Math.round(left - tall / 2)), Math.min(size.width, Math.round(left + tall * 8))]
    const isBetween = (o) => o.top + o.bottom > from * 2 && o.top + o.bottom < top * 2 && o.left < end && o.right > begin
    if (!above.length || top - from < tall * 1.2 || rows.some(isBetween)) continue
    let inked = new Set()
    for (let y = from + 1, run = 0; y < top - 1 && !label.unread; y++) {
      const before = inked.size
      let isInked = false
      for (let x = begin; x < end; x++) if (pixels[(y * size.width + x) * 4] < 190) isInked = !!inked.add(x)
      run = isInked ? run + 1 : 0
      if (!isInked && before) inked = new Set()
      if (run >= tall * 0.5 && inked.size >= tall * 0.8) label.unread = true
    }
  }
  return labels
}

// A reader can tear a row apart. What stands as close together as the words of a line is one.
function joinRows(labels, { width, height }) {
  const start = (o) => o.x - o.width / 2
  // In a typewriter font, the space between two words is wider than a letter.
  const isSpace = (o, label, room) => {
    const [former, next] = [wordPlaces(o), wordPlaces(label)]
    if (![former.at(-1), next[0]].every((word) => word && /\p{L}{2}/u.test(word.text))) return false
    const { letter, even } = lettersOf([...former, ...next].map((word) => ({ ...word, w: word.right - word.left })))
    return even && room < letter * 1.7
  }
  const rows = new Map(labels.map((label) => [label, label]))
  for (const label of labels.toSorted((a, b) => start(a) - start(b))) {
    const former = labels.find((other) => {
      const o = rows.get(other)
      const high = Math.max(o.height, label.height)
      const room = start(label) - o.x - o.width / 2
      const gap = (room * width) / height
      if (other === label || o.aside || label.aside || Math.abs(o.y - label.y) >= high * 0.35) return false
      return gap > -high / 4 && (gap < high * 0.8 || isSpace(o, label, room))
    })
    if (!former) continue
    const o = rows.get(former)
    const [left, right] = [start(o), label.x + label.width / 2]
    const high = Math.max(o.height, label.height)
    const place = { x: Math.round((left + right) / 2), width: Math.round(right - left), height: high }
    const joined = { ...o, text: o.text + ' ' + label.text, ...place }
    places.set(joined, [...wordPlaces(o), ...wordPlaces(label)])
    for (const [key, row] of rows) if (row === o || key === label) rows.set(key, joined)
  }
  const all = [...new Set(rows.values())]
  return all.length < labels.length ? all : labels
}

// The reader of Windows now and then misses a whole row, however often it looks. A row that it has
// read before looks the same wherever it stands now, so its picture is enough to know it again.
// `known` has the rows from the looks before.
function withKnown(labels, pixels, size, inPart, known, cursors) {
  const { own, tall } = tallOf(labels, size, inPart)
  const count = (text) => text.replace(/[^\p{L}\p{N}]/gu, '').length
  const isDark = (x, y) => pixels[(y * size.width + x) * 4] < 150
  // Nobody knows what is behind the text cursor.
  const isHidden = (x, y) => cursors.some((o) => x >= o.left - 1 && x <= o.right && y >= o.top - 1 && y <= o.bottom)
  const isAt = ({ left, lines }, top) =>
    lines.every((line, k) => line.every((dark, i) => dark === isDark(left + i, top + k) || isHidden(left + i, top + k)))
  const [zero, end] = [0, 1000].map((y) => inPart({ y, height: 0 }).top)
  const found = []
  for (const row of known.toReversed())
    for (let top = 0; top + row.lines.length <= size.height; top++) {
      if (!isAt(row, top)) continue
      const label = { ...row.label, y: Math.round(((top + row.middle - zero) * 1000) / (end - zero)), cursor: undefined }
      const isOver = (o) =>
        Math.abs(o.y - label.y) * 2 < Math.max(o.height, label.height) && Math.abs(o.x - label.x) * 2 < o.width + label.width
      const over = [...labels, ...found].filter(isOver)
      // Only its dash, or the text cursor in it, can have been read. But words that go as far are another
      // try to read all of it: the "rnilk" from before is "milk".
      const goesAsFar = (o) =>
        Math.abs(o.x + o.width / 2 - label.x - label.width / 2) < label.width / label.text.length
      const isAll = (o) => count(o.text) >= count(label.text) || (count(o.text) * 2 > count(label.text) && goesAsFar(o))
      if (over.some(isAll)) continue
      delete label.names
      places.set(label, wordPlaces(row.label))
      labels = labels.filter((o) => !over.includes(o))
      found.push(label)
    }
  const seen = own.flatMap((label) => {
    const { top, bottom, across } = inPart(label)
    const [left, right] = [-1, 1].map((side) => Math.round((label.x + (side * label.width) / 2) * across + side * tall * 0.6))
    const from = Math.max(0, Math.floor(top) - 1)
    const rows = Array.from({ length: Math.min(size.height, Math.ceil(bottom) + 1) - from }, (_, k) =>
      Array.from({ length: right - left }, (_, i) => isDark(left + i, from + k)))
    const first = rows.findIndex((line) => line.includes(true))
    const lines = rows.slice(first, rows.findLastIndex((line) => line.includes(true)) + 1)
    const isCut = left < 0 || right > size.width || rows.some((line, k) => line.some((_, i) => isHidden(left + i, from + k)))
    return first < 0 || isCut || count(label.text) < 2 ? [] : [{ label, left, lines, middle: (top + bottom) / 2 - from - first }]
  })
  const isOld = (row) => seen.some((o) => o.left === row.left && o.label.text === row.label.text)
  known.splice(0, known.length, ...[...known.filter((row) => !isOld(row)), ...seen].slice(-60))
  return found.length ? [...labels, ...found].sort((a, b) => a.y - b.y) : labels
}

// The reader can also take the letters of a window behind this one, or its edge, for the first
// sign of a word: then "5." looks like "15.". Such a word begins in front of the paper.
function cutWord(word, { left, across, begins }) {
  const signs = [...word.text]
  const [from, to] = [word.left * across, word.right * across]
  if (from >= left || to <= left) return [word]
  const own = begins(to)
  const isBefore = (_, k) => from + ((k + 0.5) * (to - from)) / signs.length < left
  // The edge is thin, and so are the signs that it looks like.
  const isEdge = own[0] > left + 1 && own.length < signs.length && /^(?:[^\p{L}\p{N}]|[1Iilt])/u.test(word.text)
  const count = signs.filter(isBefore).length || +isEdge
  if (!count || count >= signs.length || !own.length) return [word]
  const [front, back] = [signs.slice(0, count).join(''), signs.slice(count).join('')]
  return [{ ...word, text: front, right: left / across }, { ...word, text: back, left: own[0] / across }]
}

// Two windows next to each other can have words at the same height. The reader takes them for one row.
function cutAt(label, { left, right, across, begins }) {
  const place = { left, across, begins: (to) => begins(label, to) }
  // What is so near to the edge is the edge itself.
  const isEdge = (word) => left > 0 && word.right * across < left + 3
  const isInside = (word) => {
    const x = ((word.left + word.right) / 2) * across
    return x >= left && x <= right && !isEdge(word)
  }
  const parts = []
  for (const word of wordPlaces(label).flatMap((o) => cutWord(o, place))) {
    const inside = isInside(word)
    if (parts.at(-1)?.inside === inside) parts.at(-1).words.push(word)
    else parts.push({ inside, words: [word] })
  }
  if (parts.length < 2) {
    // A copy, because each look marks its own labels, and the next one can be around another window.
    const x = label.x * across
    const same = { ...label, aside: !(parts[0]?.inside ?? (x >= left && x <= right)) }
    places.set(same, wordPlaces(label))
    return [same]
  }
  return parts.map(({ words, inside }) => {
    const [left, right] = [words[0].left, words.at(-1).right]
    const text = words.map((o) => o.text).join(' ')
    const part = { ...label, text, x: Math.round((left + right) / 2), width: Math.round(right - left), aside: !inside }
    delete part.names
    places.set(part, words)
    return part
  })
}

// Labels of these rows that stand in another window are marked with `aside`. The reader of
// Windows has seen all rows already (`read` is null), so there it is only about these marks, and
// about the rows in `known` that it has read in a look before.
export async function readRows(frame, near, labels, signal, language, nativeImage, read = readBlock, larger = nearZoom, known) {
  signal.throwIfAborted()
  const source = nativeImage.createFromDataURL(frame)
  const { width, height } = source.getSize()
  if (!width || !height || ![near?.x, near?.y].every((n) => n >= 0 && n <= 1000)) return labels
  const rows = Math.min(height, 260)
  const y = (near.y * height) / 1000
  const top = Math.round(Math.min(Math.max(y - rows / 2, 0), height - rows))
  const zoom = read ? larger : 1
  const part = enlarge(source, { x: 0, y: top, width, height: rows }, zoom)
  if (!part) return labels
  const place = { x: Math.round((near.x * part.size.width) / 1000), y: Math.round((y - top) * zoom) }
  const area = paperArea(part.pixels, part.size, place, zoom)
  const { first, last, begins } = paperRows(source, area, y, zoom)
  // In pixels of the screen.
  const paper = { left: area.left / zoom, right: area.right / zoom, across: width / 1000, begins }
  labels = labels.flatMap((label) => cutAt(label, paper))
  for (const label of labels) {
    const row = (label.y * height) / 1000
    label.aside ||= row < first || row > last
  }
  const pixels = whitePaper(part.pixels, part.size, place, area)
  const inPart = (o) => {
    const [middle, half] = [((o.y * height) / 1000 - top) * zoom, (o.height * height * zoom) / 2000]
    return { one: zoom, top: middle - half, bottom: middle + half, across: part.size.width / 1000 }
  }
  const { tall } = tallOf(labels, part.size, inPart)
  const cursors = tall ? withoutCursor(pixels, part.size, area, zoom, tall) : []
  const lines = (all) => withDashes(joinRows(all, { width, height }), pixels, part.size, inPart)
  if (!read) {
    // The system has read the text cursor, too, and can have taken it for a letter.
    const all = lines(labels)
    for (const label of all) {
      const { top, bottom, across } = inPart(label)
      const own = cursors.find((o) => o.top + o.bottom > top * 2 && o.top + o.bottom < bottom * 2)
      label.cursor = own && own.left / across
    }
    return withUnread(known ? withKnown(all, pixels, part.size, inPart, known, cursors) : all, pixels, part.size, inPart)
  }
  const tables = await read(nativeImage.createFromBitmap(pixels, part.size).toPNG(), signal, language)
  signal.throwIfAborted()
  // The edge of this part can cut through a row. Then its letters are not readable.
  const uncut = (o) => o.y * 2 - o.height > 10 && o.y * 2 + o.height < 1990
  const found = tables.map((tsv) => readBoxes(tsv).filter(uncut)).reduce(mergeBoxes)
  for (const box of found.flatMap((label) => [label, ...(label.names ?? [])])) {
    box.y = Math.round((top * 1000 + box.y * rows) / height)
    box.height = Math.round((box.height * rows) / height)
  }
  // Where it has read only a piece of the words, such as the bar between two links, the look at
  // the whole screen was the better one.
  return withUnread(lines(closerBoxes(found, labels)), pixels, part.size, inPart)
}

// Re-read one approved label in place, in a new frame, right before the click.
// This strip takes a fraction of the time of a full-frame pass. Returns the
// approved point, never another one, and only when exactly one run of the
// label is still under it, give or take the usual rounding.
export async function readNear(frame, label, near, signal, language, nativeImage, read = readStrip, zoom = nearZoom) {
  if (![near?.x, near?.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1000)) return null
  signal.throwIfAborted()
  const source = nativeImage.createFromDataURL(frame)
  const { width, height } = source.getSize()
  if (!width || !height) return null
  const rect = nearRect(near, label, width, height)
  const strip = enlarge(source, rect, zoom)
  if (!strip) return null
  const { size } = strip
  const png = nativeImage.createFromBitmap(strip.pixels, size).toPNG()
  const sx = size.width / rect.width,
    sy = size.height / rect.height
  const across = (n) => ((rect.x + n / sx) * 1000) / width
  const down = (n) => ((rect.y + n / sy) * 1000) / height
  const tables = await read(png, signal, language)
  signal.throwIfAborted()
  for (const tsv of tables) {
    const hits = labelRuns(tsv, label).filter(
      (r) =>
        near.x >= across(r.left) - 2 &&
        near.x <= across(r.right) + 2 &&
        near.y >= down(r.top) - 2 &&
        near.y <= down(r.bottom) + 2,
    )
    if (hits.length > 1) throw Error('找到多个相同的控件')
    if (hits.length === 1) return { x: near.x, y: near.y }
  }
  return null
}

export function resolveLabel({ label, gesture }, labels) {
  const matches = matchingLabels(label, labels)
  if (matches.length === 0) throw Error('未找到匹配的文字')
  if (matches.length !== 1) throw Error('找到多个相同的控件')
  const { x, y, width, height, text } = matches[0]
  if (gesture === 'mark')
    return {
      name: 'mark',
      x,
      y,
      width: Math.min(width + 24, 1000),
      height: Math.min(height + 26, 1000),
      label: text,
    }
  // Never bypass approval when acting on text inferred by OCR.
  const found = { name: gesture, x, y, review: 'OCR · ' + text, [ocrTarget]: text }
  // The name of a button does not say what "Cancel" does in a risky question.
  if (riskyQuestion(labels.map((o) => o.text))) found[caution] = 'confirm'
  return found
}

// The words in one frame, for someone who looks for one name. `more` is another
// reader, or a list of them. Each is only asked when those before it have missed that name.
export async function labelsFor(label, frame, signal, language, { ocr, more }) {
  let labels = await ocr.scan(frame, signal, language)
  for (const read of more ? [more].flat() : []) {
    if (matchingLabels(label, labels).length) break
    labels = await read(frame, signal, language).catch(() => labels)
    signal.throwIfAborted()
  }
  return labels
}

// Right before a click: is the approved name still in its place? A screen that
// has not changed since the name was found needs no second reading. Otherwise
// read the strip under the pointer, and the whole screen only when the name is
// not in it. A highlighted name is confirmed in place, never searched for
// elsewhere.
export async function confirmLabel(command, near, frame, signal, language, { ocr, more, strip, zoom, nativeImage }) {
  const { label, gesture } = command
  const seen = ocr.recall(frame, language)
  if (seen && matchingLabels(label, seen).length) return resolveLabel(command, seen)
  const found = await readNear(frame, label, near, signal, language, nativeImage, strip, zoom)
  if (found) return { name: gesture, ...found, review: 'OCR · ' + label, [ocrTarget]: label }
  return resolveLabel(command, await labelsFor(label, frame, signal, language, { ocr, more }))
}

export function bindTextClick(a, labels) {
  if (!['click', 'rightClick', 'doubleClick'].includes(a.name)) return a
  // Even a coordinate-only model reply must identify one observed text center.
  const match = labels.filter((b) => b.x === a.x && b.y === a.y)
  if (match.length !== 1) throw Error('未找到匹配的文字')
  const click = resolveLabel({ label: match[0].text, gesture: a.name }, labels)
  if (a.review) click.review = a.review
  return click
}

export async function verifyOcrClick(a, locate, signal) {
  signal.throwIfAborted()
  // The approved point lets the host re-read a hover-highlighted label in place.
  const command = { label: a[ocrTarget], gesture: a.name, tree: !!a[treeTarget] }
  let fresh
  try {
    fresh = await locate(command, signal, { x: a.x, y: a.y })
  } catch (error) {
    signal.throwIfAborted()
    throw new TargetMoved(error.message)
  }
  signal.throwIfAborted()
  // Allow small OCR rounding differences. Never redirect the approved click.
  if (Math.abs(fresh.x - a.x) > 2 || Math.abs(fresh.y - a.y) > 2)
    throw new TargetMoved('目标已移动，已取消点击，请重新下令')
}
