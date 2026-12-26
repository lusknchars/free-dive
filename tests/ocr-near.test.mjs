import test from 'node:test'
import assert from 'node:assert/strict'
import { ocrTarget, treeTarget } from '../src/actions.mjs'
import {
  confirmLabel,
  createOcrReader,
  grayscale,
  labelRuns,
  labelsFor,
  nearRect,
  nearZoom,
  paperArea,
  readBoxes,
  readNear,
  readRows,
  verifyOcrClick,
  whitePaper,
  wordPlaces,
} from '../desktop/ocr.mjs'

const signal = new AbortController().signal
const row = (text, x, y, w, h, confidence = 92, line = 1) =>
  [5, 1, 1, 1, line, 1, x, y, w, h, confidence, text].join('\t')
const zero = '1\t1\t0\t0\t0\t0\t0\t0\t'
const tsv = (...rows) => ['level\tpage\tblock\tpar\tline\tword\tleft\ttop\twidth\theight\tconf\ttext', ...rows].join('\n')

// A stand-in for Electron's nativeImage that records the strip it was asked for. `gray` is
// how bright the screen is at a place.
function fakeImages(width = 1440, height = 900, gray = () => 200) {
  // What was cut out first of each picture.
  const seen = {}
  return {
    seen,
    createFromDataURL: () => ({
      ...((seen.crop = seen.resize = undefined), {}),
      getSize: () => ({ width, height }),
      crop(rect) {
        seen.crop ??= rect
        return {
          resize(size) {
            seen.resize ??= size
            return {
              getSize: () => ({ width: size.width, height: size.height }),
              toBitmap() {
                const zoom = size.width / rect.width
                const pixels = Buffer.alloc(size.width * size.height * 4)
                for (let i = 0; i < pixels.length / 4; i++) {
                  const [col, line] = [i % size.width, Math.floor(i / size.width)]
                  pixels.fill(gray(rect.x + Math.floor(col / zoom), rect.y + Math.floor(line / zoom)), i * 4, i * 4 + 4)
                }
                return pixels
              },
            }
          },
        }
      },
    }),
    createFromBitmap(pixels, size) {
      seen.bitmap = { length: pixels.length, ...size, gray: pixels[0] === pixels[1] && pixels[3] === 255 }
      seen.pixels = pixels
      return { toPNG: () => Buffer.from('png') }
    },
  }
}

test('the in-place strip is centered on the approved point and stays on screen', () => {
  assert.deepEqual(nearRect({ x: 263, y: 238 }, 'Title', 1440, 900), { x: 276, y: 194, width: 206, height: 40 })
  assert.deepEqual(nearRect({ x: 0, y: 1000 }, 'Title', 1440, 900), { x: 0, y: 860, width: 206, height: 40 })
  assert.deepEqual(nearRect({ x: 500, y: 500 }, 'A much longer label', 300, 30), { x: 0, y: 0, width: 300, height: 30 })
})

test('label runs match whole words on one line, never parts of words or weak reads', () => {
  const read = tsv(row('|', 10, 40, 6, 40), row('Title', 263, 41, 90, 40), row('Subtitle', 263, 100, 140, 40, 92, 2))
  assert.deepEqual(labelRuns(read, 'title'), [{ left: 263, top: 41, right: 353, bottom: 81 }])
  assert.deepEqual(labelRuns(tsv(row('Save', 0, 0, 40, 20), row('draft', 50, 2, 40, 20)), 'Save  draft'), [
    { left: 0, top: 0, right: 90, bottom: 22 },
  ])
  assert.deepEqual(labelRuns(tsv(row('Save', 0, 0, 40, 20), row('draft', 50, 2, 40, 20, 92, 2)), 'Save draft'), [])
  assert.deepEqual(labelRuns(tsv(row('Title', 263, 41, 90, 40, 30)), 'Title'), [])
})

test('the strip may show the dots, the icon and the lost space of a name', () => {
  const runs = (label, ...rows) => labelRuns(tsv(...rows), label).map((o) => [o.left, o.right])
  const save = row('Save', 100, 40, 72, 22)
  const dots = row('As...', 182, 40, 60, 22)
  assert.deepEqual(runs('Save As', save, dots), [[100, 242]])
  assert.deepEqual(runs('Save', save, dots), [])
  // The very same name counts more than one with dots.
  const same = [row('Save', 100, 90, 72, 22, 92, 2), row('As', 182, 90, 30, 22, 92, 2)]
  assert.deepEqual(runs('Save As', save, dots, ...same), [[100, 212]])
  // Each look can take the same icon for another sign. The name is there once.
  assert.deepEqual(runs('@ Forms', row('©', 100, 40, 22, 22), row('Forms', 132, 40, 90, 22)), [[132, 222]])
  assert.deepEqual(runs('Sign up', row('Signup', 100, 40, 110, 22)), [[100, 210]])
  assert.deepEqual(runs('…', row('»', 100, 40, 12, 22)), [])
})

