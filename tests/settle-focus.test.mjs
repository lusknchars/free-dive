import test from 'node:test'
import assert from 'node:assert/strict'
import { Session } from '../src/session.mjs'
import { settleFocus } from '../src/actions.mjs'

// A fake clock: each wait advances time and may change the focused window.
function clock(changes) {
  let t = 0
  return {
    now: () => t,
    wait: async (ms, signal) => {
      signal.throwIfAborted()
      t += ms
    },
    read: () => changes.findLast(([at]) => at <= t)?.[1],
  }
}

test('focus settles on a dialog that opens a moment after a shortcut', async () => {
  const c = clock([[0, 'writer'], [200, 'save dialog']])
  assert.equal(await settleFocus(c.read, new AbortController().signal, c), 'save dialog')
  assert.ok(c.now() >= 700 && c.now() < 800)
})

test('an unchanged window waits only the quiet period, a busy one only the limit', async () => {
  const calm = clock([[0, 'writer']])
  assert.equal(await settleFocus(calm.read, new AbortController().signal, calm), 'writer')
  assert.equal(calm.now(), 520)
  const flapping = clock(Array.from({ length: 80 }, (_, i) => [i * 40, i % 2 ? 'a' : 'b']))
  await settleFocus(flapping.read, new AbortController().signal, flapping)
  assert.equal(flapping.now(), 2000)
  const stopped = new AbortController()
  stopped.abort()
  await assert.rejects(settleFocus(calm.read, stopped.signal, calm))
})

test('a spoken shortcut, file name and Enter reach the dialog the shortcut opened', async () => {
  let focused = 'writer'
  const actions = []
  const session = new Session(
    {
      focusToken: () => focused,
      perform(a) {
        actions.push([a.name, a.key ?? a.text, focused])
        // The Save dialog takes the focus a little after the key.
        if (a.key === 'primary+s') setTimeout(() => (focused = 'save dialog'), 150)
        if (a.key === 'enter') focused = 'writer'
      },
    },
    () => {},
  )
  Object.assign(session.config, { desktop: true })
  const work = session.submit('press control s then type rooftop party then press enter')
  for (let i = 0; i < 3; i++) {
    while (session.state.phase !== 'review') await new Promise((resolve) => setTimeout(resolve, 20))
    session.review(session.state.id, true)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  await work
  assert.equal(session.state.phase, 'done')
  assert.deepEqual(actions, [
    ['key', 'primary+s', 'writer'],
    ['type', 'rooftop party', 'save dialog'],
    ['key', 'enter', 'save dialog'],
  ])
})

test('a window change after approval still cancels the input', async () => {
  let focused = 'writer'
  const actions = []
  const session = new Session(
    {
      focusToken: () => focused,
      perform: (a) => actions.push(a.name),
    },
    () => {},
  )
  Object.assign(session.config, { desktop: true })
  const work = session.submit('type rooftop party')
  assert.equal(session.state.phase, 'review')
  focused = 'other'
  session.review(session.state.id, true)
  await work
  assert.equal(session.state.phase, 'error')
  assert.deepEqual(actions, [])
})
