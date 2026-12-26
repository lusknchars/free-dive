import test from 'node:test'
import assert from 'node:assert/strict'
import {
  visualEvidence, changedRows, compareEvidence, inspectTarget, selectionPanels, revalidateAction, snapshot,
} from '../desktop/capture.mjs'

const click = { name: 'click', x: 500, y: 500 }
const unchanged = { changed: false, target: false, body: false, relevant: false }
const label = (x, y) => (x >= 77 && x <= 83 && y >= 48 && y <= 52 ? 16 : 240)

// Emulate Electron's opaque BGRA bitmap. No native desktop access or fixtures.
function screen(paint = label, width = 160, height = 100) {
  const bytes = Buffer.alloc(width * height * 4, 255)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = paint(x, y)
      const rgb = Array.isArray(pixel) ? pixel : [pixel, pixel, pixel]
      bytes.set(rgb, (y * width + x) * 4)
    }
  }
  return {
    isEmpty: () => false,
    getSize: () => ({ width, height }),
    toBitmap: () => bytes,
  }
}
const evidence = (...args) => visualEvidence({ createFromDataURL: () => screen(...args) }, 'data:image/jpeg,...')

test('a clock tick, banner or small unrelated animation cannot validate a click', () => {
  const before = evidence()
  const after = evidence((x, y) => (x < 38 && y < 30 ? 24 : label(x, y)))
  assert.deepEqual(compareEvidence(before, after, click), { ...unchanged, changed: true })
  assert.equal(inspectTarget(before, after, click), true)
  const same = evidence((x, y) => label(x, y) + 4)
  assert.deepEqual(compareEvidence(before, same, click), unchanged)
  assert.ok(inspectTarget(before, same, click))
})

test('local recolor or movement invalidate the original approval target', () => {
  const before = evidence()
  const after = evidence((x, y) => (label(x, y) === 16 ? [16, 16, 220] : 240))
  assert.deepEqual(compareEvidence(before, after, click), {
    changed: true,
    target: true,
    body: false,
    relevant: true,
  })
  assert.equal(inspectTarget(before, after, click), false)
  const shifted = evidence((x, y) => label(x + 1, y))
  assert.equal(inspectTarget(before, shifted, click), false)
  assert.equal(compareEvidence(before, after, click, { targetFraction: 0.9 }).relevant, false)
})

test('a text cursor that comes, goes or moves is no change of the target, but a small mark is', () => {
  // A row of text that ends at the place of the click.
  const line = (x, y) => (x >= 40 && x <= 78 && y >= 48 && y <= 51 && (x + y) % 3 ? 16 : 240)
  const withMark = (left, right, top = 47, bottom = 53, page = line) =>
    evidence((x, y) => (x >= left && x <= right && y >= top && y <= bottom ? 0 : page(x, y)))
  const text = evidence(line)
  const isSame = (a, b) => [
    inspectTarget(a, b, click, { blank: true }),
    inspectTarget(b, a, click, { blank: true }),
  ]
  const [same, other] = [[true, true], [false, false]]
  assert.deepEqual(isSame(text, withMark(81, 81)), same)
  assert.deepEqual(isSame(text, withMark(81, 82)), same)
  assert.deepEqual(isSame(withMark(79, 79), withMark(83, 83)), same)
  assert.deepEqual(isSame(withMark(81, 81), withMark(82, 82)), same)
  // One more digit is as thin, but not taller than the one in front of it: "Pay $1" is not "Pay $11".
  assert.deepEqual(isSame(text, withMark(80, 80, 48, 51)), other)
  assert.deepEqual(isSame(text, withMark(81, 81, 47, 51)), other)
  // A mark in a small box, a selected word, a line under a tab, one more word.
  assert.deepEqual(isSame(text, withMark(81, 83, 48, 51)), other)
  assert.deepEqual(isSame(text, withMark(76, 84)), other)
  assert.deepEqual(isSame(text, withMark(76, 84, 53, 53)), other)
  assert.deepEqual(isSame(text, evidence((x, y) => line(x > 78 ? x - 30 : x, y))), other)
  // The frame around a field is higher than a row of text, also where the area of the click ends.
  assert.deepEqual(isSame(text, withMark(82, 82, 40, 60)), other)
  // A “+” that has become a “-”.
  const minus = (x, y) => (y === 50 && x >= 80 && x <= 84 ? 0 : line(x, y))
  assert.deepEqual(isSame(evidence(minus), withMark(82, 82, 48, 52, minus)), other)
  // A button that is a little wider now.
  const button = (right) => evidence((x, y) => (x >= 60 && x <= right && y >= 47 && y <= 53 ? 90 : 240))
  assert.deepEqual(isSame(button(81), button(82)), other)
})

