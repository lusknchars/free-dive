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

test('rows that stand close together, and a soft shadow, do not mix two names', async () => {
  const rows = [
    ['Rename', 100, 40],
    ['Delete', 100, 58],
  ]
  assert.deepEqual(await look([[80, 20, 200, 120, 235]], rows, { x: 120, y: 51 }), ['', 'Rename'])
  // From the button to the page in 20 small steps.
  const shadow = Array.from({ length: 20 }, (_, i) => [140 + i, 40 + i, 200 - 2 * i, 80 - 2 * i, 242 - 8 * i])
  assert.deepEqual(await look(shadow, [['Preview', 212, 75, 255]], { x: 170 }), ['', 'Preview'])
})

test('two buttons that were read as one line keep their own names', async () => {
  const parts = [
    [60, 60, 160, 40, 90],
    [240, 60, 160, 40, 90],
    ...letters('Send', 124, 75, 255),
    ...letters('Save draft', 280, 75, 255),
  ]
  const at = async (x, line, own) => {
    const picture = drawing(parts, { x })
    const whole = { ...box('Send', 124, 75), right: 356, text: line }
    return (await lookAt(picture, async (bytes) => [bytes === picture.bytes ? whole : own])).risk
  }
  const draft = box('Save draft', 280, 75)
  // The edge between them looks like a sign.
  for (const line of ['Send | Save draft', '[ Send | Save draft |', 'Send ][ Save draft'])
    assert.equal(await at(320, line, draft), '', line)
  assert.equal(await at(320, 'Send Save draft', draft), 'send', 'without a sign nobody knows')
  assert.equal(await at(140, 'Send | Save draft', box('Send', 124, 75)), 'send')
  // All of it is written on this one button.
  const one = drawing([[140, 60, 220, 40, 90], ...letters('Send | Save draft', 180, 75, 255)], { x: 300 })
  const parted = async (bytes) =>
    bytes === one.bytes ? [box('Send | Save draft', 180, 75)] : [box('Save draft', 236, 75)]
  assert.equal((await lookAt(one, parted)).risk, 'send')
  // Nothing was read on the button alone, so the line is all there is.
  const single = drawing([[140, 60, 220, 40, 90], ...letters('Send', 180, 75, 255)], { x: 300 })
  const line = { ...box('Send', 180, 75), left: 136, text: '| Send' }
  assert.equal((await lookAt(single, async (bytes) => (bytes === single.bytes ? [line] : []))).risk, 'send')

  // The colour of one word in a name is no edge.
  const words = [...letters('Delete', 104, 75), [160, 68, 124, 24, 200], ...letters('my old branch', 168, 75)]
  const picture = drawing(words, { x: 220 })
  const read = async (bytes) =>
    bytes === picture.bytes ? [box('Delete my old branch', 112, 75)] : [box('my old branch', 168, 75)]
  assert.equal((await lookAt(picture, read)).risk, 'delete')
})

test('the words behind an empty box to tick are its name', async () => {
  const square = [
    [232, 72, 16, 16, 120],
    [233, 73, 14, 14, 250],
  ]
  const at = (name, left = 257, parts = square) => look(parts, [[name, left, 75]])
  assert.deepEqual(await at('Show the weather'), ['', 'Show the weather'])
  assert.equal((await at('Delete all copies'))[0], 'delete')
  // A round one, too.
  const ring = []
  for (let x = -8; x <= 8; x++)
    for (let y = -8; y <= 8; y++)
      if (Math.abs(Math.hypot(x, y) - 7.5) < 0.6) ring.push([240 + x, 80 + y, 1, 1, 120])
  assert.deepEqual(await at('Large', 257, ring), ['', 'Large'])
  // The name in front of it belongs to something else.
  const row = [
    ['Discard', 160, 75],
    ['Show the weather', 257, 75],
  ]
  assert.deepEqual(await look(square, row), ['', 'Show the weather'])
  // Words farther away.
  assert.equal((await at('Show the weather', 262))[0], 'unknown')
  // Icons: one without room in it, with a small hole, with a high or a pointed one.
  const block = [232, 72, 16, 16, 60]
  const high = [
    [234, 68, 12, 24, 60],
    [235, 69, 10, 22, 250],
  ]
  const pointed = Array.from({ length: 14 }, (_, i) => [233, 73 + i, i + 1, 1, 250])
  const icons = [[block], [block, [240, 77, 6, 6, 250]], high, [block, ...pointed]]
  for (const icon of icons)
    assert.equal((await at('Show the weather', 256, icon))[0], 'unknown', JSON.stringify(icon))
})

