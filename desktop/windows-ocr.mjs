// Reads the text in a picture with the text recognition of Windows itself
// (Windows.Media.Ocr). It is part of Windows 10 and 11: nothing to install, no
// permission, no network. The answer has the same shape as Tesseract's table,
// so the rest of FreeDive does not care which reader was used.
import koffi from 'koffi'
import { darkOnWhite, grayOf, roomToDouble, twiceCrisp } from './sharp.mjs'
import { languageCodes, toTsv } from './system-ocr.mjs'

// Windows describes its objects as tables of functions. These are the places
// in those tables, from Microsoft's own definitions of the interfaces. The
// first six places are the same in each table.
const QUERY = 0
const RELEASE = 2
const slots = {
  engines: { maxImageDimension: 6, availableLanguages: 7, createFromLanguage: 9 },
  engine: { recognize: 6 },
  result: { lines: 6, angle: 7 },
  number: { value: 6 },
  line: { words: 6 },
  word: { rect: 6, text: 7 },
  list: { at: 6, size: 7 },
  bitmaps: { copyFromBuffer: 9 },
  buffers: { fromBytes: 9 },
  languages: { create: 6 },
  language: { tag: 6 },
  work: { status: 7, close: 10 },
  operation: { result: 8 },
}
const ids = {
  engines: '5bffa85a-3384-3540-9940-699120d428a8',
  bitmaps: 'df0385db-672f-4a9d-806e-c2442f343e86',
  buffers: '320b7e22-3cb0-4cdf-8663-1d28910065eb',
  languages: '9b0252ac-0c27-44f8-b792-9793fb66c63e',
  work: '00000036-0000-0000-c000-000000000046',
}
const GRAY8 = 62
const ARGB = 0x26200a // Four bytes for each pixel, blue first.
const DONE = 1
const MULTITHREADED = 1
const CHANGED_MODE = 0x80010106 // Somebody has set this thread up already.
const mostPixels = 64e6

export function guid(text) {
  const [a, b, c, d, e] = text.split('-')
  const bytes = Buffer.alloc(16)
  bytes.writeUInt32LE(parseInt(a, 16), 0)
  bytes.writeUInt16LE(parseInt(b, 16), 4)
  bytes.writeUInt16LE(parseInt(c, 16), 6)
  bytes.write(d + e, 8, 'hex')
  return bytes
}

// Windows reads one language at a time, and only those that came with it: a German
// Windows often has no English. All languages with Latin letters read English words, too.
// The Chinese one does not do that well: it takes the l in “Delete” for an i, and then the
// step looks harmless. So English beside another script is left to Tesseract.
const latin = /^(de|fr|es|it|pt|nl|pl|da|sv|nb|nn|fi|cs|sk|sl|hr|hu|ro|tr)\b/i
export function oneLanguage(language, supported) {
  const names = String(language).split('+')
  const others = names.filter((name) => name !== 'eng')
  if (others.length) {
    const codes = [...new Set(languageCodes(others.join('+'), supported))]
    return codes.length === 1 && (others.length === names.length || latin.test(codes[0])) ? codes[0] : null
  }
  return languageCodes('eng', supported)?.[0] ?? supported.find((code) => latin.test(code)) ?? null
}

// Windows can take straight rows for tilted ones. Then it turns the whole picture around its middle
// before it reads, and tells the places in the turned picture: with only one degree, they are a whole
// row too high or too low at the edge of a screen. This turns them back.
export function turnedBack(box, angle, width, height) {
  if (!angle) return box
  const { x, y, w, h } = box
  const [sin, cos] = [Math.sin((angle * Math.PI) / 180), Math.cos((angle * Math.PI) / 180)]
  const [right, down] = [x + w / 2 - width / 2, y + h / 2 - height / 2]
  const middle = [width / 2 + right * cos - down * sin, height / 2 + right * sin + down * cos]
  return { ...box, x: middle[0] - w / 2, y: middle[1] - h / 2 }
}

// The picture that Windows reads best, measured on 2,400 names: the small letters of a
// screen at 100 % twice as large, and a sharper screen as it is. `again` is another
// look at the same picture. It finds some of the names that the first one has missed.
export function forWindows({ pixels, width, height, scale = 1, again = false }) {
  if (again) return darkOnWhite({ pixels, width, height, scale })
  const picture = { gray: grayOf(pixels), width, height }
  return scale < 1.25 && width * height <= roomToDouble ? twiceCrisp(picture) : picture
}

