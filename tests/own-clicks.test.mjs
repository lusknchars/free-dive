// The free AI can read a word and point beside it, click a thing that does nothing, or go round in a
// circle. Here its answers go into imitated web pages.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readBoxes } from '../desktop/ocr.mjs'
import { boxBeside, pointed } from '../desktop/own-clicks.mjs'
import { planOwn } from '../desktop/own-vision.mjs'
import { because } from '../src/actions.mjs'
import { Session } from '../src/session.mjs'

const later = globalThis.setTimeout
globalThis.setTimeout = (run, ms, ...rest) => later(run, ms <= 3000 ? 0 : ms, ...rest)

// A picture of 1000 by 1000 points with rows of words. Every letter is 8 wide and 16 high.
const read = (rows) =>
  readBoxes(
    [
      '1\t1\t0\t0\t0\t0\t0\t0\t1000\t1000\t-1\t',
      ...rows.flatMap(([text, x, y], i) => {
        let left = x
        return text.split(' ').flatMap((word) => {
          const place = [left, y - 8, word.length * 8, 16]
          left += (word.length + 1) * 8
          return word ? [[5, 1, 1, 1, i, 1, ...place, 96, word].join('\t')] : []
        })
      }),
    ].join('\n'),
  )
const languages = read([
  ['Languages', 100, 100],
  ['Dansk', 100, 200],
  ['Deutsch', 200, 200],
  ['Tagalog', 300, 200],
  ['Eesti', 100, 230],
  ['English', 200, 230],
  ['Suomi', 300, 230],
])
const click = (what, x, y) => ({ name: 'click', what, x, y })

test('A click on the words of its name is right', () => {
  for (const what of ['Deutsch', "the 'Deutsch' link", 'the German link “Deutsch”', 'DEUTSCH', 'deutsch link'])
    assert.equal(pointed(languages, click(what, 228, 200)), undefined, what)
  // Nobody can compare a description with the screen.
  for (const what of ['', 'the link of the German page', 'the third entry', 'x'])
    assert.equal(pointed(languages, click(what, 328, 200)), undefined, what)
})

test('A click on other words than the ones in its name is noticed', () => {
  const found = { name: 'Deutsch', places: [{ x: 228, y: 200 }], under: 'Tagalog' }
  for (const what of ['Deutsch', "the 'Deutsch' link", 'the “Deutsch” option'])
    assert.deepEqual(pointed(languages, click(what, 328, 200)), found, what)
  // The row below is another one.
  assert.equal(pointed(languages, click('Deutsch', 228, 230)).under, 'English')
  // These words are nowhere.
  assert.deepEqual(pointed(languages, click("the 'Polski' link", 328, 230)), {
    name: 'Polski',
    places: [],
    under: 'Suomi',
  })
  assert.equal(pointed(languages, click('the language settings', 328, 230)), undefined)
})

test('A name that is only a part of the words at its place comes with all of them', () => {
  const labels = read([
    ['View history', 700, 100],
    ['From Wikipedia, the free encyclopedia', 100, 300],
  ])
  const { places, under } = pointed(labels, click('History', 220, 300))
  assert.deepEqual(
    [places, under],
    [[{ x: 768, y: 100, text: 'View history' }], 'From Wikipedia, the free encyclopedia'],
  )
  assert.equal(pointed(labels, click('History', 768, 100)), undefined)
  assert.equal(pointed(labels, click('View history tab', 720, 100)), undefined)
})

