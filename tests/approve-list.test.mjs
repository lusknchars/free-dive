import assert from 'node:assert/strict'
import test from 'node:test'
import { createStepCheck } from '../desktop/step-check.mjs'
import { describe, ocrTarget, stepText } from '../src/actions.mjs'
import { reasons } from '../src/risk.mjs'
import { Session } from '../src/session.mjs'
import { clock } from './clock.mjs'
import { box, drawing, letters, reader } from './drawing.mjs'

const click = (x, more) => ({ name: 'click', x, y: 1, ...more })
const type = (text) => ({ name: 'type', text })
const key = (name) => ({ name: 'key', key: name })

// A session with a list option. `risks` has the reason for each risky step, as
// describe() names it. `world` changes while the steps run.
function start(t, { config = {}, countdownMs, ...host } = {}) {
  const pass = clock(t)
  const world = { front: 'Editor', risks: {}, done: [], asked: [], looks: [], secure: false }
  const risk = (a) => world.risks[a.name === 'locate' ? a.label : describe(a)] ?? ''
  const session = new Session(
    {
      focusToken: () => world.front,
      secureField: () => world.secure,
      locate: async ({ gesture, label }) => ({ name: gesture, x: 5, y: 5, [ocrTarget]: label }),
      survey: async (a, steps) => ({
        risks: steps.map((step, i) => risk(i ? step : a)),
        names: steps.map(() => ''),
        seen: new Map(),
      }),
      async stepRisk(a) {
        world.looks.push([describe(a), performance.now()])
        return risk(a)
      },
      async perform(a, _cfg, _signal, guard) {
        guard()
        world.done.push(describe(a))
        await world.after?.(a)
      },
      ...host,
    },
    (state) => {
      if (state.phase === 'review') world.asked.push(state)
    },
    { countdownMs },
  )
  session.config = {
    ...session.config,
    desktop: true,
    mode: 'vision',
    quick: false,
    countdown: false,
    localOcr: true,
    speed: 'fast',
    approveList: true,
    ...config,
  }
  // Says yes to every question, or whatever `answer` does, until the task ends.
  async function play(answer = (state) => session.review(state.id, true)) {
    await pass(1)
    for (let i = 0; i < 1000 && !['done', 'error', 'idle', 'paused'].includes(session.state.phase); i++) {
      if (session.state.phase === 'review') await answer(session.state)
      await pass(10)
    }
    return session.state
  }
  const questions = () => world.asked.map(({ text, review }) => (review ? [text, review] : text))
  return { session, world, play, questions, pass }
}

test('a line of a list says what is at its place, or else where it is', () => {
  const lines = [
    [click(4), 'Pages', '点击 “Pages”'],
    [click(4), '', '点击 (4, 1)'],
    [{ ...click(4), name: 'doubleClick', [ocrTarget]: 'Report' }, '', '双击 “Report”'],
    [{ name: 'locate', gesture: 'rightClick', label: 'Report' }, '', '右击 “Report”'],
    [{ name: 'drag', x: 1, y: 1, x2: 5, y2: 5 }, 'Report', '拖动 (1, 1) → (5, 5)'],
    [type('Ann'), '', '输入 “Ann”'],
    [
      click(4),
      'A name that goes on and on, much longer than a button',
      '点击 “A name that goes on and on, much longer…”',
    ],
  ]
  for (const [step, seen, text] of lines) assert.equal(stepText(step, seen), text)
})

test('every step asks until the user has switched the option on', async (t) => {
  const { session, play, questions } = start(t, { config: { approveList: undefined } })
  session.submitActions([click(1), type('Ann'), key('tab')])
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(questions(), ['点击 (1, 1)', '输入 “Ann”', '按下 tab'])
})

test('one yes covers a list, and its question shows every step', async (t) => {
  const marks = []
  const { session, world, play } = start(t, { preview: (a, steps) => marks.push([a.name, steps?.length]) })
  session.submitLocalCommand('click "Name" then type "Ann" then wait 200 then scroll down then press tab')
  assert.equal((await play()).phase, 'done')
  assert.equal(world.asked.length, 1)
  const [{ text, steps, review, countdownMs }] = world.asked
  assert.equal(text, '执行这 4 步？')
  assert.deepEqual(
    steps.map((step) => [step.text, step.asks]),
    [
      ['点击 “Name”', false],
      ['输入 “Ann”', false],
      ['向下滚动', false],
      ['按下 tab', false],
    ],
  )
  assert.deepEqual([review, countdownMs], ['', 0])
  assert.deepEqual([steps[0].x, steps[0].y], [5, 5])
  assert.deepEqual(marks, [['click', 4]])
  assert.deepEqual(world.done, ['点击 (5, 5)', '输入 “Ann”', '向下滚动', '按下 tab'])
})

