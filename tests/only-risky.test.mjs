import assert from 'node:assert/strict'
import test from 'node:test'
import { createStepCheck } from '../desktop/step-check.mjs'
import { describe, ocrTarget } from '../src/actions.mjs'
import { reasons } from '../src/risk.mjs'
import { Session } from '../src/session.mjs'
import { clock } from './clock.mjs'
import { box, drawing, letters, reader } from './drawing.mjs'

const click = (x, more) => ({ name: 'click', x, y: 1, ...more })
const type = (text) => ({ name: 'type', text })
const key = (name) => ({ name: 'key', key: name })
const done = { name: 'done', text: 'OK' }
const again = '窗口已经变了，请重新查看屏幕'

// FreeDive with the switch on that lets it work without asking, except before risky steps.
// `risks` has the reason for each risky step, as describe() names it, and `users` is the
// window that the user has gone to. `world` changes while the steps run.
function start(t, { config = {}, ...host } = {}) {
  const pass = clock(t)
  const world = { front: 'Editor', users: null, risks: {}, done: [], asked: [], looks: [], places: [] }
  const risk = (a) => world.risks[a.name === 'locate' ? a.label : describe(a)] ?? ''
  const session = new Session(
    {
      focusToken: () => world.front,
      usersWindow: () => world.users,
      secureField: () => !!world.secure,
      locate: async ({ gesture, label }) => ({ name: gesture, x: 5, y: 5, [ocrTarget]: label }),
      survey: async (a, steps) => ({
        risks: steps.map((step, i) => risk(i ? step : a)),
        names: steps.map(() => ''),
        seen: new Map(),
      }),
      async stepRisk(a) {
        world.looks.push([describe(a), performance.now()])
        await world.during?.(a)
        return risk(a)
      },
      async perform(a, _cfg, _signal, guard) {
        guard()
        world.done.push(describe(a))
        world.places.push(world.front)
        await world.after?.(a)
      },
      ...host,
    },
    (state) => {
      if (state.phase === 'review') world.asked.push(state)
    },
  )
  session.config = {
    ...session.config,
    desktop: true,
    mode: 'vision',
    quick: false,
    localOcr: true,
    speed: 'fast',
    onlyRisky: true,
    ...config,
  }
  // Says yes to every question, or whatever `answer` does, until the task ends.
  async function play(answer = (state) => session.review(state.id, true)) {
    for (let i = 0; i < 1000 && session.controller; i++) {
      await pass(10)
      if (session.state.phase === 'review') await answer(session.state)
    }
    return session.state
  }
  // An AI app sends steps or a command, and that runs to its end: [phase or error, steps done,
  // questions].
  async function send(steps, { agent = 'Claude Code', answer } = {}) {
    world.done.length = world.places.length = world.asked.length = 0
    if (typeof steps === 'string') session.submitLocalCommand(steps, agent)
    else session.submitActions(steps, 'Test', agent)
    const { phase, text } = await play(answer)
    return [phase === 'error' ? text : phase, world.done.length, questions()]
  }
  const questions = () => world.asked.map(({ text, review }) => (review ? [text, review] : text))
  return { session, world, play, send, questions, pass }
}

// The plans of FreeDive's own AI, one for each look at the screen.
const plans = (...rounds) => {
  const looks = []
  return {
    looks,
    async plan(task) {
      task.observe({ hash: String(looks.length) })
      looks.push(task.history.length)
      return rounds[looks.length - 1] ?? [done]
    },
  }
}

test('every step asks until the user has switched it on', async (t) => {
  const { play, session, questions } = start(t, { config: { onlyRisky: undefined } })
  session.submitActions([click(1), type('Ann'), key('tab')])
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(questions(), ['点击 (1, 1)', '输入 “Ann”', '按下 tab'])
})

test('on, only the risky steps ask, each with its reason', async (t) => {
  const { world, session, send } = start(t)
  session.trust('Claude Code')
  assert.deepEqual(await send([click(1), type('Ann'), key('tab'), type('Example')]), ['done', 4, []])
  world.risks['点击 (2, 1)'] = reasons.send
  world.risks['按下 enter'] = reasons.key
  assert.deepEqual(await send([click(1), click(2), type('Ann'), key('enter'), click(3)]), [
    'done',
    5,
    [
      ['点击 (2, 1)', reasons.send],
      ['按下 enter', reasons.key],
    ],
  ])
  assert.deepEqual(await send([click(1), click(2), click(3)], { answer: ({ id }) => session.review(id, false) }), [
    'idle',
    1,
    [['点击 (2, 1)', reasons.send]],
  ])
})