test('A click between two links goes to the one with its name', () => {
  const menu = read([
    ['new | show | jobs | submit', 100, 100],
    ['1. A first story', 100, 200],
  ])
  // Right before “jobs”, and on the line before it.
  for (const x of [200, 192])
    assert.deepEqual(pointed(menu, click('jobs', x, 100)), { name: 'jobs', places: [{ x: 220, y: 100 }], sure: true })
  assert.equal(pointed(menu, click('show', 184, 100)).places[0].x, 164)
  assert.equal(pointed(menu, click('jobs', 222, 100)), undefined)
  // The nearest one counts.
  const twice = read([
    ['more', 600, 300],
    ['more | jobs | more | submit', 100, 100],
  ])
  assert.deepEqual(pointed(twice, click('more', 208, 100))?.places, [{ x: 228, y: 100 }])
  // In front of these words is a place of its own, for a text cursor or a small box.
  assert.equal(pointed(menu, click("the place before 'jobs'", 201, 100)), undefined)
  assert.equal(pointed(menu, click('jobs checkbox', 201, 100)), undefined)
  // A line far away in the same row says nothing about this place.
  const far = read([
    ['Home', 100, 100],
    ['new | show', 600, 100],
  ])
  assert.equal(pointed(far, click('Home', 148, 100)), undefined)
})

test('A thing without words of its own is not compared with the ones beside it', () => {
  const form = read([
    ['Name:', 100, 100],
    ['Theme', 100, 140],
    ['System', 300, 140],
    ['Milk', 140, 200],
    ['Bread', 140, 230],
    ['Remember me', 140, 300],
  ])
  assert.equal(pointed(form, click("the box for 'Milk'", 125, 200)), undefined)
  assert.equal(pointed(form, click('Milk checkbox', 125, 201)), undefined)
  assert.equal(pointed(form, click('Theme dropdown', 324, 140)), undefined)
  assert.equal(pointed(form, click('Name field', 340, 100)), undefined)
  assert.equal(pointed(form, click('Remember me', 124, 300)), undefined)
  // The box of the row below.
  assert.equal(pointed(form, click('Milk', 160, 230))?.under, 'Bread')
  assert.deepEqual(boxBeside(form, { x: 200, y: 300 }), { text: 'Remember me', x: 127, y: 300 })
  assert.equal(boxBeside(form, { x: 800, y: 800 }), undefined)
  // The reader takes an empty box for signs, or a circle for a letter.
  const drawn = read([
    ['(_) checkbox 1', 100, 300],
    ['O Small', 100, 340],
    ['[]  Dark mode', 100, 380],
    ['Save & close', 100, 420],
  ])
  assert.deepEqual(boxBeside(drawn, { x: 160, y: 300 }), { text: 'checkbox 1', x: 112, y: 300 })
  assert.deepEqual(boxBeside(drawn, { x: 130, y: 340 }), { text: 'Small', x: 104, y: 340 })
  assert.deepEqual(boxBeside(drawn, { x: 180, y: 380 }), { text: 'Dark mode', x: 108, y: 380 })
  assert.deepEqual(boxBeside(drawn, { x: 180, y: 420 }), { text: 'Save & close', x: 87, y: 420 })
})

test('The kind of a thing is no part of its name', () => {
  const files = read([
    ['common', 200, 100],
    ['docs', 200, 140],
    ['examples', 200, 180],
  ])
  // Between the little picture and the word is nothing that can be clicked.
  assert.deepEqual(pointed(files, click('docs folder', 196, 139)), {
    name: 'docs',
    places: [{ x: 216, y: 140 }],
    sure: true,
  })
  assert.equal(pointed(files, click('docs folder', 216, 140)), undefined)
})