test('a risky step still asks alone with its reason, and the others go on', async (t) => {
  const { session, world, play, questions } = start(t)
  world.risks['点击 (2, 1)'] = reasons.send
  world.risks['按下 enter'] = reasons.key
  session.submitActions([click(1), click(2), type('Ann'), key('enter'), click(3)])
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(questions(), ['执行这 5 步？', ['点击 (2, 1)', reasons.send], ['按下 enter', reasons.key]])
  assert.deepEqual(
    world.asked[0].steps.map((step) => step.asks),
    [false, true, false, true, false],
  )
  assert.equal(world.done.length, 5)
})

test('no to a risky step ends the whole list', async (t) => {
  const { session, world, play } = start(t)
  world.risks['点击 (2, 1)'] = reasons.delete
  session.submitActions([click(1), click(2), click(3)])
  const { phase } = await play((state) => session.review(state.id, !!state.steps))
  assert.equal(phase, 'idle')
  assert.deepEqual(world.done, ['点击 (1, 1)'])
})

test('a risky first step asks before the rest becomes a list', async (t) => {
  const { session, world, play, questions } = start(t)
  world.risks['点击 (1, 1)'] = reasons.pay
  session.submitActions([click(1), click(2), type('Ann')])
  await play()
  assert.deepEqual(questions(), [['点击 (1, 1)', reasons.pay], '执行这 2 步？'])
  assert.equal(world.done.length, 3)
})

test('a list with only one harmless step keeps its ordinary questions', async (t) => {
  const { session, world, play, questions } = start(t)
  world.risks['按下 enter'] = reasons.key
  session.submitActions([click(1), key('enter')])
  await play()
  assert.deepEqual(questions(), ['点击 (1, 1)', '按下 enter'])
})

test('what has become risky since the yes asks again right before it happens', async (t) => {
  const { session, world, play, questions } = start(t)
  world.after = () => void (world.risks['点击 (2, 1)'] = reasons.delete)
  session.submitActions([click(1), click(2), click(3)])
  await play()
  assert.deepEqual(questions(), ['执行这 3 步？', ['点击 (2, 1)', reasons.delete]])
  assert.equal(world.done.length, 3)
})

test('typing asks when another window has come to the front by itself', async (t) => {
  const { session, world, play, questions } = start(t)
  world.after = (a) => {
    if (a.text === 'Ann') world.front = 'Chat'
  }
  session.submitActions([type('Ann'), key('tab'), type('Example')])
  await play()
  const why = '现在是另一个窗口'
  assert.deepEqual(questions(), ['执行这 3 步？', ['按下 tab', why], ['输入 “Example”', why]])
})

test('a window that the list itself opens is the right one', async (t) => {
  const { session, world, play, pass } = start(t)
  world.after = (a) => {
    if (a.name !== 'click' && a.key !== 'primary+t') return
    void pass // The window comes a moment later.
    setTimeout(() => (world.front += '+'), 200)
  }
  session.submitActions([click(1), type('Ann'), key('primary+t'), type('Example')])
  assert.equal((await play()).phase, 'done')
  assert.equal(world.asked.length, 1)
  assert.equal(world.front, 'Editor++')
})

test('a menu or a page gets time to appear before the next place is looked at', async (t) => {
  const { session, world, play } = start(t)
  const at = {}
  world.after = (a) => void (at[a.x] = performance.now())
  session.submitActions([click(1), click(2), { name: 'wait', ms: 1000 }, click(3)])
  await play()
  const looked = Object.fromEntries(world.looks.map(([text, time]) => [text, time]))
  assert.equal(looked['点击 (2, 1)'] - at[1], 300)
  assert.ok(looked['点击 (3, 1)'] - at[2] < 1050)
})

test('a password field that appears while text is typed stops the typing', async (t) => {
  const { session, world, play } = start(t)
  world.after = () => void (world.secure = true)
  session.submitActions([click(1), type('Ann')])
  assert.deepEqual(await play().then(({ phase, text }) => [phase, text]), [
    'error',
    '出现了密码框，已停止输入',
  ])
  assert.deepEqual(world.done, ['点击 (1, 1)'])
  // The user may still say yes to that one step.
  world.risks['输入 “Ann”'] = reasons.secret
  session.submitActions([type('Ann')])
  assert.equal((await play()).phase, 'done')
})

test('switched on, it takes the place of clicks that never ask', async (t) => {
  const { session, play, questions } = start(t, { config: { approveList: false, fastClicks: true } })
  session.submitActions([click(1), click(2)])
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(questions(), [])
  session.setApproveList(true)
  session.submitActions([click(1), click(2)])
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(questions(), ['执行这 2 步？'])
})

