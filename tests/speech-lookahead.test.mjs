import assert from 'node:assert/strict'
import test from 'node:test'
import { Room, Speech } from '../desktop/speech.mjs'

// Simulate a streaming transducer that needs future samples before it
// exposes an endpoint. Real microphone packets are always exactly 10 ms.
function fixture({ candidate = 'Click Sunset', final = 'Click Sunset', first = 'Click', fast = true, enabled = true } = {}) {
  const streams = []
  const events = []
  const decoder = {
    createStream() {
      const stream = {
        queued: [],
        heard: 0,
        resets: 0,
        padded: false,
        acceptWaveform({ sampleRate, samples }) {
          assert.equal(sampleRate, 16000)
          this.heard += samples.length
          if (samples.length > 16000) {
            this.padded = true
            const text = this === streams[0] ? final : candidate
            this.queued.push({ text }, { text }, { text, end: true })
          } else if (samples[0] > 0.05 && !this.current) this.queued.push({ text: first })
        },
      }
      streams.push(stream)
      return stream
    },
    isReady: (stream) => stream.queued.length > 0,
    decode: (stream) => (stream.current = stream.queued.shift()),
    getResult: (stream) => stream.current,
    isEndpoint: (stream) => !!stream.current.end,
    reset(stream) {
      stream.current = undefined
      stream.resets++
    },
  }
  const speech = Object.assign(Object.create(Speech.prototype), {
    recognizer: decoder,
    fast,
    onText(text, final) {
      events.push([text, final])
    },
  })
  speech.reset()
  speech.setLookahead(enabled)
  // `voiced` is true for a voice, or how loud the room is.
  const feed = (ms, voiced = false) => {
    for (let n = 0; n < ms; n += 10) speech.push(new Float32Array(160).fill(voiced === true ? 0.1 : +voiced))
  }
  return { streams, events, feed, speech }
}

test('a disposable decoder stream may suggest a target but only the primary can finalize after real quiet', () => {
  const { streams, events, feed } = fixture()
  feed(360, true)
  feed(170)
  assert.deepEqual(events, [['Click', false]])
  feed(10)
  assert.equal(streams[1].padded, true)
  assert.deepEqual(events.at(-1), ['Click Sunset', false])
  feed(210)
  assert.equal(streams[0].padded, false)
  assert.ok(events.every((e) => !e[1]))
  feed(10)
  assert.equal(streams[0].padded, true)
  assert.deepEqual(events.at(-1), ['Click Sunset', true])
  assert.equal(events.filter((e) => e[1]).length, 1)
})

test('a mismatched native ASR final always wins over the early hypothesis', () => {
  const { feed, events } = fixture({ final: 'Click Forest' })
  feed(300, true)
  feed(420)
  assert.deepEqual(events.slice(-2), [
    ['Click Forest', false],
    ['Click Forest', true],
  ])
  assert.deepEqual(
    events.filter((e) => e[1]),
    [['Click Forest', true]],
  )
})

test('continued speech retracts a target immediately and leaves the real stream unpadded', () => {
  const { feed, events, streams } = fixture()
  feed(320, true)
  feed(240)
  assert.equal(events.at(-1)[0], 'Click Sunset')
  feed(10, true)
  assert.deepEqual(events.at(-1), ['Click', false])
  feed(500)
  assert.equal(streams[0].padded, false)
  assert.ok(events.every((e) => !e[1]))
})

test('ordinary settings, short noise, long requests and arbitrary or conditional labels get no early final', () => {
  for (const [options, ms] of [
    [{ fast: false }, 400],
    [{ enabled: false }, 400],
    [{}, 100],
    [{}, 2700],
    [{ candidate: 'Click New folder' }, 400],
    [{ candidate: 'Click Help if available' }, 400],
    [{ candidate: 'Circle Save' }, 400],
  ]) {
    const { feed, events, streams } = fixture(options)
    feed(ms, true)
    feed(450)
    assert.deepEqual(events, [['Click', false]])
    assert.equal(streams[0].padded, false)
    if (options.enabled === false || options.fast === false) assert.equal(streams.length, 1)
  }
})

