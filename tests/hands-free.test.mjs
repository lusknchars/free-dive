import test from 'node:test'
import assert from 'node:assert/strict'
import { SpeechTurns } from '../desktop/duplex.mjs'
import { HandsFree, afterName, reply, words } from '../desktop/hands-free.mjs'
import { planLocal } from '../src/local.mjs'
import { clock } from './clock.mjs'

const known = (text) => {
  try {
    return !!planLocal(text, undefined, { voice: true })
  } catch {
    return false
  }
}

// `is` says what FreeDive is doing, `took()` what has been done with the words since then.
function start(t) {
  const pass = clock(t)
  const is = { open: false, busy: false, quick: false, paused: false }
  let log = []
  const ears = new HandsFree(
    {
      open: () => is.open,
      busy: () => is.busy,
      quick: () => is.quick,
      paused: () => is.paused,
      known,
      say: (text, final) => log.push((final ? 'say ' : 'part ') + text),
      show: (text, final) => log.push((final ? 'shown ' : 'show ') + text),
      forget: () => log.push('forget'),
      answer: (id, yes) => log.push((yes ? 'yes ' : 'no ') + id),
      stop: () => log.push('stop'),
      resume: () => log.push('resume'),
      awake: (on) => log.push(on ? 'awake' : 'asleep'),
    },
    { pick: (list) => list[0] },
  )
  const took = () => {
    const all = log
    log = []
    return all
  }
  took()
  // A whole phrase, as the recognizer sends it: word by word, then the end.
  const say = (text) => {
    const parts = text.split(' ')
    for (let i = 1; i <= parts.length; i++) ears.hear(parts.slice(0, i).join(' '), false)
    ears.hear(text, true)
    return took()
  }
  return { ears, is, pass, say, took }
}
const commands = (log) => log.filter((o) => !/^(?:part |show |awake|asleep)/.test(o))

test('the name counts at the start of a sentence, in every way it is heard', () => {
  for (const [text, rest] of [
    ['Free dive scroll down', 'scroll down'],
    ['FreeDive, scroll down.', 'scroll down.'],
    ['Hey free dive, click on Save', 'click on Save'],
    ['Free divey, yes', 'yes'],
    ['Um, free-dive. New tab', 'New tab'],
    ['That is done. FreeDive, new tab', 'new tab'],
    ['Please FreeDive', ''],
    ['Free dives', ''],
    ['Three dive, new tab', 'new tab'],
    ['A free dive scroll down', 'scroll down'],
    ['HREDive new tab', 'new tab'],
    ['Pre divi, yes', 'yes'],
  ])
    assert.equal(afterName(text), rest, text)
  for (const text of [
    'I told FreeDive to scroll down',
    'the free dive was great',
    'Free diving is a sport',
    'Free drive',
    'Free divers',
    'We did three dives',
    'Three divers',
    'scroll down',
    '',
  ])
    assert.equal(afterName(text), null, text)
})

test('yes, no, stop and continue are whole phrases, also with an accent', () => {
  const heard = {
    yes: ['Yes', 'Yes.', 'yes, please', 'Yes yes', 'confirm', '是的', '可以'],
    no: ['No', 'Now', 'Nos', 'No, no, no.', 'don’t', 'Never mind', 'cancel that', '不要'],
    stop: ['Stop', 'Stop!', 'stop it', 'No, stop', 'please stop now', 'Stob', 'Istoppy', 'Starby', 'Starb me', 'He stopping', '停'],
    continue: ['continue', 'Go on.', 'keep going please', '继续'],
    '': ['okay', 'yeah', 'start', 'stop the music', 'the yes', 'no idea', 'step', 'store', 'know that', 'go on Safari', ''],
  }
  for (const [kind, texts] of Object.entries(heard))
    for (const text of texts) assert.equal(reply(text), kind, text)
})

test('words that are not for FreeDive go nowhere, also commands', (t) => {
  const { ears, say } = start(t)
  for (const text of ['scroll down', 'yes', 'no', 'stop', 'continue', 'Shall we have lunch', 'delete all of it'])
    assert.deepEqual(say(text), [], text)
  assert.equal(ears.awake, false)
})

