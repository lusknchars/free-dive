import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { visualEvidence } from '../desktop/capture.mjs'
import { keyboardSides, lastLooks, watchPlanning } from '../desktop/planning-watch.mjs'
import { PlanningTurn, StalePlan } from '../src/planning-turn.mjs'
import { defaults, Session } from '../src/session.mjs'

function picture(kind = 'base', width = 160) {
  const height = 100
  const bitmap = Buffer.alloc(width * height * 4, 255)
  for (let y = 0; y < height; ++y) {
    for (let x = 0; x < width; ++x) {
      const ink = !/covered|word/.test(kind) && Math.abs(x - 80) <= 4 && Math.abs(y - 50) <= 2
      const clock = kind === 'clock' && x < 8 && y < 5
      const modal = kind === 'modal' && x > 20 && x < 140 && y > 22 && y < 80
      const letters = kind.startsWith('word') && x > 68 && x < 81 && x % 2 && y > 46 && y < 54
      const cursor = kind === 'word with cursor' && x === 83 && y > 44 && y < 57
      const ring = kind === 'preview' && Math.abs(Math.hypot(x - 80, y - 50) - 5) < 1
      // Another mail with its buttons in the same place.
      const mail = kind === 'other mail' && y < 40 && x > 8 && x < 152 && y % 4 < 2
      const value = ink || clock || modal || letters || cursor || ring || mail ? 24 : 240
      bitmap.fill(value, (y * width + x) * 4, (y * width + x) * 4 + 3)
    }
  }
  const source = { getSize: () => ({ width, height }), toBitmap: () => bitmap, isEmpty: () => false }
  return visualEvidence({ createFromDataURL: () => source }, 'frame')
}

const click = { name: 'click', x: 500, y: 500 }
const base = picture()
const stable = {
  initialFocus: 'window',
  focus: () => 'window',
  baseline: base,
  action: () => click,
  signal: new AbortController().signal,
  evidence: (f) => f,
  intervalMs: 10,
  blinkMs: 60,
}

test('noise at the edge is ignored, but a new dialog, target occlusion, missing pixels or resize revokes once', async () => {
  for (const [frame, reason] of [
    [picture('modal'), 'body'],
    [picture('covered'), 'target'],
    [picture('base', 200), 'display'],
    [null, 'capture'],
  ]) {
    const events = []
    let next = picture('clock')
    const watcher = watchPlanning({ ...stable, read: async () => next, invalidate: (r) => events.push(r) })
    await watcher.check()
    assert.deepEqual(events, [])
    next = frame
    await watcher.check()
    await watcher.check()
    assert.deepEqual(events, [reason])
  }
})

test('a text cursor that blinks at the place of the click does not end the plan', async () => {
  for (const [seen, now] of [
    ['word', 'word with cursor'],
    ['word with cursor', 'word'],
  ]) {
    const events = []
    let looks = 0
    const watcher = watchPlanning({
      ...stable,
      baseline: picture(seen),
      read: async () => picture(++looks < 4 ? now : seen),
      invalidate: (r) => events.push(r),
    })
    await watcher.check()
    watcher.stop()
    assert(looks > 3)
    assert.deepEqual(events, [])
  }
})

test('on a slow computer two looks at the text cursor are not enough to end the plan', async () => {
  const events = []
  let looks = 0
  const watcher = watchPlanning({
    ...stable,
    baseline: picture('word'),
    read: async () => {
      await new Promise((resolve) => setTimeout(resolve, 70))
      return picture(++looks < 4 ? 'word with cursor' : 'word')
    },
    invalidate: (r) => events.push(r),
  })
  await watcher.check()
  watcher.stop()
  assert(looks > 3)
  assert.deepEqual(events, [])
})

test('the final check acquires after an earlier in-flight sample and evaluates the newly known target', async () => {
  let target,
    calls = 0,
    busy = false
  const events = []
  const first = Promise.withResolvers()
  const watcher = watchPlanning({
    ...stable,
    action: () => target,
    invalidate: (r) => events.push(r),
    async read() {
      assert(!busy)
      busy = true
      const frame = ++calls === 1 ? await first.promise : picture('covered')
      busy = false
      return frame
    },
  })
  const inFlight = watcher.check()
  target = click
  const final = watcher.check()
  first.resolve(base)
  await Promise.all([inFlight, final])
  assert(calls > 2)
  assert.deepEqual(events, ['target'])
})

test('a stopped watcher can never invalidate the next plan even when capture ignores cancellation', async () => {
  const read = Promise.withResolvers(),
    events = []
  const controller = new AbortController()
  let child
  const watcher = watchPlanning({
    ...stable,
    signal: controller.signal,
    invalidate: (r) => events.push(r),
    read(signal) {
      child = signal
      return read.promise
    },
  })
  const sampling = watcher.check()
  controller.abort()
  assert(child.aborted)
  read.resolve(picture('modal'))
  await sampling
  assert.deepEqual(events, [])
})