test('gray conversion keeps alpha opaque and channels equal', () => {
  assert.deepEqual([...grayscale(Buffer.from([228, 132, 53, 0, 255, 255, 255, 255]))], [138, 138, 138, 255, 255, 255, 255, 255])
})

test('a hover-highlighted label is confirmed only where it was approved', async () => {
  const images = fakeImages()
  let reads = 0
  const read = async (_png, _s, lang) => {
    reads++
    assert.equal(lang, 'eng')
    return [tsv(row('an', 20, 40, 30, 40), row('Title', 263, 41, 90, 40))]
  }
  const found = await readNear('data:image/jpeg;base64,', 'Title', { x: 263, y: 238 }, signal, 'eng', images, read)
  assert.deepEqual(found, { x: 263, y: 238 })
  assert.equal(reads, 1)
  assert.deepEqual(images.seen.crop, { x: 276, y: 194, width: 206, height: 40 })
  assert.deepEqual(images.seen.resize, { width: 206 * nearZoom, height: 40 * nearZoom, quality: 'best' })
  assert.equal(images.seen.bitmap.gray, true)
})

test('the in-place read never redirects, guesses or accepts duplicates', async () => {
  const at = (...rows) => async () => [tsv(...rows)]
  const near = { x: 263, y: 238 }
  // Same word, but well away from the approved point.
  assert.equal(await readNear('', 'Title', near, signal, 'eng', fakeImages(), at(row('Title', 323, 41, 90, 40))), null)
  assert.equal(await readNear('', 'Title', near, signal, 'eng', fakeImages(), at(row('Titles', 263, 41, 90, 40))), null)
  for (const bad of [null, { x: NaN, y: 1 }, { x: 1200, y: 1 }, { x: '263', y: 238 }])
    assert.equal(await readNear('', 'Title', bad, signal, 'eng', fakeImages(), at(row('Title', 263, 41, 90, 40))), null)
  const twice = at(row('Title', 263, 41, 90, 40), row('Title', 264, 41, 90, 40, 92, 2))
  await assert.rejects(readNear('', 'Title', near, signal, 'eng', fakeImages(), twice), /多个/)
  // The strip read as a block counts when the strip read as one line has no label.
  const miss = async () => [tsv(), tsv()]
  const block = async () => [tsv(), tsv(row('Title', 263, 41, 90, 40))]
  assert.equal(await readNear('', 'Title', near, signal, 'eng', fakeImages(), miss), null)
  assert.deepEqual(await readNear('', 'Title', near, signal, 'eng', fakeImages(), block), near)
  const stopped = new AbortController()
  stopped.abort()
  await assert.rejects(readNear('', 'Title', near, stopped.signal, 'eng', fakeImages(), miss))
})

test('a label that became a part of a longer name is not confirmed', async () => {
  const near = { x: 263, y: 238 }
  const read = (...rows) =>
    readNear('', 'Save', near, signal, 'eng', fakeImages(), async () => [tsv(...rows)], 2)
  // At twice the size, 206 × 40 pixels around the point are 412 × 80.
  const save = row('Save', 170, 30, 72, 22)
  assert.deepEqual(await read(save), near)
  assert.equal(await read(row('Don’t', 85, 30, 74, 22), save), null)
  assert.equal(await read(save, row('as…', 252, 30, 50, 22)), null)
  // The next menu name is further away than a space, and an icon has no letters.
  assert.deepEqual(await read(row('Edit', 60, 30, 60, 22), save, row('View', 290, 30, 70, 22)), near)
  assert.deepEqual(await read(row('»', 150, 30, 10, 22), save), near)
})

test('a name in a narrow menu bar is confirmed at its place, a word of a longer name is not', () => {
  // The menu bar of Mousepad on Ubuntu, at three times the size.
  const bar = tsv(row('File', 33, 84, 99, 48), row('Edit', 189, 84, 117, 48), row('Sea', 360, 84, 102, 48))
  assert.deepEqual(labelRuns(bar, 'File'), [{ left: 33, top: 84, right: 132, bottom: 132 }])
  assert.deepEqual(labelRuns(bar, 'Edit'), [{ left: 189, top: 84, right: 306, bottom: 132 }])
  // Typewriter fonts have wide spaces.
  const button = tsv(row('Don’t', 300, 120, 105, 27), row('Save', 432, 120, 84, 27))
  assert.deepEqual(labelRuns(button, 'Save'), [])
  assert.equal(labelRuns(button, 'Don’t Save').length, 1)
})

