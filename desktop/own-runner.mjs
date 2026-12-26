// Starts the program that runs FreeDive's own AI, and stops it again. This is
// a small process of its own: the channel to FreeDive also closes when
// FreeDive crashes, and then the model must not stay in memory.
import { spawn } from 'node:child_process'
import { dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { plainEnv } from './own-model.mjs'

let runner
let spare

function stop() {
  spare = undefined
  if (!runner) process.exit()
  runner.kill()
  setTimeout(() => runner.kill('SIGKILL'), 2000).unref()
}

process.once('disconnect', stop)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop)

process.once('message', ({ program, args, key, limit, ...more }) => {
  spare = more.spare
  start(program, args, key, limit)
})

async function start(program, args, key, limit) {
  const child = (runner = spawn(program, args, {
    cwd: dirname(program),
    env: { ...plainEnv(), LLAMA_API_KEY: key },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  }))
  const tooLong = setTimeout(stop, limit)
  // FreeDive sees that this process has ended, and starts a new one when needed.
  child.once('error', () => process.exit())
  child.once('exit', () => {
    if (!spare) process.exit()
    // A graphics chip or its driver can end the program before it is ready, as on a Mac that
    // only exists inside another computer. Then it runs without that chip, which takes longer.
    clearTimeout(tooLong)
    args = [...args, ...spare]
    spare = undefined
    start(program, args, key, limit)
  })

  // It picks a free port and names it when the model is loaded. Its other
  // words are read and forgotten, so that it never has to wait for a reader.
  const port = await new Promise((resolve) => {
    let text = ''
    const read = (data) => {
      const found = /listening on https?:\/\/[^\s:]+:(\d+)/.exec((text += data))
      if (found) resolve(found[1])
      text = text.slice(-1000)
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
  })
  const address = 'http://127.0.0.1:' + port
  for (;;) {
    const health = await fetch(address + '/health', { signal: AbortSignal.timeout(5000) }).catch(() => null)
    if (health?.ok) break
    if (child !== runner) return
    await delay(250)
  }
  spare = undefined
  clearTimeout(tooLong)
  if (process.connected) process.send({ address })
}