test(
  'a real sampler invalidates during inference and schedules a new plan before a delayed old reply',
  { timeout: 5000 },
  async () => {
    let active = base,
      captures = 0,
      plans = 0
    const never = Promise.withResolvers()
    const inputs = []
    const session = new Session(
      {
        focusToken: stable.focus,
        watchPlanning(options) {
          return watchPlanning({
            ...stable,
            ...options,
            baseline: active,
            read: async () => {
              captures++
              return active
            },
          })
        },
        async plan(task, signal) {
          task.watchFrame('screen')
          if (++plans === 1) {
            const result = await never.promise
            signal.throwIfAborted()
            return result
          }
          return [{ name: 'done', text: 'Dialog visible' }]
        },
        perform: (a) => inputs.push(a),
      },
      () => {},
    )
    session.config = { ...defaults, desktop: true, mode: 'vision', quick: false }
    // A busy computer can take longer for each of these.
    const until = async (isSo) => {
      for (let i = 0; i < 150 && !isSo(); i++) await sleep(10)
    }
    const job = session.submit('Describe the current page')
    await until(() => captures > 0)
    assert(captures > 0)
    active = picture('modal')
    await until(() => plans === 2)
    assert.equal(plans, 2)
    never.resolve([click])
    await job
    assert.equal(session.state.text, 'Dialog visible')
    assert.deepEqual(inputs, [])
    const stopped = captures
    await sleep(32)
    assert.equal(captures, stopped)
  },
)

test('a focus switch before or during capture pauses the turn without inspecting another window', async () => {
  for (const early of [false, true]) {
    const events = []
    let token = early ? 'elsewhere' : 'window'
    let reads = 0
    const watcher = watchPlanning({
      ...stable,
      focus: () => token,
      invalidate: (r) => events.push(r),
      async read() {
        reads++
        token = 'elsewhere'
        return base
      },
      evidence() {
        throw Error('unexpected pixels')
      },
    })
    await watcher.check()
    assert.equal(reads, early ? 0 : 1)
    assert.deepEqual(events, ['focus'])
  }
})

test('a click on Approve takes the keyboard away for a moment only, and that does not end the plan', async () => {
  for (const early of [false, true])
    for (const [gone, ends] of [
      [120, []],
      [900, ['focus']],
    ]) {
      const events = []
      let until = early ? performance.now() + gone : 0
      let reads = 0
      const looked = []
      const watcher = watchPlanning({
        ...stable,
        focus: () => (performance.now() < until ? null : 'window'),
        invalidate: (r) => events.push(r),
        async read() {
          if (!early && !reads) until = performance.now() + gone
          return { ...base, number: ++reads }
        },
        evidence(frame) {
          looked.push(frame.number)
          return frame
        },
      })
      await watcher.check()
      watcher.stop()
      assert.deepEqual(events, ends)
      // A picture from that moment is not looked at.
      assert.deepEqual(looked, ends.length ? [] : [early ? 1 : 2])
    }
})

test('selected words that change their colour while the pill has the keyboard do not end the plan', async () => {
  // The whole text is selected. When the pill gets the keyboard, all of it looks different.
  const grey = picture('modal')
  const events = []
  let isAway = false
  let looks = 0
  let next = () => base
  const watcher = watchPlanning({
    ...stable,
    away: () => isAway,
    read: async () => (looks++, next()),
    invalidate: (r) => events.push(r),
  })
  await sleep(40)
  assert(looks > 0)
  // A menu that closes, or a window that is drawn again, looks different for a moment.
  looks = 0
  next = () => (looks < 3 ? grey : base)
  await sleep(60)
  assert.deepEqual([looks > 3, events], [true, []])
  // Somebody reads the question, with the pill in front.
  ;[isAway, next] = [true, () => grey]
  await sleep(15)
  looks = 0
  await sleep(80)
  assert.deepEqual([looks, events], [0, []])
  // After the yes the window gets the keyboard back, and its words get their colour a moment later.
  isAway = false
  next = () => (looks > 1 ? base : grey)
  await watcher.check()
  assert.deepEqual(events, [])
  // What stays different has changed.
  next = () => grey
  await watcher.check()
  assert.deepEqual(events, ['body'])
})

test('two looks are only compared when the keyboard was on the same side', async () => {
  let isWithPill = true
  let arrived
  const asked = []
  const sides = keyboardSides(
    () => isWithPill,
    (signal) => (asked.push(signal), new Promise((done, fail) => (arrived = { done, fail }))),
  )
  const [typed, spoken] = [{}, {}]
  // The first look after a typed request is made while the pill has the keyboard.
  sides.remember(typed)
  isWithPill = false
  sides.remember(spoken)
  assert.deepEqual([sides.isOther(typed), sides.isOther(spoken)], [false, false])
  // Somebody clicks on Approve.
  isWithPill = true
  assert.deepEqual([sides.isOther(typed), sides.isOther(spoken)], [false, true])
  // For the last look the window gets the keyboard back, unless it did not have it the first time.
  await sides.giveBack(typed, 'signal')
  assert.deepEqual(asked, [])
  for (const end of ['done', 'fail']) {
    isWithPill = true
    asked.length = 0
    const back = sides.giveBack(spoken, 'signal')
    assert.deepEqual(asked, ['signal'])
    // On the way, there is a moment when neither of them has it. That is no other window.
    isWithPill = false
    assert.equal(sides.isOther(spoken), true)
    arrived[end]()
    await back
    assert.equal(sides.isOther(spoken), false)
  }
})

