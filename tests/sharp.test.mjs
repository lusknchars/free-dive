import test from 'node:test'
import assert from 'node:assert/strict'
import { crc32, inflateSync } from 'node:zlib'
import { clearImages, darkOnWhite, grayPng, sharpReader, twice } from '../desktop/sharp.mjs'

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

test('the strip right before a click is taken from the clear picture', () => {
  const made = []
  const nativeImage = { createFromBitmap: (pixels, size) => made.push({ pixels, ...size }) }
  const shown = () => picture(96, 40, (x, y) => (strokes(x, y) ? white : blue))
  const images = clearImages(nativeImage, shown)
  images.createFromDataURL('frame')
  const { pixels, width, height } = made[0]
  assert.deepEqual([width, height, pixels.length], [96, 40, 96 * 40 * 4])
  const at = (x, y) => [...pixels.subarray((y * 96 + x) * 4, (y * 96 + x) * 4 + 4)]
  assert.deepEqual(at(2, 2), [255, 255, 255, 255])
  const [b, g, r, a] = at(10, 20)
  assert.ok(b === g && g === r && r < 40 && a === 255)
  images.createFromBitmap('strip', { width: 1, height: 1 })
  assert.deepEqual(made[1], { pixels: 'strip', width: 1, height: 1 })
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