test('a large content transition can justify reinspection away from the click', () => {
  const before = evidence()
  const after = evidence((x, y) => (x > 22 && x < 130 && y > 14 && y < 66 ? 130 : label(x, y)))
  const corner = { ...click, x: 50, y: 40 }
  assert.deepEqual(compareEvidence(before, after, corner), {
    changed: true,
    target: false,
    body: true,
    relevant: true,
  })
  assert.equal(compareEvidence(before, after, corner, { bodyFraction: 0.9 }).body, false)
})

test('a selected text is known by the height that has changed', () => {
  const text = (x, y) => (x >= 20 && x < 60 && y >= 20 && y < 60 && y % 10 < 6 ? 16 : 240)
  // Each row of the text is 6 high, and the picture 100.
  const selected = (rows) => evidence((x, y) => (x >= 20 && x < 60 && y >= 20 && y < 20 + rows * 10 && y % 10 < 6 ? [200, 120, 40] : text(x, y)))
  const before = evidence(text)
  assert.deepEqual([0, 1, 3].map((rows) => changedRows(before, selected(rows))), [0, 60, 180])
  // At the first row, only what hangs together with it counts, and in an empty place nothing.
  assert.deepEqual([0, 1, 3].map((rows) => changedRows(before, selected(rows), 230)), [0, 60, 60])
  assert.equal(changedRows(before, selected(3), 800), 0)
  // A narrow word counts at its place only, and a text cursor never.
  const word = (wide) => evidence((x, y) => (x >= 20 && x < 20 + wide && y >= 20 && y < 26 ? [200, 120, 40] : text(x, y)))
  assert.deepEqual([changedRows(before, word(4)), changedRows(before, word(4), 230), changedRows(before, word(1), 230)], [0, 60, 0])
  // The title of a window that is active again changes as well.
  const active = evidence((x, y) => (y < 12 ? [160, 190, 230] : y >= 20 && y < 26 && x >= 20 && x < 60 ? [200, 120, 40] : text(x, y)))
  assert.deepEqual([changedRows(before, active), changedRows(before, active, 230)], [180, 60])
  // A text cursor, the frame of an active field and FreeDive's own pill are no text.
  const frame = evidence((x, y) => (x === 10 || x === 90 || (x === 62 && y < 40) ? 16 : text(x, y)))
  assert.equal(changedRows(before, frame), 0)
  assert.equal(changedRows(before, evidence((x, y) => (y >= 70 ? [238, 233, 229] : text(x, y)))), 0)
  for (const other of [null, evidence(text, 200)]) assert.equal(changedRows(before, other), null)
})

test('an expanding panel mask does not count as content or a stable approval target', () => {
  const before = evidence()
  const masked = evidence((x, y) => (y < 68 ? [238, 233, 229] : label(x, y)))
  assert.deepEqual(compareEvidence(before, masked, click), unchanged)
  assert.deepEqual(compareEvidence(masked, before, click), unchanged)
  assert.equal(inspectTarget(before, masked, click), false)
  assert.equal(inspectTarget(masked, masked, click), false)
})

test('isolated panel-colour pixels on a JPEG button label do not hide a stable target', () => {
  // The six-button desktop fixture uses #edf5ff with #142742 text. After
  // downsampling, pixels along the glyph edges can match the mask exactly.
  const button = (x, y, grey = [239, 233, 228]) => {
    if ((y === 47 && x >= 78 && x <= 81) || (x === 84 && y === 51)) return grey
    return label(x, y) === 16 ? [66, 39, 20] : [255, 245, 237]
  }
  const before = evidence(button)
  const reencoded = evidence((x, y) => button(x, y, [246, 238, 232]))
  assert.ok(inspectTarget(before, before, click))
  assert.ok(inspectTarget(before, reencoded, click))
  assert.deepEqual(compareEvidence(before, reencoded, click), unchanged)
  const moved = evidence((x, y) => button(x + 1, y))
  assert.equal(inspectTarget(before, moved, click), false)

  // The rest of the label remains textured, but this solid patch overlaps it.
  const covered = evidence((x, y) =>
    x >= 82 && x <= 84 && y >= 49 && y <= 51 ? [238, 233, 229] : button(x, y),
  )
  assert.equal(inspectTarget(before, covered, click), false)
  assert.equal(inspectTarget(covered, covered, click), false)
})

