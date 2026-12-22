import assert from 'node:assert/strict'
import test from 'node:test'
import { createJobs } from '../desktop/jobs.mjs'
import { Session } from '../src/session.mjs'

const SCROLL = [{ name: 'scroll', dy: 100 }]
const CLICK = [{ name: 'click', x: 10, y: 10 }]

// The real session with a screen that does nothing, wired like desktop/main.mjs.
function desktop({ perform = async () => {}, config = {} } = {}) {
  const jobs = createJobs()
  const states = []
  const session = new Session({ perform, plan: async () => [] }, (state) =>
    states.push({ phase: state.phase, agent: jobs.follow(state, session.task) }),
  )
  session.config = { ...session.config, desktop: true, countdown: false, ...config }
  const send = (list, agent = 'Claude Code', goal = 'Test') => jobs.begin(agent, goal, () => session.submitActions(list))
  const ended = async () => {
    for (let i = 0; i < 200 && !jobs.view().outcome; i++) await new Promise((r) => setTimeout(r, 5))
    return jobs.view()
  }
  return { jobs, session, states, send, ended }
}
const stuck = (_a, _config, signal) =>
  new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))

test('the steps of an AI app are followed to their end, with its name', async () => {
  const { jobs, session, states, send, ended } = desktop()
  assert.equal(jobs.view(), null)
  assert.equal(jobs.unfinished(1), false)
  const first = send(SCROLL, 'Claude Code', 'x'.repeat(300))
  assert.equal(first.id, 1)
  assert.equal(first.outcome, '')
  assert.equal(first.goal.length, 200)
  assert.equal(jobs.unfinished(1), true)
  assert.equal((await ended()).outcome, 'done')
  assert.equal(jobs.unfinished(1), false)
  assert.deepEqual(new Set(states.map((s) => s.agent)), new Set(['Claude Code']))

  // What the user does later has no name and leaves the result alone.
  states.length = 0
  session.config.mode = 'local'
  session.submit('scroll down')
  assert.deepEqual(new Set(states.map((s) => s.agent)), new Set(['']))
  assert.equal(jobs.view().outcome, 'done')
  assert.equal(send(SCROLL).id, 2)
})

test('a click waits for the user, who can say yes or no', async () => {
  const { jobs, session, send, ended } = desktop()
  assert.deepEqual([send(CLICK).phase, jobs.view().outcome], ['review', ''])
  session.review(session.state.id, true)
  assert.equal((await ended()).outcome, 'done')
  send(CLICK)
  session.review(session.state.id, false)
  assert.equal(jobs.view().outcome, 'refused')
})

test('stop, a moved mouse and a failed step end differently', async () => {
  const stopped = desktop({ perform: stuck })
  stopped.send(SCROLL)
  stopped.session.stop()
  assert.equal(stopped.jobs.view().outcome, 'stopped')

  const escaped = desktop({ perform: stuck })
  escaped.send(SCROLL)
  escaped.session.escape()
  assert.equal(escaped.jobs.view().outcome, 'stopped')

  const taken = desktop({ perform: stuck })
  taken.send(SCROLL)
  taken.session.takeOver()
  assert.equal(taken.jobs.view().outcome, 'taken_over')
  taken.session.resume()
  assert.equal(taken.jobs.view().outcome, 'taken_over')

  const failed = desktop({
    perform: async () => {
      throw Error('No such window')
    },
  })
  failed.send(SCROLL)
  const { outcome, text } = await failed.ended()
  assert.deepEqual([outcome, text], ['failed', 'No such window'])
})

test('something new replaces the steps of an AI app, but a refused request does not', async () => {
  const { jobs, session, states, send } = desktop({ perform: stuck, config: { mode: 'local' } })
  send(SCROLL)
  // Too many actions: the session throws before it touches the running steps.
  assert.throws(() => send(Array(9).fill(SCROLL[0]), 'Other'))
  assert.deepEqual([jobs.view().id, jobs.view().outcome], [1, ''])

  states.length = 0
  session.submit('scroll up')
  assert.equal(jobs.view().outcome, 'replaced')
  assert.ok(states.every((s) => s.agent === ''))

  // The next steps have a number of their own.
  const next = send(SCROLL, 'Cursor')
  assert.equal(jobs.unfinished(next.id), true)
  assert.equal(states.at(-1).agent, 'Cursor')
  const last = send(CLICK, 'Codex')
  assert.notEqual(last.id, next.id)
  assert.equal(jobs.unfinished(next.id), false)
  session.stop()
})
