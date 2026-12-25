import test from 'node:test'
import assert from 'node:assert/strict'
import { crc32, inflateSync } from 'node:zlib'
import { clearImages, darkOnWhite, grayPng, sharpReader, twice, twiceCrisp, withoutFrames } from '../desktop/sharp.mjs'

const signal = new AbortController().signal
const white = [255, 255, 255]
const black = [0, 0, 0]
const blue = [192, 103, 0] // #0067c0, the usual button of Windows; colours are blue, green, red here

// `color` says the colour of each pixel.
function picture(width, height, color) {
  const pixels = Buffer.alloc(width * height * 4, 255)
  for (let y = 0, p = 0; y < height; y++) for (let x = 0; x < width; x++, p += 4) pixels.set(color(x, y), p)
  return { pixels, width, height }
}
const strokes = (x, y) => y > 13 && y < 25 && x > 6 && x < 90 && x % 5 === 0

test('letters get dark and their paper gets white, whatever colours they had', () => {
  const pairs = [
    [white, black],
    [black, white],
    [blue, white],
    [
      [40, 36, 30],
      [230, 230, 230],
    ],
  ]
  for (const [paper, ink] of pairs) {
    const { gray, width, height } = darkOnWhite(picture(96, 40, (x, y) => (strokes(x, y) ? ink : paper)))
    assert.deepEqual([width, height, gray.length], [96, 40, 96 * 40])
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const v = gray[y * width + x]
        assert.ok(strokes(x, y) ? v < 40 : v === 255, `${paper} ${ink}: ${x},${y} is ${v}`)
      }
  }
})

test('a button has its own paper in a window, and leaves no edge behind', () => {
  // Wherever it stands: 37 or 48 pixels from the side make no difference.
  for (const [left, high] of [
    [64, 48],
    [37, 53],
    [75, 61],
  ]) {
    const button = (x, y) => x >= left && x < left + 100 && y >= high && y < high + 38
    const text = (x, y) => (button(x, y) ? strokes(x - left, y - high) : strokes(x - 70, y))
    const shown = picture(256, 128, (x, y) =>
      button(x, y) ? (text(x, y) ? white : blue) : text(x, y) ? black : white,
    )
    const { gray } = darkOnWhite(shown)
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 256; x++) {
        const v = gray[y * 256 + x]
        assert.ok(text(x, y) ? v < 40 : v === 255, `${left},${high}: ${x},${y} is ${v}`)
      }
  }
})

test('a low bar has its own paper, although no square of it is free', () => {
  const bar = (y) => y >= 30 && y < 46
  const letter = (x, y) => y >= 33 && y < 43 && x >= 6 && x < 230 && x % 6 < 2
  const shown = picture(236, 76, (x, y) => (letter(x, y) ? white : bar(y) ? blue : [235, 235, 235]))
  const { gray } = darkOnWhite(shown)
  for (let y = 0; y < 76; y++)
    for (let x = 0; x < 236; x++) {
      const v = gray[y * 236 + x]
      assert.ok(letter(x, y) ? v < 40 : v === 255, `${x},${y} is ${v}`)
    }
})

test('the soft edge between two colours stays faint', () => {
  for (const soft of [225, 110]) {
    const shade = (x) => (x < 60 || x > 141 ? 235 : x === 60 || x === 141 ? soft : 98)
    const { gray } = darkOnWhite(picture(200, 60, (x) => Array(3).fill(shade(x))))
    assert.ok(gray.every((v) => v > 200), `${soft} becomes ${Math.min(...gray)}`)
  }
})

test('thick letters of an enlarged picture are no paper', () => {
  // Three pixels for each point of the screen: the lines of this letter are 5 points wide.
  const thick = (x, y) => x >= 60 && x < 100 && y >= 50 && y < 90 && (x < 75 || y < 65)
  const shown = picture(150, 140, (x, y) => (thick(x, y) ? white : blue))
  const at = (scale, x, y) => darkOnWhite({ ...shown, scale }).gray[y * 150 + x]
  assert.ok(at(3, 67, 80) < 40)
  assert.ok(at(3, 90, 57) < 40)
  assert.equal(at(1, 67, 80), 255)
})

