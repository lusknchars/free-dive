import test from 'node:test'
import assert from 'node:assert/strict'
import { closerBoxes, matchingLabels, mergeBoxes, readBoxes, resolveLabel, wordPlaces } from '../desktop/ocr.mjs'
import { screenRows, resolveTextActions, textPlan } from '../desktop/text-model.mjs'
import { caution } from '../src/actions.mjs'

const sample =
  '1\t1\t0\t0\t0\t0\t0\t0\t800\t560\t-1\t\n5\t1\t4\t1\t1\t1\t168\t362\t39\t13\t97\tSave\n5\t1\t4\t1\t1\t2\t214\t363\t33\t12\t97\tnote'
test('OCR groups adjacent words and scales to the model viewport', () => {
  assert.deepEqual(readBoxes(sample), [{ text: 'Save note', x: 259, y: 658, width: 99, height: 23 }])
  assert.throws(() => readBoxes(''))
})

// Tesseract's words of one line, on a screen of 1280 × 800 pixels.
const oneLine = (...words) =>
  ['1\t1\t0\t0\t0\t0\t0\t0\t1280\t800\t-1\t', ...words.map(([text, ...place]) => `5\t1\t1\t1\t1\t1\t${place.join('\t')}\t96\t${text}`)].join('\n')
const found = (label, boxes) => matchingLabels(label, boxes).map(({ text, x, y }) => [text, x, y])
test('the names in a menu bar are found, however close together they stand', () => {
  // The menu bar of Mousepad on Ubuntu, as it was read there.
  const boxes = readBoxes(
    oneLine(['File', 11, 28, 33, 16], ['Edit', 63, 28, 39, 16], ['Search', 120, 9, 69, 35], ['View', 208, 10, 49, 34],
      ['Document', 276, 29, 109, 15], ['Help', 403, 28, 45, 20]),
  )
  assert.deepEqual(boxes.map((b) => b.text), ['File Edit Search View Document Help'])
  assert.deepEqual(found('file', boxes), [['File', 21, 45]])
  assert.deepEqual(found('Search', boxes), [['Search', 121, 33]])
  assert.deepEqual(found('Document', boxes), [['Document', 258, 46]])
  assert.deepEqual(resolveLabel({ label: 'Edit', gesture: 'click' }, boxes).x, 64)
  // The whole line is still one label, and a whole label comes before a part of one.
  assert.equal(found('File Edit Search View Document Help', boxes).length, 1)
  assert.deepEqual(found('File', [...boxes, { text: 'File', x: 700, y: 500, width: 30, height: 20 }]), [['File', 700, 500]])
  assert.throws(() => resolveLabel({ label: 'Close', gesture: 'click' }, boxes))
})
test('a name is found with every kind of apostrophe', () => {
  for (const there of ['Don’t save', "Don't save", 'Don‘t save', 'Don`t save', 'Don´t save'])
    for (const said of ["don't save", 'Don’t Save'])
      assert.equal(matchingLabels(said, [{ text: there, x: 1, y: 1, width: 9, height: 9 }]).length, 1, there)
  assert.equal(matchingLabels('dont save', [{ text: 'Don’t save', x: 1, y: 1, width: 9, height: 9 }]).length, 0)
})
test('a name is found with and without its comma', () => {
  const box = (text, x = 1) => ({ text, x, y: 1, width: 9, height: 9 })
  assert.equal(matchingLabels('rooftop friday', [box('Rooftop, Friday')]).length, 1)
  assert.equal(matchingLabels('reply, all', [box('Reply All')]).length, 1)
  // The very same name comes first. The word before a comma in a sentence is no name.
  assert.deepEqual(found('reply all', [box('Reply, all', 2), box('Reply all', 3)]), [['Reply all', 3, 1]])
  assert.equal(matchingLabels('save', [box('Save,')]).length, 0)
})
test('a name is found without the dots, the icon and the space that nobody says', () => {
  const at = (text, i) => ({ text, x: 100 * i + 50, y: 500, width: 50, height: 20 })
  const hits = (said, ...there) => matchingLabels(said, there.map(at)).map((b) => b.text)
  assert.deepEqual(hits('save as', 'Save', 'Save As...', 'Save all'), ['Save As...'])
  assert.deepEqual(hits('Save as…', 'Save As'), ['Save As'])
  assert.deepEqual(hits('your name', 'Your name:'), ['Your name:'])
  assert.deepEqual(hits('sign up', 'Signup', 'Sign in'), ['Signup'])
  assert.deepEqual(hits('forms', '@ Forms', 'Formats'), ['@ Forms'])
  // The very same name comes first, and two that differ only in this are two.
  assert.deepEqual(hits('save as', 'Save As...', 'Save as'), ['Save as'])
  assert.deepEqual(hits('open', 'Open…', '> Open'), ['Open…', '> Open'])
  assert.throws(() => resolveLabel({ label: 'open', gesture: 'click' }, ['Open…', '> Open'].map(at)))
  // A sign is only itself, and one more word is another name.
  assert.deepEqual(hits('+', '-', '+', '»'), ['+'])
  assert.deepEqual(hits('…', '>', '»', ''), [])
  assert.deepEqual(hits('save', 'Save as', 'Save 2', 'Saved', 'Don’t save'), [])
})
test('a large screen full of small text keeps its last names', () => {
  const line = (i) => `5\t1\t${i}\t1\t1\t1\t100\t${i * 4}\t40\t3\t96\tName${i}`
  const rows = Array.from({ length: 300 }, (_, i) => line(i + 1))
  const boxes = readBoxes(['1\t1\t0\t0\t0\t0\t0\t0\t1920\t1300\t-1\t', ...rows].join('\n'))
  assert.equal(boxes.length, 300)
  assert.equal(matchingLabels('Name300', mergeBoxes(boxes, [])).length, 1)
})
test('a word of a longer name is never taken for a name', () => {
  const never = (name, ...words) => {
    const boxes = readBoxes(oneLine(...words))
    assert.deepEqual(boxes.map((b) => b.text), [words.map((o) => o[0]).join(' ')])
    assert.deepEqual(found(name, boxes), [], words.map((o) => o[0]).join(' '))
  }
  // A usual font, one with room between its letters, and two typewriter fonts.
  never('Save', ['Don’t', 100, 40, 38, 12], ['Save', 143, 40, 34, 12])
  never('Save', ['Don’t', 100, 40, 48, 12], ['Save', 157, 40, 41, 12])
  never('Save', ['Don’t', 100, 40, 35, 9], ['Save', 144, 40, 28, 9])
  never('of', ['one', 5, 66, 36, 11], ['loaf', 58, 61, 48, 16], ['of', 122, 61, 23, 16], ['bread', 162, 61, 61, 16])
  // Without a high letter there is no telling.
  never('no', ['no', 100, 40, 18, 9], ['moon', 136, 40, 50, 9])
})
test('the place of each word is known here, but it is no part of the label', () => {
  const [label] = readBoxes(sample)
  assert.deepEqual(wordPlaces(label), [{ text: 'Save', left: 210, right: 258.75 }, { text: 'note', left: 267.5, right: 308.75 }])
  assert.deepEqual(Reflect.ownKeys(label), ['text', 'x', 'y', 'width', 'height'])
  assert.deepEqual(wordPlaces({ ...label }), [])
  // Also in a line that may be a menu bar, and for each of its names.
  const [bar] = readBoxes(oneLine(['File', 11, 28, 33, 16], ['Edit', 63, 28, 39, 16]))
  assert.deepEqual(wordPlaces(bar).map((o) => o.text), ['File', 'Edit'])
  assert.deepEqual(wordPlaces(matchingLabels('Edit', [bar])[0]).map((o) => o.text), ['Edit'])
})
test('resolved references stay bound to the observed controls', () => {
  const targets = { t0: readBoxes(sample)[0] }
  const raw = JSON.stringify({ actions: [{ name: 'click', target: 't0', x: 900, y: 900 }] })
  assert.deepEqual(resolveTextActions(raw, targets), [{ name: 'click', x: 259, y: 658 }])
  assert.throws(() => resolveTextActions(raw, {}))
})
test('a named button in a risky question is marked, whatever its name is', () => {
  const at = (text, i) => ({ text, x: 100 * i, y: 500, width: 50, height: 20 })
  const find = (label, ...texts) => resolveLabel({ label, gesture: 'click' }, texts.map(at))[caution]
  assert.equal(find('Keep', 'Delete 3 files?', 'Keep', 'Delete'), 'confirm')
  assert.equal(find('Keep', 'Your files', 'Keep', 'Open'), undefined)
  // The mark is no word of the step, so no app and no model ever sees it.
  const step = resolveLabel({ label: 'Keep', gesture: 'click' }, ['Delete 3 files?', 'Keep'].map(at))
  assert.deepEqual(Object.keys(step), ['name', 'x', 'y', 'review'])
})
test('text planner sends labels only and never attaches a screen', async () => {
  const actions = await textPlan(
    { responses: 'https://example.invalid/v1/responses', token: 'test', model: 'deepseek-v4.1-flash' },
    { goal: 'Save note', config: {}, memory: [], history: [] },
    readBoxes(sample),
    new AbortController().signal,
    async (url, options) => {
      assert.equal(url.pathname, '/v1/chat/completions')
      assert.equal(options.body.includes('image_url'), false)
      assert.equal(JSON.parse(options.body).thinking.type, 'disabled')
      return Response.json({
        choices: [{ message: { content: '{"actions":[{"name":"click","target":"t0"}]}' } }],
      })
    },
  )
  assert.equal(actions[0].x, 259)
})

