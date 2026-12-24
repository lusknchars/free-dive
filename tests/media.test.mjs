import assert from 'node:assert/strict'
import test from 'node:test'
import { endMic, openMic } from '../ui/media.mjs'

// A browser with a microphone. `wires` has what is connected to what.
function browser(t) {
  const world = { wires: [], heard: [], calls: [], stopped: 0, closed: 0, rate: 0, worklet: null, track: null }
  const node = (name) => ({ name, connect: (to) => (world.wires.push([name, to.name]), to) })
  world.track = { stop: () => world.stopped++ }
  const stream = { getTracks: () => [world.track], getAudioTracks: () => [world.track] }
  class AudioContext {
    constructor({ sampleRate }) {
      world.rate = sampleRate
      this.destination = node('speakers')
      this.audioWorklet = { addModule: async () => {} }
    }
    createMediaStreamSource = () => node('source')
    createGain = () => ({ ...node('gain'), gain: {} })
    resume = async () => {}
    close = async () => void world.closed++
  }
  class AudioWorkletNode {
    constructor(_context, name) {
      world.worklet = Object.assign(this, node(name), { port: {} })
    }
  }
  const page = {
    navigator: { mediaDevices: { getUserMedia: async () => stream } },
    window: { sky: { audio: (data) => world.heard.push([...data]), call: (...args) => world.calls.push(args) } },
    AudioContext,
    AudioWorkletNode,
  }
  for (const [name, value] of Object.entries(page)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    t.after(() => (before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]))
  }
  t.after(endMic)
  return world
}

test('the sound goes from the microphone to FreeDive, and nothing goes to the speakers', async (t) => {
  const world = browser(t)
  const levels = []
  assert.equal(await openMic(16000, (level) => levels.push(level)), true)
  assert.equal(world.rate, 16000)
  // With a way to the speakers, Chromium loses a part of the sound after 30 seconds of silence there.
  assert.deepEqual(world.wires, [['source', 'microphone']])

  const say = (...samples) => world.worklet.port.onmessage({ data: Float32Array.from(samples) })
  say(0.5, -0.5)
  say(0, 0)
  assert.deepEqual(world.heard, [
    [0.5, -0.5],
    [0, 0],
  ])
  assert.deepEqual(levels, [0.5, 0])
  world.track.onended()
  assert.deepEqual(world.calls, [['mic', false]])

  endMic()
  assert.deepEqual([world.stopped, world.closed], [1, 1])
  say(1, 1)
  assert.equal(world.heard.length, 2)
})
