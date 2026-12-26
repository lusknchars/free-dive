import test from 'node:test'
import assert from 'node:assert/strict'
import { createStepCheck } from '../desktop/step-check.mjs'
import { because, describe, ocrTarget } from '../src/actions.mjs'
import { ownRisk, reasons } from '../src/risk.mjs'
import { Session } from '../src/session.mjs'
import { clock } from './clock.mjs'
import { box, drawing, letters, reader } from './drawing.mjs'

// Hands-free: the user says what to do, and FreeDive does it. The names of the buttons are
// drawn on a screen, and the real check reads them there. `world` changes meanwhile.
function start(t, { config = {}, ...host } = {}) {
  const pass = clock(t)
  const world = { front: 'Terminal', words: [], done: [], asked: [], secure: false }
  let read
  const check = createStepCheck({
    ready: () => world.blind !== true,
    place: ({ x, y }) => ({ x, y }),
    pointer: () => null,
    closeUps: async (points) =>
      points.map(() => {
        const picture = drawing([[160, 60, 160, 40, 90], ...letters(world.name, 200, 75, 255)])
        read = reader(picture, [box(world.name, 200, 75)])
        return picture
      }),
    screenWords: async () => world.words,
    read: (bytes) => read(bytes),
    secure: () => world.secure,
  })
  const session = new Session(
    {
      focusToken: () => world.front,
      secureField: () => world.secure,
      locate: async ({ gesture, label }) => {
        world.name = label
        return { name: gesture, x: 5, y: 5, review: 'OCR · ' + label, [ocrTarget]: label }
      },
      spokenRisk: check.spokenRisk.bind(check),
      stepRisk: check.stepRisk.bind(check),
      risky: (a) => !!ownRisk(a),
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
  )
  session.config = {
    ...session.config,
    desktop: true,
    mode: 'local',
    localOcr: true,
    speed: 'fast',
    handsFree: true,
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
  async function say(text) {
    world.done.length = world.asked.length = 0
    session.submit(text, { voice: true })
    const state = await play()
    return { phase: state.phase, done: [...world.done], asked: world.asked.map((o) => o.review) }
  }
  return { session, world, play, say, pass }
}

test('a built-in command that the user has said needs no second yes', async (t) => {
  const { say } = start(t)
  assert.deepEqual(await say('type npm test, then press enter'), {
    phase: 'done',
    done: ['输入 “npm test”', '按下 enter'],
    asked: [],
  })
  assert.deepEqual((await say('scroll down')).asked, [])
  assert.deepEqual((await say('save the file')).asked, [])
  assert.deepEqual(await say('click on the Explorer button'), { phase: 'done', done: ['点击 (5, 5)'], asked: [] })
})

test('without the switch, or typed instead of spoken, every step asks as before', async (t) => {
  for (const [config, voice] of [
    [{ handsFree: false }, true],
    [{}, false],
  ]) {
    const { session, world, play } = start(t, { config })
    session.submit('type npm test, then press enter', { voice })
    assert.equal((await play()).phase, 'done')
    assert.equal(world.asked.length, 2)
    // Only hands-free there is more to a question than a yes.
    assert.equal(world.asked.some((o) => 'risky' in o), config.handsFree !== false && !!ownRisk({ name: 'key', key: 'enter' }))
    t.mock.reset()
    t.mock.timers.reset()
  }
})

test('what sends, deletes or changes a lot asks, and says why', async (t) => {
  const { world, say } = start(t)
  for (const [text, why, before = []] of [
    ['click Send', reasons.send],
    ['click Delete', reasons.delete],
    ['click Buy', reasons.pay],
    ['press delete', reasons.key],
    ['press backspace', reasons.key],
    ['type git push, then press enter', reasons.send, ['输入 “git push”']],
    ['type rm -rf build, then press enter', reasons.delete, ['输入 “rm -rf build”']],
  ]) {
    const { phase, done, asked } = await say(text)
    assert.equal(phase, 'done', text)
    assert.deepEqual(asked, [why], text)
    assert.equal(world.asked[0].risky, true, text)
    assert.equal(done.length, before.length + 1, text)
  }
})

test('Enter counts for the whole line, however many commands have typed it', async (t) => {
  const { say } = start(t)
  assert.deepEqual((await say('type git push origin')).asked, [])
  assert.deepEqual((await say('type /main')).asked, [])
  assert.deepEqual((await say('press enter')).asked, [reasons.send])
  // That line is gone.
  assert.deepEqual((await say('press enter')).asked, [])
  // What FreeDive has just typed can be corrected.
  await say('type git push')
  assert.deepEqual((await say('press backspace')).asked, [])
})

test('a password, a risky question on the screen and a screen that cannot be read ask', async (t) => {
  const { world, say } = start(t)
  world.secure = true
  assert.deepEqual((await say('type hello')).asked, [reasons.secret])
  world.secure = false
  world.words = ['Delete 5 files?', 'Cancel', 'Delete']
  assert.deepEqual((await say('press enter')).asked, [reasons.confirm])
  // The user has read the question, and has named the button that does nothing.
  assert.deepEqual((await say('click Cancel')).asked, [])
  world.words = []
  world.blind = true
  assert.deepEqual((await say('press enter')).asked, [reasons.unknown])
  assert.deepEqual((await say('click 500,500')).asked, [reasons.unknown])
  // Keys that only move, and words, need no look.
  assert.deepEqual((await say('press tab')).asked, [])
  assert.deepEqual((await say('type hello')).asked, [])
})

test('no ends the task, and nothing after it happens', async (t) => {
  const { session, world, play } = start(t)
  session.submit('type git push, then press enter', { voice: true })
  assert.equal((await play((state) => session.review(state.id, false))).phase, 'idle')
  assert.deepEqual(world.done, ['输入 “git push”'])
})

test('another window that comes to the front by itself asks before it gets the words', async (t) => {
  const { world, say } = start(t)
  world.after = (a) => {
    if (a.name === 'type') world.front = 'Mail'
    delete world.after
  }
  const { asked } = await say('type hello; type world')
  assert.equal(asked.length, 1)
})

test('switching it off works at once, and after a break the rest asks', async (t) => {
  const { session, world, play } = start(t)
  world.after = () => session.setHandsFree(false)
  session.submit('type hello, then type world', { voice: true })
  assert.equal((await play()).phase, 'done')
  assert.equal(world.asked.length, 1)
  session.setHandsFree(true)
  world.asked.length = 0
  world.after = () => session.takeOver()
  session.submit('scroll down; scroll up; scroll down', { voice: true })
  assert.equal((await play()).phase, 'paused')
  assert.equal(world.asked.length, 0)
  delete world.after
  session.resume()
  await play()
  assert.ok(['done', 'idle'].includes(session.state.phase))
})

test('what a model or an AI app plans always asks', async (t) => {
  const plan = async ({ observe, rounds }) => {
    observe({ hash: 'screen ' + rounds })
    return [rounds === 1 ? { name: 'type', text: 'hello' } : { name: 'done', text: 'ok' }]
  }
  const { session, world, play } = start(t, { config: { mode: 'vision' }, plan })
  session.submit('write a greeting', { voice: true })
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(world.asked.map((o) => !!o.risky), [false])
  world.asked.length = 0
  session.submitActions([{ name: 'type', text: 'hello' }])
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(world.asked.map((o) => !!o.risky), [true])
})

test('a step that FreeDive adds itself says why, and is no riskier for that', async (t) => {
  const why = '上一步没有做对，先撤回'
  const plan = async ({ observe, rounds }) => {
    observe({ hash: 'screen ' + rounds })
    return [rounds === 1 ? { name: 'key', key: 'primary+z', [because]: why } : { name: 'done', text: 'ok' }]
  }
  const { session, world, play } = start(t, { config: { mode: 'vision' }, plan })
  session.submit('write a greeting', { voice: true })
  assert.equal((await play()).phase, 'done')
  assert.deepEqual(world.asked.map((o) => [o.review, !!o.risky]), [[why, false]])
})

test('with a model, spoken typing and keys still run on this computer', async (t) => {
  let plans = 0
  const plan = async () => (plans++, [{ name: 'done', text: 'ok' }])
  const { say } = start(t, { config: { mode: 'vision' }, plan })
  assert.deepEqual(await say('type npm test and press enter'), {
    phase: 'done',
    done: ['输入 “npm test”', '按下 enter'],
    asked: [],
  })
  assert.equal(plans, 0)
  for (const text of ['type a short reply', 'click the blue button', 'type hello if the page is open']) await say(text)
  assert.equal(plans, 3)
})

test('with the free AI of this computer, only a wish in free words asks for each step', async (t) => {
  const steps = [{ name: 'click', x: 1, y: 1 }, { name: 'type', text: 'milk' }, { name: 'key', key: 'enter' }]
  const plan = async ({ observe, rounds }) => {
    observe({ hash: 'screen ' + rounds })
    return [steps[rounds - 1] ?? { name: 'done', text: 'ok' }]
  }
  const { world, say } = start(t, { config: { mode: 'vision', modelSlot: 'own' }, plan })
  assert.deepEqual(await say('click Save'), { phase: 'done', done: ['点击 (5, 5)'], asked: [] })
  assert.deepEqual((await say('click Send')).asked, [reasons.send])
  assert.equal((await say('put milk on my list')).done.length, 3)
  // A yes is enough for the usual steps. An Enter could send something and needs the word too.
  assert.deepEqual(world.asked.map((o) => !!o.risky), [false, false, true])
})

