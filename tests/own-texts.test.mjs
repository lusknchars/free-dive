// The free AI in texts that are already there: nothing of them may get lost.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readBoxes } from '../desktop/ocr.mjs'
import { findLine } from '../desktop/own-places.mjs'
import { planOwn } from '../desktop/own-vision.mjs'

const image = 'data:image/jpeg;base64,QUJDRA=='

// What a text reader finds: each letter is 10 wide, and a row 40 below the one before.
// `misread` changes a word as the reader does when the text cursor stands next to it.
const read = (text, misread = (word) => word) =>
  readBoxes(
    [
      '1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t',
      ...text.split('\n').flatMap((row, i) => {
        let x = 100
        return row.split(' ').map((word) => {
          x += (word.length + 1) * 10
          const place = [x - (word.length + 1) * 10, 100 + 40 * i, word.length * 10, 20]
          return [5, 1, 1, 1, i, 1, ...place, 96, misread(word)].join('\t')
        })
      }),
    ].join('\n'),
  )

// A small editor with a cursor, a selection and the ways of the mouse on each system.
function editor(text, windows) {
  let from = 0
  let to = 0
  let former = []
  // The selected part of each row.
  const selected = () => {
    let start = 0
    return text.split('\n').map((row) => {
      const part = [Math.max(from, start) - start, Math.min(to - start, row.length)]
      start += row.length + 1
      return part[0] < part[1] ? part.join() : ''
    })
  }
  const at = (x, y) => {
    const rows = text.split('\n')
    const row = Math.min(rows.length - 1, Math.max(0, Math.round((y - 110) / 40)))
    const before = rows.slice(0, row).join('\n').length + (row ? 1 : 0)
    return before + Math.min(rows[row].length, Math.max(0, Math.round((x - 100) / 10)))
  }
  const insert = (words) => {
    text = text.slice(0, from) + words + text.slice(to)
    from = to = from + words.length
  }
  const keys = {
    enter: () => insert('\n'),
    backspace: () => ((from = from === to ? Math.max(0, from - 1) : from), insert('')),
    home: () => (from = to = text.lastIndexOf('\n', from - 1) + 1),
    end: () => (from = to = (text + '\n').indexOf('\n', to)),
    'primary+a': () => ([from, to] = [0, text.length]),
  }
  return {
    get text() {
      return text
    },
    // The rows that look different after a selection, in thousandths of the screen's height.
    changed: () => selected().filter((part, i) => part !== (former[i] ?? '')).length * 30,
    perform(a) {
      former = selected()
      if (a.name === 'wait') return
      if (a.name === 'type') insert(a.text)
      else if (a.name === 'key') keys[a.key]()
      // Left of the text is another window.
      else if (a.name === 'click') from = to = a.x < 90 ? to : at(a.x, a.y)
      else if (a.name === 'drag') {
        const start = at(a.x, a.y)
        // This takes hold of the selected text, and drops it where it was.
        if (start >= from && start < to) return
        ;[from, to] = [start, at(a.x2, a.y2)]
      } else {
        assert.equal(a.name, 'doubleClick')
        const place = at(a.x, a.y)
        from = place - text.slice(0, place).match(/[\p{L}\p{N}]*$/u)[0].length
        to = place + text.slice(place).match(windows ? /^[\p{L}\p{N}]* */u : /^[\p{L}\p{N}]*/u)[0].length
      }
    },
  }
}

// Does what these answers of the model want, one look for each part.
async function edit(text, answers, { reader = true, platform = 'linux', words, changed, dropped } = {}) {
  const page = editor(text, platform === 'win32')
  const provider = { own: { address: async () => ({ address: 'http://127.0.0.1:9', key: 'a key' }) } }
  const asked = []
  const send = async (url, { body }) => {
    asked.push(JSON.parse(body).messages[1].content[1].text)
    const action = answers.shift() ?? { name: 'done', text: 'It is there.' }
    const content = JSON.stringify({ seen: 'A text', left: 'something', action })
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] })
  }
  const task = { goal: 'Change the text', history: [], memory: [], config: {}, activity: {}, platform }
  if (reader) task.words = async (near) => (words ? words(page.text, near) : read(page.text))
  task.changedRows = (place) => (changed ? changed(page, place) : page.changed())
  for (;;) {
    const next = await planOwn(provider, task, image, undefined, send)
    if (next.at(-1).name === 'done')
      return {
        text: page.text,
        asked,
        steps: task.history.map((a) => a.text ?? a.key ?? a.name).join(' · '),
        places: task.history.map((a) => a.x),
      }
    // FreeDive looks again when the screen has changed before a step.
    if (dropped?.()) continue
    next.forEach(page.perform)
    task.history.push(...next)
  }
}
const list = 'Shopping list\nmilk\neggs\nbread'
const row = (i, x = 120) => ({ x, y: 110 + 40 * i })
const add = (line, i, text, where = 'below') => ({ name: 'newLine', where, line, ...row(i), text })
const change = (old, words, i = 0) => ({ name: 'change', old, new: words, ...row(i, 300) })