test('the rows around a place are read once more, by themselves', async () => {
  const labels = [
    { text: 'br', x: 118, y: 501, width: 20, height: 18 },
    { text: 'Help', x: 500, y: 40, width: 40, height: 20 },
  ]
  // 260 of the 1000 rows of this picture, at three times the size.
  const page = '1\t1\t0\t0\t0\t0\t0\t0\t3000\t780\t-1\t'
  const rows = [
    row('half', 300, 0, 120, 30),
    row('-', 300, 385, 15, 10, 92, 2),
    row('bread', 330, 360, 150, 60, 92, 2),
    row('File', 300, 600, 99, 48, 92, 3),
    row('Edit', 456, 600, 117, 48, 92, 3),
  ]
  const images = fakeImages(1000, 1000)
  const asked = []
  const read = async (_png, _s, language) => (asked.push(language), [tsv(page), tsv(page, ...rows)])
  const near = { x: 130, y: 500 }
  const found = await readRows('', near, labels, signal, 'eng', images, read)
  assert.deepEqual(asked, ['eng'])
  assert.deepEqual(images.seen.crop, { x: 0, y: 370, width: 1000, height: 260 })
  assert.deepEqual(images.seen.resize, { width: 3000, height: 780, quality: 'best' })
  // Places of the whole picture again. A row that is cut at the edge does not count.
  assert.deepEqual(
    found.map(({ text, x, y, width, height }) => [text, x, y, width, height]),
    [
      ['- bread', 130, 500, 60, 20],
      ['File Edit', 146, 578, 91, 16],
      ['Help', 500, 40, 40, 20],
    ],
  )
  assert.deepEqual(wordPlaces(found[0]), [
    { text: '-', left: 100, right: 105 },
    { text: 'bread', left: 110, right: 160 },
  ])
  assert.deepEqual(
    found[1].names.map(({ text, y }) => [text, y]),
    [
      ['File', 578],
      ['Edit', 578],
    ],
  )

  // At the edges of the screen, and on a screen that is smaller than this part.
  for (const [y, height, top, rows] of [
    [0, 1000, 0, 260],
    [1000, 1000, 740, 260],
    [500, 200, 0, 200],
  ]) {
    const images = fakeImages(1000, height)
    await readRows('', { x: 0, y }, labels, signal, 'eng', images, read)
    assert.deepEqual(images.seen.crop, { x: 0, y: top, width: 1000, height: rows })
  }
  // Without a place there is nothing to look at.
  for (const bad of [undefined, null, {}, { x: NaN, y: 1 }, { x: 1200, y: 1 }])
    assert.equal(await readRows('', bad, labels, signal, 'eng', fakeImages(), read), labels)
  assert.equal(asked.length, 4)

  // The Mac's reader sees the short rows of a list only at twice the size.
  const own = async () => [tsv('1\t1\t0\t0\t0\t0\t0\t0\t2000\t520\t-1\troughly', row('- milk', 200, 240, 100, 40))]
  const twice = fakeImages(1000, 1000)
  const [milk] = await readRows('', near, labels, signal, 'eng', twice, own, 2)
  assert.deepEqual(twice.seen.resize, { width: 2000, height: 520, quality: 'best' })
  assert.deepEqual([milk.text, milk.x, milk.y, milk.width, milk.height], ['- milk', 125, 500, 50, 20])

  // Only the dash was found this time. That is no reason to forget the words of its row.
  const whole = readBoxes(tsv(`${zero}1000\t1000\t-1\t`, row('- guitar', 100, 490, 100, 20)))
  const dash = async () => [tsv(`${zero}3000\t780\t-1\t`, row('-', 300, 360, 24, 60))]
  const kept = await readRows('', near, whole, signal, 'eng', fakeImages(1000, 1000), dash)
  assert.deepEqual(kept.map(({ text }) => text), ['- guitar'])
})

test('the paper around a place becomes white and its letters dark', () => {
  // A window of 200 × 100 with one letter in it, in a screen of another gray.
  const paint = (desktop, paper, letter) => {
    const pixels = Buffer.alloc(300 * 200 * 4, 255)
    for (let y = 0; y < 200; y++)
      for (let x = 0; x < 300; x++) {
        const inside = x >= 50 && x < 250 && y >= 50 && y < 150
        const v = !inside ? desktop : x >= 90 && x < 96 && y >= 80 && y < 100 ? letter : paper
        pixels.fill(v, (y * 300 + x) * 4, (y * 300 + x) * 4 + 3)
      }
    whitePaper(pixels, { width: 300, height: 200 }, { x: 150, y: 100 })
    return [[5, 5], [60, 60], [92, 90]].map(([x, y]) => pixels[(y * 300 + x) * 4])
  }
  const [black, paper, letter] = paint(0, 240, 30)
  assert.ok(black === 0 && paper > 245 && letter < 40, [black, paper, letter].join())
  // Light letters on dark paper, on a bright desktop.
  const [bright, dark, light] = paint(255, 30, 220)
  assert.ok(bright === 0 && dark > 245 && light < 45, [bright, dark, light].join())
})

// A light window from 100 to 600, with letters in it and one row that is selected, next to a
// dark one from 620 to 960.
const twoWindows = (x, y) => {
  if (x >= 620 && x < 960) return y % 24 < 8 && x % 5 < 2 ? 210 : 16
  if (x < 100 || x >= 600) return 110
  if (y >= 520 && y < 544) return x % 7 < 2 ? 250 : 90
  return y % 24 < 8 && x < 300 && x % 5 < 2 ? 40 : 250
}