test('FreeDive works through the plans of its own AI and asks only before a risky step', async (t) => {
  const own = plans([click(1), type('Ann')], [click(90)])
  const { session, world, play, questions } = start(t, own)
  world.risks['点击 (90, 1)'] = reasons.send
  session.submit('Fill in the name and send it')
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(world.done, ['点击 (1, 1)', '输入 “Ann”', '点击 (90, 1)'])
  assert.deepEqual(questions(), [['点击 (90, 1)', reasons.send]])
})

test('it asks before every step where the screen cannot be checked, and only marks as a guide', async (t) => {
  const blind = start(t, { stepRisk: undefined })
  assert.deepEqual(await blind.send([click(1), type('Ann')]), ['done', 2, ['点击 (1, 1)', '输入 “Ann”']])
  t.mock.reset()
  t.mock.timers.reset()
  const guide = start(t, { config: { guide: true } })
  assert.throws(() => guide.session.submitActions([click(1)], 'Test', 'Claude Code'), /仅标注/)
  assert.deepEqual(await guide.send([{ name: 'mark', x: 1, y: 1 }]), ['done', 1, []])
  assert.equal(guide.world.looks.length, 0)
})

test('the first step of each AI app asks once, and says what the yes means', async (t) => {
  const { session, world, send } = start(t)
  const first = [['点击 (1, 1)', reasons.start]]
  assert.deepEqual(await send([click(1), type('Ann')]), ['done', 2, first])
  assert.deepEqual(await send([click(1), type('Ann')]), ['done', 2, []])
  assert.deepEqual(await send([click(1)], { agent: 'Codex' }), ['done', 1, first])
  assert.deepEqual(await send([click(1)], { agent: 'Codex' }), ['done', 1, []])
  // A yes on the card "Claude Code wants to use FreeDive" counts too.
  session.trust('Cursor')
  assert.deepEqual(await send([click(1)], { agent: 'Cursor' }), ['done', 1, []])
  // The first question names the risk if there is one.
  world.risks['点击 (1, 1)'] = reasons.delete
  assert.deepEqual(await send([click(1)], { agent: 'Gemini' }), ['done', 1, [['点击 (1, 1)', reasons.delete]]])
  assert.deepEqual(await send([click(2)], { agent: 'Gemini' }), ['done', 1, [['点击 (2, 1)', reasons.start]]])
  // Scrolling asks nobody, and it is no yes.
  assert.deepEqual(await send([{ name: 'scroll', dy: 100 }], { agent: 'Zed' }), ['done', 1, []])
  assert.deepEqual(await send([click(1), click(2)], { agent: 'Zed', answer: ({ id }) => session.review(id, false) }), [
    'idle',
    0,
    [['点击 (1, 1)', reasons.delete]],
  ])
})

test('whoever stops FreeDive or takes over is asked again by each AI app', async (t) => {
  const { session, world, play, send } = start(t)
  const first = [['点击 (1, 1)', reasons.start]]
  const begin = async (steps) => {
    session.submitActions(steps, 'Test', 'Claude Code')
    await play()
  }
  for (const [name, end] of Object.entries({
    stop: () => session.stop(),
    escape: () => session.escape(),
    'an own command': () => session.submit('Scroll down'),
    'switched off and on': () => {
      session.setOnlyRisky(false)
      session.setOnlyRisky(true)
    },
    'a new start': () => session.forget(),
  })) {
    await begin([click(2)])
    end()
    await play()
    session.stop(undefined, false)
    session.looked()
    assert.deepEqual(await send([click(1)]), ['done', 1, first], name)
  }
  // The user takes the mouse in the middle of a task.
  world.after = () => session.takeOver()
  assert.equal((await send([click(1), click(2)]))[0], 'paused')
  world.after = null
  session.looked()
  assert.deepEqual(await send([click(1)]), ['done', 1, first])
  // An AI app that takes back its own steps changes nothing.
  session.stop(undefined, false)
  assert.deepEqual(await send([click(1)]), ['done', 1, []])
  // After a new start, the window of the last look counts no more.
  session.forget()
  world.front = 'Chat'
  assert.deepEqual(await send([click(1)]), ['done', 1, first])
})