test('a new line goes next to the line that the model names', async () => {
  for (const [action, text, steps] of [
    [add('bread', 3, 'coffee'), list + '\ncoffee', 'click · enter · coffee'],
    // The model may give the line itself once more.
    [add('bread', 3, 'bread\ncoffee\ntea\n'), list + '\ncoffee\ntea', 'click · enter · coffee · enter · tea'],
    [add('milk', 1, 'coffee'), 'Shopping list\nmilk\ncoffee\neggs\nbread', 'click · enter · coffee'],
    [add('Shopping list', 0, 'For Friday', 'above'), 'For Friday\n' + list, 'click · For Friday · enter'],
    [add('eggs', 2, 'coffee\neggs', 'above'), 'Shopping list\nmilk\ncoffee\neggs\nbread', 'click · coffee · enter'],
    [add('bread', 3, '\ncoffee', 'end'), list + '\ncoffee', 'click · enter · coffee'],
    [add('Shopping list', 0, 'For Friday\n', 'start'), 'For Friday\n' + list, 'click · For Friday · enter'],
    [add('bread', 3, ' - tea\n  cold', 'end'), list + '\n- tea\n  cold', 'click · enter · - tea · enter ·   cold'],
    // Two line breaks leave one line empty.
    [
      add('bread', 3, '\n\n\nBest regards,\nBen', 'end'),
      list + '\n\nBest regards,\nBen',
      'click · enter · enter · Best regards, · enter · Ben',
    ],
    [add('Shopping list', 0, 'For Friday\n\n', 'start'), 'For Friday\n\n' + list, 'click · For Friday · enter · enter'],
  ]) {
    const result = await edit(list, [action])
    assert.deepEqual([result.text, result.steps, result.asked.length], [text, steps, 2])
    // Without a text reader the keys find the edge of the line.
    const keys = await edit(list, [action], { reader: false })
    assert.deepEqual(
      [keys.text, keys.steps],
      [text, steps.replace('click', /above|start/.test(action.where) ? 'click · home' : 'click · end')],
    )
  }
  // The model named the left edge of a line, and the click went beside the window.
  const near = { ...add('bread', 3, 'coffee'), x: 80 }
  for (const reader of [true, false]) assert.equal((await edit(list, [near], { reader })).text, list + '\ncoffee')
  // The place that the model gives may be a row away, and one letter may be wrong.
  assert.equal((await edit(list, [add('Breod.', 1, 'coffee')])).text, list + '\ncoffee')
  // What was typed just now needs no click.
  const two = await edit(list, [add('bread', 3, 'coffee', 'end'), add('coffee', 4, 'tea', 'end')])
  assert.deepEqual([two.text, two.steps], [list + '\ncoffee\ntea', 'click · enter · coffee · enter · tea'])
  assert.match(
    two.asked.at(-1),
    /so far: \n1\. added "coffee" below the line "bread"\n2\. added "tea" below the line "coffee"\n/,
  )
  // The same line can be there twice.
  const twice = 'Monday\nmilk\nTuesday\nmilk'
  assert.equal((await edit(twice, [add('milk', 1, 'tea')])).text, 'Monday\nmilk\ntea\nTuesday\nmilk')
  assert.equal((await edit(twice, [add('milk', 3, 'tea')])).text, twice + '\ntea')
})

test('a long line ends in its last row and begins in its first one', () => {
  const labels = read('Dear Anna,\nthank you for the letter that came\nwith the flowers on Monday.\nSee you soon')
  const line = 'thank you for the letter that came with the flowers on Monday.'
  assert.deepEqual(findLine(labels, { line, x: 300, y: 150 }), { x: 375, y: 190 })
  assert.deepEqual(findLine(labels, { line, x: 300, y: 190 }, true), { x: 100, y: 150 })
  for (const none of ['Best wishes', ' ']) assert(!findLine(labels, { line: none, x: 300, y: 190 }), none)
  // A line of signs only is still a line.
  assert.deepEqual(findLine(read('{\n  a\n}'), { line: '}', x: 100, y: 190 }), { x: 115, y: 190 })
})