test('a line across a page is gone, and a photo stays as it is', () => {
  const page = [30, 30, 30]
  const line = (x, y) => y === 40 && x > 5 && x < 395
  const { gray: plain } = darkOnWhite(picture(400, 80, (x, y) => (line(x, y) ? [160, 160, 160] : page)))
  assert.ok(plain.every((v) => v === 255))

  const photo = picture(40, 40, (x, y) => Array(3).fill(((x * 7 + y * 13) % 8) * 30))
  const { gray: same } = darkOnWhite(photo)
  assert.ok(same.every((v, i) => v === photo.pixels[i * 4]))
})

test('twice as large, with soft steps', () => {
  const { gray, width, height } = twice({ gray: Uint8Array.from([0, 255]), width: 2, height: 1 })
  assert.deepEqual([width, height, [...gray]], [4, 2, [0, 64, 191, 255, 0, 64, 191, 255]])
  const plain = twice({ gray: new Uint8Array(12).fill(200), width: 4, height: 3 })
  assert.deepEqual([...new Set(plain.gray)], [200])
})

test('twice as large, with crisp edges', () => {
  const edge = { gray: Uint8Array.from([50, 50, 50, 200, 200, 200]), width: 6, height: 1 }
  const { gray, width, height } = twiceCrisp(edge)
  assert.deepEqual([width, height, gray.length], [12, 2, 24])
  assert.deepEqual([...gray.subarray(12)], [...gray.subarray(0, 12)])
  const soft = twice(edge).gray
  // The step from dark to light is steeper than in the soft one, and at the same place.
  assert(gray[6] - gray[5] > soft[6] - soft[5], gray.join())
  assert.equal(gray[5] + gray[6], 250)
  assert.deepEqual([gray[0], gray[11]], [50, 200])
  const down = twiceCrisp({ ...edge, width: 1, height: 6 })
  assert.deepEqual([...down.gray].filter((_, i) => i % 2), [...gray.subarray(0, 12)])
  const plain = twiceCrisp({ gray: new Uint8Array(12).fill(200), width: 4, height: 3 })
  assert.deepEqual([...new Set(plain.gray)], [200])
  // Black and white stay in range.
  assert.deepEqual([...twiceCrisp({ gray: Uint8Array.from([0, 0, 255, 255]), width: 4, height: 1 }).gray.subarray(0, 8)].slice(2, 6), [0, 52, 203, 255])
})

// The parts of a PNG, with their sums checked.
function unpack(png) {
  assert.equal(png.subarray(1, 4).toString(), 'PNG')
  const parts = {}
  for (let at = 8; at < png.length;) {
    const size = png.readUInt32BE(at)
    const name = png.toString('latin1', at + 4, at + 8)
    parts[name] = png.subarray(at + 8, at + 8 + size)
    assert.equal(png.readUInt32BE(at + 8 + size), crc32(png.subarray(at + 4, at + 8 + size)))
    at += size + 12
  }
  return { ...parts, width: parts.IHDR.readUInt32BE(0), height: parts.IHDR.readUInt32BE(4) }
}

test('the packed picture holds every pixel', async () => {
  const gray = Uint8Array.from({ length: 35 }, (_, i) => i * 7)
  const { IHDR, IDAT, IEND, width, height } = unpack(await grayPng({ gray, width: 7, height: 5 }))
  assert.deepEqual([width, height, ...IHDR.subarray(8)], [7, 5, 8, 0, 0, 0, 0])
  assert.equal(IEND.length, 0)
  const lines = inflateSync(IDAT)
  for (let y = 0; y < 5; y++)
    assert.deepEqual([...lines.subarray(y * 8, y * 8 + 8)], [0, ...gray.subarray(y * 7, y * 7 + 7)])
})