// A web page with links (`goes`), boxes (`box`), fields that show what is typed after a click on them
// (`field`) and a window of 1000 points that can be scrolled. Only a closer look reads a `small` word.
function browser(pages, start = Object.keys(pages)[0]) {
  let [name, top, former] = [start, 0, '']
  const ticked = new Set()
  const typed = []
  const filled = {}
  let field
  const rows = () =>
    pages[name]
      .map((o) => ({ ...o, text: (o.box && ticked.has(o.text) ? '[x] ' : '') + o.text, y: o.y - top }))
      .map((o) => (o.field ? { ...o, text: o.shows?.(filled[o.text]) ?? filled[o.text] ?? '' } : o))
      .filter((o) => o.y > 0 && o.y < 1000)
  const now = () => [name, ...rows().map((o) => o.text + '@' + o.y), ...typed]
  return {
    now,
    typed,
    read: (closer) =>
      read(
        rows()
          .filter((o) => closer || !o.small)
          .map((o) => [o.text, o.x, o.y]),
      ),
    get name() {
      return name
    },
    get ticked() {
      return [...ticked].join()
    },
    changed: (y) => {
      const other = [now().filter((o) => !former.includes(o)), former.filter((o) => !now().includes(o))].flat()
      return other.filter((o) => y == null || Math.abs(+(o.split('@')[1] ?? y) - y) < 20).length * 20
    },
    perform: (a) => {
      if (/^(?:move|wait)$/.test(a.name)) return
      former = now()
      if (a.name === 'type') typed.push(a.text)
      if (a.name === 'type' && field) filled[field] = a.text
      if (a.name === 'scroll') {
        const end = Math.max(0, ...pages[name].map((o) => o.y - 900))
        top = Math.max(0, Math.min(end, top + a.dy))
      }
      if (a.name !== 'click') return
      const { box, text, goes, ...it } =
        pages[name].find((o) => {
          const left = o.box ? o.x - 20 : o.x
          const right = o.box ? o.x - 4 : o.x + (o.field ? 300 : o.text.length * 8)
          return Math.abs(o.y - top - a.y) <= 12 && a.x >= left && a.x <= right
        }) ?? {}
      if (box) ticked[ticked.has(text) ? 'delete' : 'add'](text)
      field = it.field && text
      if (goes) [name, top] = [goes, 0]
    },
  }
}

const image = 'data:image/jpeg;base64,/9j/'
const done = (text = 'It is done.') => ({ name: 'done', text })
const scroll = (direction = 'down') => ({ name: 'scroll', x: 500, y: 500, direction })

// One request with a real Session, from the first look to the last step.
async function live(pages, goal, answers, { guide } = {}) {
  const page = browser(pages)
  const provider = { own: { address: async () => ({ address: 'http://127.0.0.1:9', key: 'a key' }) } }
  const [asked, history] = [[], []]
  const send = async (url, { body }) => {
    asked.push(JSON.parse(body).messages[1].content[1].text)
    const action = answers.shift() ?? done()
    const form = guide ? { seen: 'A page', answer: action } : { seen: 'A page', left: 'something', action }
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(form) } }] })
  }
  const plan = async (task, signal) => {
    await task.observeAfterInput(
      async () => page.now().join('\n'),
      (picture) => picture,
    )
    const more = {
      platform: 'linux',
      words: async (near, closer) => page.read(closer),
      changedRows: (y) => page.changed(y),
    }
    return planOwn(provider, { ...task, ...more }, image, signal, send)
  }
  let last
  const s = new Session({ plan, perform: (a) => (page.perform(a), history.push(a)) }, (state) => (last = state))
  s.config = { ...s.config, mode: 'vision', modelSlot: 'own', desktop: false, speed: 'fast', guide }
  await s.submit(goal)
  const steps = history.filter((a) => a.name !== 'wait' && a.name !== 'move')
  const reasons = steps.map((a) => a[because] ?? '')
  return { page, asked, steps: steps.map((a) => a.text ?? [a.name, a.x, a.y].join(' ')), reasons, last }
}

const wiki = {
  languages: [
    { text: 'Languages', x: 100, y: 100 },
    { text: 'Deutsch', x: 200, y: 200, goes: 'german' },
    { text: 'Tagalog', x: 300, y: 200, goes: 'tagalog' },
    { text: 'Suomi', x: 300, y: 230 },
  ],
  german: [
    { text: 'Deutsch', x: 200, y: 60 },
    { text: 'Bereits verstanden', x: 100, y: 200 },
  ],
  tagalog: [{ text: 'Magandang araw', x: 100, y: 200 }],
}