test('other words take the place of the old ones, and all the rest stays', async () => {
  const text = 'We meet on Tuesday in the small room.\nSay hello to Ana (from Rome) and greet("Ana").'
  for (const [old, words, result, i] of [
    ['Tuesday', 'Thursday', 'We meet on Thursday in the small room.'],
    ['on Tuesday in', 'on Thursday in', 'We meet on Thursday in the small room.'],
    ['small room', 'big hall', 'We meet on Tuesday in the big hall.'],
    ['small room.', 'big hall.', 'We meet on Tuesday in the big hall.'],
    ['room.', 'hall!', 'We meet on Tuesday in the small hall!'],
    ['room', 'hall', 'We meet on Tuesday in the small hall.'],
    // Words are added or go away together with one space.
    ['Tuesday', 'Tuesday at ten', 'We meet on Tuesday at ten in the small room.'],
    ['We', 'Today we', 'Today we meet on Tuesday in the small room.'],
    ['meet', 'all meet', 'We all meet on Tuesday in the small room.'],
    ['the small room', 'the room', 'We meet on Tuesday in the room.'],
    ['on Tuesday', '', 'We meet in the small room.'],
    ['in the small room.', '', 'We meet on Tuesday'],
    ['Rome', 'Paris', 'Say hello to Ana (from Paris) and greet("Ana").', 1],
    ['(from Rome)', '', 'Say hello to Ana and greet("Ana").', 1],
    ['(from Rome)', '(now in Paris)', 'Say hello to Ana (now in Paris) and greet("Ana").', 1],
  ]) {
    const rows = text.split('\n')
    rows[i ?? 0] = result
    for (const platform of ['linux', 'win32'])
      assert.equal(
        (await edit(text, [change(old, words, i)], { platform })).text,
        rows.join('\n'),
        `${platform}: ${old} → ${words}`,
      )
  }
  // The name inside the brackets is the one that is meant when the place says so.
  const inside = await edit('greet("Ana")', [change('Ana', 'Ben')])
  assert.deepEqual([inside.text, inside.steps], ['greet("Ben")', 'doubleClick · Ben'])
  // A whole row goes away with its line, but not if something else stands next to it.
  assert.equal((await edit(list, [change('eggs', '', 2)])).text, 'Shopping list\nmilk\nbread')
  // The dash or the number of a line in a list goes too, but no other sign.
  for (const [before, i, after] of [
    ['To buy:\n- milk\n- eggs\n- bread', 2, 'To buy:\n- milk\n- bread'],
    ['1. milk\n2. fresh eggs', 1, '1. milk'],
    ['milk + eggs', 0, 'milk +'],
    ['we eggs', 0, 'we'],
  ])
    assert.equal(
      (await edit(before, [change(/fresh/.test(before) ? 'fresh eggs' : 'eggs', '', i)])).text,
      after,
      before,
    )
  assert.equal(
    (await edit('eggs      12\nmilk      3', [{ ...change('milk', '', 1), x: 120 }])).text,
    'eggs      12\n      3',
  )
  // Of small letters the reader takes the dash for a label of its own.
  const apart = (text) => [true, false].flatMap((sign) => read(text, (word) => ((word === '-') === sign ? word : ' ')))
  for (const [before, old, words, after] of [
    ['To buy:\n- milk\n- eggs', 'eggs', '', 'To buy:\n- milk'],
    ['To buy:\n- milk\n- eggs', '- eggs', '', 'To buy:\n- milk'],
    ['To buy:\n- milk\n- eggs', '- eggs', '- fresh eggs', 'To buy:\n- milk\n- fresh eggs'],
    ['To buy:\n- milk\n- fresh eggs', 'fresh', '', 'To buy:\n- milk\n- eggs'],
    // Another list next to this one stays.
    [
      'Now:       Later:\n- milk     - jam\n- bread    - eggs',
      'eggs',
      '',
      'Now:       Later:\n- milk     - jam\n- bread    -',
    ],
  ])
    assert.equal((await edit(before, [{ ...change(old, words, 2) }], { words: apart })).text.trimEnd(), after, old)
  assert.equal(
    (await edit('- milk\n- eggs', [add('milk', 0, '- tea', 'start')], { words: apart })).text,
    '- tea\n- milk\n- eggs',
  )
})

