import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { fork } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync, inflateSync } from 'node:zlib'
import { matchingLabels, nearZoom, readBoxes } from '../desktop/ocr.mjs'
import { SystemOcr, joinParts, languageCodes, once, partsOf, separateWords, textReaders, toTsv } from '../desktop/system-ocr.mjs'
import { clock } from './clock.mjs'

const signal = new AbortController().signal
const word = (text, x, w, y = 10, h = 14) => ({ text, x, y, w, h, confidence: 100 })

// The pixels of a screen from a gray PNG that this project has written: one part, rows without a filter.
function grayPixels(png) {
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)]
  const rows = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)))
  const pixels = Buffer.alloc(width * height * 4, 255)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) pixels.fill(rows[y * (width + 1) + x + 1], (y * width + x) * 4, (y * width + x) * 4 + 3)
  return { pixels, width, height }
}

// A white picture with black words. Each word is a row of letters, 6 pixels
// wide with 2 pixels between them.
function draw(...words) {
  const width = 400
  const height = 40
  const gray = Buffer.alloc(width * height, 255)
  for (const [x, letters] of words)
    for (let letter = 0; letter < letters; letter++)
      for (let row = 12; row < 22; row++) gray.fill(0, row * width + x + letter * 8, row * width + x + letter * 8 + 6)
  return { gray, width, height }
}
const seen = (lines) => lines.map((line) => line.map((o) => [o.text, o.x, o.w]))
// A white PNG with red, green, blue and alpha.
function whitePng(width, height) {
  const part = (name, data) => {
    const all = Buffer.concat([Buffer.alloc(4), Buffer.from(name), data, Buffer.alloc(4)])
    all.writeUInt32BE(data.length, 0)
    all.writeUInt32BE(crc32(all.subarray(4, -4)), data.length + 8)
    return all
  }
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0])
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(height, 4)
  const row = Buffer.concat([Buffer.alloc(1), Buffer.alloc(width * 4, 255)])
  const rows = deflateSync(Buffer.concat(Array(height).fill(row)))
  const sign = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1')
  return Buffer.concat([sign, part('IHDR', head), part('IDAT', rows), part('IEND', Buffer.alloc(0))])
}

test('Tesseract language names become the names of the system, or are left to Tesseract', () => {
  const supported = ['en-US', 'fr-FR', 'pt-BR', 'zh-Hans', 'zh-Hant', 'ja-JP']
  assert.deepEqual(languageCodes('eng', supported), ['en-US'])
  assert.deepEqual(languageCodes('eng+chi_sim', supported), ['en-US', 'zh-Hans'])
  assert.deepEqual(languageCodes('por+jpn', supported), ['pt-BR', 'ja-JP'])
  for (const other of ['hin', 'eng+hin', 'deu', '', 'constructor']) assert.equal(languageCodes(other, supported), null)
})

test('a wide gap in the picture separates two menu names that were read as one line', () => {
  // The Mac spreads both words evenly over the line: 20 to 140.
  const read = [word('Edit', 20, 60), word('View', 80, 60)]
  assert.deepEqual(seen(separateWords(read, draw([20, 4], [108, 4]))), [[['Edit', 20, 30]], [['View', 108, 30]]])
})

test('words of one name stay together, each at its own place', () => {
  const read = [word('Save', 20, 40), word('note', 60, 40)]
  assert.deepEqual(seen(separateWords(read, draw([20, 4], [58, 4]))), [
    [
      ['Save', 20, 30],
      ['note', 58, 30],
    ],
  ])
  // An underline is as dark as the letters and still not one of them.
  const picture = draw([20, 4], [58, 4])
  picture.gray.fill(0, 23 * picture.width, 24 * picture.width)
  assert.deepEqual(seen(separateWords(read, picture)), [
    [
      ['Save', 20, 30],
      ['note', 58, 30],
    ],
  ])
})

