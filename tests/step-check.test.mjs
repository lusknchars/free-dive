import assert from 'node:assert/strict'
import test from 'node:test'
import { createStepCheck, listGap, pixelReader, understands } from '../desktop/step-check.mjs'
import { ocrTarget, treeTarget } from '../src/actions.mjs'
import { reasons } from '../src/risk.mjs'
import { box, drawing, letters, reader } from './drawing.mjs'

const { signal } = new AbortController()

// A screen with a button at each of these places. The step check sees it only
// through the parts that the app gives to it.
function screen(buttons, { words = [], ...rest } = {}) {
  const state = { buttons, words, shade: 90, looks: 0, reads: 0, secure: false, ...rest }
  const known = new Map()
  const check = createStepCheck({
    ready: () => state.ready !== false,
    place: (a) => ({ x: a.x, y: a.y }),
    pointer: () => state.pointer ?? null,
    async closeUps(points) {
      state.looks++
      if (state.broken) throw Error('no picture')
      return points.map(({ x }) => {
        const name = state.buttons[x] ?? ''
        const picture = drawing([[160, 60, 160, 40, state.shade], ...letters(name, 200, 75, 255)])
        known.set(picture, reader(picture, state.first ?? (name && !state.misses ? [box(name, 200, 75)] : [])))
        return picture
      })
    },
    screenWords: async () => state.words,
    read: (bytes, picture) => (state.reads++, known.get(picture)(bytes)),
    again: state.closer && (async () => (state.again = (state.again ?? 0) + 1) && state.closer),
    secure: () => state.secure,
  })
  return { check, state }
}
const click = (x, more) => ({ name: 'click', x, y: 1, ...more })
const type = (text) => ({ name: 'type', text })

test('a list is looked at once, and each risky place has its own reason', async () => {
  const { check, state } = screen({ 1: 'Save draft', 2: 'Delete', 3: 'Buy now', 4: 'Pages' })
  const steps = [click(1), click(2), type('Hello there'), { name: 'key', key: 'enter' }, click(3), click(4)]
  const { risks, names, seen } = await check.survey(steps[0], steps, signal)
  assert.deepEqual(risks, ['', reasons.delete, '', reasons.key, reasons.pay, ''])
  assert.deepEqual(names, ['Save draft', 'Delete', '', '', 'Buy now', 'Pages'])
  assert.deepEqual([...seen.keys()], [steps[0], steps[1], steps[4], steps[5]])
  assert.equal(state.looks, 1)
})

test('a name that the first look has missed is looked for once more, from closer', async () => {
  // The first look sees that something is written there and cannot read it.
  for (const [closer, risk, name] of [
    [[box('Pages', 200, 75)], '', 'Pages'],
    [[box('Delete', 200, 75)], reasons.delete, 'Delete'],
    [[], reasons.unknown, ''],
  ]) {
    const { check, state } = screen({ 1: 'Pages', 2: 'Pages' }, { closer, misses: true })
    const steps = [click(1)]
    const { risks, names } = await check.survey(steps[0], steps, signal)
    assert.deepEqual([risks, names], [[risk], [name]])
    assert.ok(state.again > 0)
  }
  // What the first look can read is not read again.
  const { check, state } = screen({ 1: 'Pages' }, { closer: [box('Delete', 200, 75)] })
  assert.deepEqual((await check.survey(click(1), [click(1)], signal)).names, ['Pages'])
  assert.equal(state.again, undefined)
})

test('a question that only the first look has read still asks, and typing needs one look', async () => {
  const more = { closer: [box('Keep', 200, 75)], first: [box('Delete 3 files?', 150, 20)] }
  const { check, state } = screen({ 1: 'Keep' }, { ...more, pointer: { x: 1, y: 1 } })
  assert.deepEqual((await check.survey(click(1), [click(1)], signal)).risks, [reasons.confirm])
  assert.ok(state.again > 0)
  state.again = 0
  state.first = []
  assert.deepEqual((await check.survey(type('Hello'), [type('Hello')], signal)).risks, [''])
  assert.equal(state.again, 0)
})

test('what the step itself says needs no look: a found name, a review, a risky key', async () => {
  const { check, state } = screen({})
  const named = (text) => ({ ...click(1), [ocrTarget]: text })
  const list = [
    [named('Open'), ''],
    [named('Send'), reasons.send],
    [{ ...click(1), review: 'This sends the mail' }, 'This sends the mail'],
    [{ name: 'key', key: 'tab' }, ''],
    [{ name: 'key', key: 'delete' }, reasons.key],
    [{ name: 'drag', x: 1, y: 1, x2: 2, y2: 2 }, reasons.drag],
    [{ name: 'locate', gesture: 'click', label: 'Pay now' }, reasons.pay],
  ]
  for (const [step, reason] of list) assert.equal(await check.stepRisk(step, step, new Map(), signal), reason)
  assert.equal(state.looks, 0)
  // An app can give any name to a control. What is written there counts as well.
  const { check: other } = screen({ 1: 'Delete', 2: 'setup.py' })
  const step = { ...named('Open'), [treeTarget]: true }
  assert.equal(await other.stepRisk(step, step, new Map(), signal), reasons.delete)
  // One click marks a file, two clicks can start it.
  const twice = { ...click(2), name: 'doubleClick' }
  assert.equal(await other.stepRisk(click(2), click(2), new Map(), signal), '')
  assert.equal(await other.stepRisk(twice, twice, new Map(), signal), reasons.confirm)
})

