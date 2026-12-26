// Starts the program that runs FreeDive's own AI, and stops it again. This is
// a small process of its own: the channel to FreeDive also closes when
// FreeDive crashes, and then the model must not stay in memory.
import { spawn } from 'node:child_process'
import { dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { plainEnv } from './own-model.mjs'

let runner

function stop() {
  if (!runner) process.exit()
  runner.kill()
  setTimeout(() => runner.kill('SIGKILL'), 2000).unref()
}

process.once('disconnect', stop)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, stop)

process.once('message', async ({ program, args, key, limit }) => {
  runner = spawn(program, args, {
    cwd: dirname(program),
    env: { ...plainEnv(), LLAMA_API_KEY: key, ...(process.env.LAB_PLAIN ? { LLAMA_ARG_DEVICE: 'none', LLAMA_ARG_MMPROJ_OFFLOAD: 'false' } : {}) },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  })
  // FreeDive sees that this process has ended, and starts a new one when needed.
  runner.once('error', () => process.exit())
  runner.once('exit', () => process.exit())
  const tooLong = setTimeout(stop, limit)

  // It picks a free port and names it when the model is loaded. Its other
  // words are read and forgotten, so that it never has to wait for a reader.
  const port = await new Promise((resolve) => {
    let text = ''
    const read = (data) => {
      const found = /listening on https?:\/\/[^\s:]+:(\d+)/.exec((text += data))
      if (found) resolve(found[1])
      text = text.slice(-1000)
    }
    runner.stdout.on('data', read)
    runner.stderr.on('data', read)
  })
  const address = 'http://127.0.0.1:' + port
  for (;;) {
    const health = await fetch(address + '/health', { signal: AbortSignal.timeout(5000) }).catch(() => null)
    if (health?.ok) break
    await delay(250)
  }
  clearTimeout(tooLong)
  if (process.connected) process.send({ address })
})