test('The model hears where the words of its click really are', async () => {
  const r = await live(wiki, 'Open the German page.', [click('Deutsch', 328, 200), click('Deutsch', 228, 200)])
  assert.deepEqual([r.last.phase, r.page.name, r.steps], ['done', 'german', ['click 228 200']])
  assert.match(
    r.asked[1],
    /at your place \(x 328, y 200\) the screen says "Tagalog", not "Deutsch", so nothing was clicked/,
  )
  assert.match(r.asked[1], /"Deutsch" stands at x 228, y 200\. If you mean that, click there\./)
  assert.doesNotMatch(r.asked[2], /Important/)
})

test('The same answer once more counts: a name can be wrong and the place right', async () => {
  const wrong = click("the 'Filipino' link", 328, 200)
  const r = await live(wiki, 'Open the Tagalog page.', [wrong, wrong])
  assert.deepEqual([r.last.phase, r.page.name, r.steps], ['done', 'tagalog', ['click 328 200']])
  assert.match(
    r.asked[1],
    /"Filipino" is nowhere on the picture\. If "Filipino" is further down or up, scroll there first\./,
  )
})

test('A click between two links needs no second question', async () => {
  const pages = {
    start: [
      { text: 'jobs', x: 204, y: 100, goes: 'jobs' },
      { text: 'new | show | ', x: 100, y: 100 },
      { text: '| submit', x: 244, y: 100 },
    ],
    jobs: [{ text: 'All jobs', x: 100, y: 100 }],
  }
  const r = await live(pages, 'Open the jobs.', [click('jobs', 200, 100)])
  assert.deepEqual([r.last.phase, r.asked.length, r.steps], ['done', 2, ['click 220 100']])
})

test('A small word that the first look has missed is found by a closer one', async () => {
  const pages = {
    start: [
      { text: 'show |', x: 200, y: 100, goes: 'shown' },
      { text: 'jobs', x: 256, y: 100, goes: 'jobs', small: true },
      { text: '| submit', x: 296, y: 100 },
      { text: 'A new bridge', x: 100, y: 200 },
      { text: 'Old maps', x: 100, y: 230 },
    ],
    jobs: [{ text: 'All jobs', x: 100, y: 100 }],
    shown: [{ text: 'All that was shown', x: 100, y: 100 }],
  }
  const link = "the 'jobs' link"
  const r = await live(pages, 'Open the jobs.', [click(link, 230, 100), click(link, 272, 100)])
  assert.deepEqual([r.last.phase, r.page.name, r.steps], ['done', 'jobs', ['click 272 100']])
  assert.match(r.asked[1], /the screen says "show", not "jobs", .* "jobs" stands at x 272, y 100\./)
})

const boxes = {
  start: [
    { text: 'Shopping', x: 100, y: 100 },
    { text: 'Milk', x: 140, y: 200, box: true },
    { text: 'Bread', x: 140, y: 230, box: true },
  ],
}
const nothing = '上一次点击没有任何变化，换个办法再试'

test('After a click without any effect the model hears it, and may try another place', async () => {
  const r = await live(boxes, 'Tick the box for milk.', [
    click('Milk', 156, 200),
    click("the box for 'Milk'", 128, 200),
  ])
  assert.deepEqual([r.last.phase, r.page.ticked], ['done', 'Milk'])
  assert.deepEqual(r.steps, ['click 156 200', 'click 128 200'])
  assert.deepEqual(r.reasons, ['', nothing])
  assert.match(r.asked[1], /nothing on the screen has changed after your click on "Milk" at x 156, y 200/)
  assert.match(r.asked[1], /The small box or circle of "Milk" is left of these words, at about x 127, y 200\./)
})