test('a command keeps a short last word that the recognizer writes down late', () => {
  // "Press control S": the "S" comes 0.45 s after its sound. Nothing new for 0.4 s would be
  // the end for the recognizer, and that is before it.
  for (const enabled of [true, 'continuous', 'always']) {
    const events = []
    const streams = []
    const decoder = {
      createStream() {
        const stream = { all: 0, read: 0, said: 0 }
        stream.acceptWaveform = ({ samples }) => {
          stream.all += samples.length
          if (samples.some((v) => v > 0.05)) stream.said = stream.all
        }
        streams.push(stream)
        return stream
      },
      isReady: (stream) => stream.all - stream.read >= 0.3 * 16000,
      decode: (stream) => (stream.read += 0.16 * 16000),
      getResult: (stream) => {
        const after = stream.said ? (stream.read - stream.said) / 16000 : -1
        stream.end = (after >= 0.2 && after < 0.45) || after >= 0.85
        return { text: after >= 0.45 ? 'Press control S' : stream.read > 0.9 * 16000 ? 'Press control' : '' }
      },
      isEndpoint: (stream) => stream.end,
      reset: (stream) => (stream.said = 0),
    }
    const speech = Object.assign(Object.create(Speech.prototype), {
      recognizer: decoder,
      fast: true,
      onText: (text, final) => final && events.push(text),
    })
    speech.reset()
    speech.setLookahead(enabled)
    const feed = (ms, loud) => {
      for (let n = 0; n < ms; n += 10) speech.push(new Float32Array(160).fill(loud))
    }
    feed(200, 0)
    feed(1300, 0.1)
    feed(420, 0)
    // Nobody waits longer for it: the silence that is missing was put in.
    assert.deepEqual(events, ['Press control S'], String(enabled))
    feed(3000, 0)
    assert.deepEqual(events, ['Press control S'], String(enabled))
  }
})

test('after the microphone button, the recognizer rests in silence and invents no word there', () => {
  const heard = []
  const streams = []
  // After a voice comes its word. After 20 s of silence in one stream comes a word from nowhere.
  const decoder = {
    createStream() {
      const stream = { all: 0, quiet: 0, text: '', ready: false }
      stream.acceptWaveform = ({ samples }) => {
        stream.all += samples.length
        const voice = samples.some((v) => v > 0.05)
        stream.quiet = voice ? 0 : stream.quiet + samples.length
        stream.long = voice ? 0 : (stream.long ?? 0) + samples.length
        if (voice) stream.text = 'Save'
        if (stream.long > 20 * 16000) stream.text = 'E'
        stream.ready = true
      }
      streams.push(stream)
      return stream
    },
    isReady: (stream) => stream.ready,
    decode: (stream) => (stream.ready = false),
    getResult: ({ text }) => ({ text }),
    isEndpoint: ({ text, quiet }) => quiet >= (text ? 0.4 : 1.5) * 16000,
    reset: (stream) => Object.assign(stream, { text: '', quiet: 0 }),
  }
  const speech = Object.assign(Object.create(Speech.prototype), {
    recognizer: decoder,
    fast: true,
    onText: (text, final) => final && heard.push(text),
  })
  speech.reset()
  speech.setLookahead(false)
  const feed = (seconds, loud) => {
    for (let n = 0; n < seconds * 100; n++) speech.push(new Float32Array(160).fill(loud))
  }
  feed(0.5, 0.1)
  feed(60, 0.0002)
  assert.deepEqual(heard, ['Save'])
  feed(0.01, 0.1)
  assert.equal(streams.at(-1).all, 0.32 * 16000 + 160, 'The first sound comes with what was just before it')
  feed(0.5, 0.1)
  feed(60, 0)
  assert.deepEqual(heard, ['Save', 'Save'])
  // A short pause in a command changes nothing for the recognizer.
  const { length } = streams
  feed(0.3, 0.1)
  feed(1.2, 0)
  feed(0.3, 0.1)
  feed(0.5, 0)
  assert.equal(streams.length, length)
  assert.deepEqual(heard, ['Save', 'Save', 'Save', 'Save'])
})

