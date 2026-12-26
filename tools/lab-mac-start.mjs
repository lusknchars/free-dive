// Shows what the program of the free AI says when it starts on a Mac of GitHub.
import { execFileSync, fork, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { OwnAi, runnerArgs } from '../desktop/own-ai.mjs'
import { ownFiles, plainEnv } from '../desktop/own-model.mjs'

if (!process.env.CI) throw Error('Only run it on a throwaway computer, with CI=1.')
const root = join(import.meta.dirname, '..')
const folder = mkdtempSync(join(tmpdir(), 'mac-start-'))
const home = join(folder, '.cache', 'free-dive', 'own-ai')
const env = { ...process.env, HOME: folder }
const start = (file) => fork(join(root, file), [], { env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
const began = performance.now()
const say = (text) => console.log(((performance.now() - began) / 1000).toFixed(1).padStart(7) + ' s  ' + text)
const tell = (program, ...args) => {
  try {
    return execFileSync(program, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000 }).trim()
  } catch (error) {
    return 'failed: ' + String(error.stderr || error.message).trim()
  }
}

say(tell('sysctl', '-n', 'machdep.cpu.brand_string', 'hw.memsize', 'hw.ncpu', 'kern.osproductversion').replaceAll('\n', ' | '))
say(tell('zsh', '-c', 'system_profiler SPDisplaysDataType 2>&1 | head -12').replaceAll('\n', ' | '))
const own = new OwnAi({ home, start })
if (!(await own.install())) throw Error('The download has failed: ' + JSON.stringify(own.status()))
const files = ownFiles(home)
say('downloaded')
say(tell('zsh', '-c', `codesign -dv "${files.runner}" 2>&1 | grep -E "Signature|flags|Identifier"; xattr "${files.runner}"`).replaceAll('\n', ' | '))
const image = 'data:image/jpeg;base64,' + readFileSync(join(root, 'tests', 'note.jpg')).toString('base64')

async function round(name, more = {}, extra = []) {
  say(`===== ${name}`)
  const key = randomBytes(12).toString('hex')
  const from = performance.now()
  const child = spawn(files.runner, [...runnerArgs(files), ...extra], {
    cwd: dirname(files.runner),
    env: { ...plainEnv(), LLAMA_API_KEY: key, ...more },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let all = ''
  let port
  const end = new Promise((resolve) => {
    child.once('error', (error) => resolve('error ' + error.message))
    child.once('exit', (code, signal) => resolve(`code ${code}, signal ${signal}`))
  })
  const ready = new Promise((resolve) => {
    const read = (data) => {
      all += data
      const found = /listening on https?:\/\/[^\s:]+:(\d+)/.exec(all)
      if (found) resolve((port = found[1]))
    }
    child.stdout.on('data', read)
    child.stderr.on('data', read)
  })
  const limit = new Promise((resolve) => setTimeout(resolve, 180000, 'too long').unref())
  const how = await Promise.race([end, ready.then(() => 'ready'), limit])
  say(`${how} after ${((performance.now() - from) / 1000).toFixed(1)} s`)
  const lines = all.split('\n').filter((line) => line.trim())
  const kept = lines.filter((line) => /metal|error|fail|abort|assert|memory|buffer|device|GPU|unsupported|signal|exceed/i.test(line))
  for (const line of kept.slice(0, 45)) console.log('      ' + line.slice(0, 210))
  console.log('      ... the last lines:')
  for (const line of lines.slice(-14)) console.log('      ' + line.slice(0, 210))
  if (how === 'ready') {
    const mark = all.length
    const asked = performance.now()
    const answer = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({
        temperature: 0,
        max_tokens: 60,
        messages: [{ role: 'user', content: [
          { type: 'image_url', image_url: { url: image } },
          { type: 'text', text: 'Which words are on the button in this picture? Answer with the words only.' },
        ] }],
      }),
      signal: AbortSignal.timeout(300000),
    }).then((response) => response.text(), (error) => 'failed: ' + error.message)
    let text = answer
    try {
      text = JSON.parse(answer).choices[0].message.content
    } catch {}
    say(`the answer after ${((performance.now() - asked) / 1000).toFixed(1)} s: ${String(text).slice(0, 300)}`)
    const later = all.slice(mark).split('\n').filter((line) => /error|fail|abort|assert|exceed|eval time|total time|encod|decod|image/i.test(line))
    for (const line of later.slice(0, 30)) console.log('      ' + line.slice(0, 210))
  }
  child.kill()
  say('it ended: ' + (await Promise.race([end, new Promise((resolve) => setTimeout(resolve, 8000, 'not after 8 s').unref())])))
  child.kill('SIGKILL')
}

await round('only the pictures without the graphics chip', { LLAMA_ARG_MMPROJ_OFFLOAD: 'false' })
say('===== the way of the app')
const from = performance.now()
const seconds = () => ((performance.now() - from) / 1000).toFixed(1)
const { address, key } = await own.address()
say(`ready after ${seconds()} s`)
const answer = await fetch(address + '/v1/chat/completions', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
  body: JSON.stringify({
    temperature: 0,
    max_tokens: 60,
    messages: [{ role: 'user', content: [
      { type: 'image_url', image_url: { url: image } },
      { type: 'text', text: 'Which words are on the button in this picture? Answer with the words only.' },
    ] }],
  }),
  signal: AbortSignal.timeout(400000),
}).then((response) => response.text(), (error) => 'failed: ' + error.message)
say(`answer after ${seconds()} s: ${answer.slice(0, 200)} ... ${answer.slice(-420)}`)
await own.stop()
say('it has ended')
process.exit()