test('FreeDive does not go on for ever when nothing has an effect', async () => {
  const answers = [100, 200, 300, 400].map((x) => click('the picture', x, 800))
  const r = await live(boxes, 'Open the picture.', answers)
  assert.deepEqual([r.last.phase, r.last.text], ['error', '未观察到界面变化，无法确认操作结果，请检查屏幕'])
  assert.deepEqual(
    [r.steps, r.reasons],
    [
      ['click 100 800', 'click 200 800', 'click 300 800'],
      ['', nothing, nothing],
    ],
  )
})

test('A click without any effect is not done', async () => {
  const r = await live(boxes, 'Tick the box for milk.', [click('Milk', 156, 200), done('Milk is ticked.')])
  assert.deepEqual([r.last.phase, r.last.text], ['error', '未观察到界面变化，无法确认操作结果，请检查屏幕'])
})

test('The model hears it when its step only repeats the one before', async () => {
  const pages = { ...wiki, tagalog: [...wiki.tagalog, { text: 'Back', x: 600, y: 60, goes: 'languages' }] }
  const place = click('the third language', 328, 200)
  const r = await live(pages, 'Open the German page.', [
    place,
    place,
    click('Back', 616, 60),
    click('Deutsch', 228, 200),
  ])
  assert.deepEqual([r.last.phase, r.page.name], ['done', 'german'])
  assert.match(r.asked[2], /you have done this before: clicked "the third language" at 328,200\./)
  // It insists.
  const s = await live(pages, 'Open the German page.', [place, place, place])
  assert.deepEqual([s.last.phase, s.last.text], ['error', '检测到连续重复的动作，请接管或换个说法'])
})

test('The model hears that it has clicked there already', async () => {
  const pages = {
    start: [
      { text: 'Follow', x: 100, y: 100, goes: 'followed' },
      { text: 'Not your page yet', x: 100, y: 200 },
    ],
    followed: [
      { text: 'Follow', x: 100, y: 100 },
      { text: 'Now it is your page', x: 100, y: 200 },
    ],
  }
  const r = await live(pages, 'Follow this page.', [click('Follow', 124, 100), click('the Follow button', 150, 200)])
  assert.deepEqual([r.last.phase, r.steps], ['done', ['click 124 100']])
  assert.match(r.asked[2], /You have already clicked there\. If that has done what the request wants, use done\./)
  assert.doesNotMatch(r.asked[1], /already clicked/)
})

test('A step that is no use is not taken, also when another one was wrong just before', async () => {
  const pages = { ...wiki, tagalog: [...wiki.tagalog, { text: 'Back', x: 600, y: 60, goes: 'languages' }] }
  const place = click('the third language', 328, 200)
  const r = await live(pages, 'Open the German page.', [
    place,
    click('Back', 616, 60),
    click('Deutsch', 328, 200),
    place,
    click('Deutsch', 228, 200),
  ])
  assert.deepEqual([r.last.phase, r.page.name], ['done', 'german'])
  assert.match(r.asked[3], /the screen says "Tagalog", not "Deutsch"/)
  assert.match(r.asked[4], /you have done this before: clicked "the third language" at 328,200\./)
})

const long = { start: Array.from({ length: 80 }, (_, i) => ({ text: `Row number ${i + 1}`, x: 100, y: 60 + i * 40 })) }

test('A long page can be scrolled as long as it moves', async () => {
  const down = [scroll(), scroll(), scroll(), scroll()]
  const r = await live(long, 'Go to the end of the page.', [...down])
  assert.deepEqual([r.last.phase, r.steps.length], ['done', 4])
  // At the end it does not move any more.
  const s = await live({ start: long.start.slice(0, 40) }, 'Go to the end of the page.', [...down])
  assert.equal(s.last.phase, 'error')
})

