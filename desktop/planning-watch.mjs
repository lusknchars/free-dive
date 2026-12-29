import { compareEvidence, inspectTarget } from './capture.mjs'

// Watch a single acquisition, never a moving baseline. Slow transitions
// accumulate against the frame the planner actually saw. Only the existing
// local sampler reads pixels and no watch tick issues a model request.
export function watchPlanning({
  signal,
  read,
  focus,
  initialFocus,
  baseline,
  evidence,
  action,
  invalidate,
  away = () => false,
  intervalMs = 100,
  blinkMs = 1200,
}) {
  const controller = new AbortController()
  const active = controller.signal
  let timer, timeout, flight, lastFrame, lastEvidence, different
  function stop() {
    clearTimeout(timer)
    clearTimeout(timeout)
    signal.removeEventListener('abort', stop)
    controller.abort()
    lastFrame = lastEvidence = undefined
  }
  function stale(reason) {
    if (active.aborted) return
    stop()
    invalidate(reason)
  }
  // Looks at even times could always meet a blinking text cursor in the same moment.
  const pause = () => (different?.what === 'target' ? intervalMs * (1 + Math.random() * 3) : intervalMs)
  function schedule() {
    if (active.aborted) return
    timer = setTimeout(() => sample(true), pause())
    timer.unref?.()
  }
  // Right after a click on Approve no window has the keyboard for a moment, or the pill has it and
  // does not know that yet. Only a window that stays away has really lost it.
  async function hasLeft() {
    for (let i = 0; initialFocus !== focus(); i++) {
      if (i === 5) return true
      await new Promise((resolve) => setTimeout(resolve, 50))
      if (active.aborted) return true
    }
  }
  async function inspect(isTick) {
    if (active.aborted) return
    // As long as the pill has the keyboard, as while somebody clicks on Approve, selected words have
    // another colour. What has really changed is still there for the last check.
    if (isTick && away()) return
    if (initialFocus !== focus() && (await hasLeft())) return stale('focus')
    const frame = await read(active)
    if (active.aborted) return
    // This picture can show another window, so it is not looked at.
    if (initialFocus !== focus()) return (await hasLeft()) ? stale('focus') : inspect(isTick)
    if (frame == null) return stale('capture')
    if (lastFrame !== frame) {
      lastFrame = frame
      lastEvidence = evidence(frame)
    }
    const current = lastEvidence
    if (!current || !baseline) return stale('capture')
    if (current.sourceWidth !== baseline.sourceWidth || current.sourceHeight !== baseline.sourceHeight)
      return stale('display')
    const candidate = action()
    const change = compareEvidence(baseline, current, candidate, { bodyFraction: 0.03 })
    // Compare fine details of a click only when it was originally legible.
    // A clock tick elsewhere must not invalidate a blank, as-yet unknown point.
    const target =
      change.target ||
      (change.changed &&
        ['click', 'doubleClick', 'rightClick'].includes(candidate?.name) &&
        inspectTarget(baseline, baseline, candidate) &&
        !inspectTarget(baseline, current, candidate))
    // After a line has gone away the text cursor blinks in the line above, right where the next
    // click goes. Only a place that stays different for longer than the cursor does has changed.
    // On a slow computer a few looks more are needed: the cursor can be away between two of them.
    // A window that has just got its keyboard back shows its selected words a moment later.
    const what = change.body ? 'body' : target ? 'target' : undefined
    if (!what) return void (different = undefined)
    different = { since: performance.now(), looks: 0, ...different, what }
    const [looks, ms] = change.body ? [2, blinkMs / 4] : [4, blinkMs]
    if (++different.looks > looks && performance.now() - different.since >= ms) stale(what)
  }
  function sample(isTick) {
    if (active.aborted) return
    if (flight) return flight
    clearTimeout(timer)
    timeout = setTimeout(() => stale('capture'), 2000)
    timeout.unref?.()
    flight = inspect(isTick)
      .catch(() => stale('capture'))
      .finally(() => {
        clearTimeout(timeout)
        flight = null
        schedule()
      })
    return flight
  }
  async function check() {
    // A model proposal can arrive during capture. Discard that earlier
    // acquisition as a final barrier, then check the newly known target.
    if (flight) await flight
    await sample()
    while (different && !active.aborted) {
      await new Promise((resolve) => setTimeout(resolve, pause()))
      await sample()
    }
  }
  signal.addEventListener('abort', stop, { once: true })
  if (signal.aborted) stop()
  else schedule()
  return { stop, check }
}

// While the pill has the keyboard, the window behind it looks different: its title is gray, and
// selected words have another color. The first look after a typed request is like that, too. So two
// looks can only be compared when the keyboard was on the same side both times.
export function keyboardSides(isWithPill, restore) {
  const typed = new WeakSet()
  let returning = false
  return {
    remember(look) {
      if (isWithPill()) typed.add(look)
    },
    isOther: (look) => returning || (isWithPill() && !typed.has(look)),
    async giveBack(look, signal) {
      if (typed.has(look)) return
      returning = true
      await restore(signal).catch(() => {})
      returning = false
    },
  }
}

// The last looks before a click that a person has said yes to. Together they last longer than a
// blinking text cursor stays away. Says what is different at the end, or nothing.
export async function lastLooks({ before, action, look, blank, watched, waits = [36, 115, 160, 220, 250] }) {
  let reason
  for (const ms of waits) {
    await new Promise((resolve) => setTimeout(resolve, ms))
    const current = await look()
    // Nobody has watched the page while the pill had the keyboard. Another mail can be open now, with
    // the same button in the same place.
    const isOther = watched && compareEvidence(before, current, undefined, { bodyFraction: 0.03 }).body
    if (!isOther && inspectTarget(before, current, action, { blank })) return
    reason = isOther ? 'body' : 'target'
  }
  return reason
}
