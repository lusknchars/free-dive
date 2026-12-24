import assert from 'node:assert/strict'
import test from 'node:test'
import { asShown, closeUps, snapshot } from '../desktop/capture.mjs'
import { textPlan } from '../desktop/text-model.mjs'

test('only the chosen display and crop reach the encoder, with both panel positions masked', async () => {
  const region = { x: 75, y: 45, width: 180, height: 125 }
  const display = {
    id: 42,
    bounds: { x: 0, y: 0, width: 640, height: 480 },
    size: { width: 640, height: 480 },
  }
  const controller = new AbortController()
  const panels = [
    { x: 75, y: 45, width: 30, height: 30 },
    { x: 210, y: 135, width: 20, height: 20 },
  ]
  const panel = { getBounds: () => panels.shift() }
  const frame = {
    isEmpty: () => false,
    getSize: () => display.size,
    crop: (bounds) => {
      assert.deepEqual(bounds, region)
      return { toBitmap: () => Buffer.alloc(bounds.width * bounds.height * 4, 66) }
    },
  }
  const platform = {
    desktopCapturer: {
      getSources: async () => [
        { display_id: '7', thumbnail: null },
        { display_id: '42', thumbnail: frame },
      ],
    },
    nativeImage: {
      createFromBitmap(pixels, { width, height }) {
        assert.equal(width, 180)
        assert.equal(height, 125)
        const pixel = (x, y) => pixels[4 * (x + y * width)]
        assert.equal(pixel(10, 10), 239)
        assert.equal(pixel(145, 100), 239)
        assert.equal(pixel(85, 60), 66)
        return { toJPEG: () => Buffer.from('cropped') }
      },
    },
    screen: { getAllDisplays: () => [display, {}] },
  }
  const result = await snapshot(platform, { display, assertDisplay() {} }, panel, region, controller.signal)
  assert.equal(result, 'data:image/jpeg;base64,' + Buffer.from('cropped').toString('base64'))
  platform.desktopCapturer.getSources = async () => [{ display_id: '7', thumbnail: frame }]
  await assert.rejects(
    snapshot(platform, { display, assertDisplay() {} }, panel, region, controller.signal),
    /主屏/,
  )
  platform.desktopCapturer.getSources = async () => [{ display_id: '42', thumbnail: null }]
  await assert.rejects(
    snapshot(platform, { display, assertDisplay() {} }, panel, region, controller.signal),
    /主屏/,
  )
})

test('viewport and frameLayout reject invalid selection objects and non-finite video dimensions', async () => {
  const { frameLayout, viewport } = await import('../src/viewport.mjs')
  const display = { x: 0, y: 0, width: 1280, height: 720 }
  const panel = { x: 0, y: 0, width: 100, height: 100 }
  assert.throws(() => viewport(display, [0, 0, 200, 200]), /框选/)
  assert.throws(() => frameLayout({ display, region: null, panel }, Infinity, Infinity), /屏幕比例/)
  assert.throws(
    () => frameLayout({ display: { ...display, width: 0 }, region: null, panel }, 1280, 720),
    /屏幕比例/,
  )
})

test('the text provider receives only the cropped OCR labels, never pixels or config', async () => {
  await textPlan(
    {
      model: 'deepseek-v4.1-flash',
      responses: 'https://example.invalid/v1/responses',
      token: 'local-test-only',
    },
    {
      history: [],
      memory: [],
      goal: 'read',
      config: { region: { displayId: 'other-screen' }, localOcr: true },
    },
    [{ text: 'visible', x: 10, y: 50, width: 20, height: 20 }],
    new AbortController().signal,
    async (_, options) => {
      assert.doesNotMatch(options.body, /other-screen|local-test-only|data:image|image_url/)
      const payload = JSON.parse(JSON.parse(options.body).messages[1].content)
      assert.deepEqual(payload.screenText, [[['t0', 'visible', 10, 50]]])
      return Response.json({
        choices: [{ message: { content: '{"actions":[{"name":"done","text":"ok"}]}' } }],
      })
    },
  )
})