test('the paper around a place ends where another window begins, and not at a selected row', () => {
  const [width, height] = [1000, 260]
  const pixels = Buffer.alloc(width * height * 4, 255)
  for (let i = 0; i < width * height; i++)
    pixels.fill(twoWindows(i % width, 400 + Math.floor(i / width)), i * 4, i * 4 + 3)
  const light = paperArea(pixels, { width, height }, { x: 200, y: 130 })
  assert.deepEqual([light.left, light.right, light.top, light.bottom], [100, 600, 0, 260])
  const dark = paperArea(pixels, { width, height }, { x: 800, y: 130 })
  assert.deepEqual([dark.left, dark.right], [620, 960])
  assert.ok(light.paper > 245 && dark.paper < 30, `${light.paper} ${dark.paper}`)
  // Only this window stays, with dark letters on white. The rest is empty paper.
  whitePaper(pixels, { width, height }, { x: 200, y: 130 }, light)
  const at = (x, y) => pixels[((y - 400) * width + x) * 4]
  assert.deepEqual([at(40, 408), at(800, 412), at(620, 408)], [255, 255, 255])
  assert.ok(at(100, 408) < 60 && at(103, 408) > 245, `${at(100, 408)} ${at(103, 408)}`)
})

test('rows of another window are marked, also when the system has read the whole screen', async () => {
  const label = (text, x, y) => ({ text, x, y, width: 60, height: 20 })
  const labels = () => [label('- tent', 150, 500), label('- tent', 700, 500), label('Help', 500, 40)]
  const near = { x: 160, y: 500 }
  // A system reader is not asked twice.
  const read = labels()
  const images = fakeImages(1000, 1000, twoWindows)
  const first = await readRows('', near, read, signal, 'eng', images, null)
  assert.deepEqual(first.map(({ aside }) => aside), [false, true, false])
  assert.equal(images.seen.bitmap, undefined)
  // A look at the other window does not change what this one says.
  const second = await readRows('', { x: 800, y: 500 }, read, signal, 'eng', images, null)
  assert.deepEqual(second.map(({ aside }) => aside), [true, false, true])
  assert.deepEqual(first.map(({ aside }) => aside), [false, true, false])
  // Tesseract gets a picture of this window alone, and the other rows keep their mark.
  const empty = async () => [tsv('1\t1\t0\t0\t0\t0\t0\t0\t3000\t780\t-1\t')]
  const found = await readRows('', near, labels(), signal, 'eng', images, empty)
  assert.deepEqual(found.map(({ x, aside }) => [x, aside]), [[150, false], [700, true], [500, false]])
})

test('words of two windows at the same height are two labels', async () => {
  const row = (y, words) =>
    ['1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t']
      .concat(words.map(([left, word]) => [5, 1, 1, 1, 1, 1, left, y, 50, 20, 96, word].join('\t')))
      .join('\n')
  const both = [[488, '-'], [548, 'tent'], [622, 'the'], [682, 'log']]
  const read = [row(490, both), row(518, both.slice(0, 2))].flatMap(readBoxes)
  assert.deepEqual(read.map((o) => o.text), ['- tent the log', '- tent'])
  const found = await readRows('', { x: 540, y: 500 }, read, signal, 'eng', fakeImages(1000, 1000, twoWindows), null)
  assert.deepEqual(found.map(({ text, x, width, aside }) => [text, x, width, aside]), [
    ['- tent', 543, 110, false],
    ['the log', 677, 110, true],
    ['- tent', 543, 110, false],
  ])
  assert.deepEqual(wordPlaces(found[1]).map((o) => o.text), ['the', 'log'])
})

test('the edge of a window and the letters behind it are no signs of its rows', async () => {
  // A light window from 101 on in front of a dark one. Each row has its height and the places of its signs.
  const rows = [
    [430, [[107, 112], [115, 117], [130, 170]]],
    [460, [[107, 112], [115, 117], [130, 170]]],
    [490, [[107, 112], [130, 170]]],
    [520, [[107, 109], [110, 114], [115, 117], [130, 170]]],
    [550, [[107, 112], [115, 117], [130, 170]]],
  ]
  const screen = (x, y) => {
    if (x < 101) return x === 100 ? 54 : 12
    const row = rows.find(([top]) => y >= top && y < top + 12)
    return row?.[1].some(([from, to]) => x >= from && x < to) ? 20 : 252
  }
  const words = [
    // The edge looks like a "1", and like a semicolon.
    [430, [99, 117, '15.'], [130, 170, 'tent']],
    // A quote mark of the window behind this one.
    [460, [88, 117, '"6.'], [130, 170, 'eggs']],
    [490, [100, 101.5, ';'], [107, 112, '-'], [130, 170, 'tea']],
    // Here the box of the word only begins too early.
    [520, [99, 117, '10.'], [130, 170, 'milk']],
    [550, [107, 117, '1.'], [130, 170, 'bread']],
  ]
  const read = readBoxes(
    ['1\t1\t0\t0\t0\t0\t0\t0\t10000\t10000\t-1\t']
      .concat(
        words.flatMap(([top, ...row], i) =>
          row.map(([from, to, word], k) =>
            [5, 1, 1, 1, i, k, from * 10, top * 10, (to - from) * 10, 120, 96, word].join('\t'),
          ),
        ),
      )
      .join('\n'),
  )
  const found = await readRows('', { x: 150, y: 490 }, read, signal, 'eng', fakeImages(1000, 1000, screen), null)
  const own = found.filter((o) => !o.aside)
  assert.deepEqual(own.map((o) => o.text), ['5. tent', '6. eggs', '- tea', '10. milk', '1. bread'])
  // The numbers begin where their first letter does, so that no drag begins at the edge.
  assert.deepEqual(own.map((o) => Math.round(wordPlaces(o)[0].left)), [107, 107, 107, 99, 107])
  assert.deepEqual(found.filter((o) => o.aside).map((o) => o.text), ['1', '"', ';'])
})

