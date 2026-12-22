/** Time that only passes when a test says so, however busy the computer is. */
export function clock(t) {
  let time = 1000
  t.mock.method(performance, 'now', () => time)
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  return async (ms) => {
    for (const end = time + ms; time < end; ) {
      time++
      t.mock.timers.tick(1)
      await new Promise(setImmediate) // What waited for this moment goes on.
    }
  }
}