test('a name and its field that were read as one word are cut at the sign between them', () => {
  // The window for a new file on a Mac: “Save As:” and a field with “own”. The reader saw no gap.
  const read = [word('Save', 20, 45), word('As:own', 65, 67)]
  assert.deepEqual(seen(separateWords(read, draw([20, 4], [56, 3], [110, 3]))), [
    [
      ['Save', 20, 30],
      ['As:', 56, 22],
    ],
    [['own', 110, 22]],
  ])
  assert.deepEqual(seen(separateWords([word('Tags:home', 20, 110)], draw([20, 5], [100, 4]))), [
    [['Tags:', 20, 38]],
    [['home', 100, 30]],
  ])
  // A time and a line of code have no such gap, and stay whole.
  assert.deepEqual(seen(separateWords([word('10:30', 20, 60), word('Meeting', 80, 80)], draw([20, 5], [100, 7]))), [
    [['10:30', 20, 38]],
    [['Meeting', 100, 54]],
  ])
  assert.deepEqual(seen(separateWords([word('a:b', 20, 22)], draw([20, 3]))), [[['a:b', 20, 22]]])
})

test('what two parts of the screen show counts once', () => {
  const own = (x) => [word('own', x, 22)]
  assert.deepEqual(once([own(20), own(22), own(120), [word('owner', 20, 38)]]).length, 3)
  assert.deepEqual(once([]), [])
  // The one that the reader is sure of stays, the other one would not count later.
  const [unsure, sure] = [30, 100].map((confidence) => [{ ...own(20)[0], confidence }])
  assert.deepEqual([once([unsure, sure]), once([sure, unsure])], [[sure], [sure]])
})

test('in typewriter letters a space is as wide as a letter, and the row stays whole', () => {
  // Lines of 14 pixels. A gap of 13 would part two names, but here the letters are 10 pixels apart.
  const wide = (letters) => letters.flatMap((x) => [[x, 1], [x + 3, 1]])
  const read = [word('sun', 20, 40), word('cream', 60, 60)]
  const letters = [20, 30, 40, 62, 72, 82, 92, 102]
  assert.deepEqual(seen(separateWords(read, draw(...wide(letters)))), [
    [
      ['sun', 20, 29],
      ['cream', 62, 49],
    ],
  ])
  // Two names further apart stay two.
  assert.equal(separateWords(read, draw(...wide(letters.map((x) => (x > 50 ? x + 8 : x))))).length, 2)
})

test('an icon that was read as a sign is not a part of the name', () => {
  const read = [word('•', 20, 20), word('Autofill', 40, 60), word('›', 100, 10)]
  assert.deepEqual(seen(separateWords(read, draw([20, 1], [34, 8], [106, 1]))), [
    [['•', 20, 6]],
    [['Autofill', 34, 62]],
    [['›', 106, 6]],
  ])
  assert.deepEqual(seen(separateWords([word('+', 20, 6), word('-', 30, 6)], draw([20, 1], [32, 1]))), [
    [
      ['+', 20, 6],
      ['-', 32, 6],
    ],
  ])
})

test('without clear gaps the words stay where the system has seen them', () => {
  const read = [word('Save', 20, 40), word('note', 60, 40)]
  assert.deepEqual(separateWords(read, draw()), [read])
  assert.deepEqual(separateWords([], draw()), [])
  assert.deepEqual(separateWords([read[0]], draw()), [[read[0]]])
})

test('a word gets the place of its letters, and not that of the edge of its window', () => {
  assert.deepEqual(seen(separateWords([word('Save', 17, 40)], draw([20, 4]))), [[['Save', 20, 30]]])
  // The text of an editor begins 5 pixels beside the edge of its window. The desktop there is dark.
  const picture = draw([40, 2], [64, 5])
  for (let y = 0; y < picture.height; y++) picture.gray.fill(20, y * picture.width, y * picture.width + 35)
  const read = [word('To', 34, 20), word('bring', 62, 42)]
  const placed = [['To', 40, 14], ['bring', 64, 38]] // prettier-ignore
  assert.deepEqual(seen(separateWords(read, picture)), [placed])
  assert.deepEqual(seen(separateWords(read.slice(0, 1), picture)), [placed.slice(0, 1)])
  // The same on the right side, with a light text in a dark window.
  for (let y = 0; y < picture.height; y++) picture.gray.fill(255, y * picture.width + 104, (y + 1) * picture.width)
  assert.deepEqual(seen(separateWords([word('bring', 62, 46)], picture)), [placed.slice(1)])
  // A letter that fills the height of a box is no edge, even when the box begins in the middle of it.
  assert.deepEqual(seen(separateWords([word('Save', 22, 50, 12, 10)], draw([20, 4]))), [[['Save', 20, 30]]])
})