test('switched off, it asks at once. Switched on, it counts from the next task', async (t) => {
  const { session, world, send } = start(t)
  session.trust('Claude Code')
  world.after = () => session.setOnlyRisky(false)
  assert.deepEqual(await send([click(1), click(2), click(3)]), ['done', 3, ['点击 (2, 1)', '点击 (3, 1)']])
  // Off while a step is being checked, that step asks.
  world.after = null
  session.setOnlyRisky(true)
  session.trust('Claude Code')
  world.during = () => session.setOnlyRisky(false)
  assert.deepEqual(await send([click(1)]), ['done', 1, ['点击 (1, 1)']])
  world.during = null
  world.after = () => session.setOnlyRisky(true)
  assert.deepEqual(await send([click(1), click(2)]), ['done', 2, ['点击 (1, 1)', '点击 (2, 1)']])
  world.after = null
  assert.deepEqual(await send([click(1)]), ['done', 1, [['点击 (1, 1)', reasons.start]]])
  // A yes on a card counts only while the switch is on, and so does a look.
  for (const early of [true, false]) {
    if (early) session.looked()
    session.setOnlyRisky(false)
    session.trust('Claude Code')
    if (!early) session.looked()
    world.front += '+'
    session.setOnlyRisky(true)
    assert.deepEqual(await send([click(1)]), ['done', 1, [['点击 (1, 1)', reasons.start]]])
  }
})

test('a click into an empty page works without a question, too', async (t) => {
  const seen = []
  const { session, play, questions } = start(t, {
    async plan(task) {
      task.observe({ hash: String(task.history.length) })
      task.recordEvidence(Object.freeze({ width: 64 }))
      return task.history.length ? [done] : [click(1), type('Hello there')]
    },
    recheck: async (_before, _action, _signal, _compact, asked) => void seen.push(asked),
  })
  session.submit('Write a greeting')
  assert.equal((await play()).phase, 'done')
  assert.deepEqual([seen, questions()], [[true], []])
})

test('it takes the place of the one question for a list', async (t) => {
  const { session, world, send } = start(t, { config: { approveList: true } })
  session.trust('Claude Code')
  assert.deepEqual(await send([click(1), type('Ann'), key('tab')]), ['done', 3, []])
  session.setOnlyRisky(false)
  assert.deepEqual(await send([click(1), type('Ann'), key('tab')]), ['done', 3, ['执行这 3 步？']])
  assert.equal(world.asked[0].steps.length, 3)
})

test('a window that the step before has opened is no other window', async (t) => {
  const own = plans([click(1), type('Ann')], [key('primary+t'), type('Ann')], [click(90), type('Example')])
  const { session, world, play, send, questions } = start(t, own)
  world.after = (a) => {
    // It comes a moment later.
    if (a.name === 'click' || a.key === 'primary+t') setTimeout(() => (world.front += '+'), 200)
  }
  session.trust('Claude Code')
  assert.deepEqual(await send([click(1), type('Ann'), key('primary+t'), type('Example')]), ['done', 4, []])
  assert.deepEqual(world.places, ['Editor', 'Editor+', 'Editor+', 'Editor++'])
  // The own AI looks at each new window before it goes on there.
  world.front = 'Editor'
  world.done.length = world.places.length = 0
  session.submit('Fill in the form')
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(world.done, ['点击 (1, 1)', '按下 primary+t', '点击 (90, 1)'])
  assert.deepEqual(world.places, ['Editor', 'Editor+', 'Editor++'])
  assert.deepEqual(questions(), [])
})

test('the next click of its own AI goes on in the window that the last one has opened', async (t) => {
  const { session, world, play, questions } = start(t, plans([click(1)], [click(90)]))
  world.after = () => void (world.front += '+')
  session.submit('Open the settings')
  assert.equal((await play()).phase, 'done')
  assert.deepEqual([world.places, questions()], [['Editor', 'Editor+'], []])
})

