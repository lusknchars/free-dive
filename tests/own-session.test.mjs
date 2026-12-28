// The answers of the free AI go through a real Session into an imitated text editor, from the first
// look to the last step. Other than in own-texts.test.mjs a lost click changes nothing at all, and on
// a Mac `end` and `home` only scroll. There can be long lines that go on in the next row (`wide`), a
// window with some of the rows (`view`), text from right to left (`rtl`), and lists of a word
// processor: every row that is not one of the `heads` stands further to the right, behind a bullet
// that is not in the text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readBoxes } from '../desktop/ocr.mjs'
import { planOwn } from '../desktop/own-vision.mjs'
import { Session } from '../src/session.mjs'

// Nobody has to wait for the short pauses between two looks.
const later = globalThis.setTimeout
globalThis.setTimeout = (run, ms, ...rest) => later(run, ms <= 3000 ? 0 : ms, ...rest)

const image = 'data:image/jpeg;base64,QUJDRA=='

// Each letter is 10 wide, and the rows are 40 apart.
const read = (text, { left = 100, top = 100, rtl = false, heads } = {}) =>
  readBoxes(
    [
      '1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t',
      ...text.split('\n').flatMap((row, i) => {
        const item = heads && row && !heads.includes(row)
        let x = left + (item ? 20 : 0)
        return (item ? '• ' + row : row).split(' ').map((word) => {
          const from = x
          x += (word.length + 1) * 10
          const place = [rtl ? 1000 - from - word.length * 10 : from, top + 40 * i, word.length * 10, 20]
          return [5, 1, 1, 1, i, 1, ...place, 96, word].join('\t')
        })
      }),
    ].join('\n'),
  )

