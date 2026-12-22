import test from 'node:test'
import assert from 'node:assert/strict'
import { ocrTarget, treeTarget } from '../src/actions.mjs'
import { grayscale, labelRuns, nearRect, nearZoom, readNear, verifyOcrClick } from '../desktop/ocr.mjs'

const signal = new AbortController().signal
const row = (text, x, y, w, h, confidence = 92, line = 1) =>
  [5, 1, 1, 1, line, 1, x, y, w, h, confidence, text].join('\t')
const tsv = (...rows) => ['level\tpage\tblock\tpar\tline\tword\tleft\ttop\twidth\theight\tconf\ttext', ...rows].join('\n')

// A stand-in for Electron's nativeImage that records the strip it was asked for.
function fakeImages(width = 1440, height = 900) {
  const seen = {}
  return {
    seen,
    createFromDataURL: () => ({
      getSize: () => ({ width, height }),
      crop(rect) {
        seen.crop = rect
        return {
          resize(size) {
            seen.resize = size
            return {
              getSize: () => ({ width: size.width, height: size.height }),
              toBitmap: () => Buffer.alloc(size.width * size.height * 4, 200),
            }
          },
        }
      },
    }),
    createFromBitmap(pixels, size) {
      seen.bitmap = { length: pixels.length, ...size, gray: pixels[0] === pixels[1] && pixels[3] === 255 }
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
