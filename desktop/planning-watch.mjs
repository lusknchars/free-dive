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
  const pause = () => (different ? intervalMs * (1 + Math.random() * 3) : intervalMs)
  function schedule() {
    if (active.aborted) return
    timer = setTimeout(sample, pause())
    timer.unref?.()
  }
  async function inspect() {
    if (active.aborted) return
    if (initialFocus !== focus()) return stale('focus')
    const frame = await read(active)
    if (active.aborted) return
    if (initialFocus !== focus()) return stale('focus')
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
    if (change.body) return stale('body')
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
    if (!target) return void (different = undefined)
    different ??= { since: performance.now(), looks: 0 }
    if (++different.looks > 4 && performance.now() - different.since >= blinkMs) stale('target')
  }
  function sample() {
    if (active.aborted) return
    if (flight) return flight
    clearTimeout(timer)
    timeout = setTimeout(() => stale('capture'), 2000)
    timeout.unref?.()
    flight = inspect()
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