test('a large screen is read in parts that overlap and leave nothing out', () => {
  assert.deepEqual(partsOf(400, 80), [{ x: 0, y: 0, width: 400, height: 80 }])
  for (const [width, height, columns, rows] of [
    [1280, 720, 3, 2],
    [1440, 900, 4, 2],
    [1920, 1080, 5, 3],
    [3840, 2160, 6, 4],
  ]) {
    const parts = partsOf(width, height)
    assert.equal(parts.length, columns * rows)
    const last = parts.at(-1)
    assert.deepEqual([last.x + last.width, last.y + last.height], [width, height])
    for (let i = 1; i < columns; i++) assert(parts[i - 1].x + parts[i - 1].width - parts[i].x >= 319)
    for (let i = columns; i < parts.length; i += columns)
      assert(parts[i - columns].y + parts[i - columns].height - parts[i].y >= 47)
  }
})

test('the edge of a part lies between two rows of text', () => {
  const [width, height] = [1440, 900]
  const gray = Buffer.alloc(width * height, 255)
  const rows = Array.from({ length: 37 }, (_, i) => 8 + i * 24)
  for (const y of rows)
    for (let row = y; row < y + 12; row++)
      for (let x = 20; x < width - 20; x += 8) gray.fill(0, row * width + x, row * width + x + 4)
  const cuts = (parts) =>
    parts.flatMap((o) => [o.y, o.y + o.height]).filter((edge) => rows.some((y) => edge > y && edge < y + 12))
  assert(cuts(partsOf(width, height)).length)
  const parts = partsOf(width, height, gray)
  assert.deepEqual(cuts(parts), [])
  const [first, last] = [parts[0], parts.at(-1)]
  assert.deepEqual([first.y, last.y + last.height], [0, height])
  assert(first.height > last.y)
})

test('the parts of a screen become whole lines again', () => {
  const left = { x: 0, y: 0, width: 800, height: 480 }
  const right = { x: 480, y: 0, width: 800, height: 480 }
  const below = { x: 0, y: 432, width: 800, height: 288 }
  const joined = (...read) =>
    joinParts(read.map(([part, ...lines]) => ({ part, lines })), 1280, 720).map((line) => line.map((o) => o.text).join(' '))
  const say = (text, x, y = 100) => text.split(' ').map((o, i, all) => word(o, x + all.slice(0, i).join(' ').length * 8 + (i && 8), o.length * 8, y))
  // Both have seen it, once is enough.
  assert.deepEqual(joined([left, say('Save as', 600)], [right, say('Save as', 601)]), ['Save as'])
  // Two buttons with the same name stay two.
  assert.deepEqual(joined([left, say('Save', 100)], [right, say('Save', 900)]), ['Save', 'Save'])
  // A long line goes on in the next part. The half word at the edge is not a word.
  const long = say('Do you really want to delete all pictures of the last summer for ever and a day', 300)
  const until = long.filter((o) => o.x + o.w < 797)
  const from = long.filter((o) => o.x > 484)
  assert.deepEqual(joined([left, [...until, word('ev', 785, 14, 100)]], [right, [word('ay', 481, 16, 100), ...from]]), [
    long.map((o) => o.text).join(' '),
  ])
  // One part has seen only the end of “Don’t save”, and the other one nothing.
  assert.deepEqual(joined([left], [right, [word('save', 490, 32, 100)]]), [])
  assert.deepEqual(joined([left, [word('Don’t', 440, 40, 100), word('save', 490, 32, 100)]], [right, [word('save', 490, 32, 100)]]), ['Don’t save'])
  // A line that the lower edge has cut is whole in the part below.
  assert.deepEqual(joined([left, say('Prlnt', 50, 466)], [below, say('Print', 50, 466)]), ['Print'])
  // A word that has lost its end is whole in the next part, also when the cut one comes first.
  assert.deepEqual(joined([left, [word('19.', 778, 17, 100)]], [right, [word('19.5%', 778, 36, 100)]]), ['19.5%'])
  // Near the upper and lower edge only words count of which the reader is sure.
  assert.deepEqual(joined([left, [{ ...word('Prlnt', 50, 40, 460), confidence: 30 }]]), [])
  assert.deepEqual(joined([left, [word('Print', 50, 40, 460)]]), ['Print'])
  // A word that the reader is sure of wins, also with less room around it.
  assert.deepEqual(joined([left, [{ ...word('Prlnt', 500, 40, 100), confidence: 30 }]], [right, [word('Print', 500, 40, 100)]]), ['Print'])
  // The real edges of the screen cut nothing.
  assert.deepEqual(joined([left, say('File', 0, 0)], [right, [word('Close', 1240, 40, 0)]]), ['File', 'Close'])
})

