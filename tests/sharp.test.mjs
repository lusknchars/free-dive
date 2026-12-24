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
const strokes = (x, y) => y > 6 && y < 18 && x > 6 && x < 90 && x % 5 === 0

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
    const { gray, width, height } = darkOnWhite(picture(96, 24, (x, y) => (strokes(x, y) ? ink : paper)))
    assert.deepEqual([width, height, gray.length], [96, 24, 96 * 24])
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const v = gray[y * width + x]
        assert.ok(strokes(x, y) ? v < 40 : v === 255, `${paper} ${ink}: ${x},${y} is ${v}`)
      }
  }
})

test('a button has its own paper in the middle of a window', () => {
  const button = (x, y) => x >= 64 && x < 176 && y >= 48 && y < 80
  const text = (x, y) => (button(x, y) ? strokes(x - 70, y - 52) : strokes(x - 70, y - 8))
  const shown = picture(256, 128, (x, y) => (button(x, y) ? (text(x, y) ? white : blue) : text(x, y) ? black : white))
  const { gray } = darkOnWhite(shown)
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 256; x++) {
      const v = gray[y * 256 + x]
      assert.ok(text(x, y) ? v < 40 : v === 255, `${x},${y} is ${v}`)
    }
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
  const shown = () => picture(96, 24, (x, y) => (strokes(x, y) ? white : blue))
  const images = clearImages(nativeImage, shown)
  images.createFromDataURL('frame')
  const { pixels, width, height } = made[0]
  assert.deepEqual([width, height, pixels.length], [96, 24, 96 * 24 * 4])
  const at = (x, y) => [...pixels.subarray((y * 96 + x) * 4, (y * 96 + x) * 4 + 4)]
  assert.deepEqual(at(2, 2), [255, 255, 255, 255])
  const [b, g, r, a] = at(10, 10)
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
