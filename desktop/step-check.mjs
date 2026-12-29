// One yes can cover a whole list of steps. This looks at the screen for the steps
// that still need a yes of their own: sending, deleting, paying, passwords, and
// every place that FreeDive cannot read. Pictures and words stay in the memory of
// this computer, and whatever goes wrong here ends in a question.
import { ocrTarget, treeTarget, visibleOnly } from '../src/actions.mjs'
import { ownRisk, reasons, riskyLine, riskyQuestion, secretWords } from '../src/risk.mjs'
import { languages } from '../src/risk-words.mjs'
import { lookAt, sameLook } from './place.mjs'

const clicks = new Set(['click', 'doubleClick', 'rightClick'])

// A name that was just read on the screen needs no second look. A bare position
// does, and so does a name that the app itself has given to a control.
const unseen = (a) => a.name === 'type' || (clicks.has(a.name) && (!a[ocrTarget] || !!a[treeTarget]))

// Languages with letters of their own, and what a text reader must have to see them.
const letters = new Map(
  Object.entries({
    zh: 'chi',
    ja: 'jpn',
    ko: 'kor',
    ru: 'rus',
    uk: 'ukr',
    bg: 'bul',
    sr: 'srp',
    el: 'ell',
    ar: 'ara',
    he: 'heb',
    iw: 'heb',
    hi: 'hin',
    th: 'tha',
  }),
)

// Can FreeDive tell what the buttons of this computer say? `locale` is the language
// of the system, such as pt-BR, and `reader` that of the text reader, eng+rus.
export function understands(locale, reader) {
  const code = String(locale ?? '')
    .toLowerCase()
    .split(/[-_.@]/)[0]
  if (code === 'c' || code === 'posix') return true // Linux in plain English.
  if (!languages.has(code)) return false
  const own = letters.get(code)
  return !own || reader.split('+').some((name) => name.startsWith(own))
}

// Why one yes cannot cover a list on this computer: 'reader' without a program that
// reads the screen, 'language' if FreeDive cannot tell what the buttons say, or ''.
// `installed` asks Tesseract for its languages. A Mac with a fast reader of its own, or
// a Windows that can read, needs no Tesseract, and so no question.
export async function listGap(locale, reader, installed) {
  const names = installed && (await installed().catch(() => []))
  if (names && !names.length) return 'reader'
  const able = reader.split('+').filter((name) => !names || names.includes(name))
  return able.length && understands(locale, able.join('+')) ? '' : 'language'
}

// Reads the words in a small picture of the screen, as boxes in its pixels. The
// text reader of a Mac likes the picture as it is, and that of Windows enlarges it
// itself. Tesseract wants it enlarged. `look` is the name of the reader to use.
export function pixelReader(nativeImage, readers, language, look = 'screen') {
  return async (bytes, { width, height, scale }, signal) => {
    let picture = nativeImage.createFromBitmap(bytes, { width, height })
    const zoom = readers.own ? 1 : Math.max(1, 3 / scale)
    if (zoom > 1)
      picture = picture.resize({
        width: Math.round(width * zoom),
        height: Math.round(height * zoom),
        quality: 'best',
      })
    const words = await readers[look](picture.toDataURL(), signal, language(), zoom * scale)
    const across = (n) => (n * width) / 1000,
      down = (n) => (n * height) / 1000
    return words.map((o) => ({
      text: o.text,
      left: across(o.x - o.width / 2),
      right: across(o.x + o.width / 2),
      top: down(o.y - o.height / 2),
      bottom: down(o.y + o.height / 2),
    }))
  }
}

