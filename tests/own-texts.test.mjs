// The free AI in texts that are already there: nothing of them may get lost.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readBoxes, wordPlaces } from '../desktop/ocr.mjs'
import { goneToo, judge, lineAt, movedBy, spoiled } from '../desktop/own-check.mjs'
import { findLine, findWords } from '../desktop/own-places.mjs'
import { planOwn } from '../desktop/own-vision.mjs'
import { because } from '../src/actions.mjs'
import { english } from '../ui/words.mjs'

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

// The same in a window whose menu bar stands right above its text.
const withMenu = (text) => read('File  Edit  View  Help\n' + text).map((o) => Object.assign(o, { y: o.y - 40 }))

// A small editor with a cursor, a selection and the ways of the mouse on each system.
// A word processor (`lists`) puts the dash of a list in front of a new line by itself.
// `undoes` says what one undo takes back: the last step, a `word`, or `all` that was typed since
// the last click. Notepad does the last one only `once`, and then it puts the words back again.
// One like TextEdit (`corrects`) looks at a word when Enter ends it, and the line then breaks behind
// the sign that stands right behind the word. One on a Mac can show its idea for a word that is being
// typed in a bubble, which `covers` the next two rows until the text cursor moves.
function editor(text, platform, lists, { undoes, misses, corrects, covers } = {}) {
  const [windows, mac] = [platform === 'win32', platform === 'darwin']
  let from = 0
  let to = 0
  let former = []
  let saved
  let typed = false
  let bubble
  let undo = []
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
    enter: () => {
      const sign = corrects && /[\p{L}\p{N}]$/u.test(text.slice(0, from)) && text.slice(to).match(/^[^\s\p{L}\p{N}]+/u)
      if (sign) from = to = to + sign[0].length
      insert('\n' + ((lists && text.slice(0, from).split('\n').at(-1).match(/^- (?=.)/)?.[0]) || ''))
    },
    up: () => {
      const start = text.lastIndexOf('\n', from - 1) + 1
      from = to = start ? Math.min(start - 1, text.lastIndexOf('\n', start - 2) + 1 + from - start) : 0
    },
    delete: () => ((to = from === to ? to + 1 : to), insert('')),
    'primary+s': () => (saved = text),
    'primary+z': () => {
      const now = text
      text = undoes === 'never' ? text : (undo.pop() ?? text)
      if (undoes === 'once') undo = [now]
    },
    backspace: () => ((from = from === to ? Math.max(0, from - 1) : from), insert('')),
    home: () => mac || (from = to = text.lastIndexOf('\n', from - 1) + 1),
    'primary+left': () => (from = to = text.lastIndexOf('\n', from - 1) + 1),
    end: () => (from = to = (text + '\n').indexOf('\n', to)),
    'primary+a': () => ([from, to] = [0, text.length]),
    right: () => (from = to = from === to ? Math.min(text.length, to + 1) : to),
  }
  return {
    get text() {
      return text
    },
    get saved() {
      return saved
    },
    isFree: (o) => bubble === undefined || ![1, 2].includes(Math.round((o.y - 110) / 40) - bubble),
    // The rows that look different after a selection, in thousandths of the screen's height.
    changed: () => selected().filter((part, i) => part !== (former[i] ?? '')).length * 30,
    perform(a) {
      former = selected()
      if (/^(?:wait|move|scroll)$/.test(a.name)) return
      const missed = a.name === 'click' && misses?.(a)
      const edits = /^(?:enter|delete|backspace)$/.test(a.key) || a.name === 'type'
      if (edits && !(typed && /all|once/.test(undoes))) undo.push(text)
      typed = edits || (typed && missed)
      bubble = undefined
      if (a.name === 'type') {
        a.text.split(undoes === 'word' ? /(?<= )/ : /(?!)/).forEach((word, i) => {
          if (i) undo.push(text)
          insert(word)
        })
        if (covers && /\p{L}$/u.test(a.text)) bubble = text.slice(0, from).split('\n').length - 1
      }
      else if (a.name === 'key') keys[a.key]()
      // Left of the text is another window.
      else if (a.name === 'click') from = to = missed || a.x < 90 ? to : at(a.x, a.y)
      else if (a.name === 'drag') {
        const start = at(a.x, a.y)
        // This takes hold of the selected text, and drops it where it was.
        if (start >= from && start < to) return
        ;[from, to] = [start, at(a.x2, a.y2)].sort((one, other) => one - other)
      } else {
        assert.equal(a.name, 'doubleClick')
        const place = at(a.x, a.y)
        // Notepad on a Windows server takes everything up to the next space, and that too.
        from = place - text.slice(0, place).match(windows ? /\S*$/ : /[\p{L}\p{N}]*$/u)[0].length
        to = place + text.slice(place).match(windows ? /^\S* */ : /^[\p{L}\p{N}]*/u)[0].length
      }
    },
  }
}

// Does what these answers of the model want, one look for each part.
async function edit(text, answers, more = {}) {
  const { reader = true, platform = 'linux', words, changed, dropped, lists, screenHeight, goal = 'Change the text at the top' } = more
  const page = editor(text, platform, lists, more)
  more.opened?.(page)
  const provider = { own: { address: async () => ({ address: 'http://127.0.0.1:9', key: 'a key' }) } }
  const asked = []
  let isOver = false
  const send = async (url, { body }) => {
    asked.push(JSON.parse(body).messages[1].content[1].text)
    isOver = !answers.length
    const action = answers.shift() ?? { name: 'done', text: 'It is there.' }
    const content = JSON.stringify({ seen: 'A text', left: 'something', action })
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] })
  }
  const task = { goal, history: [], memory: [], config: {}, activity: {}, platform, screenHeight }
  if (reader)
    task.words = async (near, closer) =>
      (words ? words(page.text, near, closer) : read(page.text))?.filter(page.isFree)
  task.changedRows = (place) => (changed ? changed(page, place) : page.changed())
  // The model says that it is done, but its step was not made: then FreeDive does not believe it.
  const isUnfound = ({ message }) => isOver && /没有改$|避免丢字已停下$/.test(message)
  for (;;) {
    const next = await planOwn(provider, task, image, undefined, send).catch((error) => {
      if (!isUnfound(error)) throw error
      return [{ name: 'done', failed: error.message }]
    })
    if (next.at(-1).name === 'done')
      return {
        failed: next.at(-1).failed,
        text: page.text,
        saved: page.saved,
        asked,
        steps: task.history.map((a) => a.text ?? a.key ?? a.name).join(' · '),
        places: task.history.map((a) => a.x),
        reviews: task.history.map((a) => a.review ?? ''),
        reasons: task.history.map((a) => a[because] ?? ''),
      }
    // FreeDive looks again when the screen has changed before a step.
    if (dropped?.(next)) continue
    next.forEach(page.perform)
    task.history.push(...next)
  }
}
const list = 'Shopping list\nmilk\neggs\nbread'
const row = (i, x = 120) => ({ x, y: 110 + 40 * i })
const add = (line, i, text, where = 'below') => ({ name: 'newLine', where, line, ...row(i), text })
const change = (old, words, i = 0) => ({ name: 'change', old, new: words, ...row(i, 300) })
const said = { name: 'done', text: 'It is done.' }
// With these words the request does not only name one line and its new place. Then the model has to say each step.
const long = (goal) => goal + ', because that is important'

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
    /so far: \n1\. added "coffee" below the line "bread", and that has worked.*\n2\. added "tea" below the line "coffee", /,
  )
  // The same line can be there twice.
  const twice = 'Monday\nmilk\nTuesday\nmilk'
  assert.equal((await edit(twice, [add('milk', 1, 'tea')])).text, 'Monday\nmilk\ntea\nTuesday\nmilk')
  assert.equal((await edit(twice, [add('milk', 3, 'tea')])).text, twice + '\ntea')
})

