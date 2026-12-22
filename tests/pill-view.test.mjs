import test from 'node:test'
import assert from 'node:assert/strict'
import { between, loudness, pillMood, pillParts, pillView, sweep, union, words } from '../ui/pill.mjs'

test('the pill rests until something happens, and a question always comes first', () => {
  const view = (state) => pillView({ phase: 'idle', ...state })
  assert.equal(view({}), 'rest')
  assert.equal(view({ open: true }), 'bar')
  assert.equal(view({ mic: true }), 'talk')
  assert.equal(view({ note: true }), 'note')
  assert.equal(view({ phase: 'done', note: true, mic: true }), 'talk')
  assert.equal(view({ phase: 'thinking' }), 'talk')
  assert.equal(view({ phase: 'thinking', note: true }), 'work')
  assert.equal(view({ phase: 'thinking', note: true, compact: true }), 'talk')
  for (const phase of ['review', 'paused'])
    for (const state of [{}, { mic: true }, { note: true }, { open: true, compact: true }])
      assert.equal(view({ phase, ...state }), phase)
})

test('a review never offers the text box, and an open pill always does', () => {
  for (const open of [false, true])
    for (const typing of [false, true])
      for (const note of [false, true]) {
        const parts = (view) => pillParts({ view, open, typing, note })
        assert.deepEqual(parts('review'), { input: false, foot: false, rows: true })
        assert.equal(parts('bar').input, true)
        assert.equal(parts('paused').input, true)
        assert.equal(parts('talk').input, typing)
        assert.equal(parts('note').input, typing || open)
        assert.equal(parts('note').foot, open)
      }
  assert.deepEqual(pillParts({ view: 'rest' }), { input: false, foot: false, rows: false })
})

test('the parachute shows what is going on', () => {
  assert.equal(pillMood({ phase: 'idle' }), 'calm')
  assert.equal(pillMood({ phase: 'idle', mic: true }), 'listen')
  assert.equal(pillMood({ phase: 'thinking', mic: true }), 'think')
  assert.equal(pillMood({ phase: 'running' }), 'act')
  assert.equal(pillMood({ phase: 'review' }), 'ask')
  assert.equal(pillMood({ phase: 'paused' }), 'hold')
  assert.equal(pillMood({ phase: 'done', note: true }), 'done')
  assert.equal(pillMood({ phase: 'error', note: true }), 'error')
  assert.equal(pillMood({ phase: 'done' }), 'calm', 'the tick goes away with its message')
})

test('the reported area covers the whole flight, also where it shoots past the goal', () => {
  const small = { x: 180, y: 700, width: 86, height: 42 }
  const wide = { x: 14, y: 660, width: 420, height: 82 }
  const holds = (outer, inner) =>
    inner.x >= outer.x - 1e-9 &&
    inner.y >= outer.y - 1e-9 &&
    inner.x + inner.width <= outer.x + outer.width + 1e-9 &&
    inner.y + inner.height <= outer.y + outer.height + 1e-9
  assert.deepEqual(union(small, wide), { x: 14, y: 660, width: 420, height: 82 })
  for (const [from, to] of [
    [small, wide],
    [wide, small],
  ]) {
    const area = sweep(from, to)
    for (let part = 0; part <= 1.05; part += 0.05) assert.ok(holds(area, between(from, to, part)))
  }
})

test('live text is split so that finished words never move', () => {
  assert.deepEqual(words('Open the  downloads folder'), ['Open', ' the', '  downloads', ' folder'])
  assert.deepEqual(words('打开 Downloads 文件夹'), ['打', '开', ' Downloads', ' 文', '件', '夹'])
  assert.deepEqual(words(''), [])
  for (const text of ['Open the', '打开下载', 'a b ', ' x']) assert.equal(words(text).join(''), text)
  const [before, after] = [words('scroll down'), words('scroll down please')]
  assert.deepEqual(after.slice(0, before.length), before)
})

test('a quiet voice still moves the bars and a loud one stays in range', () => {
  assert.equal(loudness(0), 0)
  assert.equal(loudness(-1), 0)
  assert.ok(loudness(0.02) > 0.2)
  assert.equal(loudness(1), 1)
})