test('the last looks before a click see another page with the same button in the same place', async () => {
  const last = (pages, more) => {
    const look = async () => (pages.length > 1 ? pages.shift() : pages[0])
    return lastLooks({ before: base, action: click, look, blank: true, waits: [1, 1, 1], ...more })
  }
  const [other, covered] = [picture('other mail'), picture('covered')]
  // What is different for a moment only has not changed.
  for (const pages of [[base], [covered, base], [other, covered, base]])
    assert.equal(await last(pages, { watched: true }), undefined)
  assert.equal(await last([covered], { watched: true }), 'target')
  assert.equal(await last([other], { watched: true }), 'body')
  // A step before may have changed the rest of the page. Then only the place itself counts.
  assert.equal(await last([other]), undefined)
  assert.equal(await last([covered]), 'target')
})

test('after a typed request, too, a click does not go out on another page', async () => {
  // The pill has the keyboard for the first look and for the question, so nothing is given back.
  const move = { name: 'move', x: 480, y: 500 }
  for (const { change, plan, sent } of [
    { change: null, plan: [click], sent: ['click'] },
    { change: null, plan: [move, click], sent: ['move', 'click'] },
    { change: 'other mail', plan: [click], sent: [] },
    { change: 'other mail', plan: [move, click], sent: ['move'] },
  ]) {
    let page = base
    let made = 0
    const went = []
    const checked = []
    const session = new Session(
      {
        focusToken: stable.focus,
        watchPlanning: (options) => watchPlanning({ ...stable, ...options, away: () => true, read: async () => page }),
        async plan(task) {
          task.recordEvidence(base)
          task.watchFrame('screen')
          return ++made > 1 ? [{ name: 'done', text: 'Done' }] : plan
        },
        async recheck(_before, action, _signal, _compact, blank, watched) {
          checked.push(watched)
          const reason = await lastLooks({ before: base, action, look: async () => page, blank, watched, waits: [1, 1] })
          if (reason) throw new StalePlan(reason)
        },
        perform: (action) => void went.push(action.name),
      },
      () => {},
    )
    session.config = { ...defaults, desktop: true, mode: 'vision', quick: false }
    let isOver = false
    const job = session.submit('Delete this mail').finally(() => (isOver = true))
    while (session.state.phase !== 'review' && !isOver) await sleep(5)
    assert.equal(isOver, false, session.state.error)
    if (change) page = picture(change)
    session.review(session.state.id, true)
    await job
    assert.deepEqual([went, checked[0]], [sent, true], change ?? 'the same page')
  }
})

test('after a yes the window gets the keyboard back before the screen is compared', async () => {
  const grey = picture('modal')
  const steps = []
  let isFront = true
  let plans = 0
  const session = new Session(
    {
      focusToken: stable.focus,
      watchPlanning: (options) =>
        watchPlanning({
          ...stable,
          ...options,
          away: () => !isFront,
          baseline: base,
          read: async () => (isFront ? base : grey),
        }),
      async plan(task) {
        task.watchFrame('screen')
        return ++plans > 1 ? [{ name: 'done', text: 'Done' }] : [{ name: 'key', key: 'primary+b' }]
      },
      giveBack: async () => {
        await sleep(20)
        isFront = true
        steps.push('back')
      },
      perform: (a) => void steps.push(a.key),
    },
    () => {},
  )
  session.config = { ...defaults, desktop: true, mode: 'vision', quick: false }
  const job = session.submit('Make the text bold')
  while (session.state.phase !== 'review') await sleep(5)
  // The click on Approve.
  isFront = false
  await sleep(40)
  session.review(session.state.id, true)
  await job
  assert.deepEqual([steps, plans], [['back', 'primary+b'], 2])
})

test('a desktop mark cannot revoke its own stream, but a changed body or a subsequent click still can', async () => {
  for (const reason of ['target', 'body']) {
    const turn = new PlanningTurn(new AbortController().signal)
    const mark = { name: 'mark', x: 500, y: 500 }
    let frame = base
    turn.watch(options => watchPlanning({ ...stable, ...options, read: async () => frame }))
    try {
      const plan = await turn.stream(async notify => {
        notify(mark, 0)
        await turn.watcher.check()
        turn.signal.throwIfAborted()
        return [mark]
      }, turn.signal, false, {
        draw: () => { frame = picture('preview') },
        clear() {},
      })
      turn.select(plan)
      await turn.check(mark)
      if (reason === 'body') frame = picture('modal')
      await assert.rejects(turn.check(reason === 'body' ? mark : click), e => e.reason === reason)
    } finally {
      turn.abort()
    }
  }
})