test('a menu or a page gets time to appear before the next place is looked at', async (t) => {
  const { session, world, send } = start(t)
  session.trust('Claude Code')
  const at = {}
  world.after = (a) => void (at[a.x] = performance.now())
  await send([click(1), click(2), { name: 'wait', ms: 1000 }, click(3)])
  const looked = Object.fromEntries(world.looks.map(([text, time]) => [text, time]))
  assert.equal(looked['点击 (2, 1)'] - at[1], 300)
  assert.ok(looked['点击 (3, 1)'] - at[2] < 1050)
})

test('FreeDive looks again when another window comes up, and asks there', async (t) => {
  const own = plans([click(1), type('Ann')], [key('tab'), type('Example')], [key('tab')])
  const { session, world, play, questions } = start(t, own)
  // Text opens nothing, so this message has come up by itself.
  world.during = (a) => {
    if (a.key === 'tab') world.front = 'Chat'
  }
  session.submit('Fill in the name')
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(world.done, ['点击 (1, 1)', '输入 “Ann”', '按下 tab'])
  assert.deepEqual(questions(), [['按下 tab', reasons.window]])
  assert.deepEqual(own.looks, [0, 2, 2, 3])
})

test('it also looks again before a step that never asks', async (t) => {
  const down = { name: 'scroll', dy: 100 }
  const { session, world, play, questions } = start(t, plans([type('Ann'), down], [down]))
  world.after = (a) => {
    if (a.name === 'type') world.front = 'Chat'
  }
  session.submit('Fill in the name')
  assert.equal((await play()).phase, 'done')
  assert.deepEqual([world.done.length, questions()], [2, []])
})

test('a window that keeps changing ends the task instead of clicking anywhere', async (t) => {
  const own = plans(...Array(9).fill([click(1)]))
  const { session, world, play } = start(t, own)
  world.during = () => void (world.front += '+')
  session.submit('Open the settings')
  assert.deepEqual(await play().then(({ phase, text }) => [phase, text]), [
    'error',
    '界面持续变化，请等画面稳定后重试',
  ])
  assert.deepEqual(world.done, [])
})

test('a built-in command never starts again after the window has changed', async (t) => {
  const { session, world, play, questions } = start(t, { config: { mode: 'local' } })
  world.during = (a) => {
    if (a.text === 'Ann' && world.front === 'Editor') world.front = 'Chat'
  }
  session.submit('click "Name" then type "Ann" then press tab')
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(world.done, ['点击 (5, 5)', '输入 “Ann”', '按下 tab'])
  assert.deepEqual(questions(), [['输入 “Ann”', reasons.window]])
})

test('an AI app looks again when the window has changed since its picture', async (t) => {
  const { session, world, send } = start(t)
  session.trust('Claude Code')
  session.looked()
  world.front = 'Chat'
  for (const step of [click(1), type('Ann'), key('tab')]) assert.deepEqual(await send([step]), [again, 0, []])
  session.looked()
  assert.deepEqual(await send([click(1), type('Ann')]), ['done', 2, []])
  // It changes while FreeDive checks the place.
  world.during = () => void (world.front = 'Mail')
  assert.deepEqual(await send([click(1)]), [again, 0, []])
  // Only what comes up right after a click counts as opened by it.
  world.during = null
  session.looked()
  assert.deepEqual(await send([click(1), { name: 'scroll', dy: 100 }]), ['done', 2, []])
  world.front = 'Chat'
  assert.deepEqual(await send([type('Ann')]), [again, 0, []])
})

test('a bare position is only good for the window in the picture', async (t) => {
  const { session, world, send } = start(t)
  session.trust('Claude Code')
  session.looked()
  world.after = (a) => {
    if (a.x === 1 || a.x === 5) world.front += '+'
  }
  // The first click has opened a window that the AI app has not seen yet.
  assert.deepEqual(await send([click(1), click(2)]), [again, 1, []])
  session.looked()
  assert.deepEqual(await send([click(1)]), ['done', 1, []])
  assert.deepEqual(await send([click(2)]), [again, 0, []])
  // A name is looked up there, and typing goes on where the click has led.
  session.looked()
  assert.deepEqual(await send('click "File" then click "Save" then type "Ann"'), ['done', 3, []])
})