test('a spoken command asks only for what sends, deletes, confirms or holds a password', async () => {
  const { check, state } = screen({ 1: 'Save', 2: 'Send' })
  const key = (key) => ({ name: 'key', key })
  const ask = (step, typed = '') => check.spokenRisk(step, step, typed, signal)
  for (const step of [type('npm test'), key('tab'), key('primary+t'), { name: 'scroll', dy: 380 }, click(1)])
    assert.equal(await ask(step), '', JSON.stringify(step))
  assert.equal(await ask(click(2)), reasons.send)
  // Backspace only takes back what FreeDive has just typed.
  assert.equal(await ask(key('backspace'), 'npm test'), '')
  assert.equal(await ask(key('backspace')), reasons.key)
  assert.equal(await ask(key('delete'), 'npm test'), reasons.key)
  // Enter runs a line or answers a question.
  const looks = state.looks
  assert.equal(await ask(key('enter'), 'npm test'), '')
  assert.equal(await ask(key('enter'), 'rm -rf build'), reasons.delete)
  assert.equal(await ask(key('enter'), 'git push'), reasons.send)
  assert.equal(state.looks, looks, 'a key has no place to look at')
  state.words = ['Delete 3 files?', 'Cancel']
  for (const name of ['enter', 'space']) assert.equal(await ask(key(name)), reasons.confirm, name)
  assert.equal(await ask(key('tab')), '')
  state.secure = true
  for (const step of [type('hello'), key('enter')]) assert.equal(await ask(step), reasons.secret)
  // Without a look at the screen, Enter asks.
  state.ready = false
  assert.ok(await ask(key('enter')))
})

test('right before a click, its place has to be the one the user has seen', async () => {
  const { check, state } = screen({ 1: 'Save draft', 2: 'Pages' })
  const steps = [click(1), click(2), click(3)]
  const { risks, seen } = await check.survey(steps[0], steps, signal)
  const again = (i = 1) => check.stepRisk({ ...steps[i] }, steps[i], seen, signal)
  assert.deepEqual(risks, ['', '', ''])
  state.reads = 0
  assert.equal(await again(), '')
  assert.equal(state.reads, 0) // The same pixels need no reading.
  // The pointer lights it up: the same name counts.
  state.shade = 120
  assert.equal(await again(), '')
  assert.ok(state.reads > 0)
  // Without a name, nobody can tell whether it is still the same one.
  assert.equal(await again(2), reasons.moved)
  state.buttons[2] = 'Layers'
  assert.equal(await again(), reasons.moved)
  state.buttons[2] = 'Delete'
  assert.equal(await again(), reasons.delete)
  state.buttons[2] = ''
  assert.equal(await again(), reasons.moved)
})

test('a place that was risky in the list stays risky while nothing changes there', async () => {
  const { check, state } = screen({ 1: 'Save draft', 2: 'Delete' })
  const steps = [click(1), click(2)]
  const { risks, seen } = await check.survey(steps[0], steps, signal)
  assert.deepEqual(risks, ['', reasons.delete])
  state.reads = 0
  assert.equal(await check.stepRisk(steps[1], steps[1], seen, signal), reasons.delete)
  assert.equal(state.reads, 0)
  // A place that could not be seen back then is looked at now.
  state.ready = false
  const blind = await check.survey(steps[0], steps, signal)
  assert.deepEqual([blind.risks, blind.seen.size], [[reasons.unknown, reasons.unknown], 0])
  state.ready = true
  assert.equal(await check.stepRisk(steps[0], steps[0], blind.seen, signal), '')
})

test('typing asks wherever a password, a card or a risky question could be', async () => {
  const { check, state } = screen({ 7: 'Your name' }, { words: ['Your name', 'City'] })
  const risk = (text) => check.stepRisk(type(text), type(text), new Map(), signal)
  assert.equal(await risk('Ann Example'), '')
  assert.equal(await risk('x'), reasons.key) // One letter can be a shortcut.
  assert.equal(await risk('4111 1111 1111 1111'), reasons.secret)
  state.secure = true
  assert.equal(await risk('Ann Example'), reasons.secret)
  state.secure = false
  for (const words of [['Password'], ['Card number'], ['Enter the code we sent you']]) {
    state.words = words
    assert.equal(await risk('Ann Example'), reasons.secret, words[0])
  }
  state.words = ['Delete 3 files?', 'Cancel']
  assert.equal(await risk('Ann Example'), reasons.confirm)
  // Elsewhere on the screen, a line of a program that says "password" is no field.
  state.words = ['const password = await ask()']
  assert.equal(await risk('Ann Example'), '')
  state.buttons[8] = 'user.password'
  state.pointer = { x: 8, y: 1 }
  assert.equal(await risk('Ann Example'), reasons.secret, 'but it is one next to the pointer')
  // The mouse is on the field. Its own small words are read once more, larger.
  state.words = []
  state.pointer = { x: 7, y: 1 }
  state.buttons[7] = 'Password'
  assert.equal(await risk('Ann Example'), reasons.secret)
})