function editor(text, platform, { undoes, misses, wide = Infinity, view, rtl = false, heads } = {}) {
  const [windows, mac] = [platform === 'win32', platform === 'darwin']
  let from = 0
  let to = 0
  let former = []
  let saved
  let typed = false
  let undo = []
  let pointer = [0, 0]
  let top = view?.top ?? 0
  // The rows on the screen: a long line goes on in the next one.
  const layout = () => {
    const rows = []
    let start = 0
    for (const line of text.split('\n')) {
      let [rest, at] = [line, start]
      while (rest.length > wide) {
        const space = rest.lastIndexOf(' ', wide)
        const cut = space > 0 ? space : wide
        rows.push({ start: at, text: rest.slice(0, cut) })
        const skip = space > 0 ? cut + 1 : cut
        at += skip
        rest = rest.slice(skip)
      }
      rows.push({ start: at, text: rest })
      start += line.length + 1
    }
    return rows
  }
  const visible = () => layout().slice(top, view ? top + view.rows : undefined)
  // The window follows the text cursor.
  const follow = () => {
    if (!view) return
    const row = layout().findLastIndex((o) => o.start <= to)
    top = Math.max(Math.min(top, row), row - view.rows + 1)
  }
  const selected = () =>
    visible().map((row) => {
      const part = [Math.max(from, row.start) - row.start, Math.min(to - row.start, row.text.length)]
      return part[0] < part[1] ? part.join() : ''
    })
  const at = (x, y) => {
    const rows = visible()
    const row = rows[Math.min(rows.length - 1, Math.max(0, Math.round((y - 110) / 40)))]
    const left = heads && row.text && !heads.includes(row.text) ? 140 : 100
    return row.start + Math.min(row.text.length, Math.max(0, Math.round(((rtl ? 1000 - x : x) - left) / 10)))
  }
  const rowAt = (place) => layout().findLast((o) => o.start <= place)
  const insert = (words) => {
    text = text.slice(0, from) + words + text.slice(to)
    from = to = from + words.length
  }
  const keys = {
    enter: () => insert('\n'),
    up: () => {
      const rows = layout()
      const k = rows.findLastIndex((o) => o.start <= from)
      from = to = k > 0 ? rows[k - 1].start + Math.min(rows[k - 1].text.length, from - rows[k].start) : 0
    },
    delete: () => ((to = from === to ? to + 1 : to), insert('')),
    backspace: () => ((from = from === to ? Math.max(0, from - 1) : from), insert('')),
    'primary+s': () => (saved = text),
    'primary+z': () => {
      const now = text
      text = undo.pop() ?? text
      if (undoes === 'once') undo = [now]
      from = to = Math.min(to, text.length)
    },
    home: () => mac || (from = to = rowAt(to).start),
    'primary+left': () => (from = to = rowAt(to).start),
    'primary+right': () => (from = to = rowAt(to).start + rowAt(to).text.length),
    end: () => mac || (from = to = rowAt(to).start + rowAt(to).text.length),
    'primary+a': () => ([from, to] = [0, text.length]),
    right: () => (from = to = from === to ? Math.min(text.length, to + 1) : to),
  }
  const perform = (a, byPerson) => {
    former = selected()
    if (a.x != null) pointer = [a.x2 ?? a.x, a.y2 ?? a.y]
    if (/^(?:wait|move)$/.test(a.name) || (!byPerson && a.name === 'click' && misses?.(a))) return
    const edits = /^(?:enter|delete|backspace)$/.test(a.key) || a.name === 'type'
    if (edits && !(typed && /all|once/.test(undoes))) undo.push(text)
    const place = [from, to].join()
    if (a.name === 'type')
      a.text.split(undoes === 'word' ? /(?<= )/ : /(?!)/).forEach((word, i) => {
        if (i) undo.push(text)
        insert(word)
      })
    else if (a.name === 'key') keys[a.key]()
    // Left of the text is another window.
    else if (a.name === 'click') from = to = !rtl && a.x < 90 ? to : at(a.x, a.y)
    else if (a.name === 'drag') {
      const start = at(a.x, a.y)
      if (start >= from && start < to) return
      const end = at(a.x2, a.y2)
      ;[from, to] = [Math.min(start, end), Math.max(start, end)]
    } else {
      assert.equal(a.name, 'doubleClick')
      const place = at(a.x, a.y)
      from = place - text.slice(0, place).match(windows ? /\S*$/ : /[\p{L}\p{N}]*$/u)[0].length
      to = place + text.slice(place).match(windows ? /^\S* */ : /^[\p{L}\p{N}]*/u)[0].length
    }
    if (edits || a.name === 'key') follow()
    // A key that does not move the text cursor does not end what one undo takes back.
    typed = edits || (typed && a.key !== 'primary+z' && place === [from, to].join())
  }
  return {
    get text() {
      return text
    },
    get saved() {
      return saved
    },
    get pointer() {
      return pointer
    },
    get isAll() {
      return from === 0 && to === text.length
    },
    get rows() {
      return visible()
        .map((o) => o.text)
        .join('\n')
    },
    changed: () => selected().filter((part, i) => part !== (former[i] ?? '')).length * 30,
    perform,
    // What the person has done before FreeDive begins.
    person: (a) => perform(a, true),
  }
}

// One request with a real Session, from the first look to the last step.
async function live(text, answers, goal, platform, more) {
  const page = editor(text, platform, more)
  more.opened?.(page)
  const provider = { own: { address: async () => ({ address: 'http://127.0.0.1:9', key: 'a key' }) } }
  const [asked, history] = [[], []]
  const send = async (url, { body }) => {
    asked.push(JSON.parse(body).messages[1].content[1].text)
    const next = answers.shift()
    const action = (typeof next === 'function' ? next(page) : next) ?? said
    const content = JSON.stringify({ seen: 'A text', left: 'something', action })
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] })
  }
  let pictures = 0
  const plan = (task, signal) => {
    task.observe({ hash: 'picture ' + ++pictures })
    const words = async () => (more.words ? more.words(page) : read(page.rows, more))
    return planOwn(provider, { ...task, platform, words, changedRows: () => page.changed() }, image, signal, send)
  }
  let last
  const s = new Session({ plan, perform: (a) => (page.perform(a), history.push(a)) }, (state) => (last = state))
  s.config = { ...s.config, mode: 'vision', modelSlot: 'own', desktop: false, speed: 'fast' }
  await s.submit(goal)
  const steps = history.map((a) => a.text ?? a.key ?? a.name).join(' · ')
  return { text: page.text, saved: page.saved, asked, phase: last.phase, said: last.text, steps }
}