// A strip of 162 x 40 pixels. `ink` says where something is drawn.
function drawn(...ink) {
  const gray = Uint8Array.from({ length: 162 * 40 }, (_, i) =>
    ink.some((has) => has(i % 162, Math.floor(i / 162))) ? 0 : 255,
  )
  return { gray, width: 162, height: 40 }
}
// The line around a box, with round corners of this radius.
const box =
  (left, top, wide, high, radius = 0) =>
  (x, y) => {
    const [a, b] = [x - left - (wide - 1) / 2, y - top - (high - 1) / 2].map(Math.abs)
    const [across, down] = [a - (wide - 1) / 2 + radius, b - (high - 1) / 2 + radius]
    const out = Math.hypot(Math.max(across, 0), Math.max(down, 0)) + Math.min(Math.max(across, down), 0) - radius
    return out <= 0.5 && out > -0.8
  }
const letters = (from, to) => (x, y) => x >= from && x < to && x % 4 === 0 && y >= 15 && y < 25

test('the frame around a name goes, and every letter stays', () => {
  const cases = {
    'two buttons, one of them cut off': [box(40, 9, 80, 22, 4), box(126, 9, 80, 22, 4)],
    'round ends': [box(40, 5, 80, 30, 14.5)],
    'a line of two pixels': [box(40, 6, 80, 28, 6), box(41, 7, 78, 26, 5)],
    'higher than the strip': [box(40, -4, 80, 48, 6)],
    'round ends, higher than the strip': [box(40, -4, 80, 48, 23.5)],
    'cut off at the bottom': [box(40, 6, 80, 44, 6)],
    'low, with round ends and a line of two pixels': [box(40, 10, 80, 20, 9.5), box(41, 11, 78, 18, 8.5)],
  }
  const names = [letters(62, 98), letters(140, 162)]
  for (const [what, frames] of Object.entries(cases)) {
    const strip = drawn(...names, ...frames)
    assert.deepEqual(withoutFrames(strip), drawn(...names), what)
    assert.deepEqual(strip, drawn(...names, ...frames), 'the strip itself does not change')
  }
})

test('the soft edge of a frame goes with it, and the one of a letter stays', () => {
  const next = (has) => (x, y) => [-1, 0, 1].some((down) => [-1, 0, 1].some((across) => has(x + across, y + down)))
  const soft = (strip, ...edges) => {
    strip.gray.forEach((v, i) => {
      if (v && edges.some((has) => next(has)(i % 162, Math.floor(i / 162)))) strip.gray[i] = 230
    })
    return strip
  }
  const name = letters(62, 98)
  // The second one is so narrow that the two soft edges touch.
  for (const frame of [box(40, 9, 80, 22, 4), box(61, 9, 40, 22)])
    assert.deepEqual(withoutFrames(soft(drawn(name, frame), name, frame)), soft(drawn(name), name))
})

test('what is no frame around a name stays as it is', () => {
  const row = (at, from, to) => (x, y) => y === at && x >= from && x < to
  const column = (at, from, to) => (x, y) => x === at && y >= from && y < to
  const cases = {
    'a sign like 国': [box(60, 8, 24, 24), row(20, 66, 78)],
    'a box with nothing in it': [box(40, 9, 80, 22, 4)],
    'letters that touch their frame': [box(40, 9, 80, 22), column(60, 9, 22), column(70, 9, 22)],
    'two cells of a table': [box(40, 9, 80, 22), column(80, 9, 31), letters(50, 70), letters(90, 110)],
    'a tall letter': [column(70, 5, 33), letters(80, 100)],
    'a large sign': [column(60, 2, 38), row(37, 60, 100)],
    'a low box': [box(40, 14, 80, 12), row(20, 60, 100)],
  }
  for (const [what, ink] of Object.entries(cases)) assert.deepEqual(withoutFrames(drawn(...ink)), drawn(...ink), what)
})