test('no picture, no permission and no words end in a question, a stop ends the task', async () => {
  for (const problem of [{ broken: true }, { ready: false }]) {
    const { check } = screen({ 1: 'Save draft' }, problem)
    const steps = [click(1), type('Hello there'), { name: 'key', key: 'tab' }]
    const { risks } = await check.survey(steps[0], steps, signal)
    assert.deepEqual(risks, [reasons.unknown, reasons.unknown, ''])
    assert.equal(await check.stepRisk(steps[0], steps[0], new Map(), signal), reasons.unknown)
  }
  const { check, state } = screen({ 1: 'Save draft' })
  const { seen } = await check.survey(click(1), [click(1)], signal)
  const step = [...seen.keys()][0]
  state.broken = true
  assert.equal(await check.stepRisk(step, step, seen, signal), reasons.unknown)
  const stopped = AbortSignal.abort()
  await assert.rejects(check.survey(click(1), [click(1)], stopped), { name: 'AbortError' })
  await assert.rejects(check.stepRisk(step, step, seen, stopped), { name: 'AbortError' })
})

test('a computer in a language that FreeDive cannot read keeps asking for every step', () => {
  const known = ['en-US', 'en-BR', 'pt-PT', 'de', 'fr_CA', 'es-419', 'nb-NO', 'C', 'POSIX', 'en_US.UTF-8']
  for (const locale of known) assert.equal(understands(locale, 'eng'), true, locale)
  for (const locale of [undefined, '', 'eu-ES', 'fa-IR', 'xx'])
    assert.equal(understands(locale, 'eng'), false)
  // Letters of their own need a text reader that knows them.
  for (const [locale, reader] of [
    ['zh-Hans-CN', 'chi_sim'],
    ['ja-JP', 'jpn'],
    ['ru-RU', 'rus'],
    ['el', 'ell'],
  ]) {
    assert.equal(understands(locale, 'eng'), false, locale)
    assert.equal(understands(locale, 'eng+' + reader), true, locale)
  }
})

test('the switch for lists knows what this computer still lacks', async () => {
  const has = (...names) => async () => names
  const missing = async () => {
    throw Error('spawn tesseract ENOENT')
  }
  // An Apple silicon Mac reads by itself.
  assert.equal(await listGap('en-US', 'eng', null), '')
  assert.equal(await listGap('zh-Hans-CN', 'eng', null), 'language')
  assert.equal(await listGap('zh-Hans-CN', 'eng+chi_sim', null), '')
  // Everyone else needs Tesseract, and its data for the letters on the screen.
  assert.equal(await listGap('en-US', 'eng', missing), 'reader')
  assert.equal(await listGap('en-US', 'eng', has()), 'reader')
  assert.equal(await listGap('pt-BR', 'eng', has('eng', 'osd')), '')
  assert.equal(await listGap('en-US', 'eng', has('osd')), 'language')
  assert.equal(await listGap('en-US', 'eng+chi_sim', has('eng')), '')
  assert.equal(await listGap('zh-CN', 'eng+chi_sim', has('eng')), 'language')
  assert.equal(await listGap('zh-CN', 'eng+chi_sim', has('eng', 'chi_sim')), '')
  assert.equal(await listGap('eu-ES', 'eng', has('eng')), 'language')
})

test('a close-up is enlarged for Tesseract only, and its words are boxes in pixels', async () => {
  const asked = []
  const image = (size) => ({
    resize: ({ width, height }) => image([width, height]),
    toDataURL: () => 'data:image/png;base64,' + size.join('x'),
  })
  const nativeImage = { createFromBitmap: (_bytes, { width, height }) => image([width, height]) }
  const readers = {
    own: true,
    screen: async (...a) => (
      asked.push([a[0].split(',')[1], a[2], a[3]]),
      [{ text: 'Save', x: 500, y: 250, width: 100, height: 100 }]
    ),
  }
  const read = pixelReader(nativeImage, readers, () => 'deu')
  const words = await read(Buffer.alloc(0), { width: 960, height: 320, scale: 2 }, signal)
  assert.deepEqual(words, [{ text: 'Save', left: 432, right: 528, top: 64, bottom: 96 }])
  readers.own = false
  await read(Buffer.alloc(0), { width: 960, height: 320, scale: 2 }, signal)
  await read(Buffer.alloc(0), { width: 480, height: 160, scale: 1 }, signal)
  // The reader is told how many pixels a point of the screen has now.
  assert.deepEqual(asked, [
    ['960x320', 'deu', 2],
    ['1440x480', 'deu', 3],
    ['1440x480', 'deu', 3],
  ])
})