test('taking over or switching the option off ends the yes', async (t) => {
  const { session, world, play, questions } = start(t, { config: { mode: 'local' } })
  world.after = (a) => {
    if (a.name === 'scroll') session.takeOver()
  }
  session.submit('click "Name" then scroll down then type "Ann" then press tab')
  assert.equal((await play()).phase, 'paused')
  assert.equal(world.asked.length, 1)
  world.after = null
  session.stop()
  world.asked.length = 0
  world.after = () => session.setApproveList(false)
  session.submit('click "Name" then type "Ann" then press tab')
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(questions(), ['执行这 3 步？', '输入 “Ann”', '按下 tab'])
})

test('after a break the rest of a list needs a new yes', async (t) => {
  const { session, world, play, questions, pass } = start(t, { config: { mode: 'local' } })
  session.submit('click "Name" then wait 500 then type "Ann" then press tab')
  while (!world.done.length) {
    if (session.state.phase === 'review') session.review(session.state.id, true)
    await pass(10)
  }
  session.takeOver()
  assert.equal(session.state.phase, 'paused')
  session.resume()
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(questions(), ['执行这 3 步？', '执行这 2 步？'])
})

test('a click that looks risky never runs by itself while the option is on', async (t) => {
  const { session, world, pass, questions } = start(t, {
    config: { countdown: true },
    countdownMs: 50,
    async plan(task) {
      task.observe({ hash: String(task.history.length) })
      return task.history.length ? [{ name: 'done', text: 'OK' }] : [click(1)]
    },
  })
  world.risks['点击 (1, 1)'] = reasons.delete
  session.submit('Clean up')
  await pass(500)
  assert.deepEqual(world.done, [])
  assert.deepEqual(questions(), [['点击 (1, 1)', reasons.delete]])
  session.stop()
  world.risks = {}
  session.submit('Open the settings')
  await pass(500)
  assert.deepEqual(world.done, ['点击 (1, 1)'])
})

test('a streamed plan is known as a whole before its question, and a new plan asks again', async (t) => {
  let round = 0
  const { session, world, play, questions } = start(t, {
    async plan(task, signal) {
      task.observe({ hash: String(round) })
      if (round++ === 2) return [{ name: 'done', text: 'OK' }]
      const steps = [click(round * 100), key('primary+a'), type('Ann ' + round)]
      return task.streamActions(async (send) => {
        for (const [i, step] of steps.entries()) {
          send(step, i)
          await new Promise((resolve) => setTimeout(resolve, 100))
        }
        return steps
      }, signal)
    },
  })
  session.submit('Fill in the name')
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(questions(), ['执行这 3 步？', '执行这 3 步？'])
  assert.equal(world.done.length, 6)
})

// The promise: sending, deleting, paying and passwords ask every time. This runs the
// real check of the steps on a screen that is drawn here.
test('one yes never covers sending, deleting, paying or a password', async (t) => {
  const screen = { 1: 'Name', 2: 'Send', 3: 'Delete', 4: 'Buy now', 5: 'Pages', 6: 'Password' }
  const words = new Map()
  const at = { x: 1 }
  const check = createStepCheck({
    ready: () => true,
    place: (a) => a,
    pointer: () => at,
    closeUps: async (points) =>
      points.map(({ x }) => {
        const picture = drawing([[160, 60, 160, 40, 90], ...letters(screen[x], 200, 75, 255)])
        words.set(picture, reader(picture, [box(screen[x], 200, 75)]))
        return picture
      }),
    screenWords: async () => [screen[at.x]],
    read: (bytes, picture) => words.get(picture)(bytes),
    secure: () => false,
  })
  const { session, world, play, questions } = start(t, check)
  world.after = (a) => {
    if (a.name === 'click') at.x = a.x
  }
  const steps = [click(1), type('Ann'), click(2), click(3), click(4), click(5), click(6), type('hunter two')]
  session.submitActions(steps)
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(questions(), [
    '执行这 8 步？',
    ['点击 (2, 1)', reasons.send],
    ['点击 (3, 1)', reasons.delete],
    ['点击 (4, 1)', reasons.pay],
    ['点击 (6, 1)', reasons.secret],
    ['输入 “hunter two”', reasons.secret],
  ])
  assert.deepEqual(
    world.asked[0].steps.map((step) => step.text),
    ['Name', 0, 'Send', 'Delete', 'Buy now', 'Pages', 'Password', 0].map((name, i) =>
      name ? `点击 “${name}”` : describe(steps[i]),
    ),
  )
  assert.equal(world.done.length, 8)
})