const systems = ['linux', 'darwin', 'win32']

// Runs the same request as on each system. Right is the wanted text. With `refuses` it is also right to
// stop and to say so, without having saved a damaged text. `more` is a function, because some helpers
// count the looks or the clicks.
async function check(text, answers, goal, want, more = () => ({}), { on = systems, refuses = false } = {}) {
  const faults = []
  for (const platform of on) {
    const r = await live(text, [...answers], goal, platform, more())
    const now = r.saved ?? r.text
    const isRight = r.phase === 'done' ? now === want : refuses && [undefined, want].includes(r.saved)
    if (!isRight) faults.push(`${platform}: ${r.phase} (${r.said}), ${JSON.stringify(now)}, steps ${r.steps}`)
  }
  assert.equal(faults.join('\n'), '', `right would be ${JSON.stringify(want)}`)
}

// FreeDive has to stop without a single step, and to say why.
async function stops(text, answers, goal, why, more = () => ({})) {
  for (const platform of systems) {
    const r = await live(text, [...answers], goal, platform, more())
    assert.deepEqual([r.phase, r.text, r.steps], ['error', text, ''], platform)
    assert.match(r.said, why)
  }
}

const said = { name: 'done', text: 'It is done.' }
const all = { name: 'key', key: 'primary+a' }
const list = 'Shopping list\nmilk\neggs\nbread'
const row = (i, x = 120) => ({ x, y: 110 + 40 * i })
const add = (line, i, text, where = 'below') => ({ name: 'newLine', where, line, ...row(i), text })
const change = (old, words, i, x = 120) => ({ name: 'change', old, new: words, ...row(i, x) })
const write = (text, i, x = 125) => ({ name: 'write', what: 'list', ...row(i, x), text, replace: false, enter: false })
// The model points to the row where that line is now.
const at = (line, text) => (page) => add(line, page.rows.split('\n').indexOf(line), text)
const once = () => {
  let clicks = 0
  return () => !clicks++
}
// All clicks work but this one.
const only = (k) => {
  let clicks = 0
  return () => ++clicks === k
}
// The reader misses the row with these words in some of its looks. 0 and 1 are those before the step.
const without = (missed, looks) => {
  let n = 0
  return ({ rows }) => {
    const all = read(rows)
    return looks.includes(n++) ? all.filter((o) => !o.text.includes(missed)) : all
  }
}
// At the first look the text stands one row higher: a bar above it comes in just before the step.
const moving = () => {
  let n = 0
  return ({ rows }) => read(rows, { top: n++ ? 100 : 60 })
}

test('a new line below a row with two columns', () =>
  check(
    'milk        2',
    [add('milk 2', 0, 'eggs        6')],
    'Add eggs 6 below it and save it',
    'milk        2\neggs        6',
  ))

test('the first heading of a list in a word processor goes away', () =>
  check(
    'Fruit\napples\npears\nDairy\nmilk',
    [change('Fruit', '', 0)],
    'Delete Fruit and save it',
    'apples\npears\nDairy\nmilk',
    () => ({
      heads: ['Fruit', 'Dairy'],
    }),
  ))

test('a heading between two lists of a word processor goes away', () =>
  check(
    'Fruit\napples\npears\nDairy\nmilk\nbutter\nBread',
    [change('Dairy', '', 3)],
    'Delete Dairy and save it',
    'Fruit\napples\npears\nmilk\nbutter\nBread',
    () => ({ heads: ['Fruit', 'Dairy', 'Bread'] }),
  ))

test('a line goes away above one with only a sign', () =>
  check('a()\nb()\nc()\n}', [change('c()', '', 2)], 'Delete c() and save it', 'a()\nb()\n}'))

test('the first of two rows that stand further to the right goes away', () =>
  check('Fruit:\n  apples\n  pears', [change('apples', '', 1)], 'Delete apples and save it', 'Fruit:\n  pears'))

