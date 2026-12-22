import assert from 'node:assert/strict'
import test from 'node:test'
import { snapshot } from '../desktop/capture.mjs'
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