test('words that are not on the screen change nothing', async () => {
  const again = await edit(list, [change('butter', 'cheese'), change('eggs', 'six eggs', 2)])
  assert.deepEqual([again.text, again.asked.length], ['Shopping list\nmilk\nsix eggs\nbread', 3])
  assert.match(again.asked[1], /Important: "butter" was not found/)
  const line = await edit(list, [add('jam and butter', 3, 'coffee'), add('bread', 3, 'coffee')])
  assert.deepEqual([line.text, line.steps], [list + '\ncoffee', 'click · enter · coffee'])
  assert.match(line.asked[1], /Important: "jam and butter" was not found/)
  for (const answers of [
    [change('butter', 'cheese'), change('jam', 'cheese')],
    [change('eggs', 'eggs', 2), change('eggs', 'eggs', 2)],
  ])
    await assert.rejects(edit(list, answers), /什么都没有改/)
  await assert.rejects(
    edit(list, [change('eggs', 'ham', 2), change('eggs', 'ham', 2)], { reader: false }),
    /什么都没有改/,
  )
  // A missing text reader has its own message, which says what to install.
  const words = () => {
    throw Error('Local OCR unavailable.')
  }
  await assert.rejects(edit(list, [change('eggs', 'ham', 2)], { words }), /OCR/)
})

test('the text cursor is no sign of the text', async () => {
  const cursor = (at, sign) => ({ words: (text) => read(text, (word) => (word === at ? sign : word)) })
  const text = 'We meet in the small hall at ten.'
  for (const sign of ['hall|', 'hall]', '|hall', '[hall']) {
    const result = await edit(text, [change('small hall', 'big room')], cursor('hall', sign))
    assert.equal(result.text, 'We meet in the big room at ten.', sign)
  }
  // Real ones come in pairs, and they stay.
  for (const [before, after] of [
    ['See [small hall] and go', 'See [big room] and go'],
    ['| small hall | ten |', '| big room | ten |'],
  ])
    assert.equal((await edit(before, [change('small hall', 'big room')])).text, after)
  // The reader misses the row with the cursor, so the keys find its edge.
  const blind = { words: (text) => read(text).filter((o) => o.text !== 'milk') }
  for (const where of ['above', 'below']) {
    const result = await edit('milk\neggs', [add('milk', 0, 'bread', where)], blind)
    assert.equal(result.text, where === 'above' ? 'bread\nmilk\neggs' : 'milk\nbread\neggs')
    // On a Mac these keys only scroll.
    await assert.rejects(
      edit('milk\neggs', [add('milk', 0, 'bread', where), add('milk', 0, 'bread', where)], {
        ...blind,
        platform: 'darwin',
      }),
      /什么都没有改/,
    )
  }
})

test('the reader looks where the model points, and a lone dash is not a line', async () => {
  const text = 'Shopping list\n- milk\n- bread'
  const places = []
  // Of small letters it may see only the dash.
  const words = (now, near) => {
    places.push([near.x, near.y])
    return read(now, (word) => (word === 'bread' ? ' ' : word))
  }
  const coffee = add('- bread', 2, '- coffee')
  const result = await edit(text, [coffee, change('milk', 'cream', 1)], { words })
  assert.equal(result.text, 'Shopping list\n- cream\n- bread\n- coffee')
  assert.equal(result.steps, 'click · end · enter · - coffee · doubleClick · cream')
  assert.deepEqual(places, [
    [120, 190],
    [300, 150],
  ])
  await assert.rejects(edit(text, [coffee, coffee], { words, platform: 'darwin' }), /什么都没有改/)
})

test('what has worked is not done twice and not taken back', async () => {
  const text = 'We meet in the small room.\nThe small room is warm.'
  const there = change('small room', 'big hall')
  const back = change('big hall', 'small room')
  const once = await edit(text, [there, back])
  assert.deepEqual([once.text, once.asked.length], ['We meet in the big hall.\nThe small room is warm.', 3])
  assert.match(once.asked[2], /Important: you have already changed "small room" to "big hall"\. That has worked/)
  await assert.rejects(edit(text, [there, back, back]), /检测到连续重复/)
  // The model has to read that a deletion worked, and that there is nothing left to delete.
  const less = change('eggs', '', 2)
  const deleted = await edit(list, [less, less])
  assert.deepEqual([deleted.text, deleted.asked.length], ['Shopping list\nmilk\nbread', 3])
  assert.match(deleted.asked[1], /so far: \n1\. deleted "eggs"\n/)
  assert.match(deleted.asked[2], /Important: you have already deleted "eggs"\. That has worked/)
  await assert.rejects(edit(list, [less, less, less]), /检测到连续重复/)
  // The same words can stand in another line, too.
  const all = await edit(text, [there, change('small room', 'big hall', 1)])
  assert.equal(all.text, 'We meet in the big hall.\nThe big hall is warm.')
  const eggs = change('eggs', 'six eggs', 2)
  assert.equal((await edit(list, [eggs, eggs])).text, 'Shopping list\nmilk\nsix eggs\nbread')
  const coffee = await edit(list, [add('bread', 3, 'coffee'), add('eggs', 2, 'Coffee')])
  assert.deepEqual([coffee.text, coffee.asked.length], [list + '\ncoffee', 3])
})