test('a word inside a Chinese line changes', () =>
  check(
    '买牛奶和面包\n鸡蛋',
    [change('牛奶', '豆奶', 0), change('买牛奶和面包', '买豆奶和面包', 0)],
    '把牛奶改成豆奶并保存',
    '买豆奶和面包\n鸡蛋',
    undefined,
    {
      on: ['linux', 'darwin'],
    },
  ))

test('a similar word in the next line stays while the reader misses the right one', () =>
  stops(
    'Return the books\nBook the train',
    [change('books', 'keys', 0, 235)],
    'Change books to keys and save it',
    /找不到要改的文字，什么都没有改/,
    () => ({ words: without('books', [0, 1, 2]) }),
  ))

test('a text that begins with a line break does not go into the middle of a word', () =>
  check('milk\nbread', [write('\neggs', 1)], 'Add eggs at the end and save it', 'milk\nbread\neggs'))

test('a text that begins with a space does not go into the middle of a word', () =>
  check('milk\nbread', [write(' and butter', 1)], 'Add and butter behind bread and save it', 'milk\nbread and butter'))

test('a click is lost, and the person has selected all of the text', () =>
  check(
    'milk\nbread',
    [at('bread', 'tea'), at('bread', 'tea')],
    'Add tea at the end and save it',
    'milk\nbread\ntea',
    () => ({
      opened: (page) => page.person({ name: 'key', key: 'primary+a' }),
      misses: once(),
    }),
  ))

test('a click is lost, and the text cursor stands above the rows in the window', () => {
  const long = 'Friday\nmilk\neggs\nbread\nbutter\napples\npears\nrice'
  const more = () => ({ view: { rows: 4, top: 4 }, misses: once() })
  return check(long, [add('rice', 3, 'coffee')], 'Add coffee at the end and save it', long + '\ncoffee', more, {
    refuses: true,
  })
})

test('both new lines in a wrong place are taken back, not only the last one', () => {
  const two = at('bread', 'tea\nham')
  const more = () => ({ undoes: 'word', misses: once() })
  return check('milk\nbread', [two, two, two], 'Add tea and ham at the end and save it', 'milk\nbread\ntea\nham', more)
})

// In some editors one undo takes back all that was typed since the last click. Then nothing is saved.
test('a word that the person has typed does not go away with a wrong line', () => {
  const tea = at('eggs', 'tea')
  const opened = (page) => {
    page.person({ name: 'click', x: 990, y: 150 })
    page.person({ name: 'type', text: 'milk' })
  }
  const more = () => ({ undoes: 'all', misses: once(), opened })
  const want = 'Shopping list\nmilk\neggs\ntea'
  return check('Shopping list\n\neggs', [tea, tea, tea], 'Add tea at the end and save it', want, more, {
    refuses: true,
  })
})

test('the model does not take back what the person has typed', () => {
  const opened = (page) => {
    page.person({ name: 'click', x: 990, y: 110 })
    page.person({ name: 'key', key: 'enter' })
    page.person({ name: 'type', text: 'eggs' })
  }
  const answers = [{ name: 'key', key: 'primary+z' }, at('bread', 'tea')]
  const more = () => ({ undoes: 'all', opened })
  return check('milk\nbread', answers, 'Add tea at the end and save it', 'milk\neggs\nbread\ntea', more)
})

const two = 'Meet on Tuesday\nBring cake'
const ten = change('Tuesday', 'Tuesday at ten', 0)

// The first click is lost, so the words go to a wrong place, and FreeDive takes them back.
test('words that were taken back are not forgotten when the next change works', async () => {
  const [goal, want] = [
    'Change Tuesday to Tuesday at ten and cake to juice and save it',
    'Meet on Tuesday at ten\nBring juice',
  ]
  const juice = change('cake', 'juice', 1)
  const more = () => ({ misses: once() })
  await check(two, [ten, juice], goal, want, more, { refuses: true })
  await check(two, [ten, juice, ten], goal, want, more)
  await check(two, [ten, ten, juice], goal, want, more)
})