test('the place of a sign that nobody has read is known', async () => {
  // A title and three rows. In front of the rows stands a star or the number of a list.
  const letters = (left) => [0, 14, 28].map((x) => [left + x, left + x + 10, 0, 20])
  const star = [[100, 108, 2, 10]]
  const number = [[92, 102, 0, 20], [105, 108, 17, 20]]
  const places = async (signs) => {
    const lines = [letters(120), ...signs.map((sign) => [...sign, ...letters(120)])]
    const isInk = (x, y) => ([a, b, c, d]) => x >= a && x < b && y >= c && y < d
    const screen = (x, y) => (lines.some((line, i) => line.some(isInk(x, y - 400 - i * 34))) ? 20 : 250)
    const words = ['list', 'rice', 'salt', 'milk'].map((word, i) => row(word, 120, 400 + i * 34, 38, 20, 92, i + 1))
    const read = readBoxes(tsv('1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t', ...words))
    const found = await readRows('', { x: 130, y: 450 }, read, signal, 'eng', fakeImages(1000, 1000, screen), null)
    assert.deepEqual(found.map(({ text }) => text), ['list', 'rice', 'salt', 'milk'])
    return found.map(({ mark }) => mark && [Math.round(mark.left), Math.round(mark.right)])
  }
  assert.deepEqual(await places([star, star, star]), [undefined, [100, 108], [100, 108], [100, 108]])
  assert.deepEqual(await places([number, number, number]), [undefined, [92, 108], [92, 108], [92, 108]])
  // One row alone makes no list.
  assert.deepEqual(await places([star, [], []]), [undefined, undefined, undefined, undefined])
})

test('the text cursor does not disturb the reading', async () => {
  // Two rows, the letters are blocks. The text cursor stands behind the first one, higher and lower than its
  // letters. The last block of the second row is as thin, but no higher than the other ones.
  const inks = [
    [100, 108, 4, 16], [112, 120, 0, 16], [124, 132, 4, 20], [134, 135, -2, 22],
    [100, 108, 30, 42], [112, 120, 26, 42], [124, 125, 26, 42],
  ]
  const screen = (x, y) => (inks.some(([a, b, c, d]) => x >= a && x < b && y >= 500 + c && y < 500 + d) ? 20 : 250)
  const label = (text, x, y, width) => ({ text, x, y, width, height: 18 })
  const read = [label('dog', 116, 510, 32), label('dol', 112, 534, 26)]
  const images = fakeImages(1000, 1000, screen)
  const empty = async () => [tsv('1\t1\t0\t0\t0\t0\t0\t0\t3000\t780\t-1\t')]
  await readRows('', { x: 116, y: 510 }, read, signal, 'eng', images, empty)
  const { pixels, bitmap, crop } = images.seen
  const zoom = bitmap.width / 1000
  const at = (x, y) => pixels[(Math.floor((y - crop.y + 0.5) * zoom) * bitmap.width + Math.floor((x + 0.5) * zoom)) * 4]
  assert.deepEqual([at(134, 500), at(134, 515), at(134, 521)], [255, 255, 255])
  assert.ok(at(128, 510) < 60 && at(124, 530) < 60 && at(124, 540) < 60, [at(128, 510), at(124, 530), at(124, 540)].join())
  // Where the system has read the whole screen already, the row only gets to know its place.
  const known = await readRows('', { x: 116, y: 510 }, read, signal, 'eng', images, null)
  assert.deepEqual(known.map(({ cursor }) => cursor), [134, undefined])
})

test('rows of a window far below the text are marked, too', async () => {
  // A light window from row 200 to row 640. Its menu is gray. A dark one follows, to the bottom.
  const screen = (x, y) => {
    if (y >= 640) return y % 24 < 8 && x % 5 < 2 ? 210 : 16
    if (y < 200) return y < 170 ? 90 : 225
    return y % 24 < 8 && x < 300 && x % 5 < 2 ? 40 : 250
  }
  const label = (text, y) => ({ text, x: 150, y, width: 60, height: 20 })
  const read = [label('Desktop', 100), label('File', 185), label('- tent', 220), label('- lamp', 600), label('- sent', 900)]
  const found = await readRows('', { x: 160, y: 420 }, read, signal, 'eng', fakeImages(1000, 1000, screen), null)
  assert.deepEqual(found.map(({ aside }) => aside), [true, true, false, false, true])
})