test('the name and a command in one breath', (t) => {
  const { say } = start(t)
  assert.deepEqual(say('FreeDive scroll down'), ['awake', 'part scroll', 'part scroll down', 'say scroll down'])
})

test('after the name alone, the next words are the command', async (t) => {
  const { say, pass } = start(t)
  assert.deepEqual(say('FreeDive'), ['awake'])
  await pass(3000)
  assert.deepEqual(commands(say('open my last mail')), ['say open my last mail'])
  // That was it. The words after them are not for FreeDive again.
  assert.deepEqual(commands(say('and what about lunch')), [])
  // Nobody said anything for a while.
  await pass(9000)
  assert.deepEqual(say('FreeDive'), ['asleep', 'awake'])
  await pass(7990)
  assert.deepEqual(commands(say('new tab')), ['say new tab'])
  await pass(20000)
  say('FreeDive')
  await pass(8010)
  assert.deepEqual(commands(say('open my last mail')), [])
})

test('for a moment after a task a built-in command needs no name', async (t) => {
  const { ears, say, pass, took } = start(t)
  say('FreeDive scroll down')
  ears.follow('done', { voice: true })
  took()
  await pass(4000)
  assert.deepEqual(say('then scroll up'), ['show scroll up', 'say scroll up'])
  // Only a command from start to end. All else is somebody talking, and so is what goes on from it.
  for (const text of ['I would scroll down now', 'type of thing', 'type, of course', 'typed hello', 'tight schedule today', 'then scroll up'])
    assert.deepEqual(say(text), [], text)
  assert.deepEqual(say('scroll up'), ['show scroll up', 'say scroll up'])
  await pass(8001)
  took()
  assert.deepEqual(say('scroll up'), [])
  // A task that an AI app or a hand has started wakes nothing.
  ears.follow('done', { voice: false })
  assert.deepEqual(say('scroll up'), [])
})

test('while a model works, only its name, a stop and an answer count', (t) => {
  const { ears, is, say, took } = start(t)
  say('FreeDive book a table')
  Object.assign(is, { busy: true })
  ears.follow('thinking', { voice: true })
  took()
  assert.deepEqual(commands(say('scroll down')), [])
  assert.deepEqual(commands(say('FreeDive scroll down')), ['say scroll down'])
})

test('a command that follows a running one waits for its end', async (t) => {
  const { ears, is, say, took } = start(t)
  say('FreeDive type npm test')
  Object.assign(is, { busy: true, quick: true })
  took()
  assert.deepEqual(commands(say('then press enter')), ['shown press enter'])
  assert.deepEqual(commands(say('FreeDive new tab')), ['shown new tab'])
  Object.assign(is, { busy: false, quick: false })
  ears.follow('done', { voice: true })
  await Promise.resolve()
  assert.deepEqual(commands(took()), ['say press enter then new tab'])
  // It is done once. An error or a stop forgets what waits.
  ears.follow('done', { voice: true })
  await Promise.resolve()
  assert.deepEqual(commands(took()), [])
  for (const end of ['error', 'paused', 'idle']) {
    Object.assign(is, { busy: true, quick: true })
    say('FreeDive press enter')
    Object.assign(is, { busy: false, quick: false })
    ears.follow(end, { voice: true })
    ears.follow('done', { voice: true })
    await Promise.resolve()
    assert.deepEqual(commands(took()), [], end)
  }
})