test('the strip right before a click is taken from the clear picture', () => {
  const made = []
  const nativeImage = { createFromBitmap: (pixels, size) => made.push({ pixels, ...size }) }
  const shown = () => picture(96, 40, (x, y) => (strokes(x, y) ? white : blue))
  const images = clearImages(nativeImage, shown)
  const image = images.createFromDataURL('frame')
  assert.deepEqual(image.getSize(), { width: 96, height: 40 })
  image.crop({ x: 4, y: 10, width: 60, height: 20 })
  const { pixels, width, height } = made[0]
  assert.deepEqual([width, height, pixels.length], [60, 20, 60 * 20 * 4])
  const at = (x, y) => [...pixels.subarray(((y - 10) * 60 + x - 4) * 4, ((y - 10) * 60 + x - 4) * 4 + 4)]
  for (let y = 10; y < 30; y++)
    for (let x = 4; x < 64; x++) {
      const [b, g, r, a] = at(x, y)
      assert.ok(b === g && g === r && a === 255 && (strokes(x, y) ? r < 40 : r === 255), `${x},${y} is ${r}`)
    }
  images.createFromBitmap('strip', { width: 1, height: 1 })
  assert.deepEqual(made[1], { pixels: 'strip', width: 1, height: 1 })
})

test('the strip right before a click comes without the frame of its button', () => {
  let strip
  const nativeImage = { createFromBitmap: (pixels) => (strip = pixels.filter((_, i) => i % 4 === 0)) }
  const name = letters(52, 78)
  const frame = box(40, 9, 50, 22, 4)
  const button = (x, y) => name(x - 20, y - 30) || frame(x - 20, y - 30)
  const image = clearImages(nativeImage, () => picture(220, 100, (x, y) => (button(x, y) ? black : white)))
  image.createFromDataURL('frame').crop({ x: 20, y: 30, width: 162, height: 40 })
  assert.deepEqual([...strip].map((v) => (v < 40 ? 0 : v)), [...drawn(name).gray])
})

test('the reader gets the screen as it is, and twice as large for the second look', async () => {
  const shown = (frame) => (assert.equal(frame, 'frame'), picture(60, 30, () => white))
  const asked = []
  const read = async (frame, given, language, png) => {
    const { width, height } = unpack(png)
    asked.push([frame, given === signal, language, width, height])
    return ['labels']
  }
  assert.deepEqual(await sharpReader(shown, { read })('frame', signal, 'deu'), ['labels'])
  assert.deepEqual(await sharpReader(shown, { larger: true, read })('frame', signal, 'deu'), ['labels'])
  assert.deepEqual(asked, [
    ['frame', true, 'deu', 60, 30],
    ['frame', true, 'deu', 120, 60],
  ])
  const huge = () => ({ pixels: Buffer.alloc(0), width: 3840, height: 2160 })
  await assert.rejects(sharpReader(huge, { larger: true, read })('frame', signal, 'eng'), /too large/)
  await assert.rejects(sharpReader(shown, { read })('frame', AbortSignal.abort(), 'eng'))
  assert.equal(asked.length, 2)
})

test('the reader knows how much larger a picture is than the screen', async () => {
  const thick = (x, y) => x >= 60 && x < 75 && y >= 50 && y < 90
  const shown = picture(150, 140, (x, y) => (thick(x, y) ? white : blue))
  const read = async (_frame, _signal, _language, png) => inflateSync(unpack(png).IDAT)[70 * 151 + 1 + 67]
  const tell = (own, given) => sharpReader(() => ({ ...shown, ...own }), { read })('frame', signal, 'eng', given)
  assert.equal(await tell({}), 255)
  assert.ok((await tell({}, 3)) < 40)
  assert.ok((await tell({ scale: 3 })) < 40)
  assert.equal(await tell({ scale: 3 }, 1), 255)
})
