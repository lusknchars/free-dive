// The picture for Tesseract. It reads small letters far better when the screen is not made
// smaller first, and when all letters are dark on white. Light letters on a blue button or
// a dark window beside a light one are often lost otherwise.
import { promisify } from 'node:util'
import { crc32, deflate } from 'node:zlib'
import { recognize } from './ocr.mjs'

const pack = promisify(deflate)
const tile = 16
const kinds = 32

// The most common gray in and around each small tile is its paper. Whatever is different
// from it gets dark, no matter in which direction.
export function darkOnWhite({ pixels, width, height }) {
  const gray = new Uint8Array(width * height)
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) gray[i] = (pixels[p] + pixels[p + 1] + pixels[p + 2] + 1) / 3
  const columns = Math.ceil(width / tile)
  const rows = Math.ceil(height / tile)
  const counts = new Uint16Array(columns * rows * kinds)
  for (let y = 0, i = 0; y < height; y++) {
    const row = Math.floor(y / tile) * columns
    for (let x = 0; x < width; x++, i++) counts[(row + Math.floor(x / tile)) * kinds + (gray[i] >> 3)]++
  }
  const papers = new Uint8Array(columns * rows)
  const sums = new Uint32Array(kinds)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      sums.fill(0)
      for (let a = Math.max(0, r - 1); a <= Math.min(rows - 1, r + 1); a++) {
        for (let b = Math.max(0, c - 1); b <= Math.min(columns - 1, c + 1); b++) {
          const weight = a === r && b === c ? 4 : 1
          for (let k = 0, at = (a * columns + b) * kinds; k < kinds; k++) sums[k] += weight * counts[at + k]
        }
      }
      papers[r * columns + c] = sums.indexOf(Math.max(...sums))
    }
  }
  // What each gray becomes on each paper.
  const inks = Array.from({ length: kinds }, (_, k) => {
    const paper = k * 8 + 4
    const most = Math.max(paper, 255 - paper)
    return Uint8Array.from({ length: 256 }, (_, v) => {
      const contrast = Math.max(0, Math.abs(v - paper) - 6)
      return 255 - Math.min(255, Math.round((contrast * 255) / most))
    })
  })
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / tile) * columns
    for (let c = 0; c < columns; c++) {
      const ink = inks[papers[row + c]]
      const end = Math.min((c + 1) * tile, width) + y * width
      for (let i = y * width + c * tile; i < end; i++) gray[i] = ink[gray[i]]
    }
  }
  return { gray, width, height }
}

// Twice as large, with soft steps between the pixels.
export function twice({ gray, width, height }) {
  const out = new Uint8Array(width * height * 4)
  for (let y = 0, o = 0; y < height * 2; y++) {
    const near = (y >> 1) * width
    const far = Math.min(height - 1, Math.max(0, (y >> 1) + (y & 1 ? 1 : -1))) * width
    const at = (x) => gray[near + x] * 3 + gray[far + x]
    for (let x = 0; x < width; x++) {
      const here = at(x) * 3 + 8
      out[o++] = (here + at(Math.max(0, x - 1))) >> 4
      out[o++] = (here + at(Math.min(width - 1, x + 1))) >> 4
    }
  }
  return { gray: out, width: width * 2, height: height * 2 }
}

// A gray PNG. Tesseract reads its input byte by byte, so a packed picture is in much sooner.
export async function grayPng({ gray, width, height }) {
  const lines = Buffer.alloc((width + 1) * height)
  for (let y = 0; y < height; y++) lines.set(gray.subarray(y * width, (y + 1) * width), y * (width + 1) + 1)
  const part = (name, data) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length)
    head.write(name, 4, 'latin1')
    const sum = Buffer.alloc(4)
    sum.writeUInt32BE(crc32(data, crc32(head.subarray(4))))
    return [head, data, sum]
  }
  const size = Buffer.alloc(13)
  size.writeUInt32BE(width)
  size.writeUInt32BE(height, 4)
  size[8] = 8
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    ...part('IHDR', size),
    ...part('IDAT', await pack(lines, { level: 1 })),
    ...part('IEND', Buffer.alloc(0)),
  ])
}

// Stands in for Electron's `nativeImage` where the strip under the pointer is read, right
// before a click. So a name on a highlighted button is found again in its place.
export const clearImages = (nativeImage, shown) => ({
  createFromDataURL(frame) {
    const { gray, width, height } = darkOnWhite(shown(frame))
    const pixels = Buffer.alloc(gray.length * 4, 255)
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) pixels[p] = pixels[p + 1] = pixels[p + 2] = gray[i]
    return nativeImage.createFromBitmap(pixels, { width, height })
  },
  createFromBitmap: (pixels, size) => nativeImage.createFromBitmap(pixels, size),
})

// Beyond this, a picture that is twice as large takes too long.
const roomToDouble = 2560 * 1600

// Reads a whole screen. `shown` gives the pixels of a picture, as sharp as they are there.
// With `larger`, small letters are read that the first look has missed, in about twice the time.
export function sharpReader(shown, { larger = false, read = recognize } = {}) {
  return async (frame, signal, language) => {
    signal.throwIfAborted()
    const picture = shown(frame)
    if (larger && picture.width * picture.height > roomToDouble) throw Error('This screen is too large to look closer')
    const clear = darkOnWhite(picture)
    return read(frame, signal, language, await grayPng(larger ? twice(clear) : clear))
  }
}