test('the table has the shape of a Tesseract table', () => {
  const table = toTsv([[word('Save', 100, 40), word('note', 146, 40)], [word('Undo', 300, 40)]], 400, 40)
  assert.deepEqual(readBoxes(table), [
    { text: 'Save note', x: 358, y: 425, width: 215, height: 350 },
    { text: 'Undo', x: 800, y: 425, width: 100, height: 350 },
  ])
  assert.deepEqual(readBoxes(toTsv([], 400, 40)), [])
})

function helper() {
  const children = []
  const start = () => {
    const child = new EventEmitter()
    child.sent = []
    child.postMessage = (message) => child.sent.push(message)
    child.kill = () => (child.killed = true)
    children.push(child)
    return child
  }
  return { children, start }
}

test('the helper starts once, warms up and answers each picture by its number', async () => {
  const { children, start } = helper()
  const ocr = new SystemOcr(start)
  ocr.warm()
  const first = ocr.read(Buffer.from('a'), signal, 'eng')
  const second = ocr.read(Buffer.from('b'), signal, 'eng+chi_sim')
  assert.equal(children.length, 1)
  const [child] = children
  assert.deepEqual(
    child.sent.map(({ type, id, language }) => [type, id, language]),
    [
      ['warm', undefined, undefined],
      ['read', 1, 'eng'],
      ['read', 2, 'eng+chi_sim'],
    ],
  )
  child.emit('message', { id: 2, table: 'second' })
  child.emit('message', { id: 1, table: null })
  child.emit('message', { id: 1, table: 'too late' })
  assert.equal(await second, 'second')
  assert.equal(await first, null)
  ocr.close()
  assert.equal(child.killed, true)
  assert.equal(await ocr.read(Buffer.from('c'), signal, 'eng'), null)
  assert.equal(children.length, 1)
})

test('the helper says whether the computer knows a language', async () => {
  const { children, start } = helper()
  const ocr = new SystemOcr(start)
  const known = ocr.reads('eng')
  const unknown = ocr.reads('hin')
  assert.deepEqual(children[0].sent, [
    { type: 'reads', language: 'eng', id: 1 },
    { type: 'reads', language: 'hin', id: 2 },
  ])
  children[0].emit('message', { id: 1, table: true })
  children[0].emit('message', { id: 2, table: false })
  assert.deepEqual([await known, await unknown], [true, false])
  const lost = ocr.reads('eng')
  children[0].emit('message', { id: 3, unavailable: true })
  assert.equal(await lost, false)
  assert.equal(await ocr.reads('eng'), false)
})

test('a picture nobody waits for any more is taken back', async () => {
  const { children, start } = helper()
  const ocr = new SystemOcr(start)
  const stop = new AbortController()
  const read = ocr.read(Buffer.from('a'), stop.signal, 'eng')
  stop.abort()
  assert.equal(await read, null)
  assert.deepEqual(children[0].sent.at(-1), { type: 'cancel', id: 1 })
  assert.equal(await ocr.read(Buffer.from('b'), stop.signal, 'eng'), null)
  assert.equal(children[0].sent.length, 2)
  ocr.close()
})