test('no approval from blank space, a straight divider, invalid coordinates, or untrusted images', () => {
  const before = evidence()
  const blank = evidence(() => 128)
  const divider = evidence((x) => (x < 80 ? 0 : 255))
  for (const sample of [blank, divider]) assert.equal(inspectTarget(sample, sample, click), false)
  for (const x of [NaN, null, undefined, -1, 1001])
    assert.equal(inspectTarget(before, before, { x, y: 500 }), false)
  const corrupt = visualEvidence(
    {
      createFromDataURL() {
        throw Error()
      },
    },
    'broken',
  )
  assert.equal(corrupt, null)
  const differentSize = visualEvidence({ createFromDataURL: () => screen(label, 159) }, 'other')
  for (const sample of [differentSize, { ...before }, corrupt]) {
    assert.equal(inspectTarget(before, sample, click), false)
    assert.deepEqual(compareEvidence(before, sample, click), unchanged)
  }
})

test('a person can say yes to an empty place, but not to one that has changed or is hidden', () => {
  const yes = { blank: true }
  const page = evidence(() => 255)
  assert.equal(inspectTarget(page, page, click), false)
  assert.equal(inspectTarget(page, evidence(() => 250), click, yes), true)
  // Something has come up at this place, for example a menu.
  assert.equal(inspectTarget(page, evidence(), click, yes), false)
  assert.equal(inspectTarget(evidence(), page, click, yes), false)
  const covered = evidence((x, y) => (y < 68 ? [238, 233, 229] : 255))
  assert.equal(inspectTarget(page, covered, click, yes), false)
  assert.equal(inspectTarget(covered, covered, click, yes), false)
  const other = visualEvidence({ createFromDataURL: () => screen(() => 255, 159) }, 'other')
  assert.equal(inspectTarget(page, other, click, yes), false)
  assert.equal(inspectTarget(page, page, { x: 1001, y: 500 }, yes), false)
})

test('large frames are reduced once and private descriptors cannot enter serialized task data', () => {
  const large = {
    isEmpty: () => false,
    getSize: () => ({ width: 1440, height: 960 }),
    resize(options) {
      assert.deepEqual(options, { width: 768, height: 512, quality: 'good' })
      return screen(label, options.width, options.height)
    },
  }
  const sample = visualEvidence({ createFromDataURL: () => large }, 'image')
  assert.deepEqual(JSON.parse(JSON.stringify(sample)), {
    width: 768,
    height: 512,
    sourceWidth: 1440,
    sourceHeight: 960,
  })
})

test('a faint tab outline together with changed rows permits reinspection but never standalone success', () => {
  const before = evidence()
  const frame = (rows, outline) =>
    evidence((x, y) => {
      if (rows && (y === 22 || y === 34) && x >= 35 && x <= 108) return 80
      if (outline && y === 47 && x >= 73 && x <= 87) return 216
      return label(x, y)
    })
  for (const [rows, outline] of [
    [true, true],
    [true, false],
    [false, true],
  ]) {
    const next = frame(rows, outline)
    assert.equal(compareEvidence(before, next, click).relevant, false)
    const change = compareEvidence(before, next, click, { allowListUpdate: true })
    assert.equal(change.relevant, rows && outline)
    assert.equal(change.target, false)
    assert.equal(change.body, false)
  }
})

test('selection comparison crops the same region, bounds it and stacks before above after', () => {
  const bounds = []
  const images = {
    createFromDataURL: (key) => ({
      isEmpty: () => false,
      getSize: () => ({ width: key === 'moved' ? 999 : 1000, height: 640 }),
      crop(rect) {
        bounds.push(rect)
        return { toBitmap: () => Buffer.alloc(rect.width * rect.height * 4, key === 'before' ? 1 : 2) }
      },
    }),
    createFromBitmap: (buffer, size) => ({ toDataURL: () => ({ buffer, size }) }),
  }
  const result = selectionPanels(images, 'before', 'after', { x: 998, y: 20 })
  assert.deepEqual(bounds, Array(2).fill({ x: 280, y: 0, width: 720, height: 320 }))
  assert.deepEqual(result.size, { width: 720, height: 640 })
  assert.equal(result.buffer[720 * 320 * 4 - 1], 1)
  assert.equal(result.buffer[720 * 320 * 4], 2)
  assert.equal(selectionPanels(images, 'before', 'moved', click), undefined)
  assert.equal(selectionPanels(images, null, 'after', click), undefined)
  assert.equal(selectionPanels(images, 'before', 'after', { x: NaN, y: 1 }), undefined)
})

const modal = evidence((x, y) => (x > 22 && x < 129 && y > 9 && y < 43 ? 135 : label(x, y)))
const covered = evidence((x, y) => (x > 70 && x < 90 && y > 39 && y < 58 ? 128 : label(x, y)))