test('where the user has gone in the meantime, the next step asks', async (t) => {
  const { session, world, send } = start(t)
  const other = (text) => [[text, reasons.window]]
  session.trust('Claude Code')
  session.looked()
  world.front = world.users = 'Chat'
  assert.deepEqual(await send([click(1)]), ['done', 1, other('点击 (1, 1)')])
  // The yes counts for this window.
  assert.deepEqual(await send([click(2), type('Ann')]), ['done', 2, []])
  // A look is no yes.
  world.front = world.users = 'Notes'
  session.looked()
  assert.deepEqual(await send([type('Ann'), key('tab')]), ['done', 2, other('输入 “Ann”')])
  world.front = world.users = 'Terminal'
  session.looked()
  assert.deepEqual(await send([click(1)], { answer: ({ id }) => session.review(id, false) }), [
    'idle',
    0,
    other('点击 (1, 1)'),
  ])
  // After a look there, nothing counts as opened by the click before it.
  session.trust('Claude Code')
  world.users = null
  session.looked()
  await send([click(1)])
  world.front = world.users = 'Notes'
  session.looked()
  world.front = 'Mail'
  assert.deepEqual(await send([type('Ann')]), [again, 0, []])
})

test('the window of the user asks too when a step before could have opened one', async (t) => {
  const own = plans([click(1), type('Ann')])
  const { session, world, play, send, questions } = start(t, own)
  world.after = (a) => {
    if (a.name === 'click') world.front = world.users = 'Chat'
  }
  session.submit('Fill in the name')
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(world.done, ['点击 (1, 1)'])
  world.front = 'Editor'
  world.users = null
  session.trust('Claude Code')
  session.looked()
  assert.deepEqual(await send([click(1), type('Ann')]), ['done', 2, [['输入 “Ann”', reasons.window]]])
  assert.deepEqual(questions().length, 1)
})

test('text that would replace everything asks first', async (t) => {
  const { session, world, send } = start(t)
  session.trust('Claude Code')
  const all = key('primary+a')
  const why = (text) => [[text, reasons.replace]]
  assert.deepEqual(await send([all, type('Ann')]), ['done', 2, why('输入 “Ann”')])
  assert.deepEqual(await send([all, key('tab')]), ['done', 2, why('按下 tab')])
  assert.deepEqual(await send([all, key('primary+b'), key('shift+tab')]), ['done', 3, why('按下 shift+tab')])
  assert.deepEqual(await send([all, { ...click(1), name: 'rightClick' }, key('escape'), type('Ann')]), [
    'done',
    4,
    why('输入 “Ann”'),
  ])
  // Also from one task to the next, but not after a click or an arrow has let go of it.
  assert.deepEqual(await send([all]), ['done', 1, []])
  session.forget()
  session.trust('Claude Code')
  assert.deepEqual(await send([{ name: 'scroll', dy: 100 }, type('Ann')]), ['done', 2, why('输入 “Ann”')])
  assert.deepEqual(await send([all, key('right'), type('Ann')]), ['done', 3, []])
  assert.deepEqual(await send([all, click(1), type('Ann')]), ['done', 3, []])
  assert.equal(world.asked.length, 0)
})

test('the free AI asks before it writes over words that it has selected', async (t) => {
  const drag = { name: 'drag', x: 1, y: 1, x2: 9, y2: 1 }
  const twice = { ...click(1), name: 'doubleClick' }
  const rounds = [[twice], [type('Ann')], [drag], [type('Ben')], [click(1), type('Eve')]]
  const { session, play, questions } = start(t, { ...plans(...rounds), config: { modelSlot: 'own' } })
  session.submit('Correct the names')
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(questions(), [
    ['输入 “Ann”', reasons.over],
    ['输入 “Ben”', reasons.over],
  ])
})

test('a password field that appears while text is typed stops the typing', async (t) => {
  const { session, world, send } = start(t)
  session.trust('Claude Code')
  world.after = () => void (world.secure = true)
  assert.deepEqual(await send([click(1), type('Ann')]), ['出现了密码框，已停止输入', 1, []])
})