test('a whole text is never written over without a second look', async () => {
  const write = { name: 'write', what: 'text', ...row(3), text: 'coffee', replace: true, enter: false }
  const saved = await edit(list, [write, add('bread', 3, 'coffee')])
  assert.deepEqual([saved.text, saved.steps], [list + '\ncoffee', 'click · primary+a · click · enter · coffee'])
  assert.match(saved.asked[1], /pressed primary\+a\n\nImportant: primary\+a has just selected a whole text/)
  // "Write something else instead" is a wish, too.
  const wanted = await edit(list, [write, write])
  assert.deepEqual([wanted.text, wanted.steps, wanted.asked.length], ['coffee', 'click · primary+a · coffee', 3])
  // Something else is wanted: one word of it.
  const word = await edit(list, [write, change('eggs', 'ham', 2)])
  assert.deepEqual(
    [word.text, word.steps],
    ['Shopping list\nmilk\nham\nbread', 'click · primary+a · doubleClick · ham'],
  )
  // One row is a field, and an unknown screen is no reason to stop.
  for (const [text, more] of [
    ['lamps', {}],
    ['', {}],
    [list, { changed: () => null }],
  ]) {
    const field = await edit(text, [{ ...write, ...row(0) }], more)
    assert.deepEqual([field.text, field.asked.length], ['coffee', 2])
  }
})

test('a whole text does not go away when one line of it has to', async () => {
  const cut = { name: 'write', what: 'text', ...row(3), text: '', replace: true, enter: false }
  const rest = { ...cut, text: 'Shopping list\nmilk\neggs' }
  const key = (key) => ({ name: 'key', key })
  const less = [change('bread', '', 3)]
  const steps = 'click · primary+a · click · drag · backspace · backspace'
  for (const answers of [
    [cut],
    [cut, key('delete')],
    [cut, key('backspace')],
    [cut, { name: 'wait' }, key('delete')],
    [cut, cut],
    [rest, cut],
  ]) {
    const result = await edit(list, [...answers, ...less])
    assert.equal(result.text, 'Shopping list\nmilk\neggs')
    assert.equal(result.steps.replace(' · wait', ''), steps)
    assert.match(
      result.asked[1],
      /Important: .* so nothing was (?:deleted\. To delete one line|written\. Use) .*change/,
    )
    assert.match(result.asked[answers.length], /Important: .* so nothing was deleted/)
  }
  for (const again of [cut, ...['delete', 'backspace', 'enter', 'space', 'tab'].map(key)])
    await assert.rejects(edit(list, [cut, again, again]), /什么都没有改/, again.key ?? again.name)
  // A plan that came to nothing changes nothing: all of the text is still selected.
  let plans = 0
  const second = await edit(list, [cut, ...less, key('delete'), ...less], { dropped: () => ++plans === 3 })
  assert.deepEqual([second.text, second.steps], ['Shopping list\nmilk\neggs', steps])
  // The click goes into the middle of "bread": behind it is the cursor, and it blinks.
  assert.deepEqual(second.places.slice(2, 4), [125, 100])
  for (const look of [1, 2, 3]) assert.match(second.asked[look], /Important: .* so nothing was deleted/)
  // All of it can go, too, but only step by step.
  assert.equal((await edit(list, [key('primary+a'), key('backspace')])).text, '')
})

test('nothing is typed when a double click or a drag has missed the words', async () => {
  for (const rows of [0, 90]) {
    let looks = 0
    const result = await edit(list, [change('eggs', 'ham', 2)], { changed: () => (looks++ ? null : rows) })
    assert.deepEqual([result.text, result.steps, result.asked.length], [list, 'doubleClick', 2])
    assert.match(result.asked[1], /Important: that step did not select the words/)
  }
})

test('only the row of the words counts, and the whole screen for a whole text', async () => {
  const places = []
  const changed = (page, place) => (places.push(place), page.changed())
  const write = { name: 'write', what: 'text', ...row(3), text: 'coffee', replace: true, enter: false }
  await edit(list, [change('eggs', 'ham', 2), write], { changed })
  assert.equal(places.length, 2)
  assert.ok(Math.abs(places[0] - row(2).y) < 20, String(places[0]))
  assert.equal(places[1], undefined)
})