test('a helper that fails gets a successor, and a minute of rest when that fails too', async (t) => {
  const pass = clock(t)
  const { children, start } = helper()
  const ocr = new SystemOcr(start)
  let answer
  const read = (name) => {
    answer = undefined
    return ocr.read(Buffer.from(name), signal, 'eng').then((table) => (answer = table))
  }

  // macOS may need many seconds before its reader is ready the first time.
  read('a')
  await pass(29999)
  assert.equal(answer, undefined)
  await pass(1)
  assert.equal(answer, null)
  assert.equal(children[0].killed, true)

  // Once the next one is ready, a picture has four seconds.
  ocr.warm()
  assert.equal(children.length, 2)
  children[1].emit('message', { ready: true })
  children[0].emit('message', { unavailable: true }) // The old one changes nothing for the new one.
  children[0].emit('exit', 0)
  read('b')
  await pass(3999)
  assert.equal(answer, undefined)
  await pass(1)
  assert.equal(answer, null)
  assert.equal(children[1].killed, true)
  assert.equal(ocr.usable(), true)

  const ended = read('c')
  children[2].emit('exit', 1)
  assert.equal(await ended, null)
  assert.equal(ocr.usable(), false)
  assert.equal(await read('d'), null)
  assert.equal(children.length, 3)

  await pass(60000)
  const unavailable = read('e')
  assert.equal(children.length, 4)
  children[3].emit('message', { id: 4, unavailable: true, error: 'no library' })
  assert.equal(await unavailable, null)
  assert.equal(ocr.usable(), false)

  const missing = new SystemOcr(start)
  const first = missing.read(Buffer.from('f'), signal, 'eng')
  children[4].emit('message', { id: 1, unavailable: true, error: 'no library' })
  assert.equal(await first, null)
  assert.equal(missing.usable(), false)

  const broken = new SystemOcr(() => {
    throw Error('cannot start')
  })
  broken.warm()
  assert.equal(await broken.read(Buffer.from('e'), signal, 'eng'), null)
})

test('a slow Mac has all the time it needs, as long as its reader gives a sign of life', async (t) => {
  const pass = clock(t)
  const { children, start } = helper()
  const ocr = new SystemOcr(start)
  const answers = []
  const read = (name) => ocr.read(Buffer.from(name), signal, 'eng').then((table) => answers.push(table))
  read('a')
  read('b')
  for (let part = 0; part < 6; part++) {
    await pass(3900)
    children[0].emit('message', { id: 1, busy: true })
  }
  await pass(3900)
  assert.deepEqual(answers, [])
  // The time for the next picture begins when the one before it is done.
  children[0].emit('message', { id: 1, table: 'a' })
  await pass(3900)
  assert.deepEqual(answers, ['a'])
  children[0].emit('message', { id: 2, table: 'b' })
  await pass(10000)
  assert.deepEqual(answers, ['a', 'b'])
  assert.equal(children.length, 1)
  assert.equal(children[0].killed, undefined)

  // One that has gone silent gets no more time, whoever else asks it.
  read('c')
  await pass(3000)
  read('d')
  await pass(1000)
  assert.deepEqual(answers.slice(2), [null, null])
  assert.equal(children[0].killed, true)
})

test('the screen and the strip are read by the system, and by Tesseract when it cannot', async () => {
  const image = 'data:image/jpeg;base64,' + Buffer.from('screen').toString('base64')
  const table = toTsv([[word('Save', 100, 40)]], 400, 40)
  const asked = []
  let answer = table
  const system = { read: async (bytes, _signal, language) => (asked.push([String(bytes), language]), answer) }
  const others = {
    full: async (_image, _signal, language, scale) => [{ text: 'by Tesseract', language, scale }],
    narrow: async () => ['line', 'block'],
  }
  const readers = textReaders(system, others)
  assert.equal(readers.zoom, 2)
  assert.equal(readers.own, true)
  assert.deepEqual(await readers.screen(image, signal, 'eng'), readBoxes(table))
  assert.deepEqual(await readers.strip(Buffer.from('strip'), signal, 'eng'), [table])
  assert.deepEqual(asked, [
    ['screen', 'eng'],
    ['strip', 'eng'],
  ])
  answer = null
  assert.deepEqual(await readers.screen(image, signal, 'hin', 1.5), [
    { text: 'by Tesseract', language: 'hin', scale: 1.5 },
  ])
  assert.deepEqual(await readers.strip(Buffer.from('strip'), signal, 'hin'), ['line', 'block'])
  assert.equal(readers.zoom, nearZoom)
  assert.equal(readers.own, false)

  const alone = textReaders(null, others)
  assert.equal(alone.zoom, nearZoom)
  assert.deepEqual(await alone.screen(image, signal, 'eng', 3), [{ text: 'by Tesseract', language: 'eng', scale: 3 }])
  assert.deepEqual(await alone.strip(Buffer.from('strip'), signal, 'eng'), ['line', 'block'])

  const stop = new AbortController()
  const stopped = textReaders({ read: async () => (stop.abort(), null) }, others)
  await assert.rejects(stopped.screen(image, stop.signal, 'eng'), /abort/i)
})

