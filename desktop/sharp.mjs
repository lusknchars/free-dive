// The picture for Tesseract, and for a second look of Windows. Both read small letters far
// better when the screen is not made smaller first, and when all letters are dark on white.
// Light letters on a blue button or a dark window beside a light one are often lost otherwise.
import { promisify } from 'node:util'
import { crc32, deflate } from 'node:zlib'
import { recognize } from './ocr.mjs'

const pack = promisify(deflate)
// All in points of the screen. A flat square of this size is no part of a letter, and
// neither is a flat line of this length: the edge above the words in a low bar, or a rule
// across the page. A letter is not farther from its paper than the third one.
const square = 10
const line = 60
const reach = 64

// Whatever is flat and has room for one of them is paper: a page, a button, a dark
// window. Soft steps from one pixel to the next do not end it.
function paperIn(gray, width, scale) {
  const near = (i, j) => Math.abs(gray[i] - gray[j]) <= 2
  const size = gray.length
  const side = Math.round(square * scale)
  const squares = new Uint8Array(size) // The largest one that ends at this pixel.
  const paper = new Uint8Array(size)
  const queue = new Int32Array(size)
  let end = 0
  const add = (i) => {
    paper[i] = 1
    queue[end++] = i
  }
  let run = 0
  for (let i = width; i < size; i++) {
    run = i % width && near(i, i - 1) ? run + 1 : 0
    if (run && near(i, i - width))
      squares[i] = Math.min(squares[i - 1], squares[i - width], squares[i - width - 1], side) + 1
    if (paper[i] || (squares[i] < side && run < line * scale)) continue
    add(i)
    while (end) {
      const at = queue[--end]
      const col = at % width
      if (col && !paper[at - 1] && near(at, at - 1)) add(at - 1)
      if (col < width - 1 && !paper[at + 1] && near(at, at + 1)) add(at + 1)
      if (at >= width && !paper[at - width] && near(at, at - width)) add(at - width)
      if (at + width < size && !paper[at + width] && near(at, at + width)) add(at + width)
    }
  }
  return paper
}

// The plain average of the three colors.
export function grayOf(pixels) {
  const gray = new Uint8Array(pixels.length / 4)
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) gray[i] = (pixels[p] + pixels[p + 1] + pixels[p + 2] + 1) / 3
  return gray
}