test('the parts of a row that the reader has torn apart are one line again', async () => {
  const row = (text, left, y, words = text.split(' ')) =>
    ['1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t']
      .concat(words.map((word, i) => [5, 1, 1, 1, 1, 1, left + 50 * i, y, 40, 20, 96, word].join('\t')))
      .join('\n')
  const labels = [row('coat', 200, 100), row('- rain', 100, 101), row('- lamp', 100, 140), row('Help', 300, 140)].flatMap(readBoxes)
  const read = await readRows('', { x: 160, y: 110 }, labels, signal, 'eng', fakeImages(1000, 1000, () => 250), null)
  assert.deepEqual(read.map(({ text }) => text), ['- rain coat', '- lamp', 'Help'])
  assert.deepEqual([read[0].x, read[0].width, read[0].y], [170, 140, 111])
  assert.deepEqual(wordPlaces(read[0]).map((o) => [o.text, o.left]), [['-', 100], ['rain', 150], ['coat', 200]])
})

test('a row that the reader has seen before is known again by its picture', async () => {
  // Each letter is a block, and the words differ in how high theirs are.
  const words = { carrots: [20, 12, 8, 8, 14, 18, 9], onions: [9, 9, 16, 9, 9, 9], leek: [20, 9, 9, 18], salt: [9, 11, 20, 16] }
  const page = '1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t'
  const top = (i) => 400 + i * 30
  const look = async (rows, missed, known, { cursor, more = '', misread = {} } = {}) => {
    const ink = (x, y) =>
      rows.some((name, i) => {
        if (y < top(i) || y >= top(i) + 20) return cursor === i && x === 119 && y >= top(i) - 3 && y < top(i) + 24
        if (x >= 100 && x < 108) return y >= top(i) + 9 && y < top(i) + 12
        const letter = Math.floor((x - 120) / 14)
        if (name === more && letter === words[name].length) return (x - 120) % 14 < 10
        return (cursor === i && x === 119) || (x >= 120 && (x - 120) % 14 < 10 && y >= top(i) + 20 - words[name][letter])
      })
    const read = rows.flatMap((name, i) => {
      const own = [row('-', 100, top(i) + 9, 8, 3, 92, i + 1), row(misread[name] ?? name, 120, top(i), words[name].length * 14 - 4, 20, 92, i + 1)]
      return name !== missed ? own : cursor === i ? [row('1', 119, top(i) - 3, 2, 27, 92, i + 1)] : []
    })
    const images = fakeImages(1000, 1000, (x, y) => (ink(x, y) ? 20 : 250))
    return readRows('', { x: 130, y: 460 }, readBoxes(tsv(page, ...read)), signal, 'eng', images, null, 3, known)
  }
  const texts = (found) => found.map(({ text }) => text)
  const known = []
  const before = await look(['carrots', 'onions', 'leek', 'salt'], '', known)
  assert.deepEqual(texts(before), ['- carrots', '- onions', '- leek', '- salt'])
  const after = ['carrots', 'leek', 'salt']
  assert.deepEqual(texts(await look(after, 'leek', undefined)), ['- carrots', '- salt'])
  for (const cursor of [undefined, 1]) {
    const found = await look(after, 'leek', known, { cursor })
    assert.deepEqual(texts(found), ['- carrots', '- leek', '- salt'])
    assert.deepEqual([found[1].y, found[1].x, found[1].width], [440, before[2].x, before[2].width])
    assert.deepEqual(wordPlaces(found[1]), wordPlaces(before[2]))
  }
  // Not where its word has got one more letter, and not if another task has seen it.
  assert.deepEqual(texts(await look(after, 'leek', known, { more: 'leek' })), ['- carrots', '- salt'])
  assert.deepEqual(texts(await look(after, 'leek', [])), ['- carrots', '- salt'])
  // A row that was once misread with a letter more is read again, and only a part of it does not count.
  const wrong = []
  assert.deepEqual(texts(await look(after, '', wrong, { misread: { leek: 'lleek' } })), ['- carrots', '- lleek', '- salt'])
  assert.deepEqual(texts(await look(after, '', wrong)), ['- carrots', '- leek', '- salt'])
  assert.deepEqual(texts(await look(after, '', known, { misread: { leek: 'l' } })), ['- carrots', '- leek', '- salt'])
})

test('the words of a row in a typewriter font are one line again, but not its number or a second column', async () => {
  // Each letter is 10 wide and each row 10 high, so a space is wider than the row is high.
  const label = (words, y) =>
    readBoxes(
      ['1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t']
        .concat(words.map(([word, left]) => [5, 1, 1, 1, 1, 1, left, y, 10 * word.length, 10, 90, word].join('\t')))
        .join('\n'),
    )
  const labels = [
    label([['-', 100], ['tooth', 113]], 100),
    label([['brush', 176]], 100),
    label([['tent', 100]], 130),
    label([['two', 162]], 130),
    label([['4.', 100]], 160),
    label([['tea', 133]], 160),
  ].flat()
  const read = await readRows('', { x: 160, y: 110 }, labels, signal, 'eng', fakeImages(1000, 1000, () => 250), null)
  assert.deepEqual(read.map(({ text }) => text), ['- tooth brush', 'tent', 'two', '4.', 'tea'])
  assert.deepEqual(wordPlaces(read[0]).map((o) => [o.text, o.left]), [['-', 100], ['tooth', 113], ['brush', 176]])
})

