import test from 'node:test'
import assert from 'node:assert/strict'
import { frameLayout, viewport } from '../src/viewport.mjs'
import { toPoint, parseResult } from '../src/actions.mjs'
import { planLocal, spokenDigits } from '../src/local.mjs'
import { Session } from '../src/session.mjs'
import { resolveLabel } from '../desktop/ocr.mjs'
const display = { x: -100, y: 20, width: 1440, height: 900 }
const region = { x: 180, y: 110, width: 740, height: 580 }
const panel = { x: 120, y: 150, width: 400, height: 120 }
const save = { text: 'Save note', x: 120, y: 435, width: 83, height: 54 }

test('crop, panel mask, scaling and pointer targets share a coordinate space', () => {
  const area = viewport(display, region)
  assert.deepEqual(area, { x: 80, y: 130, width: 740, height: 580 })
  assert.deepEqual(toPoint({ x: 1000, y: 1000 }, area), { x: 819, y: 709 })
  assert.deepEqual(frameLayout({ display, region, panel }, 1440, 900), {
    width: 740,
    height: 580,
    source: [180, 110, 740, 580],
    mask: [36, 16, 408, 128],
  })
  assert.deepEqual(frameLayout({ display, region, panel }, 2880, 1800).source, [360, 220, 1480, 1160])
  assert.throws(() => frameLayout({ display, region, panel }, 800, 600))
  for (const r of [{ x: -1 }, { height: 991 }, { x: 0.2 }, { width: 1 }, { y: NaN }])
    assert.throws(() => viewport(display, { ...region, ...r }))
})
test('label grammar supports full offline sequences and preserves quoted text', () => {
  assert.deepEqual(planLocal('click "Save note" then type "春天；then 夏天"；按下 回车').slice(0, 3), [
    { name: 'locate', label: 'Save note', gesture: 'click' },
    { name: 'type', text: '春天；then 夏天' },
    { name: 'key', key: 'enter' },
  ])
  assert.deepEqual(
    planLocal('全选；加粗；next tab')
      .slice(0, 3)
      .map((a) => a.key),
    ['primary+a', 'primary+b', 'primary+tab'],
  )
  assert.equal(planLocal('圈出“Save note”')[0].label, 'Save note')
  assert.throws(() => parseResult('{"actions":[{"name":"locate","gesture":"click","label":"abc"}]}'))
})
test('spoken commands tolerate sentence punctuation without changing dictated text or allowing new keys', () => {
  const spoken = (s) => planLocal(s, undefined, { voice: true })[0]
  assert.equal(spoken('Press Enter.').key, 'enter')
  assert.deepEqual(
    planLocal('Press up then, press enter then select all.', undefined, { voice: true })
      .slice(0, 3)
      .map((a) => a.key),
    ['up', 'enter', 'primary+a'],
  )
  // Nobody speaks like a manual.
  const key = (key) => ({ name: 'key', key })
  const click = (label) => ({ name: 'locate', gesture: 'click', label })
  for (const [text, ...steps] of [
    ['Click on the Save button', click('Save')],
    ['Open the File menu', click('File')],
    ['Hit the return key', key('enter')],
    ['Press Save', click('Save')],
    ['Save the file, please', key('primary+s')],
    ['Copy that and then press the right arrow key', key('primary+c'), key('right')],
    ['Now press command shift T', key('primary+shift+t')],
    ['He scrolled down', { name: 'scroll', dy: 380 }],
    ['Type salt and pepper and press enter', { name: 'type', text: 'salt and pepper' }, key('enter')],
    ['Type click and press', { name: 'type', text: 'click and press' }],
    ['Type less than press', { name: 'type', text: 'less than press' }],
    ['Type npm test than press enter', { name: 'type', text: 'npm test' }, key('enter')],
    ['点一下保存按钮', click('保存')],
  ])
    assert.deepEqual(planLocal(text, undefined, { voice: true }).slice(0, -1), steps, text)
  // What was typed or quoted means exactly that.
  assert.equal(planLocal('click the Save button')[0].label, 'the Save button')
  assert.equal(planLocal('click "the Save button"', undefined, { voice: true })[0].label, 'the Save button')
  assert.equal(planLocal('Type until then, press enter')[0].text, 'until then, press enter')
  assert.equal(spoken('Type until then, press enter').text, 'until then, press enter')
  assert.equal(spoken('Type "until then, press enter"').text, 'until then, press enter')
  // Days and months get their capital letter in a dictated text, names of files do not.
  assert.equal(spoken('type june twentieth, or on fridays').text, 'June twentieth, or on Fridays')
  assert.equal(spoken('Type maybe in march or may').text, 'maybe in march or may')
  assert.equal(spoken('Type friday.txt for sunday@example.com').text, 'friday.txt for sunday@example.com')
  assert.equal(spoken('Type "monday"').text, 'monday')
  assert.equal(planLocal('type monday')[0].text, 'monday')
  assert.equal(spoken('Press Page Up.').key, 'pageup')
  assert.equal(spoken('Press control S.').key, 'primary+s')
  assert.equal(spoken('Click Run Selected Cell.').label, 'Run Selected Cell')
  assert.equal(spoken('Click Open...').label, 'Open...')
  assert.equal(spoken('Click "File.".').label, 'File.')
  assert.equal(planLocal('Click File.')[0].label, 'File.')
  assert.equal(spoken('Type Hello.').text, 'Hello.')
  assert.throws(() => spoken('Press control Q.'))
  assert.throws(() => spoken('Press enter if ready.'))
})
test('spoken number words become digits for coordinates and number-only values', () => {
  const spoken = (s) => planLocal(s, undefined, { voice: true }).slice(0, -1)
  assert.deepEqual(
    spoken(
      'Press T, then click five hundred, four hundred fifty, then type weekend hikes, then press escape.',
    ),
    [
      { name: 'key', key: 't' },
      { name: 'click', x: 500, y: 450 },
      { name: 'type', text: 'weekend hikes' },
      { name: 'key', key: 'escape' },
    ],
  )
  assert.deepEqual(spoken('Click font size, then type Forty.'), [
    { name: 'locate', gesture: 'click', label: 'font size' },
    { name: 'type', text: '40' },
  ])
  assert.deepEqual(spoken('click two hundred and five, one thousand'), [{ name: 'click', x: 205, y: 1000 }])
  // A label keeps its words, and so does text that is more than a number.
  assert.equal(spoken('click iPhone seventeen')[0].label, 'iPhone seventeen')
  assert.equal(spoken('type one more thing')[0].text, 'one more thing')
  // Typed and non-voice commands are left alone.
  assert.equal(planLocal('type forty')[0].text, 'forty')
  // Without the comma, a run splits into the fewest numbers it can be.
  assert.equal(spokenDigits('five hundred five hundred'), '500, 500')
  assert.equal(spokenDigits('five hundred five'), '505')
  assert.equal(spokenDigits('two hundred fifty three hundred'), '250, 300')
  assert.equal(spokenDigits('five and six'), 'five and six')
  assert.equal(spokenDigits('twenty-five, nine'), '25, 9')
})

