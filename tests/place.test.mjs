import assert from 'node:assert/strict'
import test from 'node:test'
import { lookAt, sameLook } from '../desktop/place.mjs'
import { box, drawing, letters, reader } from './drawing.mjs'

async function look(parts, words, options) {
  const picture = drawing(
    [...parts, ...words.flatMap(([text, x, y, shade]) => letters(text, x, y, shade))],
    options,
  )
  const { risk, name } = await lookAt(
    picture,
    reader(
      picture,
      words.map(([text, x, y]) => box(text, x, y)),
    ),
  )
  return [risk, name]
}

test('a button is what is written on it, wherever the pointer is on it', async () => {
  const button = [160, 60, 160, 40, 90]
  for (const x of [165, 240, 315]) {
    assert.deepEqual(await look([button], [['Save draft', 200, 75, 255]], { x }), ['', 'Save draft'])
    assert.deepEqual(await look([button], [['Delete', 216, 75, 255]], { x }), ['delete', 'Delete'])
    assert.deepEqual(await look([button], [['Buy now', 212, 75, 255]], { x }), ['pay', 'Buy now'])
  }
  // Two lines are still one button.
  const tall = [160, 50, 160, 60, 90]
  const lines = [
    ['Show options', 190, 60, 255],
    ['Pay later', 200, 90, 255],
  ]
  assert.equal((await look([tall], lines, { y: 62 }))[0], 'pay')
})

test('the next button and the next row of a menu do not count', async () => {
  const two = [
    [60, 60, 160, 40, 90],
    [240, 60, 160, 40, 90],
  ]
  const names = [
    ['Preview', 110, 75, 255],
    ['Delete', 296, 75, 255],
  ]
  assert.deepEqual(await look(two, names, { x: 140 }), ['', 'Preview'])
  assert.equal((await look(two, names, { x: 320 }))[0], 'delete')

  const rows = [
    ['Rename', 100, 40],
    ['Duplicate', 100, 70],
    ['Delete', 100, 100],
  ]
  const menu = [[80, 20, 200, 120, 235]]
  assert.deepEqual(await look(menu, rows, { x: 200, y: 45 }), ['', 'Rename'])
  assert.deepEqual(await look(menu, rows, { x: 130, y: 75 }), ['', 'Duplicate'])
  assert.equal((await look(menu, rows, { x: 200, y: 105 }))[0], 'delete')
  // Right between two rows nobody knows which one gets the click.
  assert.equal((await look(menu, rows, { x: 200, y: 90 }))[0], 'delete')
})

test('what was not read asks: a torn word, an icon, a photo', async () => {
  const button = [160, 60, 160, 40, 90]
  const picture = drawing([button, ...letters('Saveandsend', 196, 75, 255)])
  assert.equal((await lookAt(picture, async () => [box('Save', 196, 75)])).risk, 'unknown')

  assert.deepEqual(await look([[232, 72, 16, 16, 60]], []), ['unknown', ''])
  const icon = [[228, 60, 24, 24, 60]]
  assert.deepEqual(await look(icon, [['Pages', 222, 90]], { y: 72 }), ['', 'Pages'])
  assert.deepEqual(await look(icon, [['Trash', 222, 90]], { y: 72 }), ['delete', 'Trash'])

  const photo = drawing([])
  for (let i = 0; i < photo.bytes.length; i++) photo.bytes[i] = (i * 2654435761) >>> 24
  assert.equal((await lookAt(photo, async () => [])).risk, 'unknown')
})

test('an empty place is harmless, unless a risky word belongs to it', async () => {
  const field = [100, 60, 280, 40, 255]
  assert.deepEqual(await look([[98, 58, 284, 44, 120], field], []), ['', ''])
  // A wide row with its name on the left.
  const row = [20, 60, 440, 40, 235]
  assert.equal((await look([row], [['Delete account', 40, 75]], { x: 400 }))[0], 'delete')
  assert.equal((await look([row], [['Show details', 40, 75]], { x: 400 }))[0], '')
})

test('the edge of a row, a button or an icon still belongs to it', async () => {
  // Rows of 44 points without a line between them. The text is 17 points away.
  const rows = [
    ['Preview', 60, 40],
    ['Delete', 60, 84],
  ]
  assert.deepEqual(await look([], rows, { x: 90, y: 46 }), ['', 'Preview'])
  assert.equal((await look([], rows, { x: 200, y: 68 }))[0], 'delete')
  assert.equal((await look([], rows, { x: 200, y: 110 }))[0], 'delete')
  // Right beside a button without a name for it, and below an icon.
  const button = [[60, 100, 160, 40, 90]]
  assert.equal((await look(button, [], { x: 226, y: 98 }))[0], 'unknown')
  assert.equal((await look([[232, 50, 16, 16, 60]], [], { y: 82 }))[0], 'unknown')
  assert.equal((await look([[232, 20, 16, 16, 60]], [], { y: 82 }))[0], '')
  // A line across is only a border.
  assert.equal((await look([[0, 90, 480, 1, 120]], [], { y: 80 }))[0], '')
})

test('nobody knows what is below the pill', async () => {
  const button = [160, 60, 160, 40, 90]
  const name = [['Save draft', 180, 75, 255]]
  assert.deepEqual(await look([button], name, { x: 180, hidden: [[280, 50, 200, 110]] }), ['unknown', ''])
  assert.deepEqual(await look([button], name, { x: 180, hidden: [[340, 50, 140, 110]] }), ['', 'Save draft'])
})

test('a place looks the same only when none of its pixels has changed', async () => {
  const parts = [[160, 60, 160, 40, 90], ...letters('Save', 224, 75, 255)]
  const picture = drawing(parts)
  const seen = await lookAt(picture, async () => [box('Save', 224, 75)])
  assert.equal(sameLook(seen, drawing(parts)), true)
  assert.equal(sameLook(seen, drawing([...parts, [230, 80, 1, 1, 91]])), false)
  assert.equal(sameLook(seen, drawing([...parts, [10, 150, 30, 5, 0]])), true)
  assert.equal(sameLook(seen, drawing(parts, { x: 250 })), false)
  assert.equal(sameLook(seen, drawing(parts, { hidden: [[0, 0, 20, 20]] })), false)
  assert.equal(sameLook({ ...seen, area: null }, drawing(parts)), false)
})
