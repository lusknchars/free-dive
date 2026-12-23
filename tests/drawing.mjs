// Drawn screens for the tests of place.mjs and step-check.mjs.

// A plain picture of a part of the screen, with rectangles on it:
// [left, top, width, height, shade].
export function drawing(parts, { x = 240, y = 80, paper = 250, ...rest } = {}) {
  const width = 480,
    height = 160
  const bytes = Buffer.alloc(width * height * 4, paper)
  for (const [left, top, w, h, shade] of parts)
    for (let row = top; row < top + h; row++)
      bytes.fill(shade, (row * width + left) * 4, (row * width + left + w) * 4)
  return { bytes, width, height, scale: 1, x, y, edge: {}, hidden: [], ...rest }
}

// Letters are thin bars, 8 pixels apart and 10 high.
export const letters = (text, left, top, shade = 20) =>
  [...text].flatMap((c, i) => (c === ' ' ? [] : [[left + i * 8, top, 4, 10, shade]]))
export const box = (text, left, top) => ({
  text,
  left,
  right: left + text.length * 8 - 4,
  top,
  bottom: top + 10,
})

// A reader that knows every word of the drawing. In the picture of the control
// alone, it finds only those that are still in it.
export function reader(picture, boxes) {
  return async (bytes) =>
    boxes.filter((o) => {
      if (bytes === picture.bytes) return true
      const p = (Math.round((o.top + o.bottom) / 2) * picture.width + Math.round(o.left) + 1) * 4
      return bytes[p] < 128
    })
}
