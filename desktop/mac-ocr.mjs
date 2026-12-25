// Reads the text in a picture with the Mac's own text recognition (Apple's
// Vision framework). It is part of macOS: nothing to install, no permission,
// no network. The answer has the same shape as Tesseract's table, so the rest
// of FreeDive does not care which reader was used.
import koffi from 'koffi'
import { languageCodes, separateWords, toTsv } from './system-ocr.mjs'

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
  const Range = koffi.struct({ location: 'size_t', length: 'size_t' })
  const release = cf.func('void CFRelease(void *)')
  const dataCreate = cf.func('void *CFDataCreate(void *, const void *, long)')
  const sourceCreate = io.func('void *CGImageSourceCreateWithData(void *, void *)')
  const imageCreate = io.func('void *CGImageSourceCreateImageAtIndex(void *, size_t, void *)')
  const imageWidth = cg.func('size_t CGImageGetWidth(void *)')
  const imageHeight = cg.func('size_t CGImageGetHeight(void *)')
  const grayCreate = cg.func('void *CGColorSpaceCreateDeviceGray()')
  const contextCreate = cg.func(
    'void *CGBitmapContextCreate(void *, size_t, size_t, size_t, size_t, void *, uint32_t)',
  )
  const drawImage = cg.func('CGContextDrawImage', 'void', ['void *', Rect, 'void *'])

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

  // Decodes a JPEG or PNG once, for the reader and as gray pixels.
  function decode(bytes) {
    const held = []
    const hold = (pointer, what) => {
      if (!pointer) throw Error('Could not ' + what)
      held.push(pointer)
      return pointer
    }
    const done = () => held.reverse().forEach((pointer) => release(pointer))
    try {
      const data = hold(dataCreate(null, bytes, bytes.length), 'copy the picture')
      const source = hold(sourceCreate(data, null), 'open the picture')
      const image = hold(imageCreate(source, 0, null), 'decode the picture')
      const width = Number(imageWidth(image))
      const height = Number(imageHeight(image))
      if (!(width > 0 && height > 0 && width * height <= 64e6)) throw Error('Unexpected picture size')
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

  function read(bytes, language = 'eng') {
    const codes = languageCodes(language, supported)
    if (!codes) return null
    return pooled(() => {
      const picture = decode(bytes)
      const { width, height } = picture
      let request, handler
      try {
        handler = with2(object(Handler, sel.alloc), sel['initWithCGImage:options:'], picture.image, nothing())
        request = newRequest()
        setObject(request, sel['setRecognitionLanguages:'], list(codes.map(string)))
        if (!perform(handler, sel['performRequests:error:'], list([request]), null))
          throw Error('The Mac could not read this picture')
        const lines = each(object(request, sel.results), (found) => {
          const [best] = each(at(found, sel['topCandidates:'], 1), (o) => o)
          if (!best) return []
          const line = text(object(best, sel.string), sel.UTF8String)
          const confidence = Math.round(float(best, sel.confidence) * 100)
          return [...line.matchAll(/\S+/g)].flatMap((word) => {
            const range = { location: word.index, length: word[0].length }
            const place = inRange(best, sel['boundingBoxForRange:error:'], range, null)
            if (!place) return []
            // Fractions of the picture, counted from its bottom left corner.
            const r = rectOf(place, sel.boundingBox)
            return {
              text: word[0],
              confidence,
              x: r.x * width,
              y: (1 - r.y - r.height) * height,
              w: r.width * width,
              h: r.height * height,
            }
          })
        })
        return toTsv(
          lines.flatMap((words) => separateWords(words, picture)),
          width,
          height,
        )
      } finally {
        if (request) release(request)
        if (handler) release(handler)
        picture.done()
      }
    })
  }

  const reads = (language) => !!languageCodes(language, supported)
  return { read, reads, supported, warm: () => void read(sample) }
}