test('with several monitors and one unlabeled whole-desktop source, only the primary display is used', async () => {
  // A 1280x720 monitor on the left of the 640x480 primary display.
  const display = {
    id: 42,
    bounds: { x: 1280, y: 0, width: 640, height: 480 },
    size: { width: 640, height: 480 },
  }
  const other = { id: 7, bounds: { x: 0, y: 0, width: 1280, height: 720 }, size: { width: 1280, height: 720 } }
  const controller = new AbortController()
  const panel = { getBounds: () => ({ x: -100, y: -100, width: 1, height: 1 }) }
  const requests = []
  let desktopSize = { width: 1920, height: 720 }
  const primary = {
    isEmpty: () => false,
    getSize: () => display.size,
    toBitmap: () => Buffer.alloc(640 * 480 * 4, 66),
    crop: () => primary,
  }
  const crops = []
  const desktop = {
    isEmpty: () => false,
    getSize: () => desktopSize,
    crop(bounds) {
      crops.push(bounds)
      return primary
    },
  }
  const platform = {
    desktopCapturer: {
      async getSources(options) {
        requests.push(options.thumbnailSize)
        return [{ display_id: '', thumbnail: desktop }]
      },
    },
    nativeImage: {
      createFromBitmap(pixels, { width, height }) {
        assert.deepEqual([width, height], [640, 480])
        return { toJPEG: () => Buffer.from('primary') }
      },
    },
    screen: { getAllDisplays: () => [other, display] },
  }
  const control = { display, assertDisplay() {} }
  const result = await snapshot(platform, control, panel, null, controller.signal)
  assert.equal(result, 'data:image/jpeg;base64,' + Buffer.from('primary').toString('base64'))
  assert.deepEqual(requests, [display.size, { width: 1920, height: 720 }])
  assert.deepEqual(crops, [{ x: 1280, y: 0, width: 640, height: 480 }])

  // A frame that does not span every display is refused rather than guessed.
  desktopSize = { width: 1280, height: 720 }
  await assert.rejects(snapshot(platform, control, panel, null, controller.signal), /主屏/)
  assert.equal(crops.length, 1)
})

test('no picture is taken while the user moves the pill, and one that was overtaken is taken again', async () => {
  const display = { id: 1, bounds: { x: 0, y: 0, width: 640, height: 480 }, size: { width: 640, height: 480 } }
  const controller = new AbortController()
  const panel = { dragging: true, drags: 1, getBounds: () => ({ x: 0, y: 0, width: 10, height: 10 }) }
  const taken = []
  const frame = {
    isEmpty: () => false,
    getSize: () => display.size,
    toBitmap: () => Buffer.alloc(640 * 480 * 4, 66),
    crop: () => frame,
  }
  const platform = {
    desktopCapturer: {
      async getSources() {
        taken.push(panel.dragging)
        // Picked up and put down again while the first picture is on its way.
        if (taken.length === 1) panel.drags++
        return [{ display_id: '1', thumbnail: frame }]
      },
    },
    nativeImage: { createFromBitmap: () => ({ toJPEG: () => Buffer.from('still') }) },
    screen: { getAllDisplays: () => [display] },
  }
  const control = { display, assertDisplay() {} }
  setTimeout(() => (panel.dragging = false), 30)
  await snapshot(platform, control, panel, null, controller.signal)
  assert.deepEqual(taken, [false, false])

  panel.dragging = true
  setTimeout(() => controller.abort(), 20)
  await assert.rejects(snapshot(platform, control, panel, null, controller.signal), { name: 'AbortError' })
  assert.equal(taken.length, 2)
})

// Pictures of any size without real pixels. `took` hears what is done with them.
function picture({ width, height }, took = () => {}) {
  return {
    isEmpty: () => false,
    getSize: () => ({ width, height }),
    crop(bounds) {
      took('crop', bounds)
      return picture(bounds, took)
    },
    resize({ width, height }) {
      took('resize', { width, height })
      return picture({ width, height }, took)
    },
    toBitmap: () => Buffer.alloc(width * height * 4, 66),
  }
}

