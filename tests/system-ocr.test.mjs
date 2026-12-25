import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { fork } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { matchingLabels, nearZoom, readBoxes } from '../desktop/ocr.mjs'
import { SystemOcr, languageCodes, separateWords, textReaders, toTsv } from '../desktop/system-ocr.mjs'
import { clock } from './clock.mjs'

const signal = new AbortController().signal
const word = (text, x, w, y = 10, h = 14) => ({ text, x, y, w, h, confidence: 100 })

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
  assert.deepEqual(separateWords([read[0]], draw([20, 4])), [[read[0]]])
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

test('Windows gets the pixels of the screen, and looks a second time in another way', async () => {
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
  answer = null
  assert.equal(await readers.screen('screen', signal, 'eng'), 'by Tesseract')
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
  assert.equal(ocr.usable(), true)
})