test('A click that opens another part of the page is more than a place in a line', async () => {
  const rows = ['The first people', 'came here', 'a long time', 'ago and', 'built a', 'harbour', 'with ships']
  const pages = {
    article: [
      { text: 'History', x: 100, y: 200, goes: 'history' },
      { text: 'Sport', x: 100, y: 230 },
    ],
    history: [
      { text: 'History', x: 100, y: 200 },
      { text: 'Sport', x: 100, y: 230 },
      ...rows.map((text, i) => ({ text, x: 400, y: 200 + i * 40 })),
    ],
  }
  const answers = () => [click('History', 128, 200), done('This is the part about the history.')]
  for (const goal of ['Take me to the part about the history', 'Open the history, I want to change it later'])
    assert.deepEqual([(await live(pages, goal, answers())).last.phase, goal], ['done', goal])
  const r = await live(pages, 'Take me to the part about the history', answers())
  assert.equal(r.asked.length, 2)
})

const write = (text, x, y) => ({ name: 'write', what: 'the field', x, y, text, replace: false, enter: false })
test('Typed text that is nowhere on the picture is not done', async () => {
  const page = (more) => ({
    start: [
      { text: 'Your graph', x: 100, y: 60 },
      { text: 'formula', x: 100, y: 200, field: true, ...more },
    ],
  })
  const goal = 'Show the graph of y = x + 2'
  const isGone = /"y = x \+ 2" was typed, but it is not on the picture\./
  // Beside the field: the letters go nowhere. The model hears it and takes the field.
  const r = await live(page(), goal, [write('y = x + 2', 120, 150), write('y = x + 2', 120, 200), done()])
  assert.deepEqual([r.last.phase, r.steps.join()], ['done', 'click 120 150,y = x + 2,click 120 200,y = x + 2'])
  assert.deepEqual(
    r.asked.map((o) => isGone.test(o)),
    [false, true, false],
  )
  // It says that it is done, and it is not.
  const s = await live(page(), goal, [write('y = x + 2', 120, 150), done()])
  assert.deepEqual([s.last.phase, s.last.text], ['error', '做完了，但屏幕上读不到结果，请检查'])
  // Dots, or letters that nobody can read, are something new at this place.
  for (const shows of [(o) => o && '•••••••', (o) => o && 'v=xtz']) {
    const t = await live(page({ shows }), goal, [write('y = x + 2', 120, 200), done()])
    assert.deepEqual([t.last.phase, t.asked.length], ['done', 2])
  }
})

test('The answer to a question is not written into the page', async () => {
  const page = {
    start: [
      { text: 'Population 486,492', x: 100, y: 200 },
      { text: 'Search', x: 600, y: 60 },
    ],
  }
  const write = { name: 'write', what: 'Search', x: 620, y: 60, text: '486,492', replace: false, enter: false }
  const answer = done('486,492 people live there.')
  const r = await live(page, 'How many people live in Gdansk?', [write, answer])
  assert.deepEqual([r.last.phase, r.last.text, r.steps], ['done', answer.text, []])
  assert.match(r.asked[1], /the request is a question, so nothing has to be written/)
  // It is also right after a step that has changed nothing. That a step has worked is another thing.
  const s = await live(page, 'How many people live in Gdansk?', [scroll(), answer])
  assert.deepEqual([s.last.phase, s.last.text], ['done', answer.text])
  const t = await live(page, 'Can you open the search?', [click('the picture', 300, 800), done('The search is open.')])
  assert.equal(t.last.phase, 'error')
})

test('The mark for a person goes to the words that the model names', async () => {
  const point = (what, x, y) => ({ name: 'point', what, x, y, text: 'Click here.' })
  const marks = async (...a) => {
    const r = await live(wiki, 'Where can I choose German?', [point(...a)], { guide: true })
    assert.deepEqual([r.last.phase, r.asked.length], ['done', 1])
    return r.steps
  }
  assert.deepEqual(await marks('Deutsch', 328, 200), ['mark 228 200'])
  assert.deepEqual(await marks('Deutsch', 230, 201), ['mark 230 201'])
  // A name that is nowhere, and a picture that only the model sees.
  assert.deepEqual(await marks("the 'Polski' link", 328, 200), ['mark 328 200'])
  assert.deepEqual(await marks('the language menu', 800, 40), ['mark 800 40'])
})