test('without the name too, a short pause inside a command does no harm', async (t) => {
  const { ears, is, say, pass, took } = start(t)
  // The pieces of what was said after a finished task, and what is done then.
  const hear = async (pieces, pause = 600) => {
    ears.reset()
    ears.follow('done', { voice: true })
    took()
    const did = []
    for (const piece of pieces) {
      did.push(...say(piece).filter((o) => o.startsWith('say ')))
      await pass(pause)
    }
    return did.map((o) => o.slice(4))
  }
  for (const [pieces, ...did] of [
    [
      ['Press control.', 'S, then type rooftop party', 'Then press enter.'],
      'Press control S, then type rooftop party',
      'press enter.',
    ],
    [['press', 'control', 'shift', 'tab'], 'press control shift tab'],
    [['press enter, then type', 'June twentieth'], 'press enter, then type June twentieth'],
    [['type', 'undo'], 'type undo'],
    [['click', 'save'], 'click save'],
    [['scroll down', 'then', 'press enter'], 'scroll down', 'press enter'],
    // As it can be heard.
    [['press enter', 'Then type, bring a snack'], 'press enter', 'type, bring a snack'],
    [['press enter', 'Then tight bring a snack'], 'press enter', 'tight bring a snack'],
    [['press enter', 'Than press control S'], 'press enter', 'press control S'],
    [['press enter', 'So then press control', 'S'], 'press enter', 'press control S'],
    [['press enter, then type,', 'hello'], 'press enter, then type, hello'],
    [['press enter', 'then type of thing'], 'press enter'],
    [['tight schedule', 'then tight again']],
    // Who begins again.
    [['type', 'type hello'], 'type hello'],
    [['press control', 'press control S'], 'press control S'],
    // It is not clear what was meant. Then nothing is done, also not the end of it.
    [['press control', 'press enter']],
    [['press control', 'new tab', 'then press enter']],
    [['type', 'stop']],
    [['and we went home and then', 'scroll up']],
  ])
    assert.deepEqual(await hear(pieces), did, pieces.join(' … '))
  // After a longer pause the rest may be something else.
  assert.deepEqual(await hear(['press control', 'S', 'then press enter'], 1300), [])
  assert.deepEqual(await hear(['type', 'scroll down'], 1300), ['scroll down'])

  // On the pill, a command stays there until its end comes.
  await hear([])
  const parts = ['press enter,', 'press enter, then', 'press enter, then type']
  assert.deepEqual(say(parts[2]), [...parts.map((o) => 'show ' + o), 'shown ' + parts[2]])
  assert.deepEqual(say('hello'), [`show ${parts[2]} hello`, `say ${parts[2]} hello`])

  // A stop always stops.
  Object.assign(is, { busy: true, quick: true })
  assert.deepEqual(commands(say('press control')), [])
  assert.deepEqual(commands(say('stop')), ['stop'])
})

test('what goes on from a step that has failed is not done alone', async (t) => {
  const { ears, say, pass, took } = start(t)
  for (const phase of ['error', 'paused']) {
    ears.follow(phase, { voice: true })
    took()
    for (const text of ['then click Styles', 'and press enter', 'than press enter', 'so then press enter', 'Ben press enter'])
      assert.deepEqual(commands(say(text)), [], text)
    assert.deepEqual(commands(say('press enter')), ['say press enter'])
  }
  ears.follow('error', { voice: true })
  await pass(5001)
  assert.deepEqual(commands(say('then press enter')), ['say press enter'])
})

test('"then" after a pause is soft and can be heard as another word', (t) => {
  const { say } = start(t)
  for (const word of ['Ben', 'den', 'Than', 'and then', 'when']) {
    say('FreeDive, type good morning')
    assert.deepEqual(commands(say(word + ' press control S')), ['say press control S'], word)
  }
  // The same word as a name, and words that are no command.
  for (const text of ['Ben, press control S', 'Ben presses control S', 'Ben typed hello', 'when it is done']) {
    say('FreeDive, type good morning')
    assert.deepEqual(commands(say(text)), [], text)
  }
})

test('a command that a pause has cut while another one runs', async (t) => {
  const { ears, is, say, pass, took } = start(t)
  const busy = async () => {
    say('FreeDive scroll down')
    Object.assign(is, { busy: true, quick: true })
    assert.deepEqual(commands(say('FreeDive press control')), ['shown press control'])
    await pass(600)
  }
  const ends = async (phase) => {
    Object.assign(is, { busy: false, quick: false })
    took()
    ears.follow(phase, { voice: true })
    await pass(1)
    return commands(took())
  }
  await busy()
  assert.deepEqual(commands(say('S')), ['shown press control S'])
  assert.deepEqual(await ends('done'), ['say press control S'])
  // The rest does not count alone if the start is gone.
  await busy()
  assert.deepEqual(await ends('error'), [])
  assert.deepEqual(commands(say('S')), [])
  await busy()
  ears.hear('scroll', false)
  assert.deepEqual(await ends('error'), [])
  ears.hear('scroll down', true)
  assert.deepEqual(commands(took()), [])
})

