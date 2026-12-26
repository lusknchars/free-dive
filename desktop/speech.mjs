import { readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { voiceDraft } from './voice-intent.mjs'

export const modelName = 'sherpa-onnx-x-asr-160ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05'
export const modelSha256 = '8a6fca056e1a342546edd78be4d50274e2c01898e7b8ae8fc336f6410319c399'
export const voiceHome = join(homedir(), '.cache', 'free-dive')
// Reuse a speech pack that Open Skydive already downloaded instead of fetching 134 MB again.
const legacyModel = join(homedir(), '.cache', 'open-skydive', modelName)

function info(path) {
  try {
    return statSync(path)
  } catch {
    return undefined
  }
}

// An interrupted installation can leave empty files behind, or none. Such a
// pack counts as missing, so that it can simply be downloaded again.
export function modelFiles(dir) {
  if (dir === undefined) return modelFiles(join(voiceHome, modelName)) ?? modelFiles(legacyModel)
  if (!info(dir)?.isDirectory()) return
  const names = readdirSync(dir)
  const files = { tokens: join(dir, 'tokens.txt') }
  for (const component of ['encoder', 'decoder', 'joiner']) {
    const match = names.find((s) => s.startsWith(component) && s.endsWith('.onnx'))
    if (!match) return
    files[component] = join(dir, match)
  }
  if (Object.values(files).every((path) => info(path)?.isFile() && info(path).size)) return files
}

export function endpointSilence(speed) {
  return speed === 'fast' ? 0.4 : 0.55
}

const rate = 16000
const audible = 0.003 // The loudest sample of a quiet room is softer than this.
const padding = new Float32Array(rate * 1.2)
const step = rate * 0.16 // What the recognizer takes in at once.
// It writes a word down up to half a second after its sound. "Press control S" was over
// before that, and lost its "S".
const written = rate * 0.6

// The decoder can mark an endpoint on a repair word while the user is
// already speaking the replacement. Preserve that context for at most
// five 160 ms strides. A real pause, stop or cancellation always wins.
export function pendingRepair(text, quietSamples, deferred) {
  return quietSamples < rate * endpointSilence('fast') && deferred < 5 &&
    /(?:\bactually|\bcorrection|改成|改为|换成|换为)[,，。.!！]?$/iu.test(text)
}

// Keep one encoder stride of very quiet lead-in, independent of the delay
// between opening the mic and speaking. Preserve the actual consonant onset.
// This is only used before the first sound. Pauses inside a turn go to the
// recognizer unchanged, and no synthetic silence contributes to endpointing.
export class SpeechLead {
  #tail
  #count = 0

  constructor(seconds = 0.16) {
    this.#tail = new Float32Array(rate * seconds)
  }

  take(samples, loud = audible) {
    const at = samples.findIndex((sample) => Math.abs(sample) >= loud)
    const quiet = at < 0 ? samples : samples.subarray(0, at)
    const n = Math.min(quiet.length, this.#tail.length)
    if (n) {
      this.#tail.copyWithin(0, n)
      this.#tail.set(quiet.subarray(quiet.length - n), this.#tail.length - n)
      this.#count = Math.min(this.#tail.length, this.#count + n)
    }
    if (at < 0) return null
    const onset = new Float32Array(this.#count + samples.length - at)
    onset.set(this.#tail.subarray(this.#tail.length - this.#count))
    onset.set(samples.subarray(at), this.#count)
    this.#tail.fill(0)
    this.#count = 0
    return onset
  }
}

// How loud a room is when nobody speaks there. Hands-free, the microphone is open all day:
// the recognizer rests until something is louder than the room, and a fan or a street does
// not hide the end of a command. There is a gap in all speech, so the level falls at once
// and rises slowly.
export class Room {
  quiet = 0 // How long there has been nothing to hear, in samples.
  #level = 0
  #floor = Infinity

  hear(samples) {
    for (let from = 0; from < samples.length; from += rate / 100) {
      const part = samples.subarray(from, from + rate / 100)
      let energy = 0
      for (const value of part) energy += value * value
      energy /= part.length
      this.#level += (energy - this.#level) * (this.#floor === Infinity ? 1 : 0.1)
      this.#floor = Math.min(Math.max(Math.sqrt(this.#level), 1e-4), this.#floor * 1.002)
      this.quiet = energy >= this.voice ** 2 ? 0 : this.quiet + part.length
    }
  }

  /** From here on it is more than the room. A single sample can be six times its level. */
  get sound() {
    return Math.max(audible, this.#floor * 7)
  }

  /** From here on somebody speaks. */
  get voice() {
    return Math.max(0.01, this.#floor * 2.2)
  }
}

// Use a disposable stream of the same recognizer to ask what a short,
// uninterrupted command would mean if speech ended here. Keep microphone
// samples out of JS history. Only the primary stream may emit a final.
class ShortCommandHint {
  voiced = 0
  quiet = 0
  used = false
  text = ''
  flushed = false

  push(decoder, samples, prefix, emit, continuous, room) {
    const voice = room?.voice ?? 0.01
    let energy = 0
    for (const value of samples) energy += value * value
    if (energy >= samples.length * voice ** 2) {
      if (this.text) {
        this.text = ''
        emit(prefix, false)
      }
      this.quiet = 0
      this.voiced += samples.length
      if (this.voiced > rate * 2.5) this.used = true
    } else this.quiet += samples.length
    if (!this.voiced) return false
    if (!this.used) {
      if (!this.stream) {
        this.stream = decoder.createStream()
        this.stream.acceptWaveform({ sampleRate: rate, samples: padding.subarray(0, rate * 0.16) })
      }
      this.stream.acceptWaveform({ sampleRate: rate, samples })
      const atPause = this.quiet >= rate * 0.18 && this.voiced >= rate * 0.24 && prefix
      if (atPause) this.stream.acceptWaveform({ sampleRate: rate, samples: padding })
      let candidate
      while (decoder.isReady(this.stream)) {
        decoder.decode(this.stream)
        const end = decoder.isEndpoint(this.stream)
        if (!atPause && !end) continue
        const text = decoder.getResult(this.stream).text.trim()
        const allowed = atPause && voiceDraft(text) && text.toLowerCase().startsWith(prefix.toLowerCase())
        if (allowed && (end || candidate === text)) {
          this.text = text
          if (prefix !== text) emit(text, false)
        } else if (!end) {
          candidate = text
          continue
        }
        this.used = true
        break
      }
      if (atPause) this.used = true
    }
    if (this.used) this.stream = null
    // Real silence must reach Fast's ordinary threshold before flushing the
    // primary decoder's remaining lookahead. No synthetic time counts here.
    // A long phrase can use the primary recognizer's own prefix to flush
    // acoustic lookahead. It still needs a real pause and its own endpoint.
    // Hands-free, a short "no" or "stop" has ended before the recognizer has a text for it.
    const spoken = continuous && (prefix ? this.voiced >= rate * 0.24 : room && this.voiced >= rate * 0.1)
    if ((this.text || spoken) && !this.flushed && this.quiet >= rate * endpointSilence('fast')) {
      this.flushed = true
      return true
    }
    return false
  }
}

export class Speech {
  constructor(dir, onText, speed = 'normal') {
    const files = modelFiles(dir)
    if (!files) throw Error('缺少本地语音包，请运行 npm run voice:install')
    const { tokens, ...transducer } = files
    const { OnlineRecognizer } = createRequire(import.meta.url)('sherpa-onnx-node')
    this.recognizer = new OnlineRecognizer({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: { transducer, tokens, numThreads: 2, provider: 'cpu', debug: 0 },
      decodingMethod: 'greedy_search',
      enableEndpoint: true,
      rule1MinTrailingSilence: 1.5,
      rule2MinTrailingSilence: endpointSilence(speed),
      rule3MinUtteranceLength: 18,
    })
    this.onText = onText
    this.fast = speed === 'fast'
    this.reset()
  }

  /** 'always' is for a microphone that stays open all day. */
  setLookahead(enabled) {
    this.room = enabled === 'always' ? new Room() : null
    this.lookahead = this.fast && (this.room ? 'continuous' : enabled)
    this.listen()
  }

  reset() {
    this.stream = this.recognizer.createStream()
    this.last = ''
    this.deferred = 0
    this.still = 0
    this.given = 0 // How much of what was said is in the stream, and how much of it is read.
    this.taken = 0
    this.padded = false
    this.listen()
  }

  listen() {
    // A soft "f" can be hidden in the noise of a room.
    if (this.room) this.lead = new SpeechLead(0.32)
    else this.lead = this.lookahead === 'continuous' ? new SpeechLead() : null
    this.hint = this.lookahead ? new ShortCommandHint() : null
  }

  // Silence that was not there, for the words that are still on their way.
  pad() {
    this.padded = true
    this.stream.acceptWaveform({ sampleRate: rate, samples: padding })
  }

  push(samples) {
    if (!samples.length) return
    const { recognizer: decoder, stream, room } = this
    room?.hear(samples)
    const onset = this.lead ? this.lead.take(samples, room?.sound) : samples
    if (!onset) return
    this.lead = null
    this.still = samples.some((sample) => Math.abs(sample) >= audible) ? 0 : this.still + samples.length
    stream.acceptWaveform({ sampleRate: rate, samples: onset })
    this.given += onset.length
    if (this.hint?.push(decoder, samples, this.last, this.onText, this.lookahead === 'continuous', room)) this.pad()
    while (decoder.isReady(stream)) {
      decoder.decode(stream)
      this.taken += step
      const { text } = decoder.getResult(stream)
      const clean = text.trim()
      if (clean && clean !== this.last) {
        this.last = clean
        if (!this.hint?.text.toLowerCase().startsWith(clean.toLowerCase())) {
          if (this.hint) this.hint.text = ''
          this.onText(clean, false)
        }
      }
      if (decoder.isEndpoint(stream)) {
        if (this.lookahead === 'continuous' && pendingRepair(this.last, this.hint.quiet, this.deferred)) {
          this.deferred++
          continue
        }
        // In a loud room the next word can already be in this stream. Then go on with it.
        const over = (room || this.hint) && (!room || this.hint?.flushed || room.quiet >= rate)
        const quiet = room?.quiet ?? this.hint?.quiet
        if (over && this.last && quiet >= step && this.taken < this.given - quiet + written) {
          if (!this.padded) this.pad()
          if (decoder.isReady(stream)) continue
        }
        if (this.last) this.onText(this.last, true)
        if (over) {
          this.reset()
          return
        }
        // After half a minute without a sound the recognizer writes down a letter that nobody
        // has said. So it rests until there is something to hear.
        if (!this.last && this.still >= rate) {
          this.reset()
          this.lead = new SpeechLead(0.32)
          return
        }
        decoder.reset(stream)
        this.last = ''
        this.deferred = 0
        if (this.hint) this.hint = new ShortCommandHint()
      }
    }
  }
}
