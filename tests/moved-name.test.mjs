import assert from 'node:assert/strict'
import test from 'node:test'
import { describe, ocrTarget, TargetMoved } from '../src/actions.mjs'
import { reasons } from '../src/risk.mjs'
import { Session } from '../src/session.mjs'
import { clock } from './clock.mjs'

const moved = '目标已移动，已取消点击，请重新下令'

// A menu that is still opening. Each look finds a name 10 further down, and right before the
// press the name has moved on, as often as `slips` says. Nothing is pressed then.
function start(t, config = {}) {
  const pass = clock(t)
  const world = { slips: {}, looks: 0, risks: {}, checked: [], asked: [], done: [] }
  const risk = async (a) => (world.checked.push(a.y), world.risks[a.y] ?? '')
  const session = new Session(
    {
      focusToken: () => 'Editor',
      async locate({ gesture, label }) {
        world.looks++
        world.looking?.()
        return { name: gesture, x: 5, y: world.looks * 10, [ocrTarget]: label }
      },
      survey: async (_a, steps) => ({ risks: steps.map(() => ''), names: steps.map(() => ''), seen: new Map() }),
      stepRisk: risk,
      spokenRisk: risk,
      async perform(a, _cfg, _signal, guard) {
        guard()
        world.during?.()
        if (world.slips[a[ocrTarget]]-- > 0) throw new TargetMoved(moved)
        world.done.push(describe(a))
      },
    },
    (state) => {
      if (state.phase === 'review') world.asked.push([state.text, state.review])
    },
  )
  session.config = { ...session.config, desktop: true, mode: 'local', localOcr: true, speed: 'fast', ...config }
  // Says yes to the first `yes` questions and no to the next one: [phase or error, looks for a name].
  async function run(start, yes = Infinity) {
    Object.assign(world, { looks: 0, checked: [], asked: [], done: [] })
    start(session)
    for (let i = 0; i < 1000 && session.controller; i++) {
      await pass(10)
      if (session.state.phase === 'review') session.review(session.state.id, yes-- > 0)
    }
    const { phase, text } = session.state
    return [phase === 'error' ? text : phase, world.looks]
  }
  const command = (text, yes) => run(() => session.submit(text), yes)
  return { session, world, run, command }
}

test('a name that has moved right before the click is looked for again', async (t) => {
  const { session, world, run, command } = start(t, { onlyRisky: true })
  world.slips = { File: 1 }
  assert.deepEqual(await command('click "File" then click "Save As"'), ['done', 3])
  assert.deepEqual(world.done, ['点击 (5, 20)', '点击 (5, 30)'])
  assert.deepEqual(world.asked, [])
  // What is at the new place decides whether FreeDive asks.
  assert.deepEqual(world.checked, [10, 20, 30])
  world.slips = { File: 1 }
  world.risks[20] = reasons.delete
  assert.deepEqual(await command('click "File"'), ['done', 2])
  assert.deepEqual(world.asked, [['点击 “File”', reasons.delete]])
  // The same for an AI app.
  world.risks = {}
  world.slips = { File: 1 }
  session.trust('Claude Code')
  assert.deepEqual(await run(() => session.submitLocalCommand('click "File"', 'Claude Code')), ['done', 2])
  assert.deepEqual(world.asked, [])
})

test('it ends when the name keeps moving, and each name gets its own tries', async (t) => {
  const { world, command } = start(t, { onlyRisky: true })
  world.slips = { File: 2, 'Save As': 2 }
  assert.deepEqual(await command('click "File" then click "Save As"'), ['done', 6])
  world.slips = { File: 3 }
  assert.deepEqual(await command('click "File" then click "Save As"'), [moved, 3])
  assert.deepEqual(world.done, [])
})

test('a yes counts only for the place that was shown', async (t) => {
  const { world, command } = start(t)
  const twice = [
    ['点击 “File”', ''],
    ['点击 “File”', reasons.moved],
  ]
  world.slips = { File: 1 }
  assert.deepEqual(await command('click "File"'), ['done', 2])
  assert.deepEqual(world.asked, twice)
  assert.deepEqual(world.done, ['点击 (5, 20)'])
  world.slips = { File: 1 }
  assert.deepEqual(await command('click "File"', 1), ['idle', 2])
  assert.deepEqual(world.asked, twice)
  assert.deepEqual(world.done, [])
  world.slips = { File: 2 }
  assert.deepEqual(await command('click "File" then click "Save As"'), ['done', 4])
  assert.deepEqual(world.asked, [...twice, twice[1], ['点击 “Save As”', '']])
})

test('with the switch on, a step that has asked asks again at the new place', async (t) => {
  const { world, command } = start(t, { onlyRisky: true })
  world.risks[10] = reasons.send
  for (const [risk, why] of [['', reasons.moved], [reasons.send, reasons.send]]) {
    world.risks[20] = risk
    world.slips = { Send: 1 }
    assert.deepEqual(await command('click "Send"'), ['done', 2])
    assert.deepEqual(world.asked, [
      ['点击 “Send”', reasons.send],
      ['点击 “Send”', why],
    ])
  }
})

test('a yes for a list covers its names wherever they are, except the one that was shown', async (t) => {
  const { world, command } = start(t, { approveList: true })
  world.slips = { File: 1, 'Save As': 2 }
  assert.deepEqual(await command('click "File" then click "Save As" then scroll down'), ['done', 5])
  assert.deepEqual(world.asked, [
    ['执行这 3 步？', ''],
    ['点击 “File”', reasons.moved],
  ])
  assert.deepEqual(world.done, ['点击 (5, 20)', '点击 (5, 50)', '向下滚动'])
})

test('a spoken command looks for its name again without a question', async (t) => {
  const { world, run } = start(t, { handsFree: true })
  world.slips = { File: 1 }
  assert.deepEqual(await run((session) => session.submit('click on the File menu', { voice: true })), ['done', 2])
  assert.deepEqual([world.asked, world.done], [[], ['点击 (5, 20)']])
})

test('a person who takes over before the second try can let FreeDive go on', async (t) => {
  const { session, world, run, command } = start(t, { onlyRisky: true })
  world.slips = { File: 1 }
  world.looking = () => world.looks === 2 && session.takeOver()
  assert.deepEqual(await command('click "File" then scroll down'), ['paused', 2])
  assert.deepEqual(world.done, [])
  world.looking = null
  assert.deepEqual(await run(() => session.resume()), ['done', 1])
  assert.deepEqual(world.done, ['点击 (5, 10)', '向下滚动'])
})

test('a place without a name gets no second try, nor does a step after a stop', async (t) => {
  const { session, world, run, command } = start(t, { onlyRisky: true })
  session.trust('Claude Code')
  const click = { name: 'click', x: 5, y: 5 }
  world.slips = { undefined: 1 }
  assert.deepEqual(await run(() => session.submitActions([click], 'Test', 'Claude Code')), [moved, 0])
  for (const end of ['stop', 'takeOver']) {
    world.slips = { File: 1 }
    world.during = () => session[end]()
    assert.deepEqual((await command('click "File"')).at(-1), 1, end)
    assert.deepEqual([world.asked, world.done], [[], []], end)
  }
})
