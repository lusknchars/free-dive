// Usage: node tools/check-own.mjs
// Tries FreeDive's own AI on this computer. It downloads the parts (3.7 GB)
// into a new folder, stops once on the way, starts the model, asks it about a
// picture, looks that nothing keeps running, and deletes the folder again.
// It clicks nothing and types nothing.
import assert from 'node:assert/strict'
import { execFile, fork } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { cpus, tmpdir, totalmem } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { OwnAi } from '../desktop/own-ai.mjs'
import { ownFiles, plainEnv } from '../desktop/own-model.mjs'
import { planOwn } from '../desktop/own-vision.mjs'

const root = join(import.meta.dirname, '..')
const [crash] = process.argv.slice(2)
const folder = crash ?? mkdtempSync(join(tmpdir(), 'free-dive-own-ai-'))
// The helpers look for the files below the home folder of the user.
const env = { ...process.env, HOME: folder, USERPROFILE: folder }
const start = (file) =>
  fork(join(root, file), [], { env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'], windowsHide: true })
const own = new OwnAi({ home: join(folder, '.cache', 'free-dive', 'own-ai'), start })

// A second run of this file only starts the model. The first run then ends it hard.
if (crash) {
  process.send(await own.address())
  await delay(60_000)
  process.exit()
}

const began = performance.now()
const inSeconds = (ms) => (ms / 1000).toFixed(1) + ' s'
const seconds = (from) => inSeconds(performance.now() - from)
const say = (text) => console.log(seconds(began).padStart(8) + '  ' + text)
const megabytes = (bytes) => Math.round(bytes / 1e6) + ' MB'

async function until(what, test, ms = 60_000) {
  for (const end = Date.now() + ms; !(await test()); await delay(100))
    if (Date.now() > end) throw Error('Timed out: ' + what)
}

const answers = ({ address }) =>
  fetch(address + '/health', { signal: AbortSignal.timeout(5000) }).then(
    (response) => response.ok,
    () => false,
  )

async function load() {
  const first = own.install()
  await until('the first part of the download', () => own.status().done > 5e7 || !own.status().loading, 300_000)
  own.pause()
  assert.equal(await first, false)
  const { done, problem } = own.status()
  if (problem) throw Error('It cannot run on this computer: ' + problem)
  say(`the download has stopped at ${megabytes(done)}`)
  if (!(await own.install())) throw Error('The download has failed: ' + own.status().problem)
  assert.ok(own.status().done > done)
  say('it went on from there, and every part has the right checksum')
}

const picture = readFileSync(join(root, 'docs', 'media', 'vision.jpg'))
const image = 'data:image/jpeg;base64,' + picture.toString('base64')
const wrong = []

// The picture shows the button "Save note" at 366, 599, in thousandths of its
// width and height.
async function ask(goal, guide) {
  const from = performance.now()
  const task = { goal, history: [], memory: [], config: { guide }, activity: {} }
  let spent = ''
  const send = async (url, options) => {
    const response = await fetch(url, options)
    const { timings } = await response.clone().json()
    if (timings) spent = ` (looking ${inSeconds(timings.prompt_ms)}, answering ${inSeconds(timings.predicted_ms)})`
    return response
  }
  try {
    const actions = await planOwn({ own }, task, image, undefined, send)
    say(`"${goal}" has taken ${seconds(from)}${spent}: ${JSON.stringify(actions)}`)
    const [{ name, x, y }] = actions
    assert.equal(name, guide ? 'mark' : 'click')
    assert.ok(Math.hypot(x - 366, y - 599) < 40, 'This is not the button "Save note"')
    assert.ok(performance.now() - from < 180_000, 'This computer is too slow: one look has to take less than 3 minutes')
  } catch (error) {
    wrong.push(goal)
    say(`"${goal}" has failed after ${seconds(from)}: ${error.message}`)
  }
}

try {
  say(`${process.platform} ${process.arch}, ${megabytes(totalmem())} of memory`)
  say(`${cpus().length} processor cores: ${cpus()[0]?.model.trim()}`)
  const { gap } = own.status()
  if (gap) throw Error('It cannot run on this computer: ' + gap)
  await load()
  const { runner } = ownFiles(own.home)
  const devices = await promisify(execFile)(runner, ['--list-devices'], { env: plainEnv(), windowsHide: true })
  say('graphics: ' + (devices.stdout.split('\n').slice(1).join(' ').trim() || 'none'))

  const from = performance.now()
  const first = await own.address()
  say('the model is ready after ' + seconds(from))
  await ask('Click "Save note"', false)
  await ask('Where can I save this note?', true)
  await own.stop()
  await until('the end of the model', async () => !(await answers(first)), 10_000)
  say('it stops when FreeDive ends')

  const child = fork(fileURLToPath(import.meta.url), [folder], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
  const second = await new Promise((done, fail) => {
    child.once('message', done)
    child.once('exit', () => fail(Error('The second start has failed')))
  })
  assert.ok(await answers(second))
  child.kill('SIGKILL')
  await until('the end of the model after a crash', async () => !(await answers(second)), 10_000)
  say('it also stops when FreeDive crashes')

  await own.remove()
  assert.equal(existsSync(own.home), false)
  say('"Remove" has deleted all of it')
  if (wrong.length) throw Error('Not right: ' + wrong.join(', '))
  say('The free AI works on this computer')
} finally {
  own.close()
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
}