test('the system gets the pixels of the screen, and it can look a second time in another way', async () => {
  const table = toTsv([[word('Save', 100, 40)]], 400, 40)
  const asked = []
  let answer = table
  const system = { read: async (picture) => (asked.push(picture), answer) }
  const shown = (image) => ({ pixels: 'of ' + image, width: 400, height: 40, scale: 1.5 })
  const readers = textReaders(system, { full: async () => 'by Tesseract', shown })
  assert.deepEqual(await readers.screen('screen', signal, 'eng'), readBoxes(table))
  await readers.screen('a part', signal, 'eng', 2)
  assert.deepEqual(await readers.again('screen', signal, 'eng'), readBoxes(table))
  assert.deepEqual(asked, [
    { pixels: 'of screen', width: 400, height: 40, scale: 1.5 },
    { pixels: 'of a part', width: 400, height: 40, scale: 2 },
    { pixels: 'of screen', width: 400, height: 40, scale: 1.5, again: true },
  ])
  // An AI model that needs every row gets the second look at once.
  assert.deepEqual(await readers.every('screen', signal, 'eng'), readBoxes(table))
  assert.deepEqual(asked.at(-1), { pixels: 'of screen', width: 400, height: 40, scale: 1.5, again: true })
  answer = null
  assert.equal(await readers.screen('screen', signal, 'eng'), 'by Tesseract')
  assert.equal(await readers.every('screen', signal, 'eng'), 'by Tesseract')
  assert.equal(readers.own, false)
  await assert.rejects(readers.again('screen', signal, 'eng'), /cannot read/)
})

test('on an Intel Mac Tesseract goes first, and the slow built-in reader stands in for it', async () => {
  const image = 'data:image/jpeg;base64,' + Buffer.from('screen').toString('base64')
  const strip = Buffer.from('strip')
  const table = toTsv([[word('Save', 100, 40)]], 400, 40)
  const asked = []
  let answer = table
  let missing = false
  const system = { read: async (bytes) => (asked.push(String(bytes)), answer) }
  const tesseract = (found) => async () => {
    if (missing) throw Error('no Tesseract')
    return found
  }
  const readers = textReaders(system, {
    full: tesseract([{ text: 'by Tesseract' }]),
    narrow: tesseract(['line', 'block']),
    last: true,
  })
  const state = () => [readers.zoom, readers.slow, asked.splice(0)]
  assert.equal(readers.own, false)
  assert.deepEqual(state(), [nearZoom, false, []])
  assert.deepEqual(await readers.screen(image, signal, 'eng'), [{ text: 'by Tesseract' }])
  assert.deepEqual(await readers.strip(strip, signal, 'eng'), ['line', 'block'])
  assert.deepEqual(state(), [nearZoom, false, []])

  missing = true
  assert.deepEqual(await readers.screen(image, signal, 'eng'), readBoxes(table))
  assert.deepEqual(await readers.strip(strip, signal, 'eng'), [table])
  assert.deepEqual(state(), [2, true, ['screen', 'strip']])

  // Nobody can read it: say what the user can do about it.
  answer = null
  await assert.rejects(readers.screen(image, signal, 'hin'), /no Tesseract/)
  asked.length = 0

  // A task that has ended needs no second reader.
  const stop = new AbortController()
  const stopped = textReaders(system, { full: async () => (stop.abort(), Promise.reject(Error('killed'))), last: true })
  await assert.rejects(stopped.screen(image, stop.signal, 'eng'), { name: 'AbortError' })
  assert.deepEqual(asked, [])

  missing = false
  await readers.screen(image, signal, 'eng')
  assert.deepEqual(state(), [nearZoom, false, []])
})

// The real helper process, with the reader of this computer.
const start = () => {
  const child = fork(fileURLToPath(new URL('../desktop/system-ocr-helper.mjs', import.meta.url)), [], {
    serialization: 'advanced',
    stdio: 'ignore',
  })
  child.postMessage = (message) => child.connected && child.send(message)
  return child
}