test('words that were taken back are not forgotten when the model saves the text itself', async () => {
  const [goal, want] = ['Change Tuesday to Tuesday at ten and save it', 'Meet on Tuesday at ten\nBring cake']
  const save = { name: 'key', key: 'primary+s' }
  const more = () => ({ misses: once() })
  await check(two, [ten, save], goal, want, more, { refuses: true })
  await check(two, [ten, save, ten], goal, want, more)
})

test('no similar line goes away when the text moves down by one row', () =>
  check(
    'Mon 10:00 gym\nTue 10:00 gym\nWed 10:00 gym',
    [change('Tue 10:00 gym', '', 0, 160)],
    'Delete Tue 10:00 gym and save it',
    'Mon 10:00 gym\nWed 10:00 gym',
    () => ({ words: moving() }),
  ))

test('a plus does not become a minus', () =>
  check(
    '- 80 phone\n- 500 rent',
    [add('- 500 rent', 1, '+ 200 refund')],
    'Add + 200 refund and save it',
    '- 80 phone\n- 500 rent\n+ 200 refund',
  ))

test('a date does not become another one', () =>
  check(
    '3. Mai Arzt\n7. Mai Ben',
    [add('7. Mai Ben', 1, '12. Mai Ana')],
    'Schreib 12. Mai Ana dazu and save it',
    '3. Mai Arzt\n7. Mai Ben\n12. Mai Ana',
  ))

test('a setting does not become a comment', () =>
  check(
    '# Settings\nname = 1',
    [add('# Settings', 0, 'port = 80')],
    'Add port = 80 below it and save it',
    '# Settings\nport = 80\nname = 1',
  ))

test('words that fill the first row of a long line go away', () =>
  check(
    'Hi Al,\nthank you for the letter that came with the flowers.',
    [change('thank you for the letter that came', '', 1)],
    'Delete "thank you for the letter that came" and save it',
    // One space stays in front of them. It shows that nothing else has gone.
    'Hi Al,\n with the flowers.',
    () => ({ wide: 34 }),
  ))

test('a new line above a row that stands further to the right', () =>
  check(
    'Fruit:\n  apples\n  pears',
    [add('apples', 1, 'figs', 'above')],
    'Add figs above apples and save it',
    'Fruit:\nfigs\n  apples\n  pears',
  ))

// Its first word is at the right, and nobody has tried that. So it stays as it is.
test('a line from right to left does not lose the space between its words', () =>
  stops('חלב טרי\nלחם שחור', [change('חלב טרי', '', 0, 860)], 'Delete חלב טרי and save it', /什么都没有改/, () => ({
    rtl: true,
  })))

// "bread" may be gone, or below the window.
test('a new line pushes the last row out of a full window', () => {
  const more = () => ({ view: { rows: 3 } })
  const want = 'milk\neggs\ntea\nbread'
  return check('milk\neggs\nbread', [add('eggs', 1, 'tea')], 'Add tea below eggs and save it', want, more, {
    refuses: true,
  })
})

test('new lines of which some stand further to the right', () =>
  check(
    list,
    [add('bread', 3, 'Fruit:\n  apples\n  pears')],
    'Add Fruit with apples and pears at the end and save it',
    list + '\nFruit:\n  apples\n  pears',
  ))

test('“only” in a request does not let the model leave out a line of the text', () => {
  const all = { ...write('Shopping list\ntea\nbread', 2), replace: true }
  return stops(list, [all, all, all], 'Only change milk to tea and save it', /避免丢字/)
})

test('words or lines that are not on the screen', async () => {
  const goal = 'Change milk to tea and two eggs to ham and save it'
  const [tea, ham] = [change('milk', 'tea', 1), change('two eggs', 'ham', 2)]
  await stops(list, [ham, said], goal, /找不到要改的文字，什么都没有改/)
  await stops(list, [add('butter', 3, 'coffee'), said], 'Add coffee and save it', /找不到/)
  // What was found is changed, and the person hears that something is missing.
  for (const platform of systems) {
    const r = await live(list, [tea, ham, said], goal, platform, {})
    assert.deepEqual([r.phase, r.text], ['error', list.replace('milk', 'tea')], platform)
    assert.match(r.said, /有些文字在屏幕上找不到，那里没有改/)
  }
})

