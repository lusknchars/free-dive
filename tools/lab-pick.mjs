// Usage: node tools/lab-pick.mjs <folder of tools/demo/voice.sh> <lines file> [which good take, 1 = the best] [whole|parts]
// Copies a take of each line that FreeDive understands when it listens hands-free. The real hands-free code gets
// what the speech reader hears, at the times of the sound, and the steps must be those of the line.
// "whole": takes that are heard in few pieces come first. "parts": in many.
import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { mock } from 'node:test'
import { SpeechTurns } from '../desktop/duplex.mjs'
import { HandsFree, afterName } from '../desktop/hands-free.mjs'
import { Speech } from '../desktop/speech.mjs'
import { planLocal } from '../src/local.mjs'

const [folder, lines, which = '1', order = 'whole'] = process.argv.slice(2)
const sign = order === 'parts' ? -1 : 1
const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// What the reader hears in a file, with the time of the sound (ms).
let heard = []
let at = 0
const reader = new Speech(undefined, (text, final) => heard.push({ at, text, final }), 'fast')
reader.setLookahead('always')
function listen(path) {
  // A short quiet moment first, as in a room, and two seconds after the last word.
  const args = ['-v', 'error', '-nostdin', '-i', path, '-af', 'adelay=600:all=1,apad=pad_dur=2', '-ar', '16000', '-ac', '1', '-f', 'f32le', '-']
  const raw = execFileSync('ffmpeg', args, { maxBuffer: 1 << 28 })
  const sound = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
  reader.reset()
  heard = []
  for (let from = 0; from < sound.length; from += 320) {
    const part = sound.subarray(from, from + 320)
    at = (from + part.length) / 16
    reader.push(part)
  }
  return heard
}

const plan = (text) => planLocal(text, undefined, { voice: true })
const known = (text) => {
  try {
    return !!plan(text)
  } catch {
    return false
  }
}
const steps = (text) => (known(text) ? plan(text).slice(0, -1).map((step) => plain(Object.values(step).join(' '))) : ['?'])

// What FreeDive makes of these words when each of its commands takes this long (ms).
let time = 0
async function follow(all, awake, takes) {
  const did = []
  let ends = Infinity
  const runs = () => ends < Infinity
  const turns = new SpeechTurns({
    preview: { cancel() {}, partial() {} },
    timing() {},
    transcript() {},
    takeover() {},
    incomplete: () => did.push('(no end)'),
    submit(text) {
      did.push(text)
      ends = time + takes
    },
  })
  const ears = new HandsFree({
    open: () => !!turns.current?.prefix && !turns.current.committed,
    busy: runs,
    quick: runs,
    paused: () => false,
    known,
    say: (text, final) => turns.local(text, final),
    show() {},
    forget: () => turns.reset(),
    answer() {},
    stop: () => did.push('(stop)'),
    resume() {},
    awake() {},
  })
  const until = async (end) => {
    while (time < end) {
      time += 20
      mock.timers.tick(20)
      await new Promise(setImmediate)
      if (time < ends) continue
      ends = Infinity
      ears.follow('done', { voice: true })
      await new Promise(setImmediate)
    }
  }
  if (awake) ears.follow('done', { voice: true })
  const start = time
  for (const { at, text, final } of all) {
    await until(start + at)
    ears.hear(text, final)
    await new Promise(setImmediate)
  }
  await until(time + 3 * takes + 2000)
  ears.reset()
  return did
}

const takes = readdirSync(join(folder, 'takes')).filter((name) => /^l\d+v\d+\.wav$/.test(name))
const all = readFileSync(lines, 'utf8')
  .trim()
  .split('\n')
  .map((line, i) => ({
    line,
    takes: takes
      .filter((name) => name.startsWith(`l${i + 1}v`))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .map((name) => ({ name, heard: listen(join(folder, 'takes', name)) })),
  }))

mock.method(performance, 'now', () => time)
mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
let missing = 0
for (const [i, { line, takes }] of all.entries()) {
  const command = afterName(line)
  const wanted = steps(command ?? line).join(' | ')
  for (const take of takes) {
    const pieces = take.heard.filter(({ final }) => final).map(({ text }) => text)
    take.pieces = pieces.length
    take.ok = true
    for (const ms of [300, 1500, 5000]) {
      const did = await follow(take.heard, command === null, ms)
      if (did.flatMap(steps).join(' | ') === wanted) continue
      take.ok = false
      console.log(`${take.name}: with ${ms} ms a command: ${did.join(' | ') || 'nothing'}`)
    }
    console.log(`${take.name}: ${take.ok ? 'right' : 'WRONG STEPS'}: ${pieces.join(' / ')}`)
  }
  const good = takes.filter(({ ok }) => ok).sort((a, b) => sign * (a.pieces - b.pieces))
  if (!good.length) missing++
  const { name, pieces } = good.length ? good[(which - 1) % good.length] : takes[0]
  copyFileSync(join(folder, 'takes', name), join(folder, `${i + 1}.wav`))
  console.log(`RESULT line ${i + 1}: ${name}, ${pieces} pieces, ${good.length} good takes`)
}
console.log(`RESULT ${missing} lines without a good take`)
process.exit(0)