test('hands-free, the recognizer rests in a quiet or noisy room and wakes up for a voice', () => {
  for (const [room, voice] of [
    [0.0005, 0.02],
    [0.012, 0.1],
  ]) {
    const { feed, streams } = fixture({ enabled: 'always' })
    feed(3000, room)
    assert.equal(streams.length, 1)
    assert.equal(streams[0].heard, 0, 'nothing to do for a room as loud as ' + room)
    feed(10, voice)
    // The first sound arrives with what was just before it, because a soft "f" is hidden there.
    assert.equal(streams[0].heard, 0.32 * 16000 + 160)
  }
})

test('hands-free, a command ends after a short pause, also in a noisy room and when it is one short word', () => {
  for (const [ms, options] of [
    [600, {}],
    [120, { first: '', final: 'No' }],
  ])
    for (const room of [0, 0.012]) {
      const { feed, events } = fixture({ enabled: 'always', ...options })
      feed(1000, room)
      feed(ms, true)
      feed(390, room)
      assert.ok(events.every((e) => !e[1]))
      feed(10, room)
      assert.deepEqual(events.at(-1), [options.final ?? 'Click Sunset', true])
    }
  // A click of the keyboard is too short for a word.
  const { feed, events, streams } = fixture({ enabled: 'always', first: '' })
  feed(1000)
  feed(50, true)
  feed(1000)
  assert.deepEqual([events, streams[0].padded], [[], false])
  // Without hands-free, a word that has no text yet still waits for the recognizer.
  const usual = fixture({ enabled: 'continuous', first: '', final: 'No' })
  usual.feed(120, true)
  usual.feed(1000)
  assert.deepEqual([usual.events, usual.streams[0].padded], [[], false])
})

test('hands-free, the recognizer keeps a word that began before it had ended the last one', () => {
  const { feed, events, streams, speech } = fixture({ enabled: 'always', first: 'Um' })
  feed(1000)
  feed(300, true)
  streams[0].queued.push({ text: 'Um', end: true })
  feed(10, true)
  assert.deepEqual(events.at(-1), ['Um', true])
  assert.equal(speech.stream, streams[0])
  assert.equal(streams[0].resets, 1)
  feed(300, true)
  feed(400)
  assert.deepEqual(events.at(-1), ['Click Sunset', true])
  // After a real pause it starts afresh, and rests.
  assert.notEqual(speech.stream, streams[0])
  assert.equal(speech.stream.heard, 0)
})

test('the level of a room follows a fan, not a voice', () => {
  const room = new Room()
  const hear = (ms, level) => {
    for (let n = 0; n < ms; n += 10) room.hear(new Float32Array(160).fill(level))
  }
  hear(500, 0.001)
  assert.equal(room.quiet, 8000)
  assert.ok(room.voice === 0.01 && room.sound < 0.01)
  // Ten seconds of talking with small gaps.
  for (let n = 0; n < 25; n++) {
    hear(340, 0.1)
    assert.equal(room.quiet, 0)
    hear(60, 0.001)
  }
  assert.ok(room.voice < 0.02 && room.quiet > 0)
  // Somebody switches a fan on.
  hear(100, 0.03)
  assert.equal(room.quiet, 0)
  hear(20000, 0.03)
  assert.ok(room.quiet > 16000 && room.voice > 0.05 && room.voice < 0.1)
  // Off again: it is as careful as before at once.
  hear(600, 0.001)
  assert.ok(room.voice < 0.02)
})

test('reset drops the hint and starts a new primary without committing buffered words', () => {
  const { feed, events, speech } = fixture()
  feed(600, true)
  feed(240)
  speech.reset()
  feed(460)
  assert.ok(events.every((e) => !e[1]))
  assert.equal(speech.last, '')
})