test('a new line only goes above the heading of a list when the request says so', async () => {
  const top = add('Shopping list', 0, 'tea', 'start')
  const goal = 'Put tea on the list and save it'
  await check(list, [top, add('bread', 3, 'tea', 'end')], goal, list + '\ntea')
  // Who says it twice means it.
  await check(list, [top, top], goal, 'tea\n' + list)
  await check(list, [top], 'Put tea at the top and save it', 'tea\n' + list)
  // The top of a list is below its heading.
  const todo = 'To do\n- iron the shirts\n- water the plants'
  const first = add('To do', 0, '- call mom', 'start')
  const request = 'Put a call to mom at the top of the list and save it'
  await check(todo, [first], request, todo.replace('\n', '\n- call mom\n'))
  // With more in the request the model has to know it, and who says it twice means it.
  const longer = request + ', because that is important'
  const answers = [first, add('To do', 0, '- call mom', 'below')]
  await check(todo, answers, longer, todo.replace('\n', '\n- call mom\n'))
  await check(todo, [first, first], longer, '- call mom\n' + todo)
  await check(
    todo,
    [add('To do', 0, 'Monday', 'start')],
    'Put the title Monday at the top and save it',
    'Monday\n' + todo,
  )
})

// The reader misses letters in the colours of selected text.
test('a line is found although the model has selected all of the text before', () => {
  const pale = ({ rows, isAll }) => read(isAll ? rows.replace(/[aeiou]/g, ';') : rows)
  const answers = [{ name: 'key', key: 'primary+a' }, change('milk', 'tea', 1)]
  return check(list, answers, 'Change milk to tea and save it', list.replace('milk', 'tea'), () => ({ words: pale }))
})

// Some Windows computers paint the pointer into the picture. It hides two letters, or the reader
// misses its whole row.
const covered =
  (all) =>
  ({ rows, pointer: [x, y] }) => {
    const at = Math.round(x / 10) - 10
    const hide = (row) => (all ? '' : row.slice(0, Math.max(0, at - 1)) + '  ' + row.slice(at + 1))
    const isBelow = (row, i) => Math.abs(110 + 40 * i - y) < 20 && at >= 0 && at <= row.length
    return read(
      rows
        .split('\n')
        .map((row, i) => (isBelow(row, i) ? hide(row) : row))
        .join('\n'),
    )
  }

test('on Windows the pointer goes away from words that it hides', async () => {
  const groceries = 'Groceries\nleek\nonions\npotatoes'
  for (const all of [false, true]) {
    const more = { words: covered(all) }
    const less = await live(groceries, [change('leek', '', 1)], 'Delete leek and save it', 'win32', more)
    assert.deepEqual([less.phase, less.saved], ['done', 'Groceries\nonions\npotatoes'], less.steps)
    const answers = [add('leek', 1, 'milk'), change('leek', 'carrots', 1)]
    const both = await live(
      groceries,
      answers,
      'Add milk below leek, change leek to carrots and save it',
      'win32',
      more,
    )
    assert.deepEqual([both.phase, both.saved], ['done', 'Groceries\ncarrots\nmilk\nonions\npotatoes'], both.steps)
    for (const { steps, asked } of [less, both]) {
      // Two letters are not missed in these words.
      assert.equal(/move/.test(steps), all, steps)
      // The model does not hear of it, and not of a line that would be gone.
      assert.ok(!asked.some((text) => /\bmove\b|was there before/.test(text)), asked.at(-1))
    }
  }
})

// On a Mac a new line above another one is `click · enter · up · text`. The click is lost, and the
// text cursor is where the person had put it before.
const above = (page) => add('bread', page.rows.split('\n').indexOf('bread'), 'tea', 'above')
const cursor = (x, i) => (page) => page.person({ name: 'click', ...row(i, x) })

test('a click is lost on a Mac, and the text cursor stands in the named line', () =>
  check(
    'milk\nbread',
    [above, above],
    'Add tea above bread and save it',
    'milk\ntea\nbread',
    () => ({ misses: once(), opened: cursor(120, 1) }),
    { on: ['darwin'] },
  ))