test('a dash that the reader has missed is found on the picture', async () => {
  // Rows of a list: where the ink stands in each, from left to right. A block is a letter.
  const letters = (left) => [0, 14, 28].map((x) => [left + x, left + x + 10, 0, 20])
  const lines = [
    [...letters(100)],
    [[100, 108, 9, 12], ...letters(120)],
    [[100, 108, 9, 12], ...letters(120)],
    [[92, 94, -4, 26], [100, 108, 9, 12], ...letters(120)],
    // No list: a line under the words, an equals sign, and words with a dash between them.
    [[100, 108, 18, 21], ...letters(120)],
    [[100, 108, 5, 8], [100, 108, 12, 15], ...letters(120)],
    [...letters(56), [104, 110, 9, 12], ...letters(120)],
  ]
  const ink = (x, y) =>
    lines.some((line, i) => line.some(([a, b, c, d]) => x >= a && x < b && y >= 400 + i * 34 + c && y < 400 + i * 34 + d))
  const rows = [
    row('list', 100, 400, 38, 20),
    row('rice', 120, 434, 38, 20, 92, 2),
    // Of this dash the reader has made a label of its own.
    row('-', 100, 477, 8, 3, 92, 3),
    row('salt', 120, 468, 38, 20, 92, 4),
    row('milk', 120, 502, 38, 20, 92, 5),
    row('one', 120, 536, 38, 20, 92, 6),
    row('two', 120, 570, 38, 20, 92, 7),
    row('left', 56, 604, 38, 20, 92, 8),
    row('right', 120, 604, 38, 20, 92, 9),
  ]
  const page = '1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t'
  const near = { x: 130, y: 500 }
  for (const [paper, letter] of [[255, 20], [30, 220]]) {
    const read = readBoxes(tsv(page, ...rows))
    const images = fakeImages(1000, 1000, (x, y) => (ink(x, y) ? letter : paper))
    const found = await readRows('', near, read, signal, 'eng', images, null)
    const texts = found.map(({ text }) => text)
    assert.deepEqual(texts.filter((text) => /list|rice|salt|milk|one|two|-$/.test(text)), ['list', '- rice', '- salt', '- milk', 'one', 'two'])
    assert.ok(texts.every((text) => !/- right/.test(text)), texts.join())
    const rice = found.find(({ text }) => text === '- rice')
    assert.deepEqual([rice.x, rice.y, rice.width], [129, 444, 58])
    assert.deepEqual(wordPlaces(rice), [{ text: '-', left: 100, right: 108 }, { text: 'rice', left: 120, right: 158 }])
    // What the reader has said stays as it was for the next question.
    assert.equal(read.find(({ text }) => /rice/.test(text)).text, 'rice')
  }
})

test('a row that the reader has missed leaves a mark on the row below it, an empty row does not', async () => {
  const letters = (left) => [0, 14, 28].map((x) => [left + x, left + x + 10, 0, 20])
  const dash = [100, 108, 9, 12]
  // The third row has letters and nobody has read them. The fifth one is empty, and in the seventh is only a line.
  const missed = [dash, ...letters(120)]
  const lines = [letters(100), [dash, ...letters(120)], missed, [dash, ...letters(120)], [], letters(100), [[100, 400, 9, 11]], letters(100)]
  const isInk = (lines) => (x, y) =>
    lines.some((line, i) => line.some(([a, b, c, d]) => x >= a && x < b && y >= 400 + i * 34 + c && y < 400 + i * 34 + d))
  const page = '1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t'
  const near = { x: 130, y: 500 }
  const marked = (labels) => labels.filter((label) => label.unread).map(({ text }) => text)
  for (const [paper, letter] of [[255, 20], [30, 220]]) {
    const read = readBoxes(
      tsv(
        page,
        row('list', 100, 400, 38, 20),
        row('milk', 120, 434, 38, 20, 92, 2),
        row('bread', 120, 502, 38, 20, 92, 3),
        row('one', 100, 570, 38, 20, 92, 4),
        row('two', 100, 638, 38, 20, 92, 5),
      ),
    )
    const look = (labels, lines) =>
      readRows('', near, labels, signal, 'eng', fakeImages(1000, 1000, (x, y) => (isInk(lines)(x, y) ? letter : paper)), null)
    const first = await look(read, lines)
    assert.deepEqual(first.map(({ text }) => text), ['list', '- milk', '- bread', 'one', 'two'])
    assert.deepEqual(marked(first), ['- bread'])
    // The mark goes away with the row.
    assert.deepEqual(marked(await look(first, lines.with(2, []))), [])
  }
})