// Paper gets white. Whatever differs from the paper on its left and on its right gets dark,
// no matter in which direction. The middle of a photo has only the paper above it. `scale`
// is how many pixels a point of the screen has.
export function darkOnWhite({ pixels, width, height, scale = 1 }) {
  const gray = grayOf(pixels)
  const paper = paperIn(gray, width, scale)
  const far = reach * scale
  const ink = (v, on) => {
    const contrast = Math.max(0, Math.abs(v - on) - 6)
    return 255 - Math.min(255, Math.round((contrast * 255) / Math.max(on, 255 - on)))
  }
  const out = new Uint8Array(gray.length).fill(255)
  const above = new Int16Array(width).fill(-1)
  for (let start = 0; start < gray.length; start += width) {
    for (let x = 0; x < width; x++) {
      if (paper[start + x]) {
        above[x] = gray[start + x]
        continue
      }
      const from = x
      while (x + 1 < width && !paper[start + x + 1]) x++
      const left = from ? gray[start + from - 1] : -1
      const right = x + 1 < width ? gray[start + x + 1] : -1
      for (let c = from; c <= x; c++) {
        const v = gray[start + c]
        const a = left >= 0 && c - from < far ? ink(v, left) : -1
        const b = right >= 0 && x - c < far ? ink(v, right) : -1
        if (a >= 0 || b >= 0) above[c] = a > b ? left : right
        out[start + c] = above[c] < 0 ? v : ink(v, above[c])
      }
    }
  }
  return { gray: out, width, height }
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

// Twice as large, with crisp edges (Catmull-Rom): how much each of the four nearest pixels
// counts, the farthest one first. Windows finds more names of small letters in it than in
// the soft one.
const crisp = [-0.0234375, 0.2265625, 0.8671875, -0.0703125]
export function twiceCrisp({ gray, width, height }) {
  const [a, b, c, d] = crisp
  const out = new Uint8ClampedArray(width * height * 4)
  const row = new Float32Array(width + 4) // Two more pixels at each end, like the last one.
  const at = (y) => Math.min(height - 1, Math.max(0, y)) * width
  for (let y = 0, o = 0; y < height * 2; y++) {
    const [here, to] = [y >> 1, y & 1 ? 1 : -1]
    const [p, q, r, s] = [at(here + 2 * to), at(here + to), at(here), at(here - to)]
    for (let x = 0; x < width; x++) row[x + 2] = gray[p + x] * a + gray[q + x] * b + gray[r + x] * c + gray[s + x] * d
    row.fill(row[2], 0, 2).fill(row[width + 1], width + 2)
    for (let x = 2; x < width + 2; x++) {
      out[o++] = row[x - 2] * a + row[x - 1] * b + row[x] * c + row[x + 1] * d
      out[o++] = row[x + 2] * a + row[x + 1] * b + row[x] * c + row[x - 1] * d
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

// Tesseract can lose a name that stands in a drawn frame, as on a button that lights up under
// the pointer. Such a frame is much wider than high, so a sign like 国 stays whole. All of its
// ink is near its own edge, also with round ends, and there is other ink inside. The end of
// the strip can cut it off. Of a frame that is higher than the strip, only its sides are left.
const lowest = 16
const side = 12
const dark = 200

export function withoutFrames({ gray, width, height }) {
  const out = gray.slice()
  const seen = new Uint8Array(gray.length)
  const shapes = []
  const place = (i) => [i % width, Math.floor(i / width)]
  const around = (i) => {
    const [x, y] = place(i)
    const found = []
    for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++)
      for (let c = Math.max(0, x - 1); c <= Math.min(width - 1, x + 1); c++) found.push(row * width + c)
    return found
  }
  for (let start = 0; start < gray.length; start++) {
    if (seen[start] || gray[start] >= dark) continue
    const shape = { ink: [start], left: width, right: 0, top: height, bottom: 0 }
    shapes.push(shape)
    seen[start] = 1
    for (const i of shape.ink) {
      const [x, y] = place(i)
      shape.left = Math.min(shape.left, x)
      shape.right = Math.max(shape.right, x)
      shape.top = Math.min(shape.top, y)
      shape.bottom = Math.max(shape.bottom, y)
      for (const next of around(i)) {
        if (seen[next] || gray[next] >= dark) continue
        seen[next] = 1
        shape.ink.push(next)
      }
    }
  }
  for (const { ink, left, right, top, bottom } of shapes) {
    const wide = right - left + 1
    const high = bottom - top + 1
    const rim = 3 + high * 0.15
    const inner = ([x, y]) => x > left + rim && x < right - rim && y > top + rim && y < bottom - rim
    const framed = () =>
      high >= lowest &&
      wide >= high * 1.5 &&
      !ink.some((i) => inner(place(i))) &&
      shapes.some((o) => o.left > left && o.right < right && o.top > top && o.bottom < bottom)
    if (!(high > height * 0.8 && wide <= side) && !framed()) continue
    for (const i of ink) for (const near of around(i)) out[near] = 255 // With its soft edge.
  }
  return { gray: out, width, height }
}

// Stands in for Electron's `nativeImage` where the strip under the pointer is read, right
// before a click. So a name on a highlighted button is found again in its place.
export const clearImages = (nativeImage, shown) => ({
  createFromDataURL(frame) {
    const { gray, width, height } = darkOnWhite(shown(frame))
    return {
      getSize: () => ({ width, height }),
      crop(part) {
        const strip = new Uint8Array(part.width * part.height)
        for (let y = 0; y < part.height; y++) {
          const from = (part.y + y) * width + part.x
          strip.set(gray.subarray(from, from + part.width), y * part.width)
        }
        const clear = withoutFrames({ ...part, gray: strip }).gray
        const pixels = Buffer.alloc(clear.length * 4, 255)
        for (let i = 0, p = 0; i < clear.length; i++, p += 4) pixels[p] = pixels[p + 1] = pixels[p + 2] = clear[i]
        return nativeImage.createFromBitmap(pixels, { width: part.width, height: part.height })
      },
    }
  },
  createFromBitmap: (pixels, size) => nativeImage.createFromBitmap(pixels, size),
})

// Beyond this, a picture that is twice as large takes too long.
export const roomToDouble = 2560 * 1600

// Reads a whole screen. `shown` gives the pixels of a picture, as sharp as they are there.
// With `larger`, small letters are read that the first look has missed, in about twice the time.
export function sharpReader(shown, { larger = false, read = recognize } = {}) {
  return async (frame, signal, language, scale) => {
    signal.throwIfAborted()
    const picture = { ...shown(frame), ...(scale && { scale }) }
    if (larger && picture.width * picture.height > roomToDouble) throw Error('This screen is too large to look closer')
    const clear = darkOnWhite(picture)
    return read(frame, signal, language, await grayPng(larger ? twice(clear) : clear))
  }
}