test('a click is lost on a Mac, and the text cursor stands in another line', () =>
  check(
    'milk\nbread',
    [above, above, above],
    'Add tea above bread and save it',
    'milk\ntea\nbread',
    () => ({ misses: once(), opened: cursor(120, 0) }),
    { on: ['darwin'] },
  ))

// The reader loses the dashes of all rows in these looks. The words stay where they are.
const noDashes = (looks) => {
  let n = 0
  return ({ rows }) => read(looks.includes(n++) ? rows.replace(/^- /gm, '  ') : rows)
}

test('a new line above, while no dash was read before the step', () =>
  check(
    '- milk\n- eggs',
    [add('- eggs', 1, '- tea', 'above')],
    'Add tea above eggs and save it',
    '- milk\n- tea\n- eggs',
    () => ({ words: noDashes([0]) }),
  ))

test('a line goes away while no dash is ever read', () =>
  check('- milk\n- eggs\n- rice', [change('- milk', '', 0, 130)], 'Delete milk and save it', '- eggs\n- rice', () => ({
    words: noDashes([...Array(60).keys()]),
  })))

test('a heading in a plain text goes away between rows that stand further to the right', () =>
  check(
    'Fruit\n  apples\n  pears\nDairy\n  milk\n  butter\nBread',
    [change('Dairy', '', 3, 125)],
    'Delete Dairy and save it',
    'Fruit\n  apples\n  pears\n  milk\n  butter\nBread',
  ))

test('the click for the dash of a new line is lost', async () => {
  const text = 'To do\n- potatoes\n- celery\n- yogurt'
  const above = (page) => add('- celery', page.rows.split('\n').indexOf('- celery'), 'onions', 'above')
  const want = text.replace('- celery', '- onions\n- celery')
  for (const undoes of [undefined, 'word', 'once', 'all'])
    await check(text, [above, above], 'Put onions above the celery and save it', want, () => ({
      undoes,
      misses: only(2),
    }))
})

test('the click for the number of a new line is lost', async () => {
  const text = '8. rope\n9. lamp\n10. tea'
  const above = (line, words) => (page) => add(line, page.rows.split('\n').indexOf(line), words, 'above')
  for (const [line, words] of [
    ['9. lamp', '9. beans'],
    ['10. tea', '10. beans'],
  ]) {
    const more = () => ({ misses: only(2) })
    const want = text.replace(line, `${words}\n${line}`)
    const goal = `Put beans above the ${line.slice(-4).trim()} and save it`
    await check(text, [above(line, words), above(line, words)], goal, want, more)
  }
})

test('the click for the first of two dashes is lost', async () => {
  const text = 'To do\n- potatoes\n- celery\n- yogurt'
  for (const [line, where] of [
    ['- celery', 'below'],
    ['- celery', 'above'],
    ['- yogurt', 'end'],
  ]) {
    const both = (page) => add(line, page.rows.split('\n').indexOf(line), 'onions\nbeans', where)
    const more = '- onions\n- beans'
    const want = text.replace(line, where === 'above' ? `${more}\n${line}` : `${line}\n${more}`)
    for (const k of [2, 3])
      for (const undoes of [undefined, 'word'])
        await check(text, [both, both], `Put onions and beans ${where} the celery and save it`, want, () => ({
          undoes,
          misses: only(k),
        }))
  }
})

test('a model that selects all of the text before each line that goes away', () =>
  check(
    'To bring\ncups\nlamp\nmilk\nsocks',
    [all, change('lamp', '', 2), all, change('milk', '', 2)],
    'Take the lamp and the milk off the list and save it',
    'To bring\ncups\nsocks',
  ))

// The title of a window changes when its text does, and a reader does not see it each time.
test('the title of the window is no line that has gone with an undo', () => {
  let looks = 0
  const words = ({ rows }) => [...(looks++ < 2 ? read('notes.txt', { top: 20, left: 500 }) : []), ...read(rows)]
  const more = () => ((looks = 0), { words, misses: once() })
  const tea = at('bread', 'tea')
  return check('milk\neggs\nbread', [tea, tea], 'Add tea at the end and save it', 'milk\neggs\nbread\ntea', more)
})