// Short names, each alone on a wide screen: 24 buttons in white on blue.
const buttons = 'New mail,Open file,Settings,Search,Hide details,Edit,Tools,Help,Layout,Table,Title,Bold,Download,Print,Import,Home,Calendar,Photos,Zoom in,Keep shopping,Compare,Sort by name,Show the clock,Next page'
async function readButtons(ocr) {
  const table = await ocr.read(readFileSync(new URL('./buttons.png', import.meta.url)), signal, 'eng')
  const labels = readBoxes(table)
  const missed = buttons.split(',').filter((name) => matchingLabels(name, labels).length !== 1)
  // A Mac with an Intel chip misses three. Without the parts, it finds one of them all.
  assert(missed.length <= 5, 'Missed: ' + missed)
}

test('Windows reads a real picture with nothing installed', { skip: process.platform !== 'win32' }, async (t) => {
  const ocr = new SystemOcr(start, { timeout: 30000 })
  t.after(() => ocr.close())
  ocr.warm()
  assert.equal(await ocr.reads('eng'), true)
  assert.equal(await ocr.reads('hin'), false)
  const picture = readFileSync(new URL('./note.jpg', import.meta.url))
  const labels = readBoxes(await ocr.read(picture, signal, 'eng'))
  assert.equal(matchingLabels('Save note', labels).length, 1, JSON.stringify(labels))
  assert.equal(await ocr.read(picture, signal, 'hin'), null)
  await readButtons(ocr)

  // The app sends the pixels of its screen. Here is a white one without a word.
  const [width, height] = [400, 200]
  const empty = { pixels: Buffer.alloc(width * height * 4, 255), width, height, scale: 1 }
  for (const again of [false, true])
    assert.deepEqual(readBoxes(await ocr.read({ ...empty, again }, signal, 'eng')), [])

  // A broken picture is no reason to stop.
  assert.equal(await ocr.read(Buffer.from('no picture'), signal, 'eng'), null)
  assert.equal(ocr.usable(), true)
  assert.notEqual(await ocr.read(picture, signal, 'eng'), null)
})

test('a Mac reads a real picture with nothing installed', { skip: process.platform !== 'darwin' }, async (t) => {
  const ocr = new SystemOcr(start, { timeout: 30000 })
  t.after(() => ocr.close())
  ocr.warm()
  const picture = readFileSync(new URL('./note.jpg', import.meta.url))
  const table = await ocr.read(picture, signal, 'eng')
  // The Macs that GitHub lends out are virtual and may lack the chip for this.
  if (!table && process.env.CI) return t.skip('no text recognition on this virtual Mac')
  const labels = readBoxes(table)
  assert.equal(matchingLabels('Save note', labels).length, 1, JSON.stringify(labels))
  assert.equal(await ocr.read(picture, signal, 'hin'), null)
  await readButtons(ocr)

  // The app sends the pixels of its screen. Here is a white one with a black bar, and one that is cut off.
  const [width, height] = [1000, 200]
  const pixels = Buffer.alloc(width * height * 4, 255)
  pixels.fill(0, width * 4 * 90, width * 4 * 92)
  assert.deepEqual(readBoxes(await ocr.read({ pixels, width, height }, signal, 'eng')), [])
  assert.equal(await ocr.read({ pixels, width, height: 300 }, signal, 'eng'), null)
  assert.equal(ocr.usable(), true)

  // Apple's reader goes past the last row, and at this size nothing would stand behind it.
  const sized = whitePng(1024, 768)
  for (let i = 0; i < 3; i++) assert.deepEqual(readBoxes(await ocr.read(sized, signal, 'eng')), [])
  assert.equal(ocr.usable(), true)

  // A shopping list in small letters. The closer look finds every short row.
  const list = grayPixels(readFileSync(new URL('./short-rows.png', import.meta.url)))
  const found = readBoxes(await ocr.read({ ...list, again: true }, signal, 'eng')).map((o) => o.text)
  for (const row of ['batteries', 'lamp', 'cheese', 'maps', 'coffee', 'phone cable', 'bananas', 'guitar', 'soap'])
    assert.ok(found.some((text) => text.includes(row)), `${row} in ${JSON.stringify(found)}`)

  // A look that nobody needs any more ends after the part that is being read.
  const { openMacOcr } = await import('../desktop/mac-ocr.mjs')
  let asked = 0
  const screen = readFileSync(new URL('./buttons.png', import.meta.url))
  assert.equal(await openMacOcr().read(screen, 'eng', () => ++asked < 2), null)
  assert.equal(asked, 2)
})