test('the whole way: from the pieces of what was said to the steps', async (t) => {
  const pass = clock(t)
  const did = []
  let runs = false
  const turns = new SpeechTurns({
    preview: { cancel() {}, partial() {} },
    timing() {},
    transcript() {},
    takeover() {},
    submit: (text) => (runs = !!did.push(text)),
  })
  const ears = new HandsFree({
    open: () => !!turns.current?.prefix && !turns.current.committed,
    busy: () => runs,
    quick: () => runs,
    paused: () => false,
    known,
    say: (text, final) => turns.local(text, final),
    show() {},
    forget: () => turns.reset(),
    answer: assert.fail,
    stop: assert.fail,
    resume: assert.fail,
    awake() {},
  })
  const hear = async (...pieces) => {
    for (const piece of pieces) {
      ears.hear(piece, false)
      ears.hear(piece, true)
      await pass(600)
    }
  }
  const done = async () => {
    runs = false
    ears.follow('done', { voice: true })
    await pass(600)
    return did.splice(0)
  }
  await hear('FreeDive, type Friday rooftop party', 'Then click styles', 'Then click title.')
  assert.deepEqual(await done(), ['type Friday rooftop party', 'click styles then click title.'])
  assert.deepEqual(await done(), [])
  await hear('Press control.', 'S, then type rooftop party', 'Then press enter.')
  assert.deepEqual(await done(), ['Press control S, then type rooftop party', 'press enter.'])
  assert.deepEqual(await done(), [])
  await hear('FreeDive, press control', 'S')
  assert.deepEqual(await done(), ['press control S'])
})

test('stop needs no name and does not wait for the end of the phrase', async (t) => {
  const { ears, is, say, took, pass } = start(t)
  is.busy = true
  ears.hear('Stop', false)
  assert.deepEqual(took(), ['awake', 'stop'])
  // The rest of that phrase changes nothing, and it stops once.
  ears.hear('Stop it', false)
  ears.hear('Stop it.', true)
  assert.deepEqual(took(), [])
  // What to do instead can follow at once.
  is.busy = false
  assert.deepEqual(commands(say('scroll up')), ['say scroll up'])
  // With nothing to stop it is only a word, and with the name it sends FreeDive to sleep.
  await pass(9000)
  took()
  assert.deepEqual(say('stop'), [])
  assert.deepEqual(say('FreeDive'), ['awake'])
  assert.deepEqual(say('stop'), ['part stop', 'asleep', 'stop'])
  assert.deepEqual(commands(say('scroll up')), [])
  // "Stop the music" is something to do.
  assert.deepEqual(commands(say('FreeDive stop the music')), ['say stop the music'])
})

test('a command that a pause has cut goes on without the name', (t) => {
  const { is, say } = start(t)
  assert.deepEqual(commands(say('FreeDive type')), ['say type'])
  is.open = true
  assert.deepEqual(commands(say('hello world')), ['say hello world'])
  is.open = false
  assert.deepEqual(commands(say('hello world')), [])
})

test('a name that the recognizer takes back takes the words back', (t) => {
  const { ears, took } = start(t)
  ears.hear('Free dive', false)
  ears.hear('Free dive in', false)
  ears.hear('Free diving in', false)
  ears.hear('Free diving in winter is cold', true)
  assert.deepEqual(took(), ['awake', 'part in', 'forget', 'asleep'])
  ears.hear('FreeDive scroll', false)
  ears.hear('', true)
  assert.deepEqual(took(), ['awake', 'part scroll', 'forget'])
})