test('DeepSeek reasons over an OCR revision and stays in fast mode on the practice canvas', async () => {
  const config = { responses: 'https://example.invalid/v1/responses', token: 'test', model: 'deepseek-v4.1-flash' }
  const task = {
    goal: { originalRequest: 'Save note', revisions: ['Keep the note open without saving.'] },
    config: {}, memory: [], history: [],
  }
  for (const labels of [readBoxes(sample), null]) {
    await textPlan(config, task, labels, new AbortController().signal, async (_url, { body }) => {
      const request = JSON.parse(body)
      assert.equal(request.thinking.type, labels ? 'enabled' : 'disabled')
      assert.deepEqual(JSON.parse(request.messages.at(-1).content).currentRequest, task.goal)
      return Response.json({ choices: [{ message: { content: '{"actions":[{"name":"done","text":"Left open."}]}' } }] })
    })
  }
})

test('a second layout pass fills gaps without duplicating or merging existing targets', async () => {
  const [first] = readBoxes(sample)
  const next = { ...first, y: 860 }
  const combined = mergeBoxes([first], [{ ...first, x: first.x + 3 }, next])
  assert.deepEqual(combined, [first, next])
})

test('a closer look adds what was missed, and never takes a longer word away', () => {
  const box = (text, x, y = 474) => ({ text, x, y, width: text.length * 8, height: 14 })
  const texts = (closer, first) => closerBoxes(closer, first).map((o) => o.text)
  // Only a piece of the word: the first look was better.
  assert.deepEqual(texts([box('e', 37, 476)], [box('leek', 35)]), ['leek'])
  assert.deepEqual(texts([box('-', 6), box('ee', 37)], [box('- red leek', 40)]), ['- red leek'])
  // A better reading of the same words, and one that takes two windows apart.
  assert.deepEqual(texts([box('- tomatoes', 40)], [box('- tomat0es', 40)]), ['- tomatoes'])
  assert.deepEqual(texts([box('tea', 30)], [box('a tea', 26)]), ['tea'])
  assert.deepEqual(texts([box('- tea', 20), box('npm test', 88)], [box('- tea npm test', 56)]), ['- tea', 'npm test'])
  // A whole word that it has lost: “the market” would look like a line of the list below it.
  assert.deepEqual(texts([box('the market', 40)], [box('For the market', 56)]), ['For the market'])
  assert.deepEqual(texts([box('salt', 40)], [box('10. salt', 56)]), ['10. salt'])
  assert.deepEqual(texts([box('For', 14), box('the market', 72)], [box('For the market', 56)]), ['For', 'the market'])
  // New rows.
  assert.deepEqual(texts([box('- tea', 20, 500)], [box('- leek', 24)]), ['- tea', '- leek'])
})