function screens(display, others, source) {
  const seen = {}
  const platform = {
    desktopCapturer: {
      async getSources({ thumbnailSize }) {
        seen.asked = thumbnailSize
        return source(thumbnailSize, (what, size) => (seen[what] = size))
      },
    },
    nativeImage: {
      createFromBitmap(_pixels, size) {
        seen.result = size
        return { toJPEG: () => Buffer.from('picture') }
      },
    },
    screen: { getAllDisplays: () => [display, ...others] },
  }
  const panel = { getBounds: () => ({ x: 0, y: 0, width: 80, height: 40 }) }
  const take = (region = null) =>
    snapshot(platform, { display, assertDisplay() {} }, panel, region, new AbortController().signal)
  return { seen, take }
}

const monitor = (id, scaleFactor, width, height, x = 0) => ({
  id,
  scaleFactor,
  bounds: { x, y: 0, width, height },
  size: { width, height },
})

test('scaled screens give the real pixels as far as the finished picture has room', async () => {
  const cases = [
    // 150 % on a 1920x1080 laptop: a selected area is taken at full sharpness.
    [monitor(1, 1.5, 1280, 720), { x: 100, y: 80, width: 400, height: 300 }, [1920, 1080], [150, 120, 600, 450], [600, 450]],
    [monitor(1, 1.5, 1280, 720), null, [1440, 810], undefined, [1440, 810]],
    // 200 %: twice the pixels for a small area, no more than before for the whole screen.
    [monitor(2, 2, 1920, 1080), { x: 200, y: 100, width: 720, height: 480 }, [3840, 2160], [400, 200, 1440, 960], [1440, 960]],
    [monitor(2, 2, 1728, 1117), null, [1728, 1117], undefined, [1440, 931]],
    // 175 %: the size of the screen is not a whole number of its pixels.
    [monitor(3, 1.75, 1097, 617), null, [1440, 810], undefined, [1440, 810]],
    // A huge screen never asks for more than 3840 pixels.
    [monitor(4, 2, 3840, 2160), { x: 0, y: 0, width: 600, height: 400 }, [3840, 2160], [0, 0, 600, 400], [600, 400]],
  ]
  for (const [display, region, asked, crop, result] of cases) {
    const { seen, take } = screens(display, [], (size, took) => [
      { display_id: String(display.id), thumbnail: picture(size, took) },
    ])
    await take(region)
    const label = display.scaleFactor * 100 + ' % ' + JSON.stringify(region)
    assert.deepEqual(Object.values(seen.asked), asked, label)
    assert.deepEqual(seen.crop && region ? Object.values(seen.crop) : undefined, crop, label)
    assert.deepEqual(Object.values(seen.result), result, label)
    if (region) assert.equal(seen.resize, undefined, label)
  }
})

test('the text reader gets the last pictures as they are on the screen, and only for a moment', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const size = { width: 1920, height: 1080 }
  const display = { id: 1, scaleFactor: 1, bounds: { x: 0, y: 0, ...size }, size }
  let shots = 0
  const picture = (width, height) => ({
    isEmpty: () => false,
    getSize: () => ({ width, height }),
    crop: (r) => picture(r.width, r.height),
    resize: (r) => picture(r.width, r.height),
    toBitmap: () => Buffer.alloc(width * height * 4, 66),
  })
  const sent = []
  const platform = {
    screen: { getAllDisplays: () => [display] },
    desktopCapturer: { getSources: async () => [{ display_id: '1', thumbnail: picture(1920, 1080) }] },
    nativeImage: {
      createFromBitmap: (_, { width, height }) => {
        sent.push([width, height])
        return { toJPEG: () => Buffer.from('picture ' + ++shots) }
      },
    },
  }
  // The pill moves while the picture is taken, so both of its places are covered.
  const take = () => {
    const places = [{ x: 0, y: 0, width: 100, height: 40 }, { x: 1800, y: 1000, width: 100, height: 40 }]
    return snapshot(platform, { display, assertDisplay() {} }, { getBounds: () => places.shift() }, null, new AbortController().signal)
  }
  const frame = await take()
  assert.deepEqual(sent, [[1440, 810]])
  const whole = asShown(frame)
  assert.deepEqual([whole.width, whole.height, whole.pixels.length, whole.scale], [1920, 1080, 1920 * 1080 * 4, 1])
  const at = (x, y) => whole.pixels[(y * 1920 + x) * 4]
  assert.deepEqual([at(50, 20), at(1850, 1020), at(900, 500)], [239, 239, 66])
  assert.equal(asShown('data:image/jpeg;base64,'), null)
  // Two newer ones do not push it out, a third one does.
  await take()
  await take()
  assert.ok(asShown(frame))
  const last = await take()
  assert.equal(asShown(frame), null)
  assert.ok(asShown(last))
  t.mock.timers.tick(3500)
  assert.equal(asShown(last), null)
})