test('a long line ends in its last row and begins in its first one', () => {
  const labels = read('Dear Anna,\nthank you for the letter that came\nwith the flowers on Monday.\nSee you soon')
  const line = 'thank you for the letter that came with the flowers on Monday.'
  const edge = (...at) => {
    const { x, y } = findLine(...at)
    return { x, y }
  }
  assert.deepEqual(edge(labels, { line, x: 300, y: 150 }), { x: 375, y: 190 })
  assert.deepEqual(edge(labels, { line, x: 300, y: 190 }, true), { x: 100, y: 150 })
  for (const none of ['Best wishes', ' ']) assert(!findLine(labels, { line: none, x: 300, y: 190 }), none)
  // A line of signs only is still a line.
  assert.deepEqual(edge(read('{\n  a\n}'), { line: '}', x: 100, y: 190 }), { x: 115, y: 190 })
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
  const answers = [change('Ana', 'Ben'), change('greet("Ana")', 'greet("Ben")')]
  const windows = await edit('greet("Ana")', answers, { platform: 'win32' })
  assert.deepEqual([windows.text, windows.steps], ['greet("Ben")', 'drag · greet("Ben")'])
  assert.match(windows.asked[1], /Important: "Ana" is only a part of "greet\("Ana"\)" there, so nothing was changed yet/)
  // The text cursor behind the words is no sign.
  const blinks = (text) => read(text.replace('Anna,', 'Anna,|'))
  const letter = await edit('Dear Anna,\nthank you.', [change('Anna', 'Maria')], { platform: 'win32', words: blinks })
  assert.equal(letter.text, 'Dear Maria,\nthank you.')
  // It is no letter either, if it is known to stand there. Then the word is not looked for elsewhere.
  const packing = 'Socks box\n- tent\n- socks\n- book'
  const looksLikeL = (at) => (text) => {
    const labels = read(text.replace('- socks\n', '- socksL\n'))
    for (const label of labels) if (/socksL/.test(label.text)) label.cursor = wordPlaces(label).at(-1).right + at
    return labels
  }
  const known = await edit(packing, [change('socks', '', 2)], { platform: 'win32', words: looksLikeL(-10) })
  assert.deepEqual([known.text, known.asked.length], ['Socks box\n- tent\n- book', 2])
  const far = await edit(packing, [change('socks', '', 2)], { platform: 'win32', words: looksLikeL(-60) })
  assert.match(far.asked[1], /"socks" can be in the line "Socks box" or in the line "- socksL"/)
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

test('the number of the next line is no line with only a sign', async () => {
  // Of small letters the reader takes the number for a label of its own, and it can be read better the next time.
  const words = (now) =>
    [true, false].flatMap((sign) =>
      read(now, (word) =>
        /^\d\.$/.test(word) !== sign ? ' ' : word === '3.' && now.includes('rain') ? "'3." : word,
      ),
    )
  const all = await edit(
    'Shopping list\n1. water bottle\n2. rain coat\n3. stamps\n4. lamp',
    [change('2. rain coat', '', 2)],
    { words },
  )
  assert.equal(all.text, 'Shopping list\n1. water bottle\n3. stamps\n4. lamp')
  // One more Backspace would take a letter of the line above.
  assert.equal(all.steps, 'drag · backspace · backspace')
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
  const words = (now, near, closer) => {
    places.push([near.x, near.y, ...(closer ? ['closer'] : [])])
    return read(now, (word) => (word === 'bread' ? ' ' : word))
  }
  const coffee = add('- bread', 2, '- coffee')
  const result = await edit(text, [coffee, change('milk', 'cream', 1)], { words })
  assert.equal(result.text, 'Shopping list\n- cream\n- bread\n- coffee')
  assert.equal(result.steps, 'click · end · enter · - coffee · doubleClick · cream')
  assert.deepEqual(places, [
    [120, 190],
    [120, 190, 'closer'],
    // A small model can point too high or too low.
    [120, 250],
    [120, 130],
    // Whether the new words are in a line of their own.
    [120, 190],
    [300, 150],
    // Then whether the right words are selected, and whether all has worked.
    [130, 150],
    [130, 150],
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
  await assert.rejects(edit(text, [there, back, back]), /请检查/)
  // The model has to read that a deletion worked, and that there is nothing left to delete.
  const less = change('eggs', '', 2)
  const deleted = await edit(list, [less, less])
  assert.deepEqual([deleted.text, deleted.asked.length], ['Shopping list\nmilk\nbread', 3])
  assert.match(deleted.asked[1], /so far: \n1\. deleted "eggs", and that has worked.*\n/)
  assert.match(deleted.asked[2], /Important: you have already deleted "eggs"\. That has worked/)
  await assert.rejects(edit(list, [less, less, less]), /请检查/)
  // It may only have forgotten to save.
  const kept = await edit(list, [less, less, less, said], { goal: 'Take out the eggs and save it' })
  assert.deepEqual([kept.saved, kept.asked.length], ['Shopping list\nmilk\nbread', 4])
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
  // The colours of the selected text go away first. Two quick clicks would be a double click.
  const clear = 'click · primary+a · click · wait · '
  assert.deepEqual([saved.text, saved.steps], [list + '\ncoffee', clear + 'click · enter · coffee'])
  assert.match(saved.asked[1], /pressed primary\+a\n\nImportant: primary\+a has just selected a whole text/)
  // "Write something else instead" is a wish, too.
  const wanted = await edit(list, [write, write])
  assert.deepEqual([wanted.text, wanted.steps, wanted.asked.length], ['coffee', 'click · primary+a · coffee', 3])
  // Something else is wanted: one word of it.
  const word = await edit(list, [write, change('eggs', 'ham', 2)])
  assert.deepEqual(
    [word.text, word.steps],
    ['Shopping list\nmilk\nham\nbread', clear + 'doubleClick · ham'],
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
  const steps = 'click · primary+a · click · wait · drag · backspace · backspace'
  for (const answers of [
    [cut, cut],
    [cut, cut, key('delete')],
    [cut, cut, key('backspace')],
    [cut, cut, { name: 'wait' }, key('delete')],
    [cut, cut, cut],
    [rest, cut],
  ]) {
    const result = await edit(list, [...answers, ...less])
    assert.equal(result.text, 'Shopping list\nmilk\neggs')
    assert.equal(result.steps.replace('primary+a · wait', 'primary+a'), steps)
    assert.match(result.asked[1], /Important: .* so nothing was (?:done\. To delete one line|written\. These lines) .*change/)
    assert.match(result.asked[answers.length], /Important: .* so nothing was deleted/)
  }
  // It hears that before anything is selected.
  for (const answers of [[cut], [cut, key('delete')], [cut, key('backspace')]]) {
    const result = await edit(list, [...answers, ...less])
    assert.deepEqual([result.text, result.steps], ['Shopping list\nmilk\neggs', 'drag · backspace · backspace'])
  }
  for (const again of [cut, ...['delete', 'backspace', 'enter', 'space', 'tab'].map(key)])
    await assert.rejects(edit(list, [cut, cut, again, again]), /什么都没有改/, again.key ?? again.name)
  for (const again of ['delete', 'backspace'].map(key))
    await assert.rejects(edit(list, [cut, again, again]), /什么都没有改/, again.key)
  // A plan that came to nothing changes nothing: all of the text is still selected.
  let plans = 0
  const second = await edit(list, [cut, cut, ...less, key('delete'), ...less], { dropped: () => ++plans === 3 })
  assert.deepEqual([second.text, second.steps], ['Shopping list\nmilk\neggs', steps])
  for (const look of [2, 3, 4]) assert.match(second.asked[look], /Important: .* so nothing was deleted/)
  // All of it can go, too, but only step by step.
  assert.equal((await edit(list, [key('primary+a'), key('backspace'), key('backspace')])).text, '')
})

test('nothing is typed when a double click or a drag has missed the words', async () => {
  for (const rows of [0, 90]) {
    let looks = 0
    const result = await edit(list, [change('eggs', 'ham', 2)], { changed: () => (looks++ ? null : rows) })
    assert.deepEqual([result.text, result.steps, result.asked.length], [list, 'doubleClick', 3])
    assert.match(result.asked[1], /Important: that step did not select the words/)
    assert.match(result.failed, /什么都没有改/)
  }
  // The model has selected the word by itself.
  const own = await edit(list, [{ name: 'doubleClick', what: 'eggs', x: 120, y: 190 }, change('eggs', 'ham', 2)])
  assert.deepEqual([own.text, own.steps], ['Shopping list\nmilk\nham\nbread', 'doubleClick · right · doubleClick · ham'])
  // The window was still on its way when its words were read: the drag takes the row above.
  for (const [less, first] of [
    [change('eggs', '', 2), 'drag · right · drag'],
    [change('eggs', 'ham', 2), 'doubleClick · right · doubleClick'],
  ]) {
    let looks = 0
    const words = (text) => read(text).map((o) => Object.assign(o, looks++ < 12 ? { y: o.y - 40 } : {}))
    // No second answer of the model is needed.
    const { text, steps, asked } = await edit(list, [less], { words })
    assert.equal(asked.length, 2)
    assert.equal(text, 'Shopping list\nmilk\n' + (less.new ? 'ham\n' : '') + 'bread')
    assert(steps.startsWith(first), steps)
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

const groceries = 'Groceries\n- rice\n- beans\n- salt'
test('a new line of a list gets its dash, but never two', async () => {
  for (const [before, action, after, steps] of [
    // The text cursor is still there.
    [groceries, add('- salt', 3, 'tea'), groceries + '\n- tea', 'click · enter · tea · wait · home · - '],
    [groceries, add('salt', 3, '- tea', 'end'), groceries + '\n- tea', 'click · enter · tea · wait · home · - '],
    [
      groceries,
      add('- rice', 1, '- tea\n- jam', 'above'),
      'Groceries\n- tea\n- jam\n- rice\n- beans\n- salt',
      'click · tea · enter · jam · enter · wait · click · home · -  · click · home · - ',
    ],
    [
      groceries,
      add('- beans', 2, 'tea\njam'),
      'Groceries\n- rice\n- beans\n- tea\n- jam\n- salt',
      'click · enter · tea · enter · jam · wait · home · -  · click · home · - ',
    ],
    ['1. rice\n2. beans', add('2. beans', 1, '3. salt'), '1. rice\n2. beans\n3. salt'],
    // Between two numbers only the model knows which one the new line gets.
    ['1. rice\n2. beans', add('1. rice', 0, '2. salt'), '1. rice\n2. salt\n2. beans'],
    ['1. rice\n2. beans', add('1. rice', 0, 'salt'), '1. rice\nsalt\n2. beans'],
    ['1. rice\n2. beans', add('1. rice', 0, '0. salt\nsugar', 'above'), '0. salt\nsugar\n1. rice\n2. beans'],
    // Another list far below does not count with it.
    ['1. rice\n2. beans\n\n1. tent', add('2. beans', 1, '3. salt'), '1. rice\n2. beans\n3. salt\n\n1. tent'],
    // Under the last row of a list can be other words, and a heading has no dash.
    [groceries, add('Groceries', 0, 'For Friday'), 'Groceries\nFor Friday\n- rice\n- beans\n- salt', 'click · enter · For Friday'],
  ]) {
    const result = await edit(before, [action])
    assert.deepEqual([result.text, result.asked.length], [after, 2])
    if (steps) assert.equal(result.steps, steps)
    // What FreeDive has done by itself is no step that the model could wonder about.
    assert.match(result.asked[1], /so far: \n1\. added "[^"]+" (?:above|below) the line "[^"]+", and that has worked.*\n\n/)
  }
  const mac = await edit(groceries, [add('- salt', 3, 'tea')], { platform: 'darwin' })
  assert.deepEqual([mac.text, mac.steps], [groceries + '\n- tea', 'click · enter · tea · wait · primary+left · - '])
  // The picture has changed twice right before the dash. That is no reason to go on without it.
  let drops = 2
  const dropped = ([{ name, text }]) => name === 'type' && text === '- ' && drops-- > 0
  assert.equal((await edit(groceries, [add('- salt', 3, 'tea')], { dropped })).text, groceries + '\n- tea')
  const own = await edit(groceries, [add('- salt', 3, '- tea')], { lists: true })
  assert.deepEqual([own.text, own.steps], [groceries + '\n- tea', 'click · enter · tea'])
})

test('a dash that the reader has missed does not stay behind', async () => {
  const bring = 'Bring:\n- tent\n- lamp\n- guitar'
  const less = [change('guitar', '', 3)]
  // It misses the one of this row and sees the others.
  const some = (text) => read(text).map((o) => (o.text === '- guitar' ? read(text, (w) => (w === '-' ? ' ' : w))[3] : o))
  const first = await edit(bring, [...less], { words: some })
  assert.deepEqual([first.text, first.steps], ['Bring:\n- tent\n- lamp', 'drag · backspace · backspace'])
  // It sees none of them until the words are gone.
  const none = (text) => read(text, (w) => (w === '-' && text.includes('guitar') ? ' ' : w))
  const later = await edit(bring, [...less], { words: none })
  assert.deepEqual([later.text.trimEnd(), later.asked.length], ['Bring:\n- tent\n- lamp', 2])
  const middle = await edit(bring + '\n- rope', [...less], { words: none })
  assert.equal(middle.text, 'Bring:\n- tent\n- lamp\n- rope')
  // Next to a row that is gone nothing else may go: at most the dash and its line.
  assert(!middle.steps.split(' · ').slice(3).some((key) => !/^(?:wait|backspace)$/.test(key)), middle.steps)
})

test('a row of another text does not make FreeDive delete more than the line', async () => {
  const bring = 'Bring:\n- tent\n- lamp\n- guitar\n- rope'
  // A list in another window begins at the same place. It looks as if the row were still there.
  const other = (text) => {
    const rows = text.split('\n')
    const y = 110 + 40 * rows.length
    const far = read('- salt\n- rope').map((o) => Object.assign(o, { y: o.y - 110 + (rows.includes('- guitar') ? y : y + 40) }))
    return [...read(text.replace('\n- rope', '')), ...far]
  }
  for (const platform of ['linux', 'win32', 'darwin']) {
    const less = await edit(bring, [change('guitar', '', 3)], { words: other, platform })
    assert.equal(less.text, 'Bring:\n- tent\n- lamp\n- rope', less.steps)
  }
})

test('the first row of a text goes with its line, too', async () => {
  const bring = '- tent\n- lamp\n- guitar'
  const first = await edit(bring, [change('tent', '', 0)])
  assert.deepEqual([first.text, first.steps], ['- lamp\n- guitar', 'drag · backspace · delete'])
  const title = await edit('Bring:\ntent\nlamp', [change('Bring:', '', 0)])
  assert.deepEqual([title.text, title.steps], ['tent\nlamp', 'drag · backspace · delete'])
  // The menu of the program stands above it, not far away.
  const menu = (text) => read('File Edit View\n' + text).map((o) => Object.assign(o, { y: o.y - 40 }))
  const below = await edit(bring, [change('tent', '', 0)], { words: menu })
  assert.equal(below.text, '- lamp\n- guitar')
  // Its dash is not on the picture, so the row below may not come up to it at once.
  const none = (text) => read(text).map((o) => (o.text === '- tent' ? read(text, (w) => (w === '-' ? ' ' : w))[0] : o))
  const missed = await edit(bring, [change('tent', '', 0)], { words: none })
  assert.equal(missed.text, '- lamp\n- guitar')
  assert.equal(missed.asked.length, 2)
  // The only row leaves nothing but an empty text.
  assert.equal((await edit('tent', [change('tent', '', 0)])).text, '')
})

test('the same words in another line stay as they are', async () => {
  const text = 'Tea:\n- tea\n- 12 eggs\n- 12 lamps\n- hall\n- big hall'
  for (const [answers, after, hint] of [
    // The row of the place counts, not the column.
    [[change('hall', 'room', 4)], text.replace('- hall', '- room')],
    [[change('tea', 'milk', 1)], text.replace('- tea', '- milk')],
    [[change('Tea:', 'Drinks:', 0)], text.replace('Tea:', 'Drinks:')],
    // A small model likes to give the same answer once more.
    [[change('hall', 'room', 4), change('hall', 'room', 4)], text.replace('- hall', '- room'), /already changed "hall" to "room"/],
    // The row below has come up to the place of the one that is gone.
    [[change('hall', '', 4), change('hall', '', 4)], text.replace('\n- hall', ''), /also in the line "- big hall"/],
    // It points to another line than the one with the words.
    [[change('hall', 'room', 2), change('- big hall', '- big room', 5)], text.replace('big hall', 'big room'), /can be in the line/],
    [[change('eggs', 'pens', 5), change('- 12 eggs', '- 12 pens', 2)], text.replace('eggs', 'pens'), /not at your place/],
    // Another number is another line.
    [[change('- 13 lamps', '', 3)], text, /was not found/],
  ]) {
    const result = await edit(text, structuredClone(answers))
    assert.equal(result.text, after)
    if (hint) assert.match(result.asked.join(), hint)
  }
  const steps = '1. buy tea\n2. buy milk\n3. call\n4. call Ben'
  const less = await edit(steps, [change('3. call', '', 2), change('3. call', '', 2)])
  assert.equal(less.text, '1. buy tea\n2. buy milk\n4. call Ben')
})

// Every reader makes mistakes, every small model repeats itself or points to the wrong line.
test('a thousand random changes never touch another line', async () => {
  let seed = 7
  const chance = () => {
    seed = (seed + 0x6d2b79f5) | 0
    const mix = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    return ((mix ^ (mix >>> 14)) >>> 0) / 2 ** 32
  }
  const pick = (all) => all[Math.floor(chance() * all.length)]
  const some = (count, make) => Array.from({ length: 1 + Math.floor(chance() * count) }, (_, i) => make(i))
  const nouns = 'milk eggs bread tent lamp guitar rope salt tea hall room call small 12 3.5 e-mail'.split(' ')
  const alike = { l: 'I', o: '0', e: 'c', a: 'o', m: 'n', t: 'f', s: '5' }
  const blur = (word) => [...word].map((c) => (chance() < 0.02 && alike[c]) || (c === '-' && chance() < 0.1 ? ' ' : c)).join('')
  const count = { right: 0, same: 0 }
  for (let run = 0; run < 1000; run++) {
    const sign = pick(['', '- ', '• ', '1'])
    const rows = some(6, (i) => [sign === '1' ? i + 1 + '. ' : sign, some(3, () => pick(nouns)).join(' ')])
    const text = rows.map((o) => o.join('')).join('\n')
    const at = Math.floor(chance() * rows.length)
    const words = rows[at][1].split(' ')
    const old = chance() < 0.4 ? rows[at][1] : chance() < 0.3 ? rows[at].join('') : pick(words)
    const place = Math.max(0, at + (chance() < 0.8 ? 0 : pick([-1, 1])))
    const answer = change(old, chance() < 0.5 ? '' : 'cheese', place)
    // If it points to another line with the same words, nobody can know better.
    if (place !== at && rows.some((o, i) => i !== at && o.join('').includes(old))) continue
    let page
    const seen = (now) => read(now, blur).filter((o) => o.text.trim() && chance() > 0.01)
    const more = { words: seen, opened: (o) => (page = o), platform: pick(['linux', 'win32', 'darwin']) }
    await edit(text, chance() < 0.5 ? [answer] : [answer, { ...answer }], more).catch(() => {})
    const left = page.text.split('\n')
    for (const row of rows.filter((_, i) => i !== at)) {
      const there = left.indexOf(row.join(''))
      assert(there >= 0, JSON.stringify({ run, text, answer, now: page.text, row }))
      left.splice(there, 1)
    }
    count[page.text === text ? 'same' : 'right']++
  }
  assert(count.right > count.same * 15, JSON.stringify(count))
})

test('FreeDive looks again before it goes on, and says what is not right', async () => {
  // The picture is late: nothing is done twice.
  let late = true
  const slow = (text) => read(text.includes('tea') && late ? ((late = false), list) : text)
  const waited = await edit(list, [add('bread', 3, 'tea')], { words: slow })
  assert.deepEqual([waited.text, waited.steps, waited.asked.length], [list + '\ntea', 'click · enter · tea · wait', 2])

  // The new words are nowhere, so nobody may say that it is done.
  const never = (text) => read(text.replace('\ntea', ''))
  await assert.rejects(edit(list, [add('bread', 3, 'tea'), said, said], { words: never }), /请检查/)
  let asked
  const again = [add('bread', 3, 'tea'), { name: 'key', key: 'primary+z' }, add('bread', 3, 'tea')]
  let turns = 0
  const once = (text) => read(text.includes('tea') && ++turns < 3 ? list : text)
  ;({ asked } = await edit(list, again, { words: once }))
  assert.match(asked[1], /1\. added "tea" below the line "bread"\n[^]*Important: "tea" was typed, but/)

  // A line next to it is gone, too.
  const less = (text) => read(text.includes('eggs') ? text : text.replace('\nmilk', ''))
  ;({ asked } = await edit(list, [change('eggs', '', 2), { name: 'wait' }], { words: less }).catch((e) => ({ asked: [e.message] })))
  assert.match(asked.join(), /请检查/)
})

test('"done" counts only when there is something to see', async () => {
  // No step at all. The second time it may be right that nothing was left to do.
  const early = await edit(list, [said, add('bread', 3, 'tea')])
  assert.deepEqual([early.text, early.asked.length], [list + '\ntea', 3])
  assert.match(early.asked[1], /Important: No step has changed anything yet/)
  assert.equal((await edit(list, [said, said])).asked.length, 2)
  assert.equal((await edit(list, [said], { goal: 'What is on the list?' })).asked.length, 1)

  // What was right can be taken back.
  const back = [add('bread', 3, 'tea'), { name: 'key', key: 'primary+z' }, said, add('bread', 3, 'tea')]
  const undone = await edit(list, back, { goal: 'Undo that and add tea to the list' })
  assert.match(undone.asked[3], /Important: "tea" was typed, but it is not in its place/)

  // The end of the request belongs to it.
  const save = { name: 'key', key: 'primary+s' }
  for (const [goal, answers, saved, steps] of [
    ['Add tea to the list and save it', [], true, 'click · enter · tea · primary+s'],
    ['Add tea to the list, then save.', [save], true, 'click · enter · tea · primary+s'],
    ['Add tea to the list and save the file', [save, add('tea', 4, 'jam')], true],
    ['把茶加到清单里，然后保存', [], true],
    ['Add tea to the list', [], false, 'click · enter · tea'],
    ['Add "save the whales" to the list', [], false],
  ]) {
    const result = await edit(list, [add('bread', 3, 'tea'), ...answers], { goal })
    assert.equal(result.saved, saved ? result.text : undefined, goal)
    if (steps) assert.equal(result.steps, steps)
  }
})

test('after a plain click nothing is deleted without a second thought', async () => {
  const click = { name: 'click', what: 'eggs', ...row(2, 140) }
  for (const key of ['delete', 'backspace']) {
    const less = await edit(list, [click, { name: 'key', key }, change('eggs', '', 2)])
    assert.equal(less.text, 'Shopping list\nmilk\nbread')
    assert.match(less.asked[2], /Important: nothing is selected, so this key would only take away one letter/)
  }
})

test('what is right is not taken back, only because small letters are hard to read', async () => {
  const undo = { name: 'key', key: 'primary+z' }
  const tea = add('bread', 3, 'tea')
  const kept = await edit(list, [tea, undo, said], { goal: 'Add tea to the list' })
  assert.deepEqual([kept.text, kept.asked.length], [list + '\ntea', 3])
  assert.match(kept.asked[1], /\n1\. added "tea" .+, and that has worked: FreeDive has read the text again, and it is there now\.\n/)
  assert.match(kept.asked[2], /Important: you have already added "tea" .+ it is there now\. So do not take it back\./)

  // It insists. What is right stays, gets saved if the request says so, and nobody says more than that.
  const saved = await edit(list, [tea, undo, undo], { goal: 'Add tea to the list and save it' })
  assert.deepEqual([saved.text, saved.saved], [list + '\ntea', list + '\ntea'])
  let page
  const opened = (o) => (page = o)
  await assert.rejects(edit(list, [tea, undo, undo], { goal: 'Add tea to the list', opened }), /请检查/)
  assert.equal(page.text, list + '\ntea')

  // Somebody who asks for it gets it, and so does a step after that change.
  const asked = await edit(list, [tea, undo, said, said], { goal: 'Add tea, then take it back', opened }).catch(() => {})
  assert.equal(asked ?? page.text, list + '\n')
  const more = [tea, { name: 'write', what: 'the text', x: 500, y: 270, text: ' x', replace: false, enter: false }, undo]
  assert.equal((await edit(list, more, { goal: 'Add tea to the list' })).text, list + '\ntea')
})

test('the idea of a Mac for a word does not hide a line from the check', async () => {
  const text = 'Packing\n\nstamps\nguitar\nhoney\nbatteries\ncarrots'
  // It stands in a bubble right below the word and covers the next rows.
  const covered = (now) => {
    const all = read(now, (word) => ({ camera: 'cameral', honey: 'HUIICY' })[now.includes('camera') ? word : ''] ?? word)
    const word = all.find((o) => o.text === 'cameral')
    if (!word) return all
    const [bubble] = read('Camera x').map((o) => Object.assign(o, { y: word.y + 50 }))
    return all.map((o) => (o.text === 'guitar' ? bubble : o))
  }
  const step = change('stamps', 'camera', 2)
  const mac = await edit(text, [step], { words: covered, platform: 'darwin' })
  assert.deepEqual([mac.text, mac.asked.length], [text.replace('stamps', 'camera'), 2])
  assert.match(mac.asked[1], /and that has worked/)
  // Elsewhere there is no such bubble, so a row has gone.
  await assert.rejects(edit(text, [step, said, said], { words: covered, platform: 'linux' }), /请检查/)
})

test('a bubble on a Mac that nobody can read is closed before the lines are compared', async () => {
  const text = 'Packing\n- water bottle\n- guitar\n- flour\n- honey'
  const mac = { platform: 'darwin', covers: true }
  const below = await edit(text, [add('- water bottle', 1, 'cheese')], mac)
  assert.equal(below.text, text.replace('bottle', 'bottle\n- cheese'))
  assert.equal(below.steps, 'click · enter · cheese · primary+left · wait · primary+left · - ')
  const above = await edit(text, [add('- guitar', 2, 'cheese', 'above')], mac)
  assert.equal(above.text, text.replace('- guitar', '- cheese\n- guitar'))
  const other = await edit(text, [change('water bottle', 'camera', 1)], mac)
  assert.equal(other.text, text.replace('water bottle', 'camera'))
  assert.match(other.steps, /camera · primary\+left$/)
  // At the end of the text there is nothing to cover.
  const last = await edit(text.replaceAll('- ', ''), [add('honey', 4, 'cheese')], mac)
  assert.equal(last.steps, 'click · enter · cheese')
  for (const result of [below, above, other, last]) {
    assert.equal(result.asked.length, 2)
    assert.match(result.asked[1], /and that has worked/)
  }
  // The bubble itself can be read as a row with the new words.
  const before = read('Packing\n* bus tickets\n* charger\n* rice\n* lamp')
  const now = read('Packing\n* bus tickets\nstamps\nStamps x*\n* I1UC\n* lamp')
  const one = { did: add('* charger', 2, '* stamps', 'above'), typed: ['stamps'], before, label: before[2] }
  const { uncover } = judge({ ...one, system: 'darwin' }, now)
  assert.deepEqual(uncover?.map((a) => a.key), ['primary+left'])
  assert.equal(judge({ ...one, system: 'linux' }, now).uncover, undefined)
  // If a row can have gone behind it, too, FreeDive closes it before it says that all is right.
  const old = read('Packing\nstamps\nguitar\nhoney\nlamp\ncarrots')
  const did = { ...change('stamps', 'camera', 1), found: { words: wordPlaces(old[1]) } }
  const looks = { did, typed: ['camera'], before: old, label: old[1], system: 'darwin' }
  assert.ok(judge(looks, read('Packing\ncamera\nCamera x\nlamp\ncarrots')).uncover)
  assert.match(judge({ ...looks, uncovered: true }, read('Packing\ncamera\nhoney\nlamp\ncarrots')).wrong, /guitar/)
})

test('a row that the reader has only read in part at first is not lost', async () => {
  const text = 'Bring:\n- tea\n- sun cream\n- rope\n- lamp'
  const words = (now) => {
    const all = read(now)
    const one = all.find((o) => o.text === '- sun cream')
    return now === text ? all.map((o) => (o === one ? read('- sun').map((p) => Object.assign(p, { y: one.y }))[0] : o)) : all
  }
  const less = await edit(text, [change('- tea', '', 1)], { words })
  assert.deepEqual([less.text, less.asked.length], [text.replace('- tea\n', ''), 2])
  assert.match(less.asked[1], /and that has worked/)
})

test('a line next to it that is read in another way than before is not lost', async () => {
  const text = 'Bring:\n- soap\n- lamp\n- rope'
  const words = (now) => read(now, (word) => (word === 'soap' && now === text ? '$0a' : word))
  const less = await edit(text, [change('- lamp', '', 2)], { words })
  assert.deepEqual([less.text, less.asked.length], ['Bring:\n- soap\n- rope', 2])
  assert.match(less.asked[1], /and that has worked/)
  // Half of it is really gone.
  const half = (now) => read(now === text ? now : now.replace('soap', 'so'))
  await assert.rejects(edit(text, [change('- lamp', '', 2), said, said], { words: half }), /请检查/)
})

test('words that went to another place are not called done', async () => {
  // The first click only brings the window to the front, and the text cursor is in the first row.
  const opened = (page) => {
    const { perform } = page
    let first = true
    page.perform = (a) => (first && a.name === 'click' ? (first = false) : perform(a))
  }
  const text = 'To do\n- milk\n- eggs\n- bread'
  for (const [where, line, i] of [['above', '- eggs', 2], ['below', '- milk', 1]])
    await assert.rejects(edit(text, [add(line, i, 'tea', where), said, said], { opened }), /请检查/)
})

test('letters that a removal leaves behind go away, too', async () => {
  const text = 'What we need:\n- cheese\n- rice'
  // The reader misses the last letter of a word next to the text cursor.
  const words = (now) => read(now.replace('cheese', 'chees'))
  const answers = [change('- cheese', '', 1), change('What we need:e', 'What we need:', 0), said]
  const { text: now, asked } = await edit(text, answers, { words })
  assert.equal(now, 'What we need:\n- rice')
  assert.match(asked[1], /the end of the deleted line is still there, behind the line above it: "What we need:e"/)
})

test('a line of another window is not taken for one of the text', async () => {
  const text = 'Groceries\n- rice\n- salt'
  // A terminal below the text shows a list, too.
  const words = (now) => [
    ...read(now),
    ...read('$ npm test\n- tea\n- milk 2').map((o) => Object.assign(o, { x: o.x + 500, y: o.y + 400 })),
  ]
  const { text: now, asked } = await edit(text, [add('milk 2', 2, '- tea', 'end'), add('salt', 2, '- tea', 'end')], { words })
  assert.equal(now, 'Groceries\n- rice\n- salt\n- tea')
  assert.match(asked[1], /"milk 2" was only found at x \d+, y 590, and that is not at your place/)
  // If it stays with that line, nothing is written.
  await assert.rejects(edit(text, Array(2).fill(add('milk 2', 2, '- tea', 'end')), { words }), /屏幕上找不到/)
})

test('a new line gets its sign, whatever the reader makes of the signs next to it', async () => {
  // A stray sign beside the new words is not the one of their row.
  const stray = (now) => {
    const all = read(now)
    const one = all.find((o) => o.text === 'tea')
    const page = '1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t\n'
    return one ? [...all, ...readBoxes(`${page}5\t1\t1\t1\t1\t1\t88\t${one.y - 10}\t6\t20\t96\t-`)] : all
  }
  const plain = await edit(groceries, [add('- salt', 3, 'tea')], { words: stray })
  assert.equal(plain.text, groceries + '\n- tea')
  // A word processor has put it there, and the reader takes it for a part of the word.
  const glued = (now) => read(now).map((o) => (o.text === '- tea' ? Object.assign(read('-tea')[0], { y: o.y }) : o))
  const { text } = await edit(groceries, [add('- salt', 3, 'tea')], { words: glued, lists: true })
  assert.equal(text, groceries + '\n- tea')
})

test('a sign that nobody has read goes with its row', async () => {
  const bring = 'Bring:\n* tent\n* lamp\n* guitar'
  // The reader misses all of them, only their places are known.
  const mark = { left: 100, right: 110 }
  const words = (now) =>
    read(now, (word) => (word === '*' ? ' ' : word)).map((o) => Object.assign(o, o.y > 130 && { mark }))
  for (const [i, name] of ['tent', 'lamp', 'guitar'].entries()) {
    const less = await edit(bring, [change(name, '', i + 1)], { words })
    assert.equal(less.text.trimEnd(), bring.replace(`\n* ${name}`, ''), less.steps)
  }
})

test('a sign that no look can read goes with its row, too, when the model has seen it', async () => {
  const words = (now) => read(now.replaceAll('* ', '  '))
  const goal = 'Take the olive oil and the rain coat off the list and save it'
  for (const platform of ['linux', 'win32', 'darwin']) {
    const less = await edit('To do today\n* rain coat\n* leek', [change('* rain coat', '', 1)], { platform, words, goal })
    assert.deepEqual([less.saved, less.failed], ['To do today\n* leek', undefined], less.steps)
  }
})

test('a step that did not happen is not done', async () => {
  const goal = 'Take the eggs off the list and save it'
  const save = { name: 'key', key: 'primary+s' }
  // The screen does not take the drag.
  const opened = (page) => {
    const { perform } = page
    page.perform = (a) => /^(?:drag|doubleClick)$/.test(a.name) || perform(a)
  }
  const [once, twice] = [[change('eggs', '', 2)], [change('eggs', '', 2), change('eggs', '', 2)]]
  for (const platform of ['linux', 'win32', 'darwin'])
    for (const answers of [once, [...once, save], [...twice, save]]) {
      const lost = await edit(list, [...answers], { platform, goal, opened })
      assert.deepEqual([lost.text, lost.failed], [list, '屏幕上找不到要改的文字，什么都没有改'], lost.steps)
      assert.match(lost.asked.at(-1), /"eggs" was not selected, so nothing has changed there and that step is not done yet\./)
    }
  // It is taken in the end.
  let misses = 1
  const late = (page) => {
    const { perform } = page
    page.perform = (a) => (a.name === 'drag' && misses-- > 0) || perform(a)
  }
  const less = await edit(list, [...twice], { goal, opened: late })
  assert.deepEqual([less.saved, less.failed], ['Shopping list\nmilk\nbread', undefined], less.steps)
  // It wanted to write something else over the whole text, and FreeDive has stopped that.
  const over = { name: 'write', x: 120, y: 190, text: 'apples\npears\nplums', replace: true, enter: false }
  for (const text of [over.text, '']) {
    const kept = await edit(list, [{ ...over, text }, save], { goal })
    assert.deepEqual([kept.text, kept.failed], [list, '它想重写整段文字，为避免丢字已停下'], kept.steps)
    assert.match(kept.asked.at(-1), /your last step has written or deleted nothing, so the request is not done yet\./)
  }
})

test('a whole text that the model has selected itself only goes when all of it is meant', async () => {
  const all = { name: 'key', key: 'primary+a' }
  for (const key of ['delete', 'backspace']) {
    const erase = { name: 'key', key }
    const one = await edit(list, [all, erase, change('eggs', '', 2)], { goal: 'Take the eggs off the list' })
    assert.equal(one.text, 'Shopping list\nmilk\nbread', one.steps)
    assert.match(one.asked[2], /Pressing delete now would delete all of it, so nothing was deleted\./)
    const gone = await edit(list, [all, erase], { goal: 'Delete all of the text' })
    assert.deepEqual([gone.text, gone.asked.length], ['', 3])
    // A field with one line has no other lines to lose.
    const field = await edit('eggs', [all, erase], { goal: 'Take the eggs out of the field' })
    assert.deepEqual([field.text, field.asked.length], ['', 3])
  }
})

test('the number of a line is no line of its own, not even when it is read as a letter', async () => {
  const things = 'Things:\n4. milk\n5. eggs\n6. lamps'
  // The reader gives it as a label of its own: "S." at first, and "5." in the next look.
  const words = (now) => {
    const all = read(now, (word) => (word === '5.' ? ' ' : word))
    const { y } = all.find((o) => o.text === 'eggs')
    const word = `5\t1\t1\t1\t1\t1\t100\t${y - 10}\t20\t20\t96\t${now === things ? 'S.' : '5.'}`
    return [...all, ...readBoxes(`1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t\n${word}`)]
  }
  const less = await edit(things, [change('lamps', '', 3)], { words })
  assert.equal(less.text.trimEnd(), 'Things:\n4. milk\n5. eggs')
})

test('only the lines go away that the request means', async () => {
  const [milk, eggs, bread] = ['milk', 'eggs', 'bread'].map((word, i) => change(word, '', i + 1))
  const goal = 'The milk is bought. Take it off the list'
  const less = await edit(list, [milk, { ...eggs, ...row(1, 120) }, said], { goal })
  assert.equal(less.text, 'Shopping list\neggs\nbread')
  assert.match(less.asked[1], /deleted "milk", and that has worked: .+ it is gone\. The lines "Shopping list" and "eggs" next to it are still there\.\n/)
  assert.match(less.asked[2], /Important: you have already deleted "milk", .+ The request does not name "eggs"/)
  // It insists.
  let page
  const opened = (o) => (page = o)
  await assert.rejects(edit(list, [milk, eggs, eggs], { goal, opened }), /请检查/)
  assert.equal(page.text, 'Shopping list\neggs\nbread')
  assert.equal((await edit(list, [milk, eggs, eggs], { goal: goal + ' and save it' })).saved, 'Shopping list\neggs\nbread')

  for (const [request, answers, text, looks] of [
    // Both are named, or there is a word for more than one.
    ['Take the eggs and the milk off the list', [milk, { ...eggs, ...row(1, 120) }], 'Shopping list\nbread', 3],
    ['Delete the last two lines', [bread, eggs], 'Shopping list\nmilk', 3],
    // One look more, and then it is clear enough. FreeDive asks before each of these steps.
    ['Take off the milk and everything after it', [milk, eggs, eggs], 'Shopping list\nbread', 4],
    ['Delete the last line, and the one above it', [bread, eggs, eggs], 'Shopping list\nmilk', 4],
  ]) {
    const result = await edit(list, answers, { goal: request })
    assert.deepEqual([request, result.text, result.asked.length], [request, text, looks])
  }
})

test('the question says what goes away', async () => {
  const less = await edit('Bring:\n- tent\n- rope', [change('- rope', '', 2)])
  assert.deepEqual(less.reviews.map(english), ['Deletes “- rope”.', 'Deletes “- rope”.', 'Deletes the empty line.'])
  const other = await edit('Ask Anna today', [change('Anna', 'Maria', 0)], { platform: 'win32' })
  assert.deepEqual(other.reviews.map(english), Array(2).fill('Changes “Anna” to “Maria”.'))
  // A double click alone changes nothing. The text after it does.
  const word = await edit('Ask Anna today', [change('Anna', 'Maria', 0)])
  assert.deepEqual([word.steps, word.reviews.map(english)], ['doubleClick · Maria', ['', 'Changes “Anna” to “Maria”.']])
  const long = 'a very long line with many words that nobody wants to read in a small question'
  const { reviews } = await edit(long, [change(long, 'x '.repeat(200), 0)])
  assert(reviews[0].endsWith('…”') && reviews.every((text) => text.length < 160 && !/\p{Script=Han}/u.test(english(text))))
  assert.deepEqual((await edit(list, [add('bread', 3, 'tea')])).reviews.join(''), '')
})

test('words that the reader tears apart or misreads are found', async () => {
  const text = 'Bring:\n- onions\n- eggs\n- leek'
  const torn = (now) => read(now.replace('onions', 'on Lon s'))
  for (const platform of ['linux', 'win32', 'darwin']) {
    const less = await edit(text, [change('- onions', '', 1)], { words: torn, platform })
    assert.equal(less.text, 'Bring:\n- eggs\n- leek')
  }
  // Letters that look alike, and two words without the space between them.
  const joined = (now) => read(now.replace('milk', 'rnllk').replace('a tent', 'a·tent'))
  assert.equal((await edit('Buy milk', [change('milk', 'tea', 0)], { words: joined })).text, 'Buy tea')
  assert.equal((await edit('Bring a tent', [change('a tent', 'two', 0)], { words: joined })).text, 'Bring two')

  // Its number or dash belongs to the line, not to the word behind it.
  const numbers = await edit('1. beans buy\n3. tent', Array(2).fill(change('2. beans', '', 0))).catch((e) => e)
  assert.match(numbers.message, /什么都没有改/)
  const tea = await edit('Bring:\n- beans', [change('- beans', '- tea', 1)], { words: (now) => read(now, (w) => (w === '-' ? ' ' : w)) })
  assert.equal(tea.text, 'Bring:\n- tea')

  // Half of these letters are wrong. A new line goes there anyway, but nothing is deleted.
  const small = (now) => read(now.replace('eggs', 'eus'))
  const more = await edit(text, [add('- eggs', 2, '- salt')], { words: small })
  assert.equal(more.text, 'Bring:\n- onions\n- eggs\n- salt\n- leek')
  await assert.rejects(edit(text, [add('- eggs', 1, '- salt'), add('- eggs', 1, '- salt')], { words: small, platform: 'darwin' }), /什么都没有改/)
  await assert.rejects(edit(text, Array(2).fill(change('- eggs', '', 2)), { words: small }), /什么都没有改/)

  // Its second look finds what the first one has missed.
  const twice = (now, near, closer) => read(now).filter((o) => closer || !o.text.includes('leek'))
  assert.equal((await edit(text, [change('- leek', '', 3)], { words: twice })).text, 'Bring:\n- onions\n- eggs')
})

test('a place beside the words is no reason to look again if the request names them', async () => {
  const far = { ...change('eggs', 'tea', 2), ...row(5, 140) }
  const named = await edit(list, [far], { goal: 'Change eggs to tea' })
  assert.deepEqual([named.text, named.asked.length], ['Shopping list\nmilk\ntea\nbread', 2])
  const other = await edit(list, [far, far], { goal: 'Change the third line to tea' })
  assert.deepEqual([other.text, other.asked.length], ['Shopping list\nmilk\ntea\nbread', 3])
  // The same words in two lines: nobody knows which one.
  const two = await edit(list + '\neggs 2', [far, change('eggs', 'tea', 2)], { goal: 'Change eggs to tea' })
  assert.deepEqual([two.text, two.asked.length], ['Shopping list\nmilk\ntea\nbread\neggs 2', 3])
})

test('a line that comes up to the place of a deleted one is not the same line', async () => {
  // The reader has missed the second of two rows that are the same.
  const text = '- rope\n- bread\n- bread\n- tent'
  const words = (now) => read(now).filter((o, i) => now !== text || i !== 2)
  const less = await edit(text, Array(3).fill(change('bread', '', 1)), { words }).catch((e) => e)
  assert.match(less.message, /请检查/)
  const once = await edit(text, [change('bread', '', 1)], { words })
  assert.equal(once.text, '- rope\n- bread\n- tent')
  assert.match(once.asked[1], /deleted "bread", and that has worked: .+ it is gone/)
})

test('a small word that has not gone is noticed in a long line', async () => {
  const text = 'Call the plumber about the kitchen sink tomorrow'
  const less = [change('the', '', 0), said, said]
  await assert.rejects(edit(text, less, { words: () => read(text), goal: 'Take out the word the' }), /请检查/)
})

test('a window next to the text does not count', async () => {
  const text = 'Bring:\n- tent\n- guitar'
  // Its rows stand at the same height, and one of them has the very same word.
  const words = (now) => [
    ...read(now),
    ...read('level info\n- running\n- guitar').map((o) => Object.assign(o, { x: o.x + 500, aside: true })),
  ]
  const less = await edit(text, [change('guitar', '', 2)], { words })
  assert.deepEqual([less.text, less.steps], ['Bring:\n- tent', 'drag · backspace · backspace'])
  // The model points to the wrong window, so the right one is read by itself once more.
  const near = []
  const wrong = (now, place) => {
    near.push(Math.round(place.x))
    return read(now).map((o) => Object.assign(o, { aside: place.x > 400 }))
  }
  const more = await edit(text, [{ ...add('- tent', 1, 'rope'), x: 800 }], { words: wrong })
  assert.equal(more.text, 'Bring:\n- tent\n- rope\n- guitar')
  assert(near[0] === 800 && near.slice(1).every((x) => x < 400), near.join())
})

test('a place in the menu above the text still finds the words', async () => {
  const words = (text, { y }) => read(y < 90 ? 'File Edit View' : text)
  const above = { ...change('Shopping', 'Weekend'), x: 120, y: 70 }
  const result = await edit(list, [above], { words })
  assert.deepEqual([result.text, result.asked.length], [list.replace('Shopping', 'Weekend'), 2])
  const line = await edit(list, [{ ...add('Shopping list', 0, 'For Friday', 'above'), y: 70 }], { words })
  assert.equal(line.text, 'For Friday\n' + list)
  // Words that stand nowhere near are not made up.
  await assert.rejects(edit(list, [{ ...above, old: 'Party' }, { ...above, old: 'Party' }], { words }))
})

test('new words that went into another line are taken back', async () => {
  const text = 'To do today\n- salt\n- green radish'
  const line = add('- green radish', 2, '- red onions')
  for (const undoes of ['step', 'word', 'all', 'once'])
    for (const first of [undefined, change('salt', 'sugar', 1), change('green', 'black', 2)]) {
      // Its click does not work, and the cursor is still where it was before.
      let missed = 0
      const misses = ({ y }) => y === 190 && !missed++
      const answers = [first?.old === 'green' ? { ...line, line: '- black radish' } : line]
      // Some editors take back the step before, too.
      if (first && /all|once/.test(undoes)) answers.push(first)
      answers.push(answers[0])
      const page = await edit(text, [first, ...answers].filter(Boolean), { undoes, misses })
      const start = first ? text.replace(first.old, first.new) : text
      const name = `${undoes} ${first?.old}: ${page.steps}`
      assert.equal(page.text, start + '\n- red onions', name)
      assert.match(page.asked[first ? 2 : 1], /"red onions" went (?:into the line "|to another place).+ FreeDive has taken it back/, name)
    }
})

test('what an undo has taken back, too, is done again', async () => {
  const text = 'To bring\n- red scarf\n- candles\n- leek\n- yogurt\n- paper cups'
  const missed = (row) => {
    let count = 0
    return ({ y }) => y === 110 + 40 * row && !count++
  }
  const [gone, line] = [change('- leek', '', 3), add('- paper cups', 4, '- eggs')]
  const want = text.replace('- leek\n', '')
  const leek = { goal: 'Take the leek off the list, put eggs at the end and save it' }
  for (const undoes of ['step', 'word', 'all', 'once']) {
    // The click for the new line does not work. So it stands where the other line was, and in some
    // editors the undo for it brings that line back.
    const isBack = /all|once/.test(undoes)
    const page = await edit(text, isBack ? [gone, line, gone, line] : [gone, line, line], { ...leek, undoes, misses: missed(4) })
    assert.deepEqual([page.text, page.saved], [want + '\n- eggs', want + '\n- eggs'], undoes)
    assert.equal(/The step before it is gone, too, .+: you had deleted "- leek"/.test(page.asked[2]), isBack, undoes)
    // A model that does not listen hears it again before anything is saved.
    if (!isBack) continue
    const late = await edit(text, [gone, line, line, said, gone], { ...leek, undoes, misses: missed(4) })
    assert.deepEqual([late.text, late.saved], [want + '\n- eggs', want + '\n- eggs'], undoes)
    assert.match(late.asked[4], /Important: "- leek" is still on the picture, so that change has not worked/, undoes)
  }
  // One undo can take back even more: here two lines that were typed one after the other.
  const [eggs, soap, lamp] = [add('- paper cups', 5, '- eggs'), add('- eggs', 6, '- soap'), add('- red scarf', 1, '- lamp', 'above')]
  const more = { goal: 'Add eggs and soap at the end and a lamp at the top of the list', lists: true, undoes: 'all' }
  const answers = [eggs, soap, lamp, { ...soap, line: '- paper cups' }, lamp, said, { ...eggs, line: '- soap' }]
  const page = await edit(text, answers, { ...more, misses: missed(1) })
  assert.equal(page.text, text.replace('- red', '- lamp\n- red') + '\n- soap\n- eggs')
  assert.match(page.asked[6], /Important: One of your steps is gone again: you had added "- eggs" below the line "- paper cups"/)
})

test('as long as new words are in another line, nothing is done or saved', async () => {
  const text = 'To do today\n- salt\n- green radish'
  const line = add('- green radish', 2, '- red onions')
  const save = { name: 'key', key: 'primary+s' }
  const missed = (times) => {
    let count = 0
    return ({ y }) => y === 190 && count++ < times
  }
  // Some editors have nothing to undo.
  const no = { undoes: 'never', goal: 'Add red onions, and save it' }
  const right = change('red onionsTo do today', 'To do today', 1)
  const again = add('- green radish', 3, '- red onions')
  const page = await edit(text, [line, save, right, again], { ...no, misses: missed(1) })
  assert.equal(page.text, '\nTo do today\n- salt\n- green radish\n- red onions')
  assert.equal(page.saved, page.text)
  assert.match(page.asked[1], /"red onions" went into the line "To do today", and there it is "red onionsTo do today" now/)
  assert.match(page.asked[2], /"red onions" went into the line "To do today", and there it is/)
  let left
  const opened = (page) => (left = page)
  await assert.rejects(edit(text, [line], { ...no, opened, misses: missed(1) }), /有文字写进了别的行/)
  assert.equal(left.saved, undefined)
  // When no click works at all, the text stays as it was.
  for (const undoes of ['step', 'word', 'all', 'once']) {
    const always = { undoes, opened, misses: () => true, goal: no.goal }
    await assert.rejects(edit(text, Array(6).fill(line), always), /文字总是写进别的行，已撤回/, undoes)
    assert.equal(left.text, text, undoes)
  }
})

test('words that belong to a line are not taken back', () => {
  const at = (before, seen, typed, glued) => spoiled({ before: read(before), typed: [typed], glued }, read(seen))
  const list = 'To do\n- salt\n- tea\n- green tea'
  const into = { words: '- red onions', line: '- salt', now: '- salt- red onions' }
  assert.deepEqual(at(list, list.replace('salt', 'salt- red onions'), '- red onions'), into)
  assert.equal(at(list, list.replace('- salt', '- red onions- salt'), '- red onions')?.line, '- salt')
  assert.equal(at(list, list.replace('salt', 'saltpepper'), 'pepper', true)?.line, '- salt')
  // The cursor was behind the first letter, and Enter took the rest of the line down.
  const oil = 'To do\n- olive oil\n- tea'
  const torn = { words: 'passport', line: '- olive oil', now: '- opassport' }
  assert.deepEqual(at(oil, oil.replace('olive', 'opassport\nlive'), 'passport'), torn)
  assert.equal(at(oil, oil.replace('- tea', '- opassport\n- tea'), 'passport'), undefined)
  // A new line, also one that is read wrong or that begins as another one does.
  for (const line of ['- red onions', '- red onlons', '- salty', '- green', '- tea 2'])
    assert.equal(at(list, `${list}\n${line}`, line.replace('onl', 'oni')), undefined, line)
  // The words of another window at the same height are far away.
  assert.equal(at(list, list.replace('salt', `salt${' '.repeat(12)}red onions`), 'red onions'), undefined)
  // A form, a terminal, and a sentence that goes on.
  assert.equal(at('Name:\nCity:', 'Name: Ann Miller\nCity:', 'Ann Miller', true), undefined)
  assert.equal(at('To do\nann@pc:~$', 'To do\nann@pc:~$ls -l', 'ls -l', true), undefined)
  assert.equal(at('It was a day', 'It was a day and we went home', 'and we went home', true), undefined)
})

test('a new line that went above the title is taken back, too', async () => {
  // The reader misses the dashes, so the title begins further left, and an empty row stands below it.
  let isLost = true
  const lamp = add('- tea', 4, 'lamp', 'above')
  const page = await edit('To bring\n\n- flour\n- water\n- tea', [lamp, lamp], {
    misses: () => isLost && !(isLost = false),
    words: (now) => read(now.replaceAll('- ', '  ')),
  })
  assert.equal(page.text, 'To bring\n\n- flour\n- water\nlamp\n- tea')
  assert.match(page.asked[1], /"lamp" went to another place, .* FreeDive has taken it back/)
})

test('a row that had lost its first letter for the reader is still the same row', async () => {
  const letter = 'Dear Anna,\nthank you for your letter.\nKind regards\nTom'
  const words = (now) => read(now.replace('Dear Anna', ' ear Anna'))
  const page = await edit(letter, [change('Anna', 'Maria')], { platform: 'win32', words })
  assert.equal(page.text, letter.replace('Anna', 'Maria'))
  assert.match(page.asked[1], /"Maria" is there now/)
})

test('a line that only begins like the one that went stays, if the request does not name it', async () => {
  const text = 'Shopping\n- milk\n- eggs\n- milk 2'
  const page = await edit(text, [change('- milk', '', 1), change('- milk 2', '', 2)], { goal: 'Remove the milk' })
  assert.equal(page.text, 'Shopping\n- eggs\n- milk 2')
  assert.match(page.asked[2], /The request does not name "- milk 2"/)
  const oat = text.replace('milk 2', 'oat milk')
  const both = [change('- milk', '', 1), change('- oat milk', '', 2)]
  assert.equal((await edit(oat, both, { goal: 'Remove milk and oat milk' })).text, 'Shopping\n- eggs')
})

test('words that are not there get one more try, also after another hint', async () => {
  const text = 'Shopping\n- milk\n- eggs'
  const fruit = { name: 'write', what: 'list', x: 190, y: 110, text: 'bananas', replace: false, enter: true }
  const wrong = change('- bread', '- tea', 1)
  const page = await edit(text, [fruit, wrong, change('- milk', '- tea', 1)])
  assert.equal(page.text, text.replace('milk', 'tea'))
  assert.match(page.asked[1], /"bananas" would go into it/)
  assert.match(page.asked[2], /"- bread" was not found/)
  await assert.rejects(edit(text, [fruit, wrong, wrong]), /什么都没有改/)
})

test('when the reader misses a line, the same word in the next line stays', async () => {
  const text = 'Shopping list\noat milk\nmilk\neggs'
  const missed = (now) => read(now).filter((o) => o.text !== 'milk')
  const milk = change('milk', '', 2)
  const { asked } = await edit(text, [milk, { name: 'wait' }], { words: missed })
  assert.match(asked[1], /Important: "milk" was only found in the line "oat milk", and that is not at your place, so nothing/)
  await assert.rejects(edit(text, [milk, milk], { words: missed }), /什么都没有改/)
  // A place that is a little too low is fine, also above an empty line.
  assert.equal((await edit(text, [{ ...milk, y: 205 }])).text, text.replace('\nmilk', ''))
  assert.equal((await edit('Milk\n\nand eggs', [{ ...change('Milk', 'Tea'), y: 125 }])).text, 'Tea\n\nand eggs')
})

test('words do not go into a line that is there', async () => {
  const text = 'Shopping\n- milk\n- eggs'
  const fruit = { name: 'write', what: 'list', x: 190, y: 110, text: 'bananas', replace: false, enter: true }
  const result = await edit(text, [fruit, add('- eggs', 2, 'bananas')])
  assert.equal(result.text, text + '\n- bananas')
  assert.match(result.asked[1], /Important: the line "Shopping" is at that place, so "bananas" would go into it, right behind/)
  // If the model does it all the same, FreeDive takes it back, and it is not done.
  const back = await edit(text, [fruit, fruit, add('- eggs', 2, 'bananas')])
  assert.equal(back.text, text + '\n- bananas')
  assert.match(back.steps, /^click · bananas · enter · primary\+z · primary\+z · click · enter · bananas · /)
  assert.match(back.asked[2], /"bananas" went right behind the words of the line "Shopping", so FreeDive has taken it back/)
  await assert.rejects(edit(text, [fruit, fruit]), /请检查/)
  // A comma or a place below the text needs no question.
  assert.equal((await edit(text, [{ ...fruit, text: ', today', enter: false }])).text, text.replace('g\n', 'g, today\n'))
  assert.doesNotMatch((await edit(text + '\n', [{ ...fruit, y: 230 }])).asked[1], /Important/)
  // A field with its name next to it or above it is no line of a text.
  const form = [{ text: 'Name', x: 120, y: 110, width: 40, height: 20 }, { text: 'City', x: 120, y: 160, width: 40, height: 20 }]
  assert.equal(lineAt(form, { x: 140, y: 110 }), undefined)
  assert.equal(lineAt(read(text), { x: 190, y: 110 }), 'Shopping')
  assert.equal(lineAt(read(text), { x: 400, y: 110 }), undefined)
  // Between small rows that stand far apart, a place means the nearest one, also if it is not on it.
  const small = ['1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t']
  for (const [i, word] of ['milk', 'eggs', 'rice', 'salt'].entries())
    small.push(...[[5, 8, '-'], [18, 31, word]].map(([x, w, text]) => [5, 1, 1, 1, i, 1, x, 71 + 28 * i, w, 17, 96, text].join('\t')))
  const labels = readBoxes(small.join('\n'))
  assert.equal(lineAt(labels, { x: 100, y: 152 }), 'salt')
  assert.equal(lineAt(labels, { x: 160, y: 152 }), undefined)
})

test('three rows of small letters on a large screen are a whole text, too', async () => {
  const lunch = 'Team lunch on Friday\n12 people\nTable at 1 pm'
  const all = { name: 'write', what: 'text field', x: 500, y: 500, text: '14', replace: true, enter: false }
  const changed = (page) => (page.changed() / 30) * 14
  const result = await edit(lunch, [all], { changed, screenHeight: 1080 })
  assert.deepEqual([result.text, result.steps], [lunch, 'click · primary+a'])
  assert.match(result.asked[1], /Important: primary\+a has just selected a whole text of several lines/)
  // One row is a field.
  assert.equal((await edit('Name', [all], { changed, screenHeight: 1080 })).text, '14')
})

test('one line for the whole text only corrects the line that it stands for', async () => {
  const lunch = 'Team lunch on Friday\n12 people\nTable at 1 pm'
  const write = (text, i) => ({ name: 'write', what: text, ...row(i, 135), text, replace: true, enter: false })
  const goal = 'We are 14 people now. Change that'
  const right = await edit(lunch, [write('14 people', 1)], { goal })
  assert.deepEqual([right.text, right.asked.length], [lunch.replace('12', '14'), 2])
  // The line of a list keeps its sign.
  const order = 'Order:\n- 12 large cups\n- 3 small plates'
  assert.equal((await edit(order, [write('14 large cups', 1)], { goal: '14 cups' })).text, order.replace('12', '14'))
  // It is another line, or there is only one.
  const other = await edit(lunch, [write('A table for two', 1), { name: 'wait' }], { goal })
  assert.equal(other.text, lunch)
  const field = await edit('12 people', [write('14 people', 0)], { goal })
  assert.deepEqual([field.text, field.steps], ['14 people', 'click · primary+a · 14 people'])
})

test('no words for the whole text only take away the line that the model names', async () => {
  const day = 'To do\n- call the bank\n- book the train\n- buy stamps\n- pay the rent'
  const goal = 'The train is booked. Take it off the list and save it'
  const empty = (what, i) => ({ name: 'write', what, ...row(i), text: '', replace: true, enter: true })
  const right = await edit(day, [empty('book the train', 2), { name: 'key', key: 'primary+s' }], { goal })
  assert.equal(right.saved, day.replace('\n- book the train', ''))
  // The next line has moved up, and it is not what the person has named.
  const next = await edit(day, [change('book the train', '', 2), empty('buy stamps', 2), empty('buy stamps', 2)], { goal })
  assert.equal(next.saved, day.replace('\n- book the train', ''))
  assert.match(next.asked[2], /already deleted "book the train", .+ The request does not name "- buy stamps"/)
  // Everything has to go, or it is a field with one line.
  const all = await edit(day, [empty('book the train', 2), { name: 'wait' }], { goal: 'Empty the page' })
  assert.match(all.steps, /primary\+a/)
  const field = await edit('book the train', [empty('book the train', 0)], { goal })
  assert.match(field.steps, /^click · primary\+a · backspace/)
})

test('the model gets the lines that are near the words it has not found', async () => {
  const soup = 'For the soup\n- carrots\n- onions\n- leek\n- salt'
  const less = await edit(soup, [change('two cabbages', '', 2), change('- onions', '', 2)])
  assert.equal(less.text.trimEnd(), soup.replace('\n- onions', ''))
  const lines = /not found .+ These lines are near that place: "- carrots", "- onions", "- leek"\. Copy/
  assert.match(less.asked[1], lines)
  const more = await edit(soup, [add('two cabbages', 2, '- beans'), add('- onions', 2, '- beans')])
  assert.equal(more.text, soup.replace('onions', 'onions\n- beans'))
  assert.match(more.asked[1], lines)
})

test('a save alone does not do what the request asks for', async () => {
  const goal = 'Put tea on the list and save it'
  const save = { name: 'key', key: 'primary+s' }
  const done = { name: 'done', text: 'The list now includes tea and has been saved.' }
  const result = await edit(list, [save, done, add('bread', 3, 'tea', 'end'), save, done], { goal })
  assert.equal(result.saved, list + '\ntea')
  assert.match(result.asked[2], /Important: No step has changed anything yet\. Only use done if .* in the window where it belongs/)
  // It can be there already, and a request can want nothing else.
  assert.equal((await edit(list, [save, done, done], { goal })).saved, list)
  assert.equal((await edit(list, [save, done], { goal: 'Please save it' })).asked.length, 2)
})

test('a click into a line does not change it', async () => {
  const bring = 'Bring:\n- tent\n- lamp\n- guitar'
  const goal = 'Delete the line with the guitar and save it'
  const click = { name: 'click', what: "the line with 'guitar'", ...row(3) }
  const save = { name: 'key', key: 'primary+s' }
  const done = { name: 'done', text: "The line with 'guitar' has been deleted and the file saved." }
  const gone = change('- guitar', '', 3)
  const less = await edit(bring, [click, save, done, gone, save, done], { goal })
  assert.equal(less.saved, 'Bring:\n- tent\n- lamp')
  assert.match(less.asked[3], /Important: you have only clicked so far, .* The line "guitar" is still there\./)
  // Without the save, too.
  const other = await edit(bring, [click, done, gone, done], { goal: 'Delete the line with the guitar' })
  assert.equal(other.text, 'Bring:\n- tent\n- lamp')
  // It asks once, and not when the request wants nothing but a click.
  assert.equal((await edit(bring, [click, save, done, done], { goal })).saved, bring)
  assert.equal((await edit(bring, [click, done], { goal: 'Click on the guitar' })).asked.length, 2)
  // After a click somewhere else nobody knows more than the model.
  const menu = { ...click, what: 'Heading 1', x: 700 }
  assert.equal((await edit(bring, [menu, save, done], { goal: 'Make the title a heading and save it' })).asked.length, 3)
})

test('what the request says about the old words is no new text', async () => {
  const text = 'We meet in the small room at 10.\nPlease bring your cup.'
  const goal = 'We meet in the big hall, not in the small room. Please correct that and save it'
  const save = { name: 'key', key: 'primary+s' }
  const first = change('small room', 'big hall', 0)
  const right = text.replace('small room', 'big hall')
  const more = change('big hall at 10.', 'big hall, not in the small room.', 0)
  const room = await edit(text, [first, more, save, said], { goal })
  assert.equal(room.saved, right)
  assert.match(room.asked[2], /Important: the request says "not in the small room" to tell what is wrong/)
  // The first answer can have it, too.
  const whole = change('in the small room', 'in the big hall, not in the small room', 0)
  assert.equal((await edit(text, [whole, first, save, said], { goal })).saved, right)
  // Other words for it, when the old words come back into their line.
  const again = change('big hall', 'big hall and no longer the small room', 0)
  const back = await edit(text, [first, again, save, said], { goal: 'It is the big hall and no longer the small room. Correct it' })
  assert.equal(back.saved, right)
  assert.match(back.asked[2], /Important: you have already .* would bring "small room" back/)
  // It only asks once. The person sees the new words before they are typed.
  const sure = await edit(text, [first, more, more, save, said], { goal })
  assert.equal(sure.saved, text.replace('small room at 10.', 'big hall, not in the small room.'))
})

test('a piece of the window behind does not hide the line that the model means', async () => {
  const before = 'Packing\npassport\ncharger\nsocks\nbook'
  const words = (now) => {
    const labels = read(now)
    const left = labels[0].x - labels[0].width / 2
    const behind = read('level info\n338.2 and more\ncorrela\n498\n{"level').map((o) =>
      Object.assign(o, { x: left - 30, width: 40, aside: true }),
    )
    return [...labels, ...behind]
  }
  const goal = 'Delete the line with the socks and save it'
  const less = await edit(before, [change('498a socks', '', 3), said], { words, goal })
  assert.equal(less.saved, before.replace('socks\n', ''))
  assert.equal(less.asked.some((question) => /Important/.test(question)), false)
  const more = await edit(before, [change('498a socks', '498a warm socks', 3)], { words })
  assert.equal(more.text, before.replace('socks', 'warm socks'))
  // Without that window the words are not there, and nothing is guessed.
  assert.equal((await edit(before, [change('498a socks', '', 3)])).text, before)
})

test('two words can change their places, and nothing is lost half way', async () => {
  const text = 'Buy\ntea\nmilk\nbread'
  const swap = { goal: 'Swap the tea and the milk' }
  const [first, second] = [change('tea', 'milk', 1), change('milk', 'tea', 2)]
  const right = 'Buy\nmilk\ntea\nbread'
  assert.equal((await edit(text, [first, second], swap)).text, right)
  // Both rows have the same word now, and the model points to the one that is right already.
  assert.equal((await edit(text, [first, change('milk', 'tea', 1)], swap)).text, right)
  const row = 'Name\nAnna Berg\nLunch'
  const names = await edit(row, [change('Anna', 'Berg', 1), change('Berg', 'Anna', 1)], { goal: 'Swap Anna and Berg' })
  assert.equal(names.text, row.replace('Anna Berg', 'Berg Anna'))
  // FreeDive knows both lines, so it does the second half itself.
  const quick = await edit(text, [first, said], swap)
  assert.deepEqual([quick.text, quick.asked.length], [right, 1])
  // The model says that it is done, but one of the two is nowhere any more.
  const own = { goal: long(swap.goal) }
  const half = await edit(text, [first, said, second], own)
  assert.equal(half.text, right)
  const other = /Important: "milk" is there twice now\. To swap it with "tea", change the other one, too: use change with old "milk", new "tea", x 120, y 190\./
  assert.match(half.asked[1], other)
  assert.match(half.asked[2], /Important: You are not done yet\. "milk" is there twice now\. To swap it with "tea"/)
  await assert.rejects(edit(text, [first, said, said], own), /请检查/)
  const words = 'Green tea\nWarm milk'
  const nowhere = await edit(words, [change('tea', 'milk'), said, change('milk', 'tea', 1)], swap)
  assert.equal(nowhere.text, 'Green milk\nWarm tea')
  assert.match(nowhere.asked[2], /Important: "tea" has left its place, and now it is nowhere in the text\./)
  // A line that moves goes away first.
  const move = { goal: long('Move the bread to the top') }
  const away = change('bread', '', 3)
  const top = await edit(text, [away, said, add('tea', 1, 'bread', 'above')], move)
  assert.equal(top.text, 'Buy\nbread\ntea\nmilk')
  // The end of a list is clear, so FreeDive puts the line there. Another place only the model can know.
  assert.equal((await edit(text, [away, said], move)).text, 'Buy\nbread\ntea\nmilk')
  await assert.rejects(edit(text, [away, said, said], { goal: 'Move the bread above the tea' }), /请检查/)
  // Here the old words have to go.
  const coffee = await edit(text, [change('tea', 'coffee', 1)], { goal: 'Swap the tea for coffee' })
  assert.deepEqual([coffee.text, coffee.asked.length], [text.replace('tea', 'coffee'), 2])
  const time = 'Team\nMeeting at 2 pm\nLunch'
  const later = await edit(time, [change('2 pm', '3 pm', 1)], { goal: 'Move the meeting from 2 pm to 3 pm' })
  assert.deepEqual([later.text, later.asked.length], [time.replace('2 pm', '3 pm'), 2])
})

test('a line that moves ends up at one place only', async () => {
  const text = 'Buy\ntea\nmilk\nbread'
  const move = { goal: long('Move the bread to the top of the list') }
  const [there, itself] = [add('tea', 1, 'bread', 'above'), add('bread', 3, 'bread', 'above')]
  const right = 'Buy\nbread\ntea\nmilk'
  // The model names the line itself for its new place. Then it stops half way, or points to the new place.
  for (const answers of [
    [itself, change('bread', '', 4)],
    [there, said, change('bread', '', 4)],
    [there, change('bread', '', 1)],
  ])
    assert.equal((await edit(text, [...answers, said], move)).text, right)
  // The request says where the line has to go, and then the second half is clear. So FreeDive does both without
  // another look of the model. It still asks before it takes the line out.
  const { asked, steps } = await edit(text, [itself, said], move)
  assert.equal(asked.length, 2)
  assert.match(asked[1], /added "bread" above the line "tea".*taken "bread" out at its old place/s)
  assert.match(steps, /drag · backspace · backspace$/)
  // “Above the tea” is no end of the list. If the model does not name that line, nothing changes.
  const above = { goal: 'Move the bread above the tea' }
  const named = await edit(text, [itself, there, said], above)
  assert.equal(named.text, right)
  assert.match(named.asked[1], /Important: "bread" is that line itself, so it needs another line for its new place\./)
  await assert.rejects(edit(text, [itself, itself, said], above), /什么都没有改/)
  // The same in a list with dashes.
  const tasks = 'To do\n- iron the shirts\n- water the plants\n- call mom'
  const mom = add('- call mom', 3, 'call mom', 'above')
  // The menu bar of a window can stand right above the heading.
  for (const words of [undefined, withMenu]) {
    const goal = long('Move the call to mom to the top of the list')
    const top = await edit(tasks, [mom, said], { goal, words })
    assert.equal(top.text, 'To do\n- call mom\n- iron the shirts\n- water the plants')
    assert.equal(top.asked.length, 2)
  }
  // Another request can want the same line twice, so the model is only asked once.
  const twice = await edit(text, [add('bread', 3, 'tea'), said, said], { goal: 'Write tea at the end' })
  assert.deepEqual([twice.text, twice.asked.length], [text + '\ntea', 3])
  assert.match(twice.asked[2], /"tea" is there twice now\. If it should be there only once, .* If both belong there, use done again\./)
})

test('FreeDive does the clear half of a move itself', async () => {
  const tasks = 'To do\n- iron the shirts\n- water the plants\n- call mom'
  const top = long('Move the call to mom to the top of the list')
  const first = 'To do\n- call mom\n- iron the shirts\n- water the plants'
  const last = long('Put rice last')
  for (const [goal, text, answer, right] of [
    // The line that moves takes the place of another one, or another one takes its place.
    [top, tasks, change('iron the shirts', 'call mom', 1), first],
    [top, tasks, change('call mom', 'iron the shirts', 3), first],
    [last, 'Buy\n- rice\n- charger\n- tea', change('tea', 'rice', 3), 'Buy\n- charger\n- tea\n- rice'],
    // It is taken out first.
    [top, tasks, change('call mom', '', 3), first],
    // Two lines next to each other only change their places.
    [last, '- rice\n- charger', change('charger', 'rice', 1), '- charger\n- rice'],
    [last, '- rice\n- charger', change('rice', 'charger', 0), '- charger\n- rice'],
  ]) {
    const { text: now, asked } = await edit(text, [answer, said], { goal })
    assert.deepEqual([now, asked.length], [right, 2], `${goal}: ${answer.old} to ${answer.new}`)
  }
  // “Add honey to the top” does not take a line away, and the first try at the wrong end goes away again.
  const honey = { goal: long('Add honey to the top of the list') }
  const [low, high] = [add('call mom', 3, 'honey'), add('iron the shirts', 1, 'honey', 'above')]
  for (const answers of [[change('iron the shirts', 'honey', 1)], [low, low, said, high]])
    assert.equal((await edit(tasks, [...answers, said], honey)).text, tasks.replace('do', 'do\n- honey'))
})

test('a line that moves is found in a list that is longer than one look', async () => {
  // A look only reaches some rows up and down.
  const words = (now, { y }) => read(now).filter((o) => Math.abs(o.y - y) < 145)
  const rows = ['honey', 'stamps', 'salt', 'desk', 'beans', 'socks', 'cat', 'rice', 'bread', 'eggs', 'milk']
  const list = (sign, items) => ['To do', ...items.map((o, i) => (sign === '1' ? `${i + 1}. ${o}` : sign + o))].join('\n')
  const moved = (item, to) => rows.filter((o) => o !== item).toSpliced(to, 0, item)
  for (const [goal, answer, right] of [
    ['Move the eggs to the top of the list', add('honey', 1, 'eggs', 'above'), moved('eggs', 0)],
    ['Move the salt to the end of the list', add('milk', 11, 'salt'), moved('salt', 10)],
    ['Put salt last', change('milk', 'salt', 11), moved('salt', 10)],
  ])
    for (const sign of ['- ', '* '])
      assert.equal((await edit(list(sign, rows), [answer, said], { goal, words })).text, list(sign, right), goal)
  // “salt” is the line “3. salt”, and “eggs” is “10. eggs”. The other numbers stay as they are.
  const { text } = await edit(list('1', rows), [add('honey', 1, 'eggs', 'above'), said], { goal: 'Put eggs first', words })
  assert.deepEqual(
    text.split('\n').map((o) => o.replace(/^\d+\. /, '')),
    ['To do', ...moved('eggs', 0)],
  )
  // Without signs the other line can take the old place.
  const plain = await edit(list('', rows), [add('honey', 1, 'eggs', 'above'), said], { goal: 'Put eggs first', words })
  assert.equal(plain.text, list('', moved('eggs', 0)))
  const swap = await edit(list('', rows), [change('honey', 'milk', 1), said], { goal: 'Move the honey to the end', words })
  assert.equal(swap.text, list('', moved('honey', 10)))
})

test('a line that moves is not done as long as it stands at the wrong place', async () => {
  const tasks = 'To do\n1. buy stamps\n2. passport\n3. pay the rent\n4. socks'
  const goal = long('Put call mom at the end of the list')
  const early = add('passport', 2, 'call mom')
  const { text, asked } = await edit(tasks, [early, add('socks', 4, 'call mom'), said], { goal })
  assert.equal(text, tasks + '\n5. call mom')
  assert.match(asked[1], /Important: "call mom" would stand next to "2\. passport", and the request wants it at the end/)
  assert.match(asked[1], /Nothing was written yet\. To put it there, use newLine with line "socks" and where "below"/)
  // It insists, and then it says that it is done.
  const wrong = [early, early, said]
  const { asked: heard } = await edit(tasks, [...wrong, add('socks', 5, 'call mom'), said, said], { goal })
  assert.match(heard[3], /Important: You are not done yet\. "call mom" is not at the end of the list: "socks" is there\./)
  await assert.rejects(edit(tasks, [...wrong, said, said], { goal }), /请检查/)
  // A line that only has to move is there from the beginning. So that says nothing.
  const move = { goal: long('Move the passport to the end of the list') }
  const beside = add('buy stamps', 1, 'passport')
  await assert.rejects(edit(tasks, [beside, said, said], move), /什么都没有改/)
  await assert.rejects(edit(tasks, [change('pasport office', 'passport', 3), said, said], move), /什么都没有改/)
  // If it stands there already, nothing is left to do.
  const there = await edit(tasks, [add('pay the rent', 3, 'socks'), said], { goal: long('Move the socks to the end of the list') })
  assert.equal(there.text, tasks)
  assert.match(there.asked[1], /Important: "socks" is at the end of the list already, so that part is done\./)
  // “In front of the passport” is no end of the list.
  const front = await edit(tasks, [add('passport', 2, 'call mom', 'above'), said], { goal: 'Put call mom in front of passport' })
  assert.equal(front.asked.length, 2)
})

test('the AI hears that a line is gone before it looks for it', async () => {
  const goal = 'Take the eggs off the list'
  const scroll = { name: 'scroll', x: 500, y: 500, direction: 'down' }
  const one = await edit(list, [change('eggs', '', 2), scroll, said], { goal })
  assert.deepEqual([one.text, one.steps], ['Shopping list\nmilk\nbread', 'drag · backspace · backspace'])
  assert.match(one.asked[2], /Important: you have already deleted "eggs", and that has worked, so it is not on the picture/)
  // If it insists, it can look.
  const two = await edit(list, [change('eggs', '', 2), scroll, scroll, said, said], { goal })
  assert.equal(two.steps, 'drag · backspace · backspace · scroll')
  // Before a deletion nothing holds it back.
  const three = await edit(list, [scroll, change('eggs', '', 2), said], { goal })
  assert.equal(three.steps, 'scroll · drag · backspace · backspace')
})

test('the top of a list is right below its heading, and the title of a list has no dash', async () => {
  const rows = '- iron the shirts\n- water the plants'
  for (const [text, i, words] of [
    [`To do\n${rows}`, 0, withMenu],
    [`Home\nTo do\n${rows}`, 1],
  ]) {
    const goal = long('Put a call to mom at the top of the list')
    const answers = ['start', 'below'].map((where) => add('To do', i, '- call mom', where))
    const all = await edit(text, answers, { goal, words })
    assert.equal(all.text, text.replace('To do\n', 'To do\n- call mom\n'))
    assert.match(all.asked[1], /"- call mom" would stand above "To do", which is the heading of that list\./)
  }
  // The model has pointed at the edge between the menu and the text. There, the reader misses the dashes.
  const atEdge = (now, near) => withMenu(near.y > 100 ? now : now.replace(/^- /gm, ''))
  const above = { ...add('To do', 0, '- call mom', 'start'), y: 82 }
  const near = await edit(`To do\n${rows}`, [above, add('To do', 0, '- call mom', 'below')], {
    goal: long('Put a call to mom at the top of the list'),
    words: atEdge,
  })
  assert.equal(near.text, `To do\n- call mom\n${rows}`)
  assert.match(near.asked[1], /"- call mom" would stand above "To do", which is the heading of that list\./)
  // This request does not mean the list below that line.
  const day = await edit(`Home\nTo do\n${rows}`, [add('To do', 1, 'Monday', 'above')], { goal: 'Write Monday above To do' })
  assert.deepEqual([day.text, day.asked.length], [`Home\nMonday\nTo do\n${rows}`, 2])
  for (const words of [undefined, withMenu]) {
    const title = await edit(rows, [add('- iron the shirts', 0, 'Home', 'start')], { goal: 'Add a title above the list', words })
    assert.equal(title.text, `Home\n${rows}`)
    // Words of the new line are no request for a title.
    for (const [words_, goal] of [
      ['headphones', 'Put headphones first'],
      ['head of lettuce', 'Put a head of lettuce at the top of the list'],
    ]) {
      const first = await edit(rows, [add('- iron the shirts', 0, words_, 'start')], { goal, words })
      assert.equal(first.text, `- ${words_}\n${rows}`)
    }
  }
  // The request names the heading, so the line can stand above it. And below it is not above it.
  for (const goal of ['Add "Monday" above "To do"', 'Add Monday above the heading']) {
    const above = await edit(`To do\n${rows}`, [add('To do', 0, 'Monday', 'above')], { goal })
    assert.deepEqual([above.text, above.asked.length], [`Monday\nTo do\n${rows}`, 2], goal)
  }
  const below = await edit(`To do\n${rows}`, ['above', 'below'].map((where) => add('To do', 0, 'honey', where)), {
    goal: 'Add honey right below the heading',
  })
  assert.equal(below.text, `To do\nhoney\n${rows}`)
  assert.match(below.asked[1], /"honey" would stand above "To do", which is the heading of that list\./)
  // The first line of a list gets the dash of the next one, a remark below the title gets none.
  for (const [goal, dash] of [
    ['Put honey at the top of the list', '- '],
    ['Write honey under the title', ''],
  ]) {
    const { text } = await edit(`To do\n${rows}`, [add('To do', 0, 'honey')], { goal })
    assert.equal(text, `To do\n${dash}honey\n${rows}`)
  }
  // Behind the title there can be a free row.
  const free = await edit(`To do\n\n${rows}`, [add('To do', 0, 'honey'), add('- iron the shirts', 2, 'honey', 'above')], {
    goal: long('Put honey at the top of the list'),
  })
  assert.equal(free.text, `To do\n\n- honey\n${rows}`)
  assert.match(free.asked[1], /iron the shirts/)
  // No Backspace takes an empty first line away.
  const gone = await edit('milk\neggs\nbread', [change('milk', '', 0)], { words: withMenu })
  assert.deepEqual([gone.text, gone.steps], ['eggs\nbread', 'drag · backspace · delete'])
})

test('one more line for a list goes to its end, if nobody has said where', async () => {
  const inside = [add('milk', 1, 'coffee'), said]
  const more = { goal: 'Add coffee to the list' }
  const end = await edit(list, [inside[0], add('bread', 3, 'coffee', 'end')], more)
  assert.equal(end.text, list + '\ncoffee')
  assert.match(end.asked[1], /Important: "coffee" would stand inside that text, next to "milk", and the request does not name/)
  // The milk in “oat milk” is not the line “milk”.
  const oat = [add('milk', 1, 'oat milk'), add('bread', 3, 'oat milk', 'end')]
  assert.equal((await edit(list, oat, { goal: 'Add oat milk to the list' })).text, list + '\noat milk')
  const middle = list.replace('milk', 'milk\ncoffee')
  // The same answer once more counts.
  assert.equal((await edit(list, [inside[0], ...inside], more)).text, middle)
  for (const goal of ['Add coffee after the milk', 'Put coffee in the middle', 'Add coffee and milk', 'Make it nicer']) {
    const { text, asked } = await edit(list, [...inside], { goal })
    assert.deepEqual([text, asked.length], [middle, 2], goal)
  }
  const mail = 'Hi Ben,\nsee you on Friday.\nBest, Ann'
  const cake = add('see you on Friday.', 1, 'I bring the cake.')
  const letter = await edit(mail, [cake, said], { goal: 'Add that I bring the cake' })
  assert.deepEqual([letter.text, letter.asked.length], [mail.replace('day.', 'day.\nI bring the cake.'), 2])
  // Two for the end of the same list keep their order.
  const two = await edit(list, [add('bread', 3, 'tea'), add('bread', 3, 'rice')], { goal: 'Add tea and rice to the list' })
  assert.equal(two.text, list + '\ntea\nrice')
})

test('“done” does not count right after a question about something else', async () => {
  const more = { goal: 'Add coffee to the list' }
  // The question was about the place, and nothing has been done yet.
  const { text, asked } = await edit(list, [add('milk', 1, 'coffee'), said, add('bread', 3, 'coffee', 'end')], more)
  assert.equal(text, list + '\ncoffee')
  assert.match(asked[2], /Important: your last step has written or deleted nothing, so the request is not done yet/)
})

test('a step that has worked and comes again after another question does not end the plan', async () => {
  const coffee = add('bread', 3, 'coffee', 'end')
  const into = { name: 'write', ...row(1, 130), text: 'coffee', enter: false }
  const tea = add('coffee', 4, 'tea', 'end')
  const { text, asked } = await edit(list, [coffee, into, coffee, tea, said], { goal: 'Put coffee and tea there' })
  assert.equal(text, list + '\ncoffee\ntea')
  assert.match(asked[3], /Important: you have already .*That has worked, so do not do it again/)
  // Whoever repeats it once more does not know what is left.
  await assert.rejects(
    edit(list, [coffee, into, coffee, coffee], { goal: 'Put coffee and tea there' }),
    /屏幕上读不到结果/,
  )
})

test('one more line for a list does not take the place of a line like it', async () => {
  const milk = 'Shopping\n- milk\n- eggs\n- bread'
  const goal = 'Add oat milk to the list'
  const turn = change('- milk', '- oat milk', 1)
  const end = await edit(milk, [turn, add('- bread', 3, 'oat milk', 'end'), said], { goal })
  assert.equal(end.text, milk + '\n- oat milk')
  assert.match(end.asked[1], /turn "- milk" into "- oat milk", and the request asks for one more line/)
  // The same answer once more counts, and so does a request that means it.
  assert.equal((await edit(milk, [turn, turn, said], { goal })).text, milk.replace('milk', 'oat milk'))
  const { text, asked } = await edit(milk, [turn, said], { goal: 'Make the milk on the list oat milk' })
  assert.deepEqual([text, asked.length], [milk.replace('milk', 'oat milk'), 2])
  // The whole text once more, without the old line: the model hears what would be lost.
  const all = { name: 'write', ...row(2), text: milk.replace('milk', 'oat milk'), replace: true }
  const whole = await edit(milk, [all, add('- bread', 3, 'oat milk', 'end'), said], { goal })
  assert.equal(whole.text, milk + '\n- oat milk')
  assert.match(whole.asked[1], /"- milk"/)
})

test('only rows of the text can be lost: no title of the window and no thin line', () => {
  const page = (title, rows) => read([' '.repeat(40) + title, '', '', ...rows].join('\n'))
  const rows = ['Shopping', '- milk', '- eggs', '- bread']
  const before = page('two.txt - Mousepad', rows)
  const { y } = before.find((o) => o.text === '- eggs')
  const gone = (title, rows) => goneToo({ before, y }, Array(2).fill(page(title, rows)))
  assert.equal(gone('', rows), undefined)
  assert.equal(gone('', ['Shopping', '', '- eggs', '- bread']), '- milk')
  // The line below a menu bar was read as letters once.
  const was = read(['File Edit View', 'ae', ...rows].join('\n'))
  Object.assign(was[1], { height: 4 })
  const did = change('- milk', '', 3)
  did.found = findWords(was, did)
  const label = was.find((o) => o.text === '- milk')
  const now = read(['File Edit View', '', 'Shopping', '- eggs', '- bread'].join('\n'))
  assert.match(judge({ did, typed: [], before: was, label, system: 'linux' }, now).now ?? '', /it is gone/)
})

test('a deleted line is gone, also when the rows below it were not read before', async () => {
  const text = '- bread\n- lamp\n- hall\n- tent'
  const words = (now) => read(now).filter((o) => now !== text || o.y < 130 || o.y > 210)
  const { text: left, steps } = await edit(text, [change('bread', '')], { words, goal: 'Take the bread off the list' })
  assert.deepEqual([left, steps], [text.replace('- bread\n', ''), 'drag · backspace · delete'])
})

test('a line that only had to go away is not written again', async () => {
  const todo = 'To do\n- book the train\n- call mom'
  const off = { goal: 'The train is booked. Take it off the list' }
  const [away, back] = [change('book the train', '', 1), add('call mom', 1, 'The train is booked')]
  const gone = await edit(todo, [away, back, said], off)
  assert.equal(gone.text, 'To do\n- call mom')
  assert.match(gone.asked[2], /The request does not say that "The train is booked" has to be written there\./)
  // The model insists on it, and then takes its own line out again.
  const undone = await edit(todo, [away, back, back, change('The train is booked', '', 2), said], off)
  assert.deepEqual([undone.text, undone.asked.length], ['To do\n- call mom', 5])
})

test('a new line without a text is no way to delete one', async () => {
  const result = await edit(list, [add('eggs', 2, ''), change('eggs', '', 2)])
  assert.equal(result.text, 'Shopping list\nmilk\nbread')
  assert.match(result.asked[1], /Important: newLine needs the text of the new line\. To delete a line, use change/)
})

test('a text that is written once more only changes the line that the request means', async () => {
  const whole = (text) => ({ name: 'write', what: 'text', ...row(2, 300), text, replace: true, enter: false })
  const bring = 'Bring:\n- tent\n- lamp\n- guitar'
  const goal = 'Delete the line with the guitar and save it'
  for (const text of ['Bring:\n- tent\n- lamp', 'tent\nlamp', 'Bring:\n\ntent\n\nlamp', 'Bring:\n- lamp']) {
    const less = await edit(bring, [whole(text)], { goal })
    assert.deepEqual([less.saved, less.steps], ['Bring:\n- tent\n- lamp', 'drag · backspace · backspace · primary+s'])
    assert.deepEqual(new Set(less.reviews.map(english)), new Set(['', 'Deletes “- guitar”.', 'Deletes the empty line.']))
  }
  const lunch = 'Team lunch on Friday\n12 people\nTable at 1 pm'
  const more = { goal: 'We are 14 people now. Change that and save it' }
  assert.equal((await edit(lunch, [whole(lunch.replace('12', '14'))], more)).text, lunch.replace('12', '14'))
  const tea = await edit(list, [whole(list.replace('eggs', 'egs') + '\ntea')], { goal: 'Put tea on the list' })
  assert.equal(tea.text, list + '\ntea')
  const first = await edit(list, [whole('bananas\n' + list)], { goal: 'Put bananas at the top' })
  assert.equal(first.text, 'bananas\n' + list)
  // Two at once: the next look finds the second one.
  const two = [whole('Bring:\n- tent'), whole('Bring:\n- tent')]
  assert.equal((await edit(bring, two, { goal: 'Take the lamp and the guitar off the list' })).text, 'Bring:\n- tent')

  // It forgets a line that nobody has named.
  const lost = await edit(bring, [whole('Bring:\n- tent'), { name: 'wait' }], { goal: 'Make it nicer' })
  assert.deepEqual([lost.text, lost.steps], [bring, 'wait'])
  assert.match(lost.asked[1], /Important: write with replace true .* These lines would be lost: "- lamp", "- guitar"\. To correct/)
})

test('the number of a line does not have to be in the request', async () => {
  const before = 'jam:\n1. tea\n2. jam rolls\n3. rice'
  // The model has forgotten the heading, too. The request names the other line in full.
  const all = { name: 'write', ...row(2), text: '1. tea\n2. rice', replace: true }
  const { text } = await edit(before, [all, said], { goal: 'Take the jam rolls off the list' })
  assert.equal(text, 'jam:\n1. tea\n3. rice')
})

test('a line that is there already does not take the place of the whole text', async () => {
  const one = { name: 'write', what: 'text', ...row(2, 300), text: 'guitar', replace: true, enter: false }
  const bring = 'Bring:\n- tent\n- lamp\n- guitar'
  const page = {}
  const opened = (one) => (page.now = one)
  await assert.rejects(edit(bring, [one, one, one], { goal: 'Delete the line with the guitar', opened }), /找不到要改的文字/)
  assert.equal(page.now.text, bring)
  // The person can want nothing else, and then the question says so.
  const only = await edit(bring, [one, one], { goal: 'Only the guitar stays on the list' })
  assert.equal(only.text, 'guitar')
  assert.deepEqual(only.reviews.filter(Boolean).map(english), ['Replaces the whole text.'])
  assert.deepEqual((await edit('Name', [{ ...one, ...row(0) }])).reviews.join(''), '')
})

test('a new line above another one leaves the dash of that line alone', async () => {
  const [before, after] = ['Trip\n- olive oil\n- celery', 'Trip\n- stamps\n- olive oil\n- celery']
  const above = () => [add('- olive oil', 1, 'stamps', 'above')]
  // On a Mac the words get an empty line first.
  const mac = await edit(before, above(), { platform: 'darwin', corrects: true })
  assert.equal(mac.text, after)
  assert.equal(mac.steps, 'click · enter · up · stamps · wait · primary+left · - ')
  const two = await edit(before, [add('- olive oil', 1, '- stamps\n- soap', 'above')], { platform: 'darwin', corrects: true })
  assert.equal(two.text, 'Trip\n- stamps\n- soap\n- olive oil\n- celery')
  assert.equal((await edit(before, above())).text, after)
  // Where an editor does the same on another system, FreeDive sees it. These places are from a real try.
  const seen = (rows) =>
    readBoxes(
      ['1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t', ...rows.flat()]
        .map((o) => (Array.isArray(o) ? [5, 1, o[1], 1, 1, 1, o[0], o[1], o[2].length * 5, 14, 96, o[2]].join('\t') : o))
        .join('\n'),
    )
  const first = [[80, 100, 'Trip']]
  const last = (y) => [[80, y, '-'], [87, y, 'celery']]
  const was = seen([first, [[80, 120, '-'], [87, 120, 'olive'], [114, 120, 'oil']], last(140)])
  const is = seen([first, [[80, 120, 'Stamps-']], [[84, 140, 'olive'], [111, 140, 'oil']], last(160)])
  const did = add('- olive oil', 1, 'stamps', 'above')
  const label = was.find((o) => o.text.includes('olive'))
  assert.equal(judge({ did, typed: ['stamps'], before: was, label, system: 'linux' }, is).astray, 'stamps')
})

test('a new line gets the number after the last one, also if that one was not read', async () => {
  const rows = ['rice', 'beans', 'salt', 'tea', 'soap', 'milk', 'bread', 'eggs', 'jam']
  const before = 'List\n' + rows.map((row, i) => `${i + 1}. ${row}`).join('\n')
  const missed = (text) => read(text, (word) => (word === '9.' ? '' : word))
  for (const text of ['10. book', 'book'])
    for (const words of [undefined, missed])
      assert.equal((await edit(before, [add('9. jam', 9, text)], { words })).text, before + '\n10. book')
})

test('the words of a line count without its number, and another number has to be there, too', async () => {
  const rows = ['rice', 'beans', 'salt', 'soap', 'milk', 'bread', 'eggs', 'jam', 'book']
  const list = (last) => 'List\n' + [...rows.map((row, i) => `${i + 1}. ${row}`), last].join('\n')
  for (const [old, words] of [
    ['10. water bottle', '10. tea'],
    ['10. water bottle', '10. paper clips'],
    ['9. rum', '10. tea'],
    ['9. tea', '10. tea'],
  ])
    assert.equal((await edit(list(old), [change(old, words, 10), said])).text, list(words))
  const before = read(list('9. tea'))
  const label = before.find((o) => o.text.includes('tea'))
  const did = change('9. tea', '10. tea', 10)
  did.found = findWords(before, did)
  const check = (last) => judge({ did, typed: ['10'], before, label, system: 'linux' }, read(list(last)))
  assert.ok(check('10. tea').now)
  assert.ok(check('9. tea').wrong)
})

test('a number that was read in pieces goes away with its line', async () => {
  const row = (parts) =>
    parts.map(([word, x, w], i) => [5, 1, 1, 1, 1, i + 1, x, 200, w, 20, 96, word].join('\t')).join('\n')
  const labels = (parts) => readBoxes('1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t\n' + row(parts))
  const old = { old: '1. bus tickets', x: 150, y: 210 }
  const [apart] = labels([['1', 100, 8], ['.', 112, 3], ['bus', 125, 30], ['tickets', 165, 70]])
  assert.equal(apart.text, '1. bus tickets')
  assert.equal(findWords([apart], old).words[0].left, 100)
  // Here the number was not read at all, and it must not stay behind alone.
  assert.equal(findWords(labels([['.', 112, 3], ['bus', 125, 30], ['tickets', 165, 70]]), old), undefined)
  assert.equal(labels([['3', 100, 8], ['.', 160, 3], ['x', 172, 8]])[0].text.startsWith('3.'), false)
})

test('a number that stands apart from its line is no lost line when that line goes', async () => {
  const text = 'Work\n1. honey\n2. flour\n3. tea\n4. salt'
  // The reader has missed its dot, too.
  const words = (now) =>
    readBoxes(
      ['1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t']
        .concat(
          now.split('\n').flatMap((row, i) =>
            row.split(' ').map((word, k) => {
              const place = [100 + (k && row.indexOf(word) * 10), 100 + 40 * i, word.length * 10, 20]
              return [5, 1, 1, 1, /^\d/.test(word) ? 500 + i : i, 1, ...place, 96, word === '3.' ? '3' : word].join('\t')
            }),
          ),
        )
        .join('\n'),
    )
  const { text: now, asked } = await edit(text, [change('tea', '', 3)], { goal: 'Delete tea', words })
  assert.deepEqual([now, asked.length], ['Work\n1. honey\n2. flour\n4. salt', 2])
})

test('a number that the model has made up does not hide the line it means', async () => {
  const before = 'For the soup\n- potatoes\n- onions\n- leek'
  assert.equal((await edit(before, [change('3448- onions', '', 3)])).text, 'For the soup\n- potatoes\n- leek')
  assert.equal((await edit(before, [change('220a - leek', '220a - two leeks', 4)])).text, before.replace('leek', 'two leeks'))
  // Here a number stands before the dash, and the reader may only have read it wrongly.
  const parts = 'Order\n12 - screws\n30 - nails'
  assert.equal((await edit(parts, [change('80 - nails', '', 3)])).text, parts)
})

test('the number of a line counts when only the closer look or the lines next to it have it', async () => {
  // The reader of Windows gives a number as a label of its own, and it can miss it or add a digit.
  const torn = (text, number = (word) => word) =>
    [true, false].flatMap((sign) =>
      read(text, (word) => (/^\d+\.$/.test(word) !== sign ? ' ' : sign ? number(word) : word)),
    )
  const before = 'To buy\n9. chairs\n10. camera\n11. onions'
  const after = before.replace('10. camera\n', '')
  const wrong = (word) => (word === '10.' ? '110.' : word)
  const missed = (word) => (word === '10.' ? ' ' : word)
  for (const [words, line, text] of [
    [(now, near, closer) => torn(now, closer ? undefined : wrong), '10. camera', after],
    [(now) => torn(now, wrong), '10. camera', before],
    [(now) => torn(now, missed), '10. camera', after],
    [(now) => torn(now, missed), '12. camera', before],
    [(now) => torn(now, missed), '9. camera', before],
  ])
    for (const platform of ['win32', 'linux', 'darwin'])
      assert.equal((await edit(before, [change(line, '', 2)], { words, platform })).text, text, line + ' ' + platform)
})

test('a word that was not read this time is not gone when the others have not moved', async () => {
  const before = 'File Edit View\nTo do\n- batteries\n- milk'
  const after = (gone) => (text) => read(text, (word) => (word === gone && text.includes('rice') ? '' : word))
  for (const gone of ['File', 'Edit']) {
    const page = await edit(before, [add('- batteries', 3, 'rice', 'above')], { words: after(gone) })
    assert.equal(page.text, before.replace('- batteries', '- rice\n- batteries'))
    assert.ok(!page.asked.join().includes('is not on the picture now'), gone)
  }
})

test('a row that the reader misses twice is looked for at its own place', async () => {
  const before = 'To buy\n- eggs\n- beans\n- milk\n- rice'
  for (const [action, missed, place, after] of [
    [change('- eggs', '', 1), 'milk', 190, 'To buy\n- beans\n- milk\n- rice'],
    [add('- eggs', 1, 'salt'), 'beans', 230, 'To buy\n- eggs\n- salt\n- beans\n- milk\n- rice'],
  ]) {
    const looks = []
    const words = (now, near, closer) => {
      if (closer) looks.push(Math.round(near.y))
      const isThere = (o) => now === before || !o.text.includes(missed) || (closer && Math.abs(near.y - o.y) < 10)
      return read(now).filter(isThere)
    }
    const page = await edit(before, [action], { words })
    assert.equal(page.text, after)
    assert.ok(looks.includes(place), String(looks))
    assert.ok(!page.asked.join().includes('is not on the picture now'), missed)
  }
})

test('new words that cannot be read are not written into another row with the same old words', async () => {
  const words = (text) => read(text, (word) => (word === 'lamp' ? 'xqzwvk' : word))
  const once = () => change('hall:', 'a new lamp')
  let page
  const opened = (one) => (page = one)
  await assert.rejects(edit('hall:\n* water hall tea\n* soap', [once(), once(), once()], { words, opened }), /没有改$/)
  assert.equal(page.text, 'a new lamp\n* water hall tea\n* soap')
  const twin = 'hall, hall:\n* soap'
  await assert.rejects(edit(twin, [once(), once(), once()], { words, opened }), /没有改$/)
  assert.equal(page.text, 'hall, a new lamp\n* soap')
  // If the model names that whole row, it does mean it.
  const row = change('* water hall tea', '* water tea', 1)
  await assert.rejects(edit('hall:\n* water hall tea\n* soap', [once(), row, said], { words, opened }), /读不到结果/)
  assert.equal(page.text, 'a new lamp\n* water tea\n* soap')
})

test('words that have moved are selected once more, and FreeDive says why', async () => {
  let moved = false
  // A bar at the top goes away just before FreeDive selects the words.
  const words = (text) => read(moved ? text : 'One moment\n' + text)
  const dropped = (next) => void (moved ||= next.some((a) => a.name === 'drag'))
  const before = 'Trip\n- red scarf\n- green tea\n- blue jacket'
  const page = await edit(before, [change('- red scarf', '', 2)], { words, dropped })
  assert.equal(page.text, 'Trip\n- green tea\n- blue jacket')
  const why = page.reasons.filter(Boolean)
  assert.deepEqual(why, ['文字移动了，再选一次'])
  assert.notEqual(english(why[0]), why[0])
})

test('words have only moved when they are in another row', () => {
  const at = (y, h) => readBoxes(`1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t\n5\t1\t1\t1\t1\t1\t100\t${y - h / 2}\t80\t${h}\t96\tbatteries`)
  const [label] = at(366, 6)
  // The closer look at small letters does not give quite the same place.
  assert.equal(movedBy({ label, before: [label] }, at(364, 12)), undefined)
  assert.equal(movedBy({ label, before: [label] }, at(380, 12)), 14)
})

test('a number that the reader takes for a letter goes with its line', async () => {
  // Small screens make "5." look like "S.", and a number alone in its row is not read at all.
  const seen = (now) => now.replace(/^(?:\d\.|-) ?$/gm, '')
  const bad = (now) => (word) => (word === '5.' && now.includes('candles') ? 'S.' : word)
  const whole = (now) => read(seen(now), bad(now))
  const isNumber = (word) => /^\d\.$/.test(word)
  const parts = (now) =>
    [true, false].flatMap((sign) => read(seen(now), (word) => (isNumber(word) === sign ? bad(now)(word) : ' ')))
  const list = '1. beans\n2. apples\n3. batteries\n4. onions\n5. candles\n6. celery'
  for (const words of [whole, parts])
    for (const old of ['5. candles', 'candles']) {
      const { text, steps } = await edit(list, [change(old, '', 4)], { words })
      assert.deepEqual([text, steps], [list.replace('5. candles\n', ''), 'drag · backspace · backspace'], old)
    }
  // Between 1 and 2 no number is missing, so these are the letters of a name, and they stay.
  const names = 'Guests\n1. Ann Lee\nJ. Smith\n2. Bob Lee'
  await assert.rejects(edit(names, [change('Smith', '', 2)]), /检查/)
  // The round pointer of a busy computer looks like a high 8 next to the row.
  const busy = (now) => {
    const row = read(seen(now)).find((o) => o.text.includes('charger'))
    const [pointer] = read(' '.repeat(19) + '8')
    const isThere = row && Object.assign(pointer, { y: row.y - 1, height: row.height * 2.4 })
    return [...read(seen(now)), ...(isThere ? [pointer] : [])]
  }
  const bring = 'To bring\n- charger\n- bus tickets\n- water bottle'
  for (const old of ['- charger', 'charger'])
    assert.equal((await edit(bring, [change(old, '', 1)], { words: busy })).text, bring.replace('- charger\n', ''), old)
  // But an amount is no pointer, although small letters are only half as high as it.
  const tight = (now) =>
    read(now).map((o) => (/^[aco]+$/.test(o.text) ? Object.assign(o, { height: o.height / 2 }) : o))
  const table = 'flour      9g\ncocoa      8g\nsalt       1g'
  assert.equal((await edit(table, [change('cocoa', '', 1)], { words: tight })).text, table.replace('cocoa', ''))
})

test('a new line gets the sign that most lines of its list have', async () => {
  // The reader takes the sign of one row for another one.
  const bad = (sign, at, given) => () => {
    let i = 0
    return (word) => (word === sign && ++i === at ? given : word)
  }
  const before = (now) => (word) => (word === '-' && !now.includes('honey') ? '~' : word)
  for (const [list, misread] of [
    ['- chairs\n- rice\n- leek', bad('-', 3, '~')],
    ['- chairs\n- rice\n- leek', bad('-', 3, '•')],
    ['• chairs\n• rice\n• leek', bad('•', 3, '-')],
    ['- leek', before],
    ['~ leek', bad()],
    ['– rice\n– leek', bad()],
    ['- rice\n+ leek', bad()],
  ]) {
    const last = list.split('\n').length
    const { text } = await edit('Shop:\n' + list, [add('leek', last, 'honey')], { words: (now) => read(now, misread(now)) })
    assert.equal(text, `Shop:\n${list}\n${list.at(-6)} honey`, list)
  }
  // Another list and the lines further in have their own signs.
  for (const [text, line, i, given] of [
    ['Food\n• milk\n• eggs\n\nTasks\n- iron\n- wash', '• eggs', 2, '• '],
    ['• Food\n  - milk\n  - bread\n  - eggs\n• Tasks', '• Tasks', 4, '• '],
  ]) {
    const goal = 'Add honey to the list'
    assert.equal((await edit(text, [add(line, i, 'honey')], { goal })).text, text.replace(line, `${line}\n${given}honey`))
  }
})

// A request that only names one line and one end of its list.
const packing = 'Packing\npassport\ncharger\nsocks\nbook'
const every = (text) => ({ name: 'write', what: 'the list', ...row(1), text, replace: true, enter: false })
const ran = (page) => [page.failed, page.text, page.saved, page.asked.length]

test('one more line never costs the rest of its list', async () => {
  const text = 'Shopping\n- milk\n- eggs\n- tea'
  const goal = 'Put honey at the top of the list and save it'
  const right = 'Shopping\n- honey\n- milk\n- eggs\n- tea'
  for (const platform of ['win32', 'linux', 'darwin'])
    for (const words of ['honey', right, right.replace('- eggs\n', '')]) {
      const page = await edit(text, [every(words), every(words), said], { goal, platform })
      assert.deepEqual(ran(page), [undefined, right, right, 2], platform + words)
      assert.equal(page.reviews.join(''), '')
    }
  // With more in the request FreeDive tells the model how to do it, and stops if it does not listen.
  const page = await edit(text, [every('honey'), add('- milk', 1, 'honey', 'above'), said], { goal: long(goal) })
  assert.equal(page.text, right)
  for (const words of ['honey', right.replace('- eggs\n', '')])
    await assert.rejects(edit(text, Array(9).fill(every(words)), { goal: long(goal) }), /避免丢字已停下/)
  // The whole text only goes if the request says so.
  const all = [every('honey'), every('honey'), said]
  assert.equal((await edit(text, all, { goal: 'Replace the whole text with honey' })).text, 'honey')
  const spanish = 'Compras\n- leche\n- huevos\n- té'
  const translated = [every(spanish), every(spanish), said]
  assert.equal((await edit(text, translated, { goal: 'Translate the whole list into Spanish' })).text, spanish)
})

test('a line goes to the end that the request names, whatever a small model answers', async () => {
  const top = 'Packing\nsocks\npassport\ncharger\nbook'
  const goal = 'Move the socks to the top of the list and save it'
  const first = [
    ...[add('Packing', 0, 'socks', 'above'), add('Packing', 0, 'socks'), add('socks', 3, 'socks', 'above')],
    ...[change('socks', 'socks', 3), change('passport', 'socks', 1), change('socks', '', 3)],
    ...[every('socks'), every(top), add('passport', 1, '', 'above'), add('book', 4, 'socks')],
  ]
  for (const action of first)
    assert.deepEqual(ran(await edit(packing, [action, action, said], { goal })), [undefined, top, top, 2], action.name)
  const end = 'Packing\ncharger\nsocks\nbook\npassport'
  const last = [add('book', 4, 'passport'), add('Packing', 0, 'passport'), change('book', 'passport', 4)]
  for (const action of last) {
    const page = await edit(packing, [action, action, said], { goal: 'Move the passport to the end of the list and save it' })
    assert.deepEqual(ran(page), [undefined, end, end, 2], action.name)
  }
  // Nothing is left to save, so the model is not asked again. A made-up line does not get into the list.
  const [below, more] = [first[1], add('socks', 1, 'call mom')]
  assert.equal((await edit(packing, [below], { goal: 'Move the socks to the top' })).asked.length, 1)
  assert.deepEqual(ran(await edit(packing, [below, more, said], { goal })), [undefined, top, top, 2])
  // The same words can be a part of another line, and that one is not meant.
  const oat = 'Shopping\n- oat milk\n- eggs\n- tea'
  const milk = await edit(oat, [add('oat milk', 1, 'milk', 'above')], { goal: 'Put milk at the top of the list' })
  assert.equal(milk.text, 'Shopping\n- milk\n- oat milk\n- eggs\n- tea')
  const put = await edit(oat + '\n- milk', [change('milk', 'milk', 4)], { goal: 'Put the milk first' })
  assert.equal(put.text, 'Shopping\n- milk\n- oat milk\n- eggs\n- tea')
  // Only the list at that place counts.
  const lists = 'Food\n- milk\n- eggs\n\nTools\n- saw\n- nails'
  const glue = await edit(lists, [add('nails', 6, 'glue')], { goal: 'Put glue at the top of the list' })
  assert.equal(glue.text, 'Food\n- milk\n- eggs\n\nTools\n- glue\n- saw\n- nails')
})

test('a line stays where it is as long as nobody knows where the list begins', async () => {
  const goal = 'Move the tea to the top of the list and save it'
  for (const text of ['passport\nPencils\ntea\nbook', 'Groceries\nWrite the guest list\ntea\nbook', 'rice\nmilk\ntea\nbook']) {
    for (const words of [goal, long(goal)])
      for (const action of [change('tea', '', 2), add('tea', 2, 'tea', 'above')]) {
        let page
        const more = { goal: words, opened: (o) => (page = o) }
        await assert.rejects(edit(text, [action, action], more), /什么都没有改$/)
        assert.equal(page.text, text)
        const { asked } = await edit(text, [action], more)
        assert.match(asked[1], /if the list begins there\. If ".+" is its heading, take line ".+"\. Then take it out/)
      }
    const [first] = text.split('\n')
    const answers = [change('tea', '', 2), add(first, 0, 'tea', 'above'), change('tea', '', 3)]
    assert.equal((await edit(text, answers, { goal })).text, `tea\n${text.replace('tea\n', '')}`)
  }
})

test('the first line of a list with numbers is found when its number was not read', async () => {
  const words = ['rice', 'beans', 'milk', 'tea', 'soap', 'eggs', 'bread', 'salt', 'honey', 'flour', 'jam']
  const lines = words.map((word, i) => `${i + 1}. ${word}`)
  const goal = 'Move the jam to the top of the list'
  for (const heading of ['', 'Groceries\n'])
    for (const [sign, given] of [
      ['1.', ''],
      ['1.', '.'],
      ['9.', '.'],
      ['9.', ''],
    ]) {
      const misread = (now) => read(now, (word) => (word === sign ? given : word))
      const answers = [add('11. jam', heading ? 11 : 10, 'jam', 'above')]
      const { text } = await edit(heading + lines.join('\n'), answers, { goal, words: misread })
      assert.equal(text, `${heading}jam\n${lines.slice(0, -1).join('\n')}`, sign + given)
    }
})

test('a request with two parts is not taken for one line', async () => {
  const goal = 'Add eggs at the end and a lamp at the top of the list'
  const answers = [add('- milk', 1, '- lamp', 'above'), add('- tea', 3, '- eggs'), said]
  const { text } = await edit('To bring\n- milk\n- tea', answers, { goal })
  assert.equal(text, 'To bring\n- lamp\n- milk\n- tea\n- eggs')
  // A line that nobody has asked for can be corrected by the model.
  const wrong = [add('- tea', 2, 'olives'), change('olives', 'honey', 3), said]
  const page = await edit('To bring\n- milk\n- tea', wrong, { goal: 'Add honey to the end of the list and save it' })
  assert.deepEqual([page.text, page.saved], Array(2).fill('To bring\n- milk\n- tea\n- honey'))
})

// This is what Windows' reader really made of a list with eleven numbers.
test('a row or a number that the reader has missed does not end a list', async () => {
  const store = { name: 'key', key: 'primary+s' }
  const names = ['carrots', 'potatoes', 'onions', 'leek', 'celery', 'beans', 'parsley', 'pepper', 'honey', 'salt', 'rice']
  const market = `For the market\n${names.map((name, i) => `${i + 1}. ${name}`).join('\n')}`
  const usual = { '1.': 'I.', '10.': '', '11.': 'II.', '5.': '', celery: '' }
  const near = { ...usual, onions: 'on 10 n', '4.': '.', '5.': 'S', celery: 'celery', parsley: 'pa ley', pepper: "pepper'" }
  const words = (now, place, closer) => read(now, (word) => (closer ? near : usual)[word] ?? word)
  const goal = 'Move the salt to the top of the list and save it'
  const answers = [change('10. salt', '1. salt', 10), store, said, said]
  const { text, saved } = await edit(market, answers, { goal, words, platform: 'win32' })
  const right = market.replace('\n10. salt', '').replace('\n1.', '\nsalt\n1.')
  assert.deepEqual([text, saved], [right, right])
  // A whole row in the middle that only the closer look can read, and a text cursor in the empty row at the end.
  const chores = 'To do\n- iron shirts\n- water plants\n- buy stamps\n- call mom\n- book train'
  const hidden = (now, place, closer) => read(now, (word) => (!closer && /^(?:buy|stamps)$/.test(word) ? '' : word))
  const last = { goal: 'Move the iron shirts to the end of the list and save it', words: hidden }
  const down = await edit(chores, [add('iron shirts', 1, 'iron shirts', 'end'), store, said, said], last)
  const moved = 'To do\n- water plants\n- buy stamps\n- call mom\n- book train\n- iron shirts'
  assert.deepEqual([down.text, down.saved], [moved, moved])
  const cursor = { goal: 'Move the charger to the end of the list and save it' }
  cursor.words = (now) => read(now.endsWith('\n') ? `${now}I` : now)
  const page = await edit('Packing\npassport\ncharger\nsocks\nbook\n', [change('charger', '', 2), store, said, said], cursor)
  assert.deepEqual([page.text, page.saved], Array(2).fill('Packing\npassport\nsocks\nbook\ncharger\n'))
})

test('two lines change their places whatever the model says first', async () => {
  const store = { name: 'key', key: 'primary+s' }
  const goal = 'Swap the milk and the tea and save it'
  const text = '- milk\n- eggs\n- tea'
  const firsts = [
    add('milk', 0, 'tea', 'start'),
    add('milk', 0, 'tea', 'above'),
    change('milk', 'tea', 0),
    change('tea', '', 2),
    change('- tea', '- milk', 2),
  ]
  for (const platform of ['win32', 'linux', 'darwin'])
    for (const first of firsts) {
      const page = await edit(text, [first, store, said], { goal, platform })
      const name = `${platform} ${JSON.stringify(first)}`
      assert.deepEqual([page.text, page.saved], Array(2).fill('- tea\n- eggs\n- milk'), name)
      assert.equal(page.asked.length, 3, name)
    }
  // "milk" is a line of its own here, not the end of "oat milk".
  const oat = await edit('- oat milk\n- milk\n- eggs\n- tea', [change('milk', 'tea', 0), store, said], { goal })
  assert.equal(oat.text, '- oat milk\n- tea\n- eggs\n- milk')
})

test('a long request to swap two lines is not done while one of them is nowhere', async () => {
  const goal = long('Swap the milk and the tea')
  const out = [change('- tea', '', 2), said, said]
  await assert.rejects(edit('- milk\n- eggs\n- tea', [...out], { goal }), /请检查/)
  const back = await edit('- milk\n- eggs\n- tea', [change('- tea', '', 2), said, add('- milk', 0, '- tea', 'above')], { goal })
  assert.match(back.asked.join('\n'), /"tea" has left its place, and now it is nowhere/)
  // The answer has two lines, and the second one is there already.
  const twice = { goal: long('Move the honey to the top of the list') }
  const both = await edit('- rice\n- salt\n- honey', [add('- rice', 0, 'honey\nrice', 'above'), said], twice)
  assert.equal(both.text, '- honey\n- rice\n- salt')
})

test('words and numbers that the reader misses in its first look do not hide the first line', async () => {
  const say = { name: 'done', text: 'Done.' }
  const store = { name: 'key', key: 'primary+s' }
  // “Things to do” without its first word stands where a line of the list stands.
  const tall =
    'Things to do\n- iron the shirts\n- water the plants\n- buy stamps\n- pay the rent\n- call mom\n- feed the cat'
  const isHidden = (word) => /^(?:Things|iron)$/.test(word)
  const names = ['carrots', 'potatoes', 'onions', 'leek', 'celery', 'beans', 'parsley', 'pepper', 'honey', 'salt', 'rice']
  const market = `For the market\n${names.map((name, i) => `${i + 1}. ${name}`).join('\n')}`
  for (const platform of ['linux', 'win32', 'darwin']) {
    const list = await edit(tall, [add('call mom', 5, 'call mom', 'start'), change('call mom', '', 5), store, say, say], {
      goal: 'Move the call to mom to the top of the list and save it',
      platform,
      words: (now, place, closer) => read(now, (word) => (!closer && now === tall && isHidden(word) ? '' : word)),
    })
    const right =
      'Things to do\n- call mom\n- iron the shirts\n- water the plants\n- buy stamps\n- pay the rent\n- feed the cat'
    assert.equal(list.failed, undefined, platform)
    assert.equal(list.text, right, platform)
    assert.equal(list.saved, right, platform)
    // In a dark window “1.” to “5.” were not there at all. “6.” and “7.” tell where the list begins.
    const numbers = await edit(market, [add('10. salt', 10, '10. salt', 'start'), store, say, say], {
      goal: 'Move the salt to the top of the list and save it',
      platform,
      words: (now) => read(now, (word) => (/^[1-5]\.$/.test(word) ? '' : word)),
    })
    const [title, ...lines] = market.split('\n')
    const moved = [title, 'salt', ...lines.filter((line) => !/salt/.test(line))].join('\n')
    assert.equal(numbers.text, moved, platform)
    assert.equal(numbers.saved, moved, platform)
  }
})

test('a word that the reader misreads before a move does not stop it half way', async () => {
  const say = { name: 'done', text: 'Done.' }
  const store = { name: 'key', key: 'primary+s' }
  for (const platform of ['linux', 'win32', 'darwin']) {
    // Windows' reader took “eggs” for “eus”, and one look later it read it right. “bread” is there twice then.
    const text = 'Shopping\n- milk\n- eggs\n- bread'
    const list = await edit(text, [add('bread', 0, 'bread', 'start'), store, say, say], {
      goal: 'Put the bread first and save it',
      platform,
      words: (now) => read(now, (word) => (now === text && word === 'eggs' ? 'eus' : word)),
    })
    const right = 'Shopping\n- bread\n- milk\n- eggs'
    assert.deepEqual([list.failed, list.text, list.saved], [undefined, right, right], platform)
    // “call mom” was “call moa” before the step. Its old place has to go all the same.
    const calls = 'Things to do\n- iron the shirts\n- buy stamps\n- call mom\n- feed the cat'
    const page = await edit(calls, [add('call mom', 2, 'call mom', 'start'), store, say, say], {
      goal: 'Move the call to mom to the top of the list and save it',
      platform,
      words: (now) => read(now, (word) => (now === calls && word === 'mom' ? 'moa' : word)),
    })
    const moved = 'Things to do\n- call mom\n- iron the shirts\n- buy stamps\n- feed the cat'
    assert.deepEqual([page.failed, page.text, page.saved], [undefined, moved, moved], platform)
  }
})

test('a row that nobody has read does not make another line the first one', async () => {
  const say = { name: 'done', text: 'Done.' }
  const store = { name: 'key', key: 'primary+s' }
  // Windows' reader did not see “- eggs” at all. “bread” stood alone below that room, and FreeDive said that the
  // work was done.
  const without = (words, isMarked) => (now) => {
    const all = read(now)
    const at = all.findIndex((label) => label.text.includes(words))
    if (at < 0) return all
    const [{ y }] = all.splice(at, 1)
    const next = all.find((label) => label.y > y)
    if (next && isMarked) next.unread = true
    return all
  }
  const text = 'Shopping\n- milk\n- eggs\n- bread\n'
  const whole = { name: 'write', what: 'text', x: 150, y: 250, text: 'bread\nmilk\neggs', replace: true }
  const goal = 'Put the bread first and save it'
  for (const platform of ['win32', 'linux', 'darwin']) {
    const list = await edit(text, [whole, whole, store, say, say], { goal, platform, words: without('eggs', true) })
    const right = 'Shopping\n- bread\n- milk\n- eggs\n'
    assert.deepEqual([list.failed, list.text, list.saved], [undefined, right, right], platform)
    // Without the mark there is only room for a row. Then nobody knows, and that is said.
    const open = { goal, platform, words: without('eggs', false) }
    await assert.rejects(edit(text, [whole, whole, say, say], open), /避免丢字已停下/, platform)
  }
})

test('a line that was misread before the first half does not stop a swap', async () => {
  const say = { name: 'done', text: 'Done.' }
  const store = { name: 'key', key: 'primary+s' }
  const text = 'Shopping list\n- milk\n- eggs\n- tea\n'
  const both = { name: 'write', what: 'text', x: 150, y: 250, text: 'swap milk and tea', replace: true, enter: true }
  for (const platform of ['win32', 'linux', 'darwin']) {
    const list = await edit(text, [both, store, say], {
      goal: 'Swap the milk and the tea and save it',
      platform,
      // “eggs” was “eus” in one look and right in the next one. Then “tea” is there twice.
      words: (now) => read(now, (word) => (now === text && word === 'eggs' ? 'eus' : word)),
    })
    const right = 'Shopping list\n- tea\n- eggs\n- milk\n'
    assert.deepEqual([list.failed, list.text, list.saved], [undefined, right, right], platform)
  }
})

test('a new line has no needless blank in front, and code keeps its own', async () => {
  const say = { name: 'done', text: 'Done.' }
  const store = { name: 'key', key: 'primary+s' }
  const list = await edit('Shopping\n- milk\n- tea\n', [add('tea', 2, ' honey', 'below'), store, say], {
    goal: 'Add honey below the tea and save it',
  })
  assert.deepEqual([list.failed, list.saved], [undefined, 'Shopping\n- milk\n- tea\n- honey\n'])
  const code = await edit('def sum(a, b):\n    c = a + b', [add('c = a + b', 1, '    return c', 'below'), store, say], {
    goal: 'Add a line that gives back c and save it',
  })
  assert.deepEqual([code.failed, code.saved], [undefined, 'def sum(a, b):\n    c = a + b\n    return c'])
})

test('a neighbour whose first words come back later is still the same line', async () => {
  const say = { name: 'done', text: 'Done.' }
  const store = { name: 'key', key: 'primary+s' }
  // Tesseract saw “the shirts” before the step, also from near, and “- iron the shirts” after it.
  const text = 'Things to do\n- iron the shirts\n- buy stamps\n- call mom\n- feed the cat'
  for (const platform of ['linux', 'win32', 'darwin']) {
    const page = await edit(text, [add('call mom', 2, 'call mom', 'start'), store, say, say], {
      goal: 'Move the call to mom to the top of the list and save it',
      platform,
      words: (now) => read(now, (word) => (now === text && word === 'iron' ? '' : word)),
    })
    const right = 'Things to do\n- call mom\n- iron the shirts\n- buy stamps\n- feed the cat'
    assert.deepEqual([page.failed, page.text, page.saved], [undefined, right, right], platform)
  }
})

test('a line that was torn in two is put together again, also when its pieces are misread', async () => {
  const say = { name: 'done', text: 'Done.' }
  const all = { name: 'key', key: 'primary+a' }
  const text = 'What we need:\n\n- blue jacket\n- passport\n- honey'
  const bus = { ...add('- honey', 4, 'bus tickets', 'below'), x: 150 }
  // The click at the end of the line does not work, so Enter goes into the middle of the word. One undo takes
  // back the new words, and then the two pieces are still there: “hon” and “ey”.
  const pieces = (first, second) => (now) => {
    const rows = now.split('\n')
    if (rows.length === text.split('\n').length || rows.includes('- honey') || rows[5].startsWith('bus')) return read(now)
    return read([...rows.slice(0, 4), first ?? rows[4], second ?? rows[5]].join('\n'))
  }
  const page = (platform, words) => {
    let clicks = 0
    const misses = () => ++clicks === 2
    const goal = 'Put bus tickets at the end of the list and save it'
    return edit(text, [all, bus, bus, bus, say, say], { goal, platform, misses, words })
  }
  for (const platform of ['linux', 'win32', 'darwin']) {
    // The text cursor stands between them, and the reader takes it for a part of a letter.
    for (const words of [pieces(), pieces(undefined, 'hy'), pieces('- non', 'hy')]) {
      const { failed, saved } = await page(platform, words)
      assert.deepEqual([failed, saved], [undefined, text + '\n- bus tickets'], platform)
    }
    // The reader does not see the second piece at all. Then a person has to look, and nothing is saved.
    await assert.rejects(page(platform, pieces(undefined, '')), /有文字写进了别的行/, platform)
  }
})