test('the line of an empty box that was read as a sign is no torn word', async () => {
  const name = ['Show the weather', 257, 75]
  const square = [
    [232, 72, 16, 16, 120],
    [233, 73, 14, 14, 250],
  ]
  const at = async (sign, parts, x = 240) => {
    const picture = drawing([...parts, ...letters(...name)], { x })
    return (await lookAt(picture, async () => [sign, box(...name)])).risk
  }
  // One side of the box, its lower line, or nearly all of it.
  const signs = [
    { text: '•', left: 232, right: 234, top: 73, bottom: 87 },
    { text: '_', left: 234, right: 246, top: 84, bottom: 88 },
    { text: '□', left: 232, right: 244, top: 72, bottom: 88 },
  ]
  for (const sign of signs) for (const x of [240, 300]) assert.equal(await at(sign, square, x), '', sign.text)
  // A box with a drawing in it, and something that is no box, can say more.
  const [sign] = signs
  const others = [
    [...square, [237, 77, 6, 6, 60]],
    [...square, [233, 79, 14, 2, 60]],
    [
      [232, 72, 22, 3, 60],
      [232, 72, 2, 16, 60],
    ],
  ]
  for (const other of others) assert.equal(await at(sign, other), 'unknown', JSON.stringify(other))
  // A round letter is empty inside too, but the rest of its word stands right beside it.
  const order = drawing([...square, ...letters('rder', 250, 75)], { x: 260 })
  assert.equal((await lookAt(order, async () => [sign, box('rder', 250, 75)])).risk, 'unknown')
})

test('a name that the first look has missed is read from closer', async () => {
  const button = [160, 60, 160, 40, 90]
  const see = async (text, first = []) => {
    const picture = drawing([button, ...letters('Save draft', 200, 75, 255)])
    let looks = 0
    const again = async () => (looks++, text ? [box(text, 200, 75)] : [])
    const { risk, name, words } = await lookAt(picture, async () => first, again)
    return [risk, name, looks, ...(first.length ? [words.includes(first[0].text)] : [])]
  }
  assert.deepEqual(await see('Save draft'), ['', 'Save draft', 2])
  assert.deepEqual(await see('Send draft'), ['send', 'Send draft', 2])
  // Nothing there from closer either. And a name that was read needs no second look.
  assert.deepEqual(await see(''), ['unknown', '', 2])
  assert.deepEqual(await see('Send draft', [box('Save draft', 200, 75)]), ['', 'Save draft', 0, true])
  // What only the first look has read around it is not forgotten.
  assert.deepEqual(await see('Save draft', [box('Delete 3 files?', 150, 20)]), ['', 'Save draft', 2, true])
})