test('close-ups show the real pixels around each point, and say what the pill covers', async () => {
  const display = monitor(1, 2, 1000, 600, 300)
  const crops = []
  let asked = 0
  const platform = {
    desktopCapturer: {
      async getSources({ thumbnailSize }) {
        asked++
        const source = picture(thumbnailSize, (what, bounds) => crops.push([what, ...Object.values(bounds)]))
        return [{ display_id: '1', thumbnail: source }]
      },
    },
    screen: { getAllDisplays: () => [display] },
  }
  // The pill moves a little while the picture is taken. Both places are hidden.
  const places = [
    { x: 1000, y: 300, width: 100, height: 40 },
    { x: 1010, y: 300, width: 100, height: 40 },
  ]
  const panel = { getBounds: () => places.shift() }
  const { signal } = new AbortController()
  const look = (points) => closeUps(platform, { display, assertDisplay() {} }, panel, points, signal)
  assert.deepEqual(await look([]), [])
  assert.equal(asked, 0)

  // The left edge of the second screen, its middle, and its lower right corner.
  const parts = await look([
    { x: 305, y: 200 },
    { x: 900, y: 310 },
    { x: 1299, y: 599 },
  ])
  assert.equal(asked, 1)
  assert.deepEqual(crops, [
    ['crop', 0, 240, 960, 320],
    ['crop', 720, 460, 960, 320],
    ['crop', 1040, 880, 960, 320],
  ])
  const facts = parts.map(({ bytes, width, height, scale, ...rest }) => {
    assert.deepEqual([bytes.length, width, height, scale], [960 * 320 * 4, 960, 320, 2])
    return rest
  })
  const edge = { left: false, right: false, top: false, bottom: false }
  assert.deepEqual(facts, [
    { x: 10, y: 160, edge: { ...edge, left: true }, hidden: [] },
    {
      x: 480,
      y: 160,
      edge,
      hidden: [
        [676, 136, 208, 88],
        [696, 136, 208, 88],
      ],
    },
    { x: 958, y: 318, edge: { ...edge, right: true, bottom: true }, hidden: [] },
  ])
  // The hidden part and a small margin show nothing of the pill.
  const pixel = (x, y) => parts[1].bytes[(y * 960 + x) * 4]
  assert.deepEqual([675, 676, 903, 904].map((x) => pixel(x, 150)), [66, 239, 239, 66])
})

test('a refused picture says which permission is missing', async () => {
  // Electron rejects with this text, not with an Error.
  const { take } = screens(monitor(1, 1, 640, 480), [], () => Promise.reject('Failed to get sources.'))
  await assert.rejects(take(), { message: '无法获取主屏画面，请检查录屏权限', cause: 'Failed to get sources.' })
})

test('a screen without a name is used only when every other screen has its own', async () => {
  const main = monitor(42, 1, 1280, 720)
  const second = monitor(7, 1, 1920, 1080, 1280)
  const try_ = async (...names) => {
    let used
    const { take } = screens(main, [second], (size) =>
      names.map((name) => ({
        display_id: name,
        thumbnail: name === null ? null : picture(size, (what) => what === 'crop' && (used = name)),
      })),
    )
    await take({ x: 100, y: 80, width: 400, height: 300 })
    return used
  }
  assert.equal(await try_('7', '42'), '42')
  assert.equal(await try_('7', ''), '')
  assert.equal(await try_('', '7'), '')
  for (const unclear of [['', ''], ['999', ''], ['7', '8'], ['7'], ['7', '', '']])
    await assert.rejects(try_(...unclear), /主屏/, JSON.stringify(unclear))

  // The named screen without a picture is never replaced by another one.
  const { take } = screens(main, [second], (size) => [
    { display_id: '42', thumbnail: null },
    { display_id: '', thumbnail: picture(size) },
  ])
  await assert.rejects(take(), /主屏/)
})
