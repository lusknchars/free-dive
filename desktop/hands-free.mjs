// Hands-free: the microphone stays open and nobody has to touch anything. FreeDive then
// hears every word in the room, so this file decides what was meant for it: its name and
// what follows, a built-in command right after another one, and yes, no or stop while it
// works. All else is dropped at once. Nothing here clicks or types. It passes words on.
import { randomInt } from 'node:crypto'
import { rejoin, unfinished } from './voice-intent.mjs'

const AWAKE = 8000 // This long after its name or a finished task it needs no name (ms).
const EARLY = 500 // Nobody answers a question that fast. That "yes" was for someone else.
const LATE = 15000 // By then a lone "yes" is most likely for someone else too.
const PAUSE = 5000 // "Yes" ... "maple" can come this far apart.
const CUT = 1200 // "Press control" ... "S" can come this far apart, as in duplex.mjs.

// A video can say "yes", and so can an AI app that speaks. What matters most therefore
// needs a word that only the pill shows. These are heard well, also with an accent.
export const words = {
  en: 'banana,butter,carpet,chicken,chocolate,cinema,coffee,doctor,guitar,hotel,lemon,maple,monkey,mountain,pizza,purple,river,silver,tiger,tomato,winter,yellow'.split(','),
  zh: '苹果,月亮,老虎,咖啡,钢琴,火箭,花园,窗户,橙子,大象'.split(','),
}

// At the start of what was said, or of a sentence in it: "Hey FreeDive, scroll down". With
// an accent it can sound like "free divey", and in a loud room like "three dive" or "redive".
const name =
  /(?:^|[.!?。！？]\s*)(?:(?:hey|hay|he|hi|hello|a|ok|okay|um|uh|so|and|now|please)[,.]?\s+)?(?:free|three|h?ree?|pre)[\s-]?div(?:es?|eys?|y|ie?)\b[\s,，。.:;!?！？]*/i
/** What follows the name of FreeDive. Null if it was not called. */
export function afterName(text) {
  const found = name.exec(text)
  return found && text.slice(found.index + found[0].length)
}

