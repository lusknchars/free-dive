// A made-up voice, so the test page never opens a microphone.
let timer
export function endMic() {
  clearInterval(timer)
}
export async function openMic(rate, onLevel) {
  endMic()
  const start = performance.now()
  timer = setInterval(() => {
    const t = (performance.now() - start) / 1000 + 0.6
    const word = Math.max(0, Math.sin(t * 5.1 + Math.sin(t * 1.7) * 2)) * (0.55 + 0.45 * Math.sin(t * 1.1 + 1))
    onLevel?.(window.LOOK_LEVEL ?? 0.012 + 0.11 * word)
  }, 30)
  return true
}