// ready()                  whether the screen can be seen and read at all
// place(a), pointer()      points of the screen: of a step, and of the mouse
// closeUps(points, signal) the pictures around them, as lookAt() wants them
// screenWords(signal)      all texts on the screen
// read(bytes, picture, signal)  see pixelReader
// again(bytes, picture, signal) the same from closer, where the first look can miss a short name
// secure()                 whether the system knows that a password is typed now
export function createStepCheck({ ready, place, pointer, closeUps, screenWords, read, again, secure }) {
  // What is at the points of these steps, as { why, name, … }. `why` is the reason
  // for a question, or ''. Typing happens wherever the last click was.
  async function look(steps, signal, pictures) {
    if (!steps.length) return []
    try {
      if (!ready()) throw Error('The screen cannot be read')
      const points = steps.map(({ a, now }) =>
        a.name === 'key' ? null : a.name === 'type' ? now && pointer() : place(a),
      )
      const [screen, parts] = await Promise.all([
        screenWords(signal),
        pictures ?? (points.some(Boolean) ? closeUps(points.filter(Boolean), signal) : []),
      ])
      // Typing does not need the name of its place, so one look is enough there.
      const closer = steps.filter((_, i) => points[i]).map(({ a }) => again && a.name !== 'type')
      const looks = []
      for (let i = 0; i < parts.length; i += 3)
        looks.push(
          ...(await Promise.all(
            parts
              .slice(i, i + 3)
              .map((picture, n) =>
                lookAt(
                  picture,
                  (bytes) => read(bytes, picture, signal),
                  closer[i + n] && ((bytes) => again(bytes, picture, signal)),
                ),
              ),
          )),
        )
      signal.throwIfAborted()
      return steps.map(({ a }, i) => {
        const found = points[i] ? looks.shift() : { risk: '', name: '', words: [] }
        const words = [...screen, ...found.words]
        const typing = a.name === 'type'
        let risk = found.risk
        if (typing) risk = secure() || secretWords(found.words, screen) ? 'secret' : ''
        if (a.name === 'key' && secure()) risk = 'secret'
        if (!risk && riskyQuestion(words)) risk = 'confirm'
        // The name counts once more, because a double click can start a program.
        const own = risk || typing || !found.name ? '' : ownRisk({ name: a.name, [ocrTarget]: found.name })
        return { ...found, why: reasons[risk] ?? own }
      })
    } catch {
      signal.throwIfAborted()
      return steps.map(() => ({ why: reasons.unknown, name: '' }))
    }
  }

  return {
    // Looks at a whole list before its question. `a` is the first step after its
    // name was found. The answer has a reason and a name for each step, and what
    // its place looks like now.
    async survey(a, steps, signal) {
      const list = steps.map((step, i) => (i ? step : a))
      const risks = list.map((step, i) => (visibleOnly.has(step.name) ? '' : ownRisk(step, steps[i])))
      const names = list.map((step) => step[ocrTarget] ?? '')
      const open = list.map((_, i) => i).filter((i) => !risks[i] && unseen(list[i]))
      const looks = await look(
        open.map((i) => ({ a: list[i], now: !i })),
        signal,
      )
      const seen = new Map()
      open.forEach((i, n) => {
        risks[i] = looks[n].why
        if (list[i].name === 'type') return
        names[i] = looks[n].name
        if (looks[n].picture) seen.set(steps[i], looks[n])
      })
      return { risks, names, seen }
    },

    // Right before a step that this one yes covers: why it needs its own after all,
    // or ''. `step` is the step as it was asked for, `seen` comes from the survey.
    async stepRisk(a, step, seen, signal) {
      const own = ownRisk(a, step)
      if (own || !unseen(a)) return own
      const before = clicks.has(a.name) && seen.get(step)
      let pictures
      if (before) {
        pictures = await closeUps([place(a)], signal).catch(() => signal.throwIfAborted())
        // The same button, as it was when the user has read the list.
        if (pictures && sameLook(before, pictures[0])) return before.why
      }
      const [now] = await look([{ a, now: true }], signal, pictures)
      if (now.why || !before) return now.why
      return now.name && now.name === before.name ? '' : reasons.moved
    },

    // The same for a built-in command that was spoken in hands-free mode. The user has just
    // named every step, so only what sends, deletes, pays or confirms asks. `typed` is what
    // FreeDive has typed since the last click or Enter.
    async spokenRisk(a, step, typed, signal) {
      if (a.name === 'type') return secure() ? reasons.secret : ''
      if (a.name !== 'key') return this.stepRisk(a, step, new Map(), signal)
      if (a.key === 'delete' || (a.key === 'backspace' && !typed)) return reasons.key
      if (a.key !== 'enter' && a.key !== 'space') return ''
      const line = a.key === 'enter' && riskyLine(typed)
      if (line) return reasons[line]
      const [now] = await look([{ a, now: true }], signal)
      return now.why
    },
  }
}