const spaced = (text) =>
  text
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(/[^\p{L}\p{N}']+/gu, ' ')
    .trim()
const set = (list) => new Set(list.split(','))
// Few words on purpose. People say "okay" and "yeah" all day long.
const yes = set('yes,yesplease,yesgoahead,yesdoit,approve,confirm,allow,是,是的,可以,确认,同意')
// "Now", "nos" and "knows" are what a "no" can sound like.
const no = set(
  "no,now,nos,know,knows,nope,nah,nothanks,nothankyou,notnow,cancel,cancelit,cancelthat,don't,donot,don'tdoit,donotdoit," +
    'nevermind,不,不要,不行,不用,不可以,取消,算了,别',
)
// It has to work at the first try, so it also takes what an accent or a loud room makes of
// it ("estoppy", "is topping", "starbu"). One stop too many does no harm.
const stop =
  /^(?:(?:please|no|oh|hey|ok|okay|wait|he|he's|is|i) )*(?:(?:[ie]?st(?:oo?|ar?)[bp]+|(?<=\bis )top+)(?:y|ie?|ing|ed|u)?|halt)(?: (?:it|that|now|please|stop|right now|me))*$|^请?(?:停|停止|停下|停下来|停一下)$/
const goOn = /^(?:please )?(?:continue|go on|carry on|keep going|resume)(?: please)?$|^请?继续$/

// "Then", as it is often heard as "than". After a pause it is soft and can also become
// "Ben" or "den". With a comma that is a name: "Ben, press enter" is for somebody else.
const then = /^(?:(?:(?:and|so) )?th[ae]n\b[,.]?\s*|然后[，,]?|接着[，,]?)/i
const thenHalf = /^(?:(?:and|so) )?(?:[bdz]en|dan|when|them) /i

/** What was said, as a yes, a no, a stop or a "go on". '' for anything else. */
export function reply(text) {
  const said = spaced(text).replace(/^(\S+)(?: \1)+$/, '$1') // "No no no."
  if (stop.test(said)) return 'stop'
  if (goOn.test(said)) return 'continue'
  const joined = said.replaceAll(' ', '')
  return no.has(joined) ? 'no' : yes.has(joined) ? 'yes' : ''
}

// With its name in front, the other usual ways to say yes or no are clear enough.
const sure =
  /^(?:please )?(?:yes|yeah|yep|yup|sure|ok|okay|approve|allow|confirm|go ahead|go on|continue|do it)(?: (?:yes|please|sure|go ahead|do it|it|now|thanks|thank you))*$|^(?:好|好的|行|没问题|继续)$/
const refused = /^(?:no|nope|don't|do not|cancel|never ?mind)\b|^(?:不|别|取消|算了)/

// host.open()             the start of a command is there and its end is missing
// host.busy()             there is something to stop
// host.quick()            a built-in command that the user has said is running
// host.paused()           a task waits for "continue"
// host.known(text)        whether this is a built-in command
// host.say(text, final)   words for FreeDive, host.show(text, final) only for the pill
// host.forget()           takes back the words that were passed on
// host.answer(id, yes), host.stop(), host.resume()
// host.awake(on)          whether it listens for a command or only for its name
export class HandsFree {
  constructor(host, { now = () => performance.now(), pick = (list) => list[randomInt(list.length)] } = {}) {
    Object.assign(this, { host, now, pick })
    this.until = -Infinity
    this.question = null
    this.reset()
  }

  /** The microphone was opened or closed. */
  reset() {
    this.phrase = null // What is known about the words that are being spoken.
    this.lost = -Infinity // When it last dropped words, or a task did not get to its end.
    this.#clear()
    this.sleep()
  }

  #clear() {
    this.next = '' // What to do after the running command.
    this.cut = -Infinity // When a pause has cut the command in next.
    this.start = null // The start of a command without the name that a pause has cut.
  }

  /** Something else took over. What was said until now no longer counts. */
  drop() {
    if (this.phrase) this.phrase.over = true
    this.#clear()
    this.called = false
  }

  get awake() {
    return this.now() < this.until || this.host.quick()
  }

  wake() {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.sleep(), AWAKE)
    this.timer.unref?.()
    this.until = this.now() + AWAKE
    this.#show(true)
  }

  sleep() {
    clearTimeout(this.timer)
    this.until = -Infinity
    this.called = false
    this.#show(false)
  }

  #show(on) {
    if (this.shown !== on) this.host.awake((this.shown = on))
  }

  /** Its name alone, or a click on the pill. The next words are for it, whatever they are. */
  call() {
    this.wake()
    this.called = true
  }

  /** The question on the screen, or none. Returns the word that a yes needs. */
  ask(id = null, { hard = false, lang = 'en' } = {}) {
    if (id === null) this.question = null
    else if (this.question?.id !== id) {
      const before = this.last
      const others = words[lang].filter((word) => word !== before)
      this.question = { id, before, at: this.now(), half: -Infinity, word: hard ? (this.last = this.pick(others)) : '' }
    }
    return this.question?.word ?? ''
  }

  /** The state of FreeDive has changed. */
  follow(phase, task) {
    const { next } = this
    if (phase === 'done' && next) {
      this.next = ''
      // The task ends right after this message.
      queueMicrotask(() => this.host.say(next, true))
    } else if (['idle', 'error', 'paused'].includes(phase)) {
      this.#clear()
      if (this.phrase?.rest) this.phrase.over = true
      this.lost = this.now()
    }
    if (['done', 'error', 'paused'].includes(phase) && task?.voice) this.wake()
  }

  hear(text, final) {
    const now = this.now()
    const waits = now - this.cut < CUT
    const phrase = (this.phrase ??= {
      at: now,
      awake: this.awake,
      // Meant for FreeDive even without the name: what follows its name alone, and the
      // rest of a command that a pause has cut.
      mine: this.called || this.host.open() || waits,
      rest: waits, // It goes on with the command in next.
      start: now - this.start?.at < CUT ? this.start : null,
      named: false,
      now: false, // Passed on as a command.
      shown: false,
      over: false,
    })
    this.cut = -Infinity
    this.start = null
    if (final) this.phrase = null
    text = text.trim()
    if (phrase.over) return
    if (!text) return final && phrase.now ? this.host.forget() : undefined
    const rest = afterName(text)
    const mine = rest !== null || phrase.mine
    const said = rest ?? text
    if (!mine && phrase.named) {
      // The recognizer has taken the name back.
      if (phrase.now) this.host.forget()
      phrase.named = phrase.now = false
      return this.sleep()
    }
    phrase.named ||= rest !== null
    const kind = reply(said)
    // The first word is enough for a stop, and nobody needs a name for it. With nothing to
    // stop it can be the start of something else: "FreeDive, stop the music".
    const working = this.host.busy() || !!this.question
    if (kind === 'stop' && (working || (mine && final))) {
      phrase.over = true
      this.#clear()
      // After a stop comes something better to do. With nothing to stop it goes to sleep.
      if (working) this.wake()
      else this.sleep()
      this.called = false
      return this.host.stop()
    }
    if (mine && !said) return final ? this.call() : this.wake()
    if (phrase.now) return this.#command(said, final, phrase)
    if (this.question) return final ? this.#answer(said, mine, phrase) : undefined
    if (kind === 'continue' && this.host.paused() && (mine || phrase.awake))
      return final ? this.host.resume() : undefined
    if (mine) return this.#command(said, final, phrase)
    // Without the name, only words that are a command from start to end, and only when
    // nothing else is going on. A pause can have cut them: "press control … S".
    const { start } = phrase
    const whole = start ? rejoin(start.text, said) : said
    const clear = then.test(whole)
    const next = whole.replace(clear ? then : thenHalf, '')
    // "Then press enter" goes on from what came before. If that was dropped or has failed,
    // nobody knows what Enter would do now.
    const goesOn = /^and\b/i.test(said) || then.test(said) || thenHalf.test(said)
    const torn = goesOn && phrase.at - this.lost < PAUSE
    const free = (start ? start.free : phrase.awake && !torn) && (!this.host.busy() || this.host.quick())
    // "Then tight …" is how "then type …" can be heard. Without "then" it is only talk.
    const talk = clear ? /^type,? of\b/i : /^(?:type,? of|typed|types|tight)\b/i
    const counts = free && kind !== 'stop' && !talk.test(next) && this.host.known(next)
    if (counts && final) return this.#command(next, true, phrase)
    // On the pill, "press enter, then type" stays there until the text comes.
    const shown = counts || (phrase.shown && unfinished(next))
    if (shown || phrase.shown) this.host.show(shown ? next : '', final)
    phrase.shown = shown
    if (!final) return
    if (next) this.lost = now // Not for a "then" alone.
    if (unfinished(next || said)) this.start = { text: next || said, at: now, free }
  }

  #command(text, final, phrase) {
    this.wake()
    if (final) {
      this.called = false
      this.lost = -Infinity
    }
    // A new command stops the old one. That would leave a line half typed.
    phrase.now ||= !this.host.quick()
    if (phrase.now) return this.host.say(text, final)
    const goesOn = phrase.rest && this.next
    const next = goesOn ? rejoin(this.next, text) : this.next + (this.next && ' then ') + text
    this.host.show(goesOn ? next : text, final)
    if (!final) return
    this.next = next
    if (unfinished(next)) this.cut = this.now()
  }

  #answer(said, mine, phrase) {
    const { id, word, before, at } = this.question
    const text = spaced(said)
    const found = word && Object.values(words).flat().find((w) => new RegExp(`(?<![a-z])${w}s?(?![a-z])`).test(text))
    const rest = found ? spaced(text.replace(new RegExp(found + 's?'), ' ')) : text
    const agrees = rest ? reply(rest) === 'yes' || (mine && sure.test(rest)) : this.now() - this.question.half < PAUSE
    if (reply(rest) === 'no' || (mine && refused.test(rest))) return this.host.answer(id, false)
    if (!agrees) {
      if (!mine || !rest) return
      // Something else instead of an answer.
      this.wake()
      this.called = false
      return this.host.say(said, true)
    }
    const age = phrase.at - at
    if (age < EARLY) return
    if (!word) return mine || age < LATE ? this.host.answer(id, true) : undefined
    if (!found) this.question.half = this.now() // The word can follow.
    else if (found === word) this.host.answer(id, true)
    // Whoever says another word does not see the pill. That is not a guessing game.
    else if (found !== before) this.host.answer(id, false)
  }
}