test('spoken "type" also counts when it is heard as "typed" or "tight"', () => {
  const spoken = (s) =>
    planLocal(s, undefined, { voice: true })
      .slice(0, -1)
      .map((a) => a.text ?? a.key)
  for (const text of ['typed hello', 'Tight hello', 'and then types hello', 'type hello'])
    assert.deepEqual(spoken(text), ['hello'], text)
  assert.deepEqual(spoken('press enter, then typed tight jeans'), ['enter', 'tight jeans'])
  // One text, as with "type". It never becomes a click.
  assert.deepEqual(spoken('typed hello and click save'), ['hello and click save'])
  assert.throws(() => spoken('types of thing'))
  assert.throws(() => planLocal('typed hello')) // On the keyboard it is a mistake.
})

test('a short pause in a spoken command can be heard as a comma', () => {
  const spoken = (s) =>
    planLocal(s, undefined, { voice: true })
      .slice(0, -1)
      .map((a) => a.text ?? a.key ?? a.label ?? a.dy)
  for (const [said, ...steps] of [
    ['Type, bring a snack and a friend', 'bring a snack and a friend'],
    ['press control, S', 'primary+s'],
    ['press, the return, key', 'enter'],
    ['press page, down', 'pagedown'],
    ['press enter,', 'enter'],
    ['scroll down, a little', 200],
    ['copy, that', 'primary+c'],
    ['click on, save', 'save'],
    ['click, on the, save button', 'save'],
    ['click reply, all', 'reply all'],
    ['click, select all', 'select all'],
    // A list of steps.
    ['click file, click save as, type rooftop, press enter.', 'file', 'save as', 'rooftop', 'enter'],
    ['press enter and, type, hello', 'enter', 'hello'],
    ['click file, save', 'file save'], // One name, or two. A "wait" is no step here either.
    ['click save, wait', 'save wait'],
    // In a dictated text a comma is a comma, unless a key comes next.
    ['type milk, eggs and bread', 'milk, eggs and bread'],
    ['type, hello and click save', 'hello and click save'],
    ['type hello, press the button', 'hello, press the button'],
    ['type I went home then, typed it up', 'I went home then, typed it up'],
    ['type until then, press enter', 'until then, press enter'],
    ['type hello, then, press enter', 'hello', 'enter'],
    ['type hello and press enter, type world and press control S', 'hello', 'enter', 'world', 'primary+s'],
  ])
    assert.deepEqual(spoken(said), steps, said)
  assert.deepEqual(planLocal('click, 500, 300', undefined, { voice: true })[0], { name: 'click', x: 500, y: 300 })
  // On the keyboard a comma is meant.
  assert.equal(planLocal('click reply, all')[0].label, 'reply, all')
  assert.throws(() => planLocal('type, hello'))
})