export function openWindowsOcr() {
  const base = koffi.load('combase.dll')
  const shell = koffi.load('shlwapi.dll')
  const gdi = koffi.load('gdiplus.dll')
  const memory = koffi.load('ntdll.dll')

  const initialize = base.func('int32_t RoInitialize(int32_t)')
  const factoryOf = base.func('int32_t RoGetActivationFactory(void *, void *, void *)')
  const makeString = base.func('int32_t WindowsCreateString(const void *, uint32_t, void *)')
  const readString = base.func('str16 WindowsGetStringRawBuffer(void *, void *)')
  const freeString = base.func('int32_t WindowsDeleteString(void *)')
  const streamOf = shell.func('void *SHCreateMemStream(const void *, uint32_t)')
  const startPictures = gdi.func('int GdiplusStartup(void *, const void *, void *)')
  const pictureFrom = gdi.func('int GdipCreateBitmapFromStream(void *, void *)')
  const widthOf = gdi.func('int GdipGetImageWidth(void *, void *)')
  const heightOf = gdi.func('int GdipGetImageHeight(void *, void *)')
  const lock = gdi.func('int GdipBitmapLockBits(void *, const void *, uint32_t, int, void *)')
  const unlock = gdi.func('int GdipBitmapUnlockBits(void *, void *)')
  const disposePicture = gdi.func('int GdipDisposeImage(void *)')
  const copyMemory = memory.func('void *memcpy(void *, void *, size_t)')

  // One typed entry per shape of a call. The first value is the object itself.
  const shape = (...types) => koffi.proto(null, 'int32_t', ['void *', ...types])
  const plain = shape()
  const toPointer = shape('void *')
  const withPointer = shape('void *', 'void *')
  const withIndex = shape('uint32_t', 'void *')
  const withBytes = shape('uint32_t', 'const void *', 'void *')
  const withPicture = shape('void *', 'int32_t', 'int32_t', 'int32_t', 'void *')

  const call = (object, slot, type, ...args) =>
    koffi.call(koffi.decode(koffi.decode(object, 'void *'), slot * 8, 'void *'), type, object, ...args)
  const good = (code, what) => {
    if (code < 0) throw Error(`Windows could not ${what} (0x${(code >>> 0).toString(16)})`)
    return code
  }
  const release = (object) => call(object, RELEASE, plain)

  // Everything that one read makes. It is given back at its end, the newest first.
  function keeper() {
    const held = []
    const keep = (pointer, what, free = release) => {
      if (!pointer) throw Error('Windows could not ' + what)
      held.push([free, pointer])
      return pointer
    }
    return {
      keep,
      // Most calls write a new object, or a text, into the place that they are given.
      get(what, run, free) {
        const place = Buffer.alloc(8)
        good(run(place), what)
        return keep(place.readBigUInt64LE(), what, free)
      },
      done() {
        for (const [free, pointer] of held.splice(0).reverse()) free(pointer)
      },
    }
  }
  const text = (mine, value) => {
    const letters = Buffer.from(value + '\0', 'utf16le')
    return mine.get('make a text', (place) => makeString(letters, value.length, place), freeString)
  }
  const number = (object, slot) => {
    const place = Buffer.alloc(4)
    good(call(object, slot, toPointer, place), 'count')
    return place.readUInt32LE()
  }
  const each = (mine, list, read) =>
    Array.from({ length: number(list, slots.list.size) }, (_, i) =>
      read(mine.get('open a list', (place) => call(list, slots.list.at, withIndex, i, place))),
    )

  const mode = initialize(MULTITHREADED)
  if (mode >>> 0 !== CHANGED_MODE) good(mode, 'start its text recognition')
  const token = Buffer.alloc(8)
  const start = Buffer.alloc(24)
  start.writeUInt32LE(1)
  if (startPictures(token, start, null)) throw Error('Windows could not start its picture reader')

  const forever = keeper()
  const factory = (name, id) =>
    forever.get('find ' + name, (place) => factoryOf(text(forever, name), guid(id), place))
  const engines = factory('Windows.Media.Ocr.OcrEngine', ids.engines)
  const bitmaps = factory('Windows.Graphics.Imaging.SoftwareBitmap', ids.bitmaps)
  const buffers = factory('Windows.Security.Cryptography.CryptographicBuffer', ids.buffers)
  const languages = factory('Windows.Globalization.Language', ids.languages)
  const largest = number(engines, slots.engines.maxImageDimension)

  const lookup = keeper()
  let supported
  try {
    const list = lookup.get('list its languages', (place) =>
      call(engines, slots.engines.availableLanguages, toPointer, place),
    )
    supported = each(lookup, list, (language) =>
      readString(
        lookup.get('name a language', (place) => call(language, slots.language.tag, toPointer, place), freeString),
        null,
      ),
    )
  } finally {
    lookup.done()
  }
  if (!supported.length) throw Error('This Windows has no text recognition for any language')

  const readers = new Map()
  function readerFor(code) {
    if (!readers.has(code)) {
      const language = forever.get('open a language', (place) =>
        call(languages, slots.languages.create, withPointer, text(forever, code), place),
      )
      const engine = forever.get('open its text recognition', (place) =>
        call(engines, slots.engines.createFromLanguage, withPointer, language, place),
      )
      readers.set(code, engine)
    }
    return readers.get(code)
  }

  // Decodes a JPEG or PNG to gray pixels.
  function decode(bytes) {
    const mine = keeper()
    try {
      const stream = mine.keep(streamOf(bytes, bytes.length), 'copy the picture')
      const place = Buffer.alloc(8)
      if (pictureFrom(stream, place)) throw Error('Windows could not open the picture')
      const picture = mine.keep(place.readBigUInt64LE(), 'open the picture', disposePicture)
      const size = Buffer.alloc(8)
      widthOf(picture, size)
      heightOf(picture, size.subarray(4))
      const width = size.readUInt32LE(0)
      const height = size.readUInt32LE(4)
      if (!(width > 0 && height > 0 && width * height <= mostPixels)) throw Error('Unexpected picture size')
      const data = Buffer.alloc(32)
      if (lock(picture, null, 1, ARGB, data)) throw Error('Windows could not decode the picture')
      const stride = data.readInt32LE(8)
      const pixels = Buffer.alloc(width * height * 4)
      try {
        if (stride !== width * 4) throw Error('Unexpected picture layout')
        copyMemory(pixels, data.readBigUInt64LE(16), pixels.length)
      } finally {
        unlock(picture, data)
      }
      return { gray: grayOf(pixels), width, height }
    } finally {
      mine.done()
    }
  }

  async function finished(mine, operation) {
    const work = mine.get('watch its work', (place) =>
      call(operation, QUERY, withPointer, guid(ids.work), place),
    )
    // It may only be closed after its result was taken.
    mine.keep(work, 'watch its work', () => call(work, slots.work.close, plain))
    for (let wait = 0; ; wait = Math.min(8, wait + 1)) {
      const status = number(work, slots.work.status)
      if (status === DONE) return
      if (status) throw Error('Windows could not read this picture')
      await new Promise((resolve) => setTimeout(resolve, wait))
    }
  }

  // By how many degrees Windows has turned the picture. Without a tilt it says nothing.
  function tilt(mine, result) {
    const place = Buffer.alloc(8)
    good(call(result, slots.result.angle, toPointer, place), 'tell the tilt')
    if (!place.readBigUInt64LE()) return 0
    const angle = mine.keep(place.readBigUInt64LE(), 'tell the tilt')
    good(call(angle, slots.number.value, toPointer, place), 'tell the tilt')
    return place.readDoubleLE()
  }

  // A picture is a JPEG or PNG, which is read as it is, or an object for forWindows().
  async function read(picture, language = 'eng') {
    const code = oneLanguage(language, supported)
    if (!code) return null
    const { gray, width, height } = picture.pixels ? forWindows(picture) : decode(picture)
    if (Math.max(width, height) > largest) return null
    const engine = readerFor(code)
    const mine = keeper()
    try {
      const buffer = mine.get('copy the pixels', (place) =>
        call(buffers, slots.buffers.fromBytes, withBytes, gray.length, gray, place),
      )
      const bitmap = mine.get('prepare the picture', (place) =>
        call(bitmaps, slots.bitmaps.copyFromBuffer, withPicture, buffer, GRAY8, width, height, place),
      )
      const operation = mine.get('start reading', (place) =>
        call(engine, slots.engine.recognize, withPointer, bitmap, place),
      )
      await finished(mine, operation)
      const result = mine.get('read this picture', (place) =>
        call(operation, slots.operation.result, toPointer, place),
      )
      const found = mine.get('list the lines', (place) => call(result, slots.result.lines, toPointer, place))
      const angle = tilt(mine, result)
      const rect = Buffer.alloc(16)
      const lines = each(mine, found, (line) => {
        const words = mine.get('list the words', (place) => call(line, slots.line.words, toPointer, place))
        return each(mine, words, (word) => {
          good(call(word, slots.word.rect, toPointer, rect), 'place a word')
          const [x, y, w, h] = [0, 4, 8, 12].map((at) => rect.readFloatLE(at))
          const letters = mine.get('read a word', (place) => call(word, slots.word.text, toPointer, place), freeString)
          // Windows does not say how sure it is.
          const box = turnedBack({ x, y, w, h }, angle, width, height)
          return { text: readString(letters, null), confidence: 90, ...box }
        })
      })
      return toTsv(lines, width, height)
    } finally {
      mine.done()
    }
  }

  return {
    read,
    reads: (language) => !!oneLanguage(language, supported),
    supported,
    largest,
    warm: () => void readerFor(oneLanguage('eng', supported) ?? supported[0]),
  }
}