test('a truncated response is never acted on and one bounded retry counts both requests', async () => {
  const { Activity } = await import('../src/activity.mjs')
  const activity = new Activity()
  const config = {
    responses: 'https://example.invalid/v1/responses',
    token: 'test',
    model: 'deepseek-v4.1-flash',
  }
  const task = { activity, goal: 'hello', config: {}, memory: [], history: [] }
  const attempts = []
  const answer = (reason) =>
    Response.json({
      usage: { prompt_tokens: 30, completion_tokens: 5 },
      choices: [
        {
          finish_reason: reason,
          message: {
            content: JSON.stringify({
              actions: [reason === 'length' ? { name: 'click', x: 45, y: 70 } : { name: 'done', text: 'OK' }],
            }),
          },
        },
      ],
    })
  const actions = await textPlan(config, task, [], new AbortController().signal, async (_url, options) => {
    attempts.push(JSON.parse(options.body).max_tokens)
    return answer(attempts.length === 1 ? 'length' : 'stop')
  })
  assert.deepEqual(attempts, [1400, 2800])
  assert.deepEqual(actions, [{ name: 'done', text: 'OK' }])
  assert.deepEqual(activity.report().tokens, { input: 60, output: 10, total: 70 })
  const failed = new Activity()
  await assert.rejects(
    textPlan(config, { ...task, activity: failed }, [], new AbortController().signal, async () =>
      answer('length'),
    ),
    /output limit/,
  )
  assert.equal(failed.report().requests.length, 2)
  const cancelled = new AbortController()
  let count = 0
  await assert.rejects(
    textPlan(config, task, [], cancelled.signal, async () => {
      count++
      cancelled.abort()
      return answer('length')
    }),
    { name: 'AbortError' },
  )
  assert.equal(count, 1)
})

