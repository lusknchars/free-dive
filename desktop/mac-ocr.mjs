// Reads the text in a picture with the Mac's own text recognition (Apple's
// Vision framework). It is part of macOS: nothing to install, no permission,
// no network. The answer has the same shape as Tesseract's table, so the rest
// of FreeDive does not care which reader was used.
import koffi from 'koffi'
import { roughly } from './ocr.mjs'
import { joinParts, languageCodes, once, partsOf, separateWords, toTsv } from './system-ocr.mjs'

// The word “Open” in 56 × 24 pixels.
const sample = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAADgAAAAYAQAAAACHUQOFAAAAa0lEQVR42mP8z8DAwMDAwMRAiH4Ipd81QOiLBxgYGBgY/x/4euTDdAaG//abzdXq/zP+P/BC4MeFBiYGBoGX9QwMTAwPGsQbGRhYGPRtGn4EMDAxCDc67mdgYPj///v/////o9vDSLR7IAAAsz0h+4FHbAEAAAAASUVORK5CYII=',
  'base64',
)

const framework = (name) => koffi.load(`/System/Library/Frameworks/${name}.framework/${name}`)

export function openMacOcr() {
  framework('Foundation')
  framework('Vision')
  const cf = framework('CoreFoundation')
  const cg = framework('CoreGraphics')
  const io = framework('ImageIO')
  const objc = koffi.load('/usr/lib/libobjc.A.dylib')

  const Rect = koffi.struct({ x: 'double', y: 'double', width: 'double', height: 'double' })
  const Point = koffi.struct({ x: 'double', y: 'double' })
  const Range = koffi.struct({ location: 'size_t', length: 'size_t' })
  const release = cf.func('void CFRelease(void *)')
  const dataCreate = cf.func('void *CFDataCreate(void *, const void *, long)')
  const sourceCreate = io.func('void *CGImageSourceCreateWithData(void *, void *)')
  const imageCreate = io.func('void *CGImageSourceCreateImageAtIndex(void *, size_t, void *)')
  const imageOf = cg.func('CGImageCreate', 'void *', [
    ...Array(5).fill('size_t'), // Width, height, bits of a colour, of a pixel, and bytes of a row.
    ...['void *', 'uint32_t', 'void *', 'void *', 'bool', 'int'],
  ])
  const provider = cg.func('void *CGDataProviderCreateWithCFData(void *)')
  const colours = cg.func('void *CGColorSpaceCreateDeviceRGB()')
  const partOf = cg.func('CGImageCreateWithImageInRect', 'void *', ['void *', Rect])
  const imageWidth = cg.func('size_t CGImageGetWidth(void *)')
  const imageHeight = cg.func('size_t CGImageGetHeight(void *)')
  const grayCreate = cg.func('void *CGColorSpaceCreateDeviceGray()')
  const contextCreate = cg.func(
    'void *CGBitmapContextCreate(void *, size_t, size_t, size_t, size_t, void *, uint32_t)',
  )
  const order = 6 | (2 << 12) // Blue, green, red and one unused byte
  const drawImage = cg.func('CGContextDrawImage', 'void', ['void *', Rect, 'void *'])
  const setQuality = cg.func('void CGContextSetInterpolationQuality(void *, int)')
  const drawnImage = cg.func('void *CGBitmapContextCreateImage(void *)')

  const classNamed = objc.func('void *objc_getClass(const char *)')
  const selector = objc.func('void *sel_registerName(const char *)')
  const push = objc.func('void *objc_autoreleasePoolPush()')
  const pop = objc.func('void objc_autoreleasePoolPop(void *)')
  // One typed entry per message shape. A rectangle comes back in memory on
  // Intel Macs, which needs the other entry point there.
  const send = (result, ...args) => objc.func('objc_msgSend', result, ['void *', 'void *', ...args])
  const rectOf = objc.func(process.arch === 'x64' ? 'objc_msgSend_stret' : 'objc_msgSend', Rect, ['void *', 'void *'])
  const object = send('void *')
  const with1 = send('void *', 'void *')
  const with2 = send('void *', 'void *', 'void *')
  const withText = send('void *', 'const char *')
  const at = send('void *', 'size_t')
  const count = send('size_t')
  const text = send('const char *')
  const float = send('float')
  const point = send(Point)
  const inRange = send('void *', Range, 'void *')
  const setLong = send('void', 'long')
  const setBool = send('void', 'bool')
  const setObject = send('void', 'void *')
  const perform = send('bool', 'void *', 'void *')
  const sel = new Proxy({}, { get: (known, name) => (known[name] ??= selector(name)) })

  const Handler = classNamed('VNImageRequestHandler')
  const Request = classNamed('VNRecognizeTextRequest')
  if (!Handler || !Request) throw Error('This Mac has no built-in text recognition')
  const strings = classNamed('NSString')
  const arrays = classNamed('NSMutableArray')
  const nothing = () => object(classNamed('NSDictionary'), sel.dictionary)
  const list = (items) => {
    const array = object(arrays, sel.array)
    for (const item of items) setObject(array, sel['addObject:'], item)
    return array
  }
  const string = (value) => withText(strings, sel['stringWithUTF8String:'], value)
  const each = (array, read) =>
    Array.from({ length: array ? Number(count(array, sel.count)) : 0 }, (_, i) =>
      read(at(array, sel['objectAtIndex:'], i), i),
    )

  function pooled(run) {
    const pool = push()
    try {
      return run()
    } finally {
      pop(pool)
    }
  }

  function newRequest() {
    const request = object(object(Request, sel.alloc), sel.init)
    // 0 is the accurate reader. The fast one mixes up letters (“In5ert”).
    setLong(request, sel['setRecognitionLevel:'], 0)
    // Names of buttons are not sentences. Never correct them into other words.
    setBool(request, sel['setUsesLanguageCorrection:'], false)
    return request
  }

  const supported = pooled(() => {
    const request = newRequest()
    try {
      return each(with1(request, sel['supportedRecognitionLanguagesAndReturnError:'], null), (o) =>
        text(o, sel.UTF8String),
      )
    } finally {
      release(request)
    }
  })

  // Opens a JPEG or PNG, or the plain `pixels` of a screen, for the reader and as gray pixels.
  function open(given) {
    const held = []
    const hold = (pointer, what) => {
      if (!pointer) throw Error('Could not ' + what)
      held.push(pointer)
      return pointer
    }
    const done = () => held.reverse().forEach((pointer) => release(pointer))
    try {
      const { pixels } = given
      let { width, height } = given
      const fits = () => width > 0 && height > 0 && width * height <= 64e6
      const wrong = () => Error('Unexpected picture size')
      if (pixels && !(fits() && pixels.length === width * height * 4)) throw wrong()
      const rgb = hold(colours(), 'prepare colours')
      // For a part at the right edge the text reader copies whole rows, and so it goes past the end of
      // the last one. At some sizes, like 1024 × 768, that would end this process. So the memory of
      // each picture has room for one more row.
      let bytes
      if (pixels) bytes = Buffer.concat([pixels, Buffer.alloc(width * 4)])
      else {
        const file = hold(dataCreate(null, given, given.length), 'copy the picture')
        const packed = hold(imageCreate(hold(sourceCreate(file, null), 'open the picture'), 0, null), 'decode the picture')
        width = Number(imageWidth(packed))
        height = Number(imageHeight(packed))
        if (!fits()) throw wrong()
        bytes = Buffer.alloc((height + 1) * width * 4, 255)
        const canvas = hold(contextCreate(bytes, width, height, 8, width * 4, rgb, order), 'decode the picture')
        drawImage(canvas, { x: 0, y: 0, width, height }, packed)
      }
      const from = hold(provider(hold(dataCreate(null, bytes, bytes.length), 'copy the picture')), 'open the picture')
      const image = hold(imageOf(width, height, 8, 32, width * 4, rgb, order, from, null, false, 0), 'open the picture')
      const gray = Buffer.alloc(width * height)
      const space = hold(grayCreate(), 'prepare gray pixels')
      const context = hold(contextCreate(gray, width, height, 8, width, space, 0), 'prepare gray pixels')
      drawImage(context, { x: 0, y: 0, width, height }, image)
      return { image, width, height, gray, done }
    } catch (error) {
      done()
      throw error
    }
  }

  // One part of the picture, `zoom` times as large.
  function cutOut(image, part, zoom) {
    const small = partOf(image, part)
    if (!small || zoom === 1) return small
    const [width, height] = [part.width * zoom, part.height * zoom]
    const rgb = colours()
    const canvas = rgb && contextCreate(null, width, height, 8, 0, rgb, order)
    if (canvas) {
      setQuality(canvas, 3) // The best one
      drawImage(canvas, { x: 0, y: 0, width, height }, small)
    }
    const large = canvas && drawnImage(canvas)
    for (const o of [canvas, rgb, small]) if (o) release(o)
    return large
  }

  // The lines in one part of the picture, with the place of each word on the whole of it.
  function linesIn(image, part, codes, zoom) {
    const cut = cutOut(image, part, zoom)
    if (!cut) throw Error('Could not cut the picture')
    let request, handler
    try {
      handler = with2(object(Handler, sel.alloc), sel['initWithCGImage:options:'], cut, nothing())
      request = newRequest()
      setObject(request, sel['setRecognitionLanguages:'], list(codes.map(string)))
      if (!perform(handler, sel['performRequests:error:'], list([request]), null))
        throw Error('The Mac could not read this picture')
      return each(object(request, sel.results), (found) => {
        const [best] = each(at(found, sel['topCandidates:'], 1), (o) => o)
        // The reader is sure of numbers that it takes upside down, too: “56.62” was “29:99”.
        const [left, right] = [point(found, sel.topLeft), point(found, sel.topRight)]
        if (!best || left.x - right.x > Math.abs(left.y - right.y)) return []
        const line = text(object(best, sel.string), sel.UTF8String)
        const confidence = Math.round(float(best, sel.confidence) * 100)
        return [...line.matchAll(/\S+/g)].flatMap((word) => {
          const range = { location: word.index, length: word[0].length }
          const place = inRange(best, sel['boundingBoxForRange:error:'], range, null)
          if (!place) return []
          // Fractions of the part, counted from its bottom left corner.
          const r = rectOf(place, sel.boundingBox)
          return {
            text: word[0],
            confidence,
            x: part.x + r.x * part.width,
            y: part.y + (1 - r.y - r.height) * part.height,
            w: r.width * part.width,
            h: r.height * part.height,
          }
        })
      })
    } finally {
      if (request) release(request)
      if (handler) release(handler)
      release(cut)
    }
  }

  // `wanted` is asked after each part. Without it the rest of a picture is left out.
  async function read(given, language = 'eng', wanted = () => true) {
    const codes = languageCodes(language, supported)
    if (!codes) return null
    const picture = pooled(() => open(given))
    const { width, height, image } = picture
    // Lists have short rows of small letters. The reader leaves out one in twenty of them, now and then
    // a whole group. Twice as large it finds them all, but it also needs twice the time for that.
    const zoom = given.again ? 2 : 1
    try {
      const read = []
      for (const part of partsOf(width, height, picture.gray)) {
        read.push({ part, lines: pooled(() => linesIn(image, part, codes, zoom)) })
        await new Promise(setImmediate) // Lets a message come through.
        if (!wanted()) return null
      }
      return toTsv(
        once(joinParts(read, width, height).flatMap((words) => separateWords(words, picture))),
        width,
        height,
        roughly,
      )
    } finally {
      picture.done()
    }
  }

  const reads = (language) => !!languageCodes(language, supported)
  return { read, reads, supported, warm: () => read(sample) }
}