// A screen with one name on it, and everything that was read from it.
function screenWith(first, others = first) {
  const read = []
  const box = (text, x) => ({ text, x, y: 238, width: 40, height: 20 })
  const boxes = (names) => Object.entries(names).map(([text, x]) => box(text, x))
  const ocr = createOcrReader(async (frame) => (read.push('screen ' + frame), boxes(first)))
  const more = async (frame) => (read.push('other ' + frame), boxes(others))
  const strip = (name) => async () => (read.push('strip'), [tsv(row(name, 263, 41, 90, 40))])
  const near = { x: 263, y: 238 }
  const confirm = (frame, { inStrip = 'Title', label = 'Title', ...rest } = {}) =>
    confirmLabel({ label, gesture: 'click' }, near, frame, signal, 'eng', {
      ocr,
      more,
      strip: strip(inStrip),
      nativeImage: fakeImages(),
      ...rest,
    })
  return { ocr, more, confirm, read, taken: () => read.splice(0) }
}
const seen = ({ name, x, y, [ocrTarget]: text }) => [name, x, y, text]

test('a screen that has not changed is not read again before the click, a changed one only near the pointer', async () => {
  const { ocr, confirm, taken } = screenWith({ Title: 263, Subtitle: 600 })
  await ocr.scan('one', signal, 'eng')
  assert.deepEqual(taken(), ['screen one'])
  assert.deepEqual(seen(await confirm('one')), ['click', 263, 238, 'Title'])
  assert.deepEqual(taken(), [])
  assert.deepEqual(seen(await confirm('two')), ['click', 263, 238, 'Title'])
  assert.deepEqual(taken(), ['strip'])
  // The strip does not show it: read the whole screen.
  assert.deepEqual(seen(await confirm('two', { inStrip: 'Styles' })), ['click', 263, 238, 'Title'])
  assert.deepEqual(taken(), ['strip', 'screen two'])
})

test('a name that is gone, or is there twice, is not confirmed', async () => {
  const gone = screenWith({ Styles: 263 })
  await assert.rejects(gone.confirm('one', { inStrip: 'Styles' }), /未找到/)
  assert.deepEqual(gone.taken(), ['strip', 'screen one', 'other one'])
  await assert.rejects(gone.confirm('two', { inStrip: 'Styles', more: null }), /未找到/)
  assert.deepEqual(gone.taken(), ['strip', 'screen two'])

  const twice = screenWith({ Title: 263, title: 700 })
  await twice.ocr.scan('one', signal, 'eng')
  await assert.rejects(twice.confirm('one'), /多个/)
})

test('a name that only the other reader has seen is confirmed too', async () => {
  const { ocr, more, confirm, taken } = screenWith({ Styles: 100 }, { Styles: 100, Title: 263 })
  const find = (label, options) => labelsFor(label, 'one', signal, 'eng', { ocr, ...options })
  assert.equal((await find('Title')).length, 1)
  assert.equal((await find('Styles', { more })).length, 1)
  assert.deepEqual(taken(), ['screen one'])
  assert.equal((await find('Title', { more })).length, 2)
  assert.deepEqual(taken(), ['other one'])
  // The screen is the same, but its reading lacks the name. Look at the strip.
  assert.deepEqual(seen(await confirm('one')), ['click', 263, 238, 'Title'])
  assert.deepEqual(taken(), ['strip'])
  assert.deepEqual(seen(await confirm('one', { inStrip: 'x' })), ['click', 263, 238, 'Title'])
  assert.deepEqual(taken(), ['strip', 'other one'])

  // No Tesseract on this Mac: what the first reader has seen counts.
  const none = async () => Promise.reject(Error('no Tesseract'))
  assert.deepEqual(await find('Title', { more: none }), await find('Title'))
  taken()
  // Windows has several more looks. The next one is only taken when the name is still missing.
  assert.equal((await find('Title', { more: [none, more, more] })).length, 2)
  assert.deepEqual(taken(), ['other one'])
  const stop = new AbortController()
  const stopped = async () => (stop.abort(), Promise.reject(Error('killed')))
  await assert.rejects(labelsFor('Title', 'one', stop.signal, 'eng', { ocr, more: stopped }), { name: 'AbortError' })
})

test('the post-hover check hands the host the approved point and still rejects a move', async () => {
  const a = { name: 'click', x: 263, y: 238, [ocrTarget]: 'Title' }
  const calls = []
  await verifyOcrClick(a, async (command, _signal, near) => (calls.push([command, near]), { x: 264, y: 237 }), signal)
  assert.deepEqual(calls, [[{ label: 'Title', gesture: 'click', tree: false }, { x: 263, y: 238 }]])
  await assert.rejects(verifyOcrClick(a, async () => ({ x: 270, y: 238 }), signal), /已移动/)
  // A control found in the accessibility tree is checked there again.
  calls.length = 0
  await verifyOcrClick({ ...a, [treeTarget]: true }, async (command) => (calls.push(command), a), signal)
  assert.deepEqual(calls, [{ label: 'Title', gesture: 'click', tree: true }])
})