test('nothing runs before the whole sentence has been said', async (t) => {
  const own = plans([click(1)])
  const { session, world, pass, play } = start(t, own)
  const said = Promise.withResolvers()
  const flow = { hold: false, waited: 0, whole: () => (flow.waited++, said.promise), wait: async () => {} }
  session.submit('Open the settings', { voice: true, flow })
  await pass(5000)
  assert.equal(flow.waited, 1)
  assert.deepEqual([world.looks, world.done], [[], []])
  said.resolve()
  await pass(2000)
  assert.deepEqual(world.done, ['点击 (1, 1)'])
  session.stop()
  await play()
})

test('hands-free, a risky step still needs the word from the pill', async (t) => {
  const { session, world, send } = start(t, { config: { handsFree: true } })
  world.risks['点击 (2, 1)'] = reasons.send
  assert.deepEqual(await send([click(1), click(2)]), [
    'done',
    2,
    [
      ['点击 (1, 1)', reasons.start],
      ['点击 (2, 1)', reasons.send],
    ],
  ])
  assert.deepEqual(
    world.asked.map(({ risky }) => risky),
    [true, true],
  )
  assert.equal(session.config.onlyRisky, true)
})

test('two AIs still have to agree on the place of a click', async (t) => {
  for (const agree of [true, false]) {
    const own = plans([click(1)])
    const { session, world, play, pass, questions } = start(t, {
      config: { brain: 'dual' },
      async plan(task, signal) {
        const steps = await own.plan(task, signal)
        task.setReviewer(() => (agree ? Promise.resolve() : Promise.reject(Error('两次定位不一致，已取消点击'))))
        return steps
      },
    })
    session.submit('Open the settings')
    assert.equal((await play()).phase, agree ? 'done' : 'error')
    assert.deepEqual(world.done, agree ? ['点击 (1, 1)'] : [])
    assert.deepEqual(questions(), [])
    await pass(1)
    t.mock.reset()
    t.mock.timers.reset()
  }
})

// The promise: sending, deleting, paying, passwords and what FreeDive cannot read ask every
// time. This runs the real check of the steps on a screen that is drawn here.
test('it never sends, deletes, pays or types a password without asking', async (t) => {
  const screen = { 1: 'Name', 2: 'Send', 3: 'Delete', 4: 'Buy now', 5: 'Pages', 6: 'Password' }
  const icon = [[232, 72, 16, 16, 60]]
  const words = new Map()
  const at = { x: 1 }
  const check = createStepCheck({
    ready: () => true,
    place: (a) => a,
    pointer: () => at,
    closeUps: async (points) =>
      points.map(({ x }) => {
        const text = screen[x]
        const picture = drawing(text ? [[160, 60, 160, 40, 90], ...letters(text, 200, 75, 255)] : icon)
        words.set(picture, reader(picture, text ? [box(text, 200, 75)] : []))
        return picture
      }),
    screenWords: async () => [screen[at.x] ?? ''],
    read: (bytes, picture) => words.get(picture)(bytes),
    secure: () => false,
  })
  const { session, world, send } = start(t, check)
  session.trust('Claude Code')
  world.after = (a) => {
    if (a.name === 'click') at.x = a.x
  }
  const sent = await send([click(1), type('Ann'), click(2), click(3), click(4), click(5), click(6), type('hunter two')])
  assert.deepEqual(sent, [
    'done',
    8,
    [
      ['点击 (2, 1)', reasons.send],
      ['点击 (3, 1)', reasons.delete],
      ['点击 (4, 1)', reasons.pay],
      ['点击 (6, 1)', reasons.secret],
      ['输入 “hunter two”', reasons.secret],
    ],
  ])
  at.x = 5
  assert.deepEqual(await send([key('tab'), key('enter'), key('space'), key('delete'), click(7), key('y')]), [
    'done',
    6,
    [
      ['按下 enter', reasons.key],
      ['按下 space', reasons.key],
      ['按下 delete', reasons.key],
      ['点击 (7, 1)', reasons.unknown],
      ['按下 y', reasons.key],
    ],
  ])
  assert.deepEqual(await send([{ name: 'drag', x: 1, y: 1, x2: 5, y2: 5 }, type('sk-abcdefghijklmnop')]), [
    'done',
    2,
    [
      ['拖动 (1, 1) → (5, 5)', reasons.drag],
      ['输入 “sk-abcdefghijklmnop”', reasons.secret],
    ],
  ])
})