function reviewAction({ frames, review = () => assert.fail('Unexpected model review'), action = click, ...options }) {
  return revalidateAction({
    planned: { evidence: evidence() },
    action,
    capture: async () => {
      assert.ok(frames.length, 'Unexpected additional capture')
      return { evidence: frames.shift() }
    },
    review,
    signal: new AbortController().signal,
    verifyTarget: action.name === 'click',
    ...options,
  })
}

test('before dispatch an obstructed click is rejected locally and an isolated corner update needs no review', async () => {
  const corner = evidence((x, y) => (x < 24 && y < 20 ? 95 : label(x, y)))
  assert.equal(await reviewAction({ frames: [covered] }), false)
  assert.equal(await reviewAction({ frames: [corner] }), true)
})

test('a remote dialog requires a fresh decision, and only keep with a stable screen can release a click', async () => {
  for (const verdict of ['unknown', 'replan', 'keep']) {
    const frames = verdict === 'keep' ? [modal, modal] : [modal]
    const result = await reviewAction({
      frames,
      review: async (current) => {
        assert.equal(current.evidence, modal)
        return verdict
      },
    })
    assert.equal(result, verdict === 'keep')
    assert.equal(frames.length, 0)
  }
  assert.equal(await reviewAction({ frames: [modal, covered], review: async () => 'keep' }), false)
})

test('a resized frame cannot release keyboard input, including when it arrives after keep', async () => {
  const resized = evidence(label, 140)
  const action = { name: 'key', key: 'Enter' }
  assert.equal(await reviewAction({ action, frames: [resized] }), false)
  assert.equal(await reviewAction({ action, frames: [modal, resized], review: async () => 'keep' }), false)
  assert.equal(await reviewAction({ action, frames: [modal, null], review: async () => 'keep' }), false)
})

test('cancellation invalidates a late keep vote before the next capture', async () => {
  const controller = new AbortController()
  const pending = reviewAction({
    frames: [modal],
    signal: controller.signal,
    review: async () => {
      controller.abort(Error('focus changed'))
      return 'keep'
    },
  })
  await assert.rejects(pending, /focus changed/)
})

test('a transient approval overlay can settle but cannot earn a retry after review', async () => {
  const clean = evidence()
  const pauses = []
  const frames = [covered, clean]
  assert.equal(await reviewAction({
    settle: [40, 115, 160],
    capture: async (ms) => {
      pauses.push(ms)
      return { evidence: frames.shift() }
    },
  }), true)
  assert.deepEqual(pauses, [40, 115])
  const changed = [modal, covered, clean]
  assert.equal(await reviewAction({ frames: changed, settle: [40, 115, 160], review: async () => 'keep' }), false)
  assert.equal(changed.length, 1)
})

test('a page in the grey of the covered panel can be clicked, and only the panel itself is hidden', async () => {
  const size = { width: 640, height: 400 }
  const grey = [239, 233, 228]
  // Grey fields with a small word in each, as on many web forms.
  const page = screen((x, y) => (x % 80 > 20 && x % 80 < 60 && y % 40 > 15 && y % 40 < 25 && (x + y) % 3 ? 40 : grey), 640, 400)
  const taken = []
  const platform = {
    desktopCapturer: { getSources: async () => [{ display_id: '1', thumbnail: page }] },
    screen: { getAllDisplays: () => [{}] },
    nativeImage: {
      createFromBitmap: (pixels) => ({ toJPEG: () => Buffer.from('picture ' + taken.push(Buffer.from(pixels))) }),
      createFromDataURL: (frame) => {
        const pixels = taken[Buffer.from(frame.split(',')[1], 'base64').toString().split(' ')[1] - 1]
        return { isEmpty: () => false, getSize: () => size, toBitmap: () => pixels }
      },
    },
  }
  const display = { id: 1, bounds: { x: 0, y: 0, ...size }, size }
  const panel = { getBounds: () => ({ x: 240, y: 320, width: 160, height: 60 }) }
  const look = async () => {
    const frame = await snapshot(platform, { display, assertDisplay() {} }, panel, null, new AbortController().signal)
    return visualEvidence(platform.nativeImage, frame)
  }
  const [before, after] = [await look(), await look()]
  const isFine = (at) => inspectTarget(before, after, at)
  assert.deepEqual([{ x: 190, y: 350 }, { x: 440, y: 450 }, { x: 800, y: 850 }].map(isFine), [true, true, true])
  assert.deepEqual([{ x: 440, y: 850 }, { x: 640, y: 790 }].map(isFine), [false, false])
  // A picture that FreeDive has not made itself still goes by the colour.
  const other = visualEvidence({ createFromDataURL: () => page }, 'data:image/jpeg,another')
  assert.equal(inspectTarget(other, other, { x: 440, y: 450 }), false)
})