test('a harmless question takes a lone yes for a while, then only with the name', async (t) => {
  const { ears, is, say, pass, took } = start(t)
  is.busy = true
  assert.equal(ears.ask(1), '')
  // Too early: that yes was for somebody else.
  assert.deepEqual(say('yes'), [])
  await pass(600)
  assert.deepEqual(say('yeah that is what I said'), [])
  assert.deepEqual(say('Yes.'), ['yes 1'])
  ears.ask(2)
  await pass(600)
  assert.deepEqual(say('no'), ['no 2'])
  ears.ask(3)
  await pass(15001)
  assert.deepEqual(say('yes'), [])
  assert.deepEqual(say('no'), ['no 3'])
  assert.deepEqual(say('FreeDive yes'), ['awake', 'yes 3'])
  // With the name, the other usual words are clear.
  assert.deepEqual(say('FreeDive go ahead'), ['yes 3'])
  assert.deepEqual(say('FreeDive cancel this please'), ['no 3'])
  assert.deepEqual(say('stop'), ['stop'])
  // Something else instead of an answer.
  took()
  assert.deepEqual(commands(say('FreeDive scroll down')), ['say scroll down'])
  ears.ask(null)
  assert.deepEqual(commands(say('yes')), [])
})

test('what matters needs the word that only the pill shows', async (t) => {
  const { ears, is, say, pass } = start(t)
  is.busy = true
  const word = ears.ask(1, { hard: true })
  assert.equal(word, words.en[0])
  assert.equal(ears.ask(1, { hard: true }), word)
  await pass(600)
  for (const text of ['yes', 'FreeDive yes', 'FreeDive go ahead']) assert.deepEqual(commands(say(text)), [], text)
  assert.deepEqual(say(`Yes, ${word}.`), ['yes 1'])
  await pass(60000)
  assert.deepEqual(commands(say(`FreeDive, yes ${word}`)), ['yes 1'])
  // A question never has the word of the one before it.
  const next = ears.ask(2, { hard: true })
  assert.notEqual(next, word)
  await pass(600)
  assert.deepEqual(say(`yes ${word}`), [])
  assert.deepEqual(say(`no ${next}`), ['no 2'])
  assert.deepEqual(say('no'), ['no 2'])
  // The word can come after a pause, but means nothing alone.
  await pass(6000)
  assert.deepEqual(say(next), [])
  assert.deepEqual(say('Yes'), [])
  await pass(2000)
  assert.deepEqual(commands(say(next)), ['yes 2'])
  assert.deepEqual(say('Yes'), [])
  await pass(5001)
  assert.deepEqual(say(next), [])
})

test('nobody can guess the word', async (t) => {
  const { ears, is, say, pass } = start(t)
  is.busy = true
  ears.ask(1, { hard: true })
  await pass(600)
  assert.deepEqual(say(`yes ${words.en[5]}`), ['no 1'])
  // Without the word there is nothing to guess.
  ears.ask(2)
  await pass(600)
  assert.deepEqual(say(`yes ${words.en[5]}`), [])
  // The words differ clearly, so that none is heard as another.
  for (const list of Object.values(words)) {
    assert.equal(new Set(list).size, list.length)
    for (const a of list) assert.ok(!list.some((b) => a !== b && b.includes(a)), a)
  }
  assert.ok(words.en.length >= 20)
})

test('a click or a shortcut is as good as the name', (t) => {
  const { ears, say, took } = start(t)
  ears.call()
  assert.deepEqual(took(), ['awake'])
  assert.deepEqual(commands(say('open my last mail')), ['say open my last mail'])
})

test('a paused task goes on when it is told to', (t) => {
  const { ears, is, say, took } = start(t)
  Object.assign(is, { busy: true, paused: true })
  assert.deepEqual(say('continue'), [])
  assert.deepEqual(commands(say('FreeDive continue')), ['resume'])
  ears.follow('paused', { voice: true })
  took()
  assert.deepEqual(commands(say('go on')), ['resume'])
})

test('closing the microphone or taking over ends what was said', async (t) => {
  const { ears, is, say, took } = start(t)
  say('FreeDive')
  ears.reset()
  assert.deepEqual(took(), ['asleep'])
  assert.deepEqual(say('open my last mail'), [])
  say('FreeDive')
  ears.hear('open my', false)
  ears.drop()
  took()
  ears.hear('open my last mail', true)
  assert.deepEqual(took(), [])
  Object.assign(is, { busy: true, quick: true })
  say('FreeDive press enter')
  ears.drop()
  Object.assign(is, { busy: false, quick: false })
  ears.follow('done', { voice: true })
  await Promise.resolve()
  assert.deepEqual(commands(took()), [])
})