test('design tool shortcuts accept a bare letter or digit and shift+letter, never other modifiers', () => {
  const spoken = (s) => planLocal(s, undefined, { voice: true })
  assert.deepEqual(
    spoken('Press F, then click Android compact.')
      .slice(0, 2)
      .map((a) => a.key ?? a.label),
    ['f', 'Android compact'],
  )
  assert.equal(spoken('Press shift A.')[0].key, 'shift+a')
  assert.equal(spoken('press T')[0].key, 't')
  assert.equal(spoken('press 1')[0].key, '1')
  assert.throws(() => spoken('Press alt F.'))
  assert.throws(() => spoken('Press shift 1.'))
})
test('only unique exact labels resolve and OCR always requests click approval', () => {
  const cmd = planLocal('click save NOTE')[0]
  assert.equal(resolveLabel(cmd, [save]).review, 'OCR · Save note')
  for (const boxes of [[], [save, save], [{ ...save, text: 'Save notebook' }]])
    assert.throws(() => resolveLabel(cmd, boxes))
})
test('local label commands require permission and obey guide mode before any capture', async () => {
  let captures = 0
  const actions = []
  const s = new Session(
    {
      locate: (cmd) => {
        captures++
        return resolveLabel(cmd, [save])
      },
      perform: (a) => actions.push(a),
    },
    () => {},
  )
  s.config.desktop = true
  await s.submit('click Save note')
  assert.equal(s.state.phase, 'error')
  s.config.localOcr = true
  s.config.guide = true
  await s.submit('circle Save note then click Save note')
  assert.equal(s.state.phase, 'error')
  assert.equal(captures, 0)
  await s.submit('circle Save note')
  assert.equal(captures, 1)
  assert.equal(actions[0].name, 'mark')
  s.config.guide = false
  for (const voice of [false, true]) {
    const pending = s.submit(voice ? 'click Save note.' : 'click Save note', { voice })
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(s.state.phase, 'review')
    s.review(s.state.id, false)
    await pending
    assert.equal(actions.length, 1)
  }
})