test('what was not read asks: a torn word, an icon, a photo', async () => {
  const button = [160, 60, 160, 40, 90]
  const picture = drawing([button, ...letters('Saveandsend', 196, 75, 255)])
  assert.equal((await lookAt(picture, async () => [box('Save', 196, 75)])).risk, 'unknown')
  // The box of a word can end in the soft edge of its last letter, but no letter is so thin.
  const ends = async (short) => {
    const name = box('Save draft', 200, 75)
    const picture = drawing([button, ...letters('Save draft', 200, 75, 255)])
    return (await lookAt(picture, async () => [{ ...name, right: name.right - short }])).risk
  }
  assert.deepEqual([await ends(2.4), await ends(3)], ['', 'unknown'])

  assert.deepEqual(await look([[232, 72, 16, 16, 60]], []), ['unknown', ''])
  const icon = [[228, 60, 24, 24, 60]]
  assert.deepEqual(await look(icon, [['Pages', 222, 90]], { y: 72 }), ['', 'Pages'])
  assert.deepEqual(await look(icon, [['Trash', 222, 90]], { y: 72 }), ['delete', 'Trash'])

  // What only one of the two looks has read counts as well.
  const twice = drawing([button, ...letters('Delete', 216, 75, 255)])
  const seen = async (bytes) => [box(bytes === twice.bytes ? 'Delete' : 'Detail', 216, 75)]
  assert.equal((await lookAt(twice, seen)).risk, 'delete')

  const photo = drawing([])
  for (let i = 0; i < photo.bytes.length; i++) photo.bytes[i] = (i * 2654435761) >>> 24
  assert.equal((await lookAt(photo, async () => [])).risk, 'unknown')
})

test('an icon that was read as letters asks, and so does one without a name of its own', async () => {
  const button = [160, 60, 160, 40, 90]
  for (const letters of ['BB GG', 'IEE']) assert.equal((await look([button], [[letters, 216, 75, 255]]))[0], 'unknown')
  // The edge of such an icon.
  assert.equal((await look([], [['OQ', 200, 75]], { x: 232 }))[0], 'unknown')
  // Words that stand far away in the same line, or below but not in the middle.
  const icon = [[228, 60, 24, 24, 60]]
  assert.equal((await look([[232, 72, 16, 16, 60]], [['Report', 290, 75]]))[0], 'unknown')
  assert.equal((await look(icon, [['Pages', 250, 90]], { y: 72 }))[0], 'unknown')
  assert.equal((await look(icon, [['A long line of text below it', 130, 90]], { y: 72 }))[0], 'unknown')
  assert.equal((await look(icon, [['OQ', 234, 90]], { y: 72 }))[0], 'unknown')
  // A long word that was not read has no name below it.
  const long = drawing([...letters('Saveandsendit', 190, 75), ...letters('Pages', 222, 95)])
  assert.equal((await lookAt(long, async () => [box('Pages', 222, 95)])).risk, 'unknown')
  // The flat middle of a large icon.
  const large = [[208, 20, 64, 64, 200]]
  assert.equal((await look(large, [['Trash', 222, 90]], { y: 52 }))[0], 'delete')
  assert.equal((await look(large, [['Pages', 222, 90]], { y: 52 }))[0], '')
  // The line between two cells of a table is no letter.
  assert.deepEqual(await look([[196, 40, 1, 80, 120]], [['Total', 200, 75]], { x: 215 }), ['', 'Total'])
})

test('a cross behind the words is a button of its own, an icon in front of them is not', async () => {
  const label = [100, 60, 200, 40, 235]
  const words = ['Current page', 120, 75]
  const cross = [240, 75, 10, 10, 20]
  const at = (x, ...more) => look([label, cross], [words, ...more], { x })
  assert.deepEqual(await at(160), ['', 'Current page'])
  assert.deepEqual(await at(244), ['unknown', ''])
  // Readers take a cross for a letter, alone or as the end of the line.
  assert.deepEqual(await at(244, ['x', 240, 75]), ['unknown', ''])
  const line = drawing([label, cross, ...letters(...words)], { x: 244 })
  assert.equal((await lookAt(line, reader(line, [box('Current page  x', 120, 75)]))).risk, 'unknown')
  // Without a button around them, too.
  assert.deepEqual(await look([cross], [words], { x: 244 }), ['unknown', ''])
  // A word of its own stays a word, and an icon in front of its name has that name.
  assert.deepEqual(await look([label], [words, ['new', 240, 75]], { x: 250 }), ['', 'Current page new'])
  assert.deepEqual(await look([label, [104, 75, 10, 10, 20]], [words], { x: 108 }), ['', 'Current page'])
  assert.equal((await look([label, [104, 75, 10, 10, 20]], [['Delete page', 120, 75]], { x: 108 }))[0], 'delete')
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