test('row layout keeps stable IDs and places columns in visual order', async () => {
  const box = { width: 30, height: 18 }
  assert.deepEqual(
    screenRows({
      t0: { ...box, text: '$40', x: 200, y: 101 },
      t1: { ...box, text: 'North', x: 100, y: 103 },
      t2: { ...box, text: 'West', x: 100, y: 125 },
    }),
    [
      [
        ['t1', 'North', 100, 103],
        ['t0', '$40', 200, 101],
      ],
      [['t2', 'West', 100, 125]],
    ],
  )
})

test('text planner separates windows without breaking aligned table columns or changing target IDs', async () => {
  const label = (text, x, y, width = 25) => ({ text, x, y, width, height: 18 })
  const labels = [
    label('Source', 100, 50), label('Destination', 600, 50),
    label('Vendor', 60, 150), label('Lead time', 400, 150),
    label('Oak', 60, 250), label('3 days', 400, 250),
    label('Cedar', 60, 350), label('2 days', 400, 350),
    label('Vendor field', 600, 200), label('Total field', 600, 300), label('Save', 600, 400),
  ]
  const [click] = await textPlan(
    { responses: 'https://example.invalid/v1/responses', token: 'test', model: 'test' },
    { goal: 'Use the table to fill the vendor field', config: {}, memory: [], history: [] },
    labels,
    new AbortController().signal,
    async (_url, { body }) => {
      const { screenColumns } = JSON.parse(JSON.parse(body).messages.at(-1).content)
      assert.deepEqual(screenColumns.map((column) => column.flat().map(([id]) => id)), [
        ['t0', 't2', 't3', 't4', 't5', 't6', 't7'],
        ['t1', 't8', 't9', 't10'],
      ])
      return Response.json({ choices: [{ message: { content: '{"actions":[{"name":"click","target":"t8"}]}' } }] })
    },
  )
  assert.equal(click.x, 600)
  assert.equal(click.y, 200)
})

test('text planner accepts end_turn, cancels failed streams, and rejects empty payloads', async () => {
  const config = {
    responses: 'https://example.invalid/v1/responses',
    token: 'test',
    model: 'deepseek-v4.1-flash',
  }
  const task = { goal: 'Finish', config: {}, memory: [], history: [] }

  const actions = await textPlan(config, task, [], new AbortController().signal, async () =>
    Response.json({
      choices: [
        { finish_reason: 'end_turn', message: { content: '{"actions":[{"name":"done","text":"OK"}]}' } },
      ],
    }),
  )
  assert.deepEqual(actions, [{ name: 'done', text: 'OK' }])

  let cancelled = false
  await assert.rejects(
    textPlan(config, task, [], new AbortController().signal, async () => ({
      ok: false,
      status: 502,
      body: {
        cancel() {
          cancelled = true
        },
      },
    })),
    /Text model HTTP 502/,
  )
  assert.equal(cancelled, true)

  for (const reply of [
    () => new Response('not json', { status: 200 }),
    () => Response.json({ choices: [{ finish_reason: 'stop', message: { content: '   ' } }] }),
  ]) {
    await assert.rejects(textPlan(config, task, [], new AbortController().signal, reply), /Incomplete model/)
  }
})

test('OCR TSV parser ignores malformed rows with non-finite or negative coordinates', () => {
  const malformed =
    sample +
    '\n5\t1\t4\t1\t2\t1\tbad\t10\t20\t12\t95\tIgnored\n5\t1\t4\t1\t3\t1\t-5\t10\t20\t12\t95\tNegative' +
    '\n5\t1\t4\t1\t3\t1\t10\t10\tNaN\t12\t95\tBadWidth' +
    '\n5\t1\t4\t1\t3\t1\t10\t10\t20\t12\tNaN\tUnknownConfidence'
  assert.throws(() => readBoxes(sample.replace('800', 'Infinity')), /image dimensions/)
  const good = [{ text: 'Save note', x: 259, y: 658, width: 99, height: 23 }]
  assert.deepEqual(readBoxes(malformed), good)
  // The line ends of Windows.
  assert.deepEqual(readBoxes(sample.replaceAll('\n', '\r\n')), good)
})
