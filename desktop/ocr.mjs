import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { posix, win32 } from 'node:path'
import { caution, ocrTarget, TargetMoved, treeTarget } from '../src/actions.mjs'
import { riskyQuestion } from '../src/risk.mjs'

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

// How wide a gap must be to stand between two names, and not between two words of one
// name: wider than a capital letter is high, and than one and a half letters. Without a
// high letter there is no telling. Where all letters are about equally wide, it may be a
// typewriter font with its wide spaces, so the gap must be two letters wide.
function nameGap(words) {
  const letters = (o) => [...o.text].length
  const all = (count) => words.reduce((sum, o) => sum + count(o), 0)
  const letter = all((o) => o.w) / all(letters)
  const wide = words.filter((o) => letters(o) > 1).map((o) => o.w / letters(o))
  if (Math.max(...wide) < Math.min(...wide) * 1.3) return letter * 2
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

// Where each word of a label begins and ends. It stays in this process: AI apps get
// the labels only.
const places = new WeakMap()
export const wordPlaces = (label) => places.get(label) ?? []
// Enough for a large screen full of small text.
const mostLabels = 400

// Local OCR reduces a frame to labeled boxes. Nothing from the child process
// is persisted, and the model cannot supply a command or a file path.
export function readBoxes(tsv) {
  let width = 0,
    height = 0
  const groups = new Map()
  for (const row of tsv.split('\n')) {
    const fields = row.split('\t')
    const [level, , block, para, line, , x, y, w, h, confidence] = fields.slice(0, 11).map(Number)
    if (level === 1) {
      width = w
      height = h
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
    .flatMap((words) => parts(words, (prev) => Math.max(18, prev.h * 1.8)).map(label))
    .slice(0, mostLabels)
}

// Sparse text finds table cells and placeholders. Automatic page layout
// recovers labels that the sparse pass misses on solid-colour buttons.
// Both passes read the very same cropped frame. Never mix observations.
export function mergeBoxes(sparse, page) {
  const overlaps = (a, b) =>
    Math.abs(a.x - b.x) * 2 < a.width + b.width && Math.abs(a.y - b.y) * 2 < a.height + b.height
  return [...sparse, ...page.filter((b) => !sparse.some((a) => overlaps(a, b)))].slice(0, mostLabels)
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

// Dark letters on white paper are read best. The most common gray around a place is
// its paper: it becomes white, and so does everything that is even less like a letter.
export function whitePaper(pixels, { width, height }, { x, y }) {
  const seen = new Uint32Array(32)
  for (let row = Math.max(0, y - 60); row < Math.min(height, y + 60); row++)
    for (let col = Math.max(0, x - 180); col < Math.min(width, x + 180); col++)
      seen[pixels[(row * width + col) * 4] >> 3]++
  const paper = seen.indexOf(Math.max(...seen)) * 8 + 4
  const dark = paper < 128
  const brighter = 255 / (dark ? 255 - paper : paper)
  for (let i = 0; i < pixels.length; i += 4) {
    const v = Math.min(255, Math.round((dark ? 255 - pixels[i] : pixels[i]) * brighter))
    pixels[i] = pixels[i + 1] = pixels[i + 2] = v
  }
  return pixels
}

// Tesseract misses many small letters when it reads a whole screen. So it reads the rows
// around one place of this frame once more, enlarged and by themselves. What it finds
// there takes the place of the labels from the first time.
const readBlock = (png, signal, language) =>
  Promise.all(['6', '11'].map((mode) => readTsv(png, signal, language, mode)))
export async function readRows(frame, near, labels, signal, language, nativeImage, read = readBlock) {
  signal.throwIfAborted()
  const source = nativeImage.createFromDataURL(frame)
  const { width, height } = source.getSize()
  if (!width || !height || ![near?.x, near?.y].every((n) => n >= 0 && n <= 1000)) return labels
  const rows = Math.min(height, 260)
  const y = (near.y * height) / 1000
  const top = Math.round(Math.min(Math.max(y - rows / 2, 0), height - rows))
  const part = enlarge(source, { x: 0, y: top, width, height: rows }, nearZoom)
  if (!part) return labels
  const place = { x: Math.round((near.x * part.size.width) / 1000), y: Math.round((y - top) * nearZoom) }
  const pixels = whitePaper(part.pixels, part.size, place)
  const tables = await read(nativeImage.createFromBitmap(pixels, part.size).toPNG(), signal, language)
  signal.throwIfAborted()
  // The edge of this part can cut through a row. Then its letters are not readable.
  const uncut = (o) => o.y * 2 - o.height > 10 && o.y * 2 + o.height < 1990
  const found = tables.map((tsv) => readBoxes(tsv).filter(uncut)).reduce(mergeBoxes)
  for (const box of found.flatMap((label) => [label, ...(label.names ?? [])])) {
    box.y = Math.round((top * 1000 + box.y * rows) / height)
    box.height = Math.round((box.height * rows) / height)
  }
  return mergeBoxes(found, labels)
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
// reader. It is only asked when the first one has missed that name.
export async function labelsFor(label, frame, signal, language, { ocr, more }) {
  const labels = await ocr.scan(frame, signal, language)
  if (!more || matchingLabels(label, labels).length) return labels
  const others = await more(frame, signal, language).catch(() => labels)
  signal.throwIfAborted()
  return others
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
