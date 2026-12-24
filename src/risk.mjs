// Which steps a person approves one by one, even after one yes for a whole list.
// All of this runs on the computer, and whatever has no clear meaning asks.
import { caution, ocrTarget, reasons, staysInWindow } from './actions.mjs'
import { cancel, doubts, innocent, plain, warnings, words } from './risk-words.mjs'

export { reasons }

const special = { ß: 'ss', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', æ: 'ae', œ: 'oe', ı: 'i', ς: 'σ' }

// One spelling for "Löschen", "LÖSCHEN" and "loschen". Invisible characters go. "PIN"
// in capitals is a secret number, and to "pin" a tab is not.
function clean(text) {
  return String(text)
    .normalize('NFKC')
    .replace(/(?<!\p{L})PIN(?!\p{Script=Latin})/gu, 'pincode')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f\u0591-\u05c7\u0640\u064b-\u065f\u0670\u093c]|\p{Cf}/gu, '')
    .replace(/\u02bc/g, "'") // The apostrophe of Ukrainian names is no letter.
    .normalize('NFC')
    .replace(/[ßøłđðþæœıς]/g, (c) => special[c])
}
// Letters of other alphabets that look like Latin ones: "Рay" with a Russian first
// letter. Readers mix them up too. '' if one of them has no such twin.
const twins = Object.fromEntries(
  'аa вb сc еe нh іi јj кk мm оo рp ѕs тt уy хx ԁd ԛq ԝw αa βb εe ζz ηh ιi κk μm νn οo ρp τt υy χx'
    .split(' ')
    .map((pair) => [...pair]),
)
const foreign = /[\p{Script=Cyrillic}\p{Script=Greek}]/gu
function latin(text) {
  const letters = text.match(foreign)
  return letters?.every((c) => twins[c]) ? text.replace(foreign, (c) => twins[c]) : ''
}

const spaced = (text) => text.replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()

// Letters that a reader mixes up get one form: "De1ete" and "Submlt" still match.
const blur = (text) =>
  spaced(
    text
      .replace(/(?<=\p{L})[1|!](?=\p{L})/gu, 'l')
      .replace(/0(?=\p{L})|(?<=\p{L})0/gu, 'o')
      .replace(/5(?=\p{L})|(?<=\p{L})5/gu, 's'),
  )
    .replace(/i/g, 'l')
    .replace(/rn/g, 'm')
    .replace(/vv/g, 'w')

// Scripts without spaces or capitals match inside a word too.
const close =
  /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}\p{Script=Thai}]/u
// These have spaces, so in a sentence the end of one word and the start of the next
// make no third one. In a short name a reader can miss a space or see one too many.
const parted = /[\p{scx=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}]/u
const known =
  /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}\p{Script=Thai}]/u

function matcher(lists) {
  const start = new Set()
  const whole = new Set()
  const only = new Set()
  const inside = new Set()
  for (const entry of lists.join(', ').split(',')) {
    const word = entry.trim()
    const text = spaced(clean(word))
    if (!text) continue
    if (word.startsWith('=')) only.add(text)
    else if (word.endsWith('.')) whole.add(text)
    else (close.test(text) ? inside : start).add(text)
  }
  const any = (set) => [...set].join('|') || '(?!)'
  const blurred = (set) => new Set([...set].map(blur))
  // Not from the middle of a word or of a number: "42fa" is no "2fa".
  const word = (starts, wholes) =>
    new RegExp(`(?<![\\p{L}\\p{M}]|\\d(?=\\d))(?:${any(starts)}|(?:${any(wholes)})(?![\\p{L}\\p{M}]))`, 'u')
  // A button can show wide gaps, and then its word is read in pieces: "SUB MIT".
  // Or the gap is so small that two words are read as one: "Paynow".
  const long = (set) => new Set([...set].filter((text) => !text.includes(' ') || text.length > 7))
  const pieces = new RegExp(
    `^(?:${any(long(start))}|(?:${any(long(whole))})(?:now|all|it|me|order|with.*)?$)`.replaceAll(' ', ''),
    'u',
  )
  const exact = word(start, whole)
  const similar = word(blurred(start), blurred(whole))
  // A vowel sign after the last letter makes another Thai word: "ลบ" is no "ลบั้".
  const within = new RegExp(
    `(?:${any(inside)})(?![\\u0e31\\u0e34-\\u0e3a\\u0e47-\\u0e4e])`.replaceAll(' ', ' ?'),
    'u',
  )
  const names = new Set([...only, ...[...only].map((text) => text.replaceAll(' ', ''))])
  return (raw) => {
    const text = spaced(raw)
    const parts = text.split(' ')
    const joined = parts.join('')
    const short = parts.length < 5
    return (
      exact.test(text) ||
      similar.test(blur(raw)) ||
      within.test(short || !parted.test(text) ? joined : text) ||
      names.has(text) ||
      names.has(joined) ||
      ((short || parts.every((part) => [...part].length < 3)) && pieces.test(joined))
    )
  }
}

const groups = Object.entries(words).map(([group, lists]) => [group, matcher(lists)])
const only = (...names) => groups.filter(([group]) => names.includes(group))
const warned = matcher(warnings)
const doubtful = matcher(doubts)
const chance = new RegExp(
  innocent
    .split(',')
    .map((name) => spaced(clean(name)).replaceAll(' ', ' ?'))
    .join('|'),
  'gu',
)
const harmlessNames = new Set(plain.split(',').map((word) => word.trim()))
const cancels = cancel.split(',').map((word) => spaced(clean(word)))
const cancelled = new RegExp(`^(?:${cancels.join('|')}) `, 'u')

const money =
  /(?:[$€£¥￥₹₽₩₺₴₫฿₪₦₱₿₡₲₵₸₼₾]|(?<!\p{L})(?:usd|eur|gbp|brl|r\$|chf|cny|rmb|jpy|inr|pln|kr|zł|zl|kč|kc|ft|lei|btc|eth))\s*\d|\d\s*(?:[$€£¥￥₹₽₩₺₴₫฿₪₦₱₿₡₲₵₸₼₾]|(?:usd|eur|gbp|brl|chf|cny|rmb|jpy|inr|pln|kr|zl|kc|ft|lei|lv|btc|eth|руб|грн|元|円|원)(?!\p{L}))/u
const program =
  /\.(?:exe|msix?|appx|bat|cmd|ps1|vbs|wsf|hta|scr|lnk|reg|jar|app|pkg|dmg|command|sh|run|deb|rpm|appimage|apk|iso|workflow|scpt)(?![\p{L}\p{N}])/u
const script = /\.(?:js|jse|py|pyw|rb|pl)(?![\p{L}\p{N}])/u
const mixed =
  /\p{Script=Latin}[\p{Script=Cyrillic}\p{Script=Greek}]|[\p{Script=Cyrillic}\p{Script=Greek}]\p{Script=Latin}/u

function match(raw, list) {
  const text = raw.replace(chance, ' ')
  const group = list.find(([, test]) => test(text))?.[0] ?? ''
  return group === 'account' ? 'secret' : group
}

// Two letters are the least that can say what a button does.
function readable(text) {
  const letters = text.match(/\p{L}/gu) ?? []
  return letters.length > 1 && letters.every((c) => known.test(c)) && !mixed.test(text)
}

// What a reader makes of an icon or an empty checkbox in front of a name: "C) Star" and
// "£7] Show the clock". With both of its brackets, "(£7)" is a price.
const drawn = /^(?:\(?\p{L}{1,2}|[$€£¥]\s?\d{1,2})[\])](?:\s+|$)/u

// The risk in the name of a button, a menu item or a link. '' means harmless.
export function riskOf(text) {
  const raw = clean(text)
  const bare = raw.replace(drawn, '')
  if (money.test(bare)) return 'pay'
  if (harmlessNames.has(spaced(raw))) return ''
  const twin = latin(raw)
  const group = match(raw, groups) || (bare !== raw && match(bare, groups)) || (twin && match(twin, groups))
  if (group) return group
  if (cancelled.test(spaced(raw) + ' ') && !cancels.includes(spaced(raw))) return 'delete'
  if (program.test(raw)) return 'confirm'
  return readable(mixed.test(raw) && twin ? twin : raw) ? '' : 'unknown'
}

// What a step is meant to do, in the words of the model that planned it.
const effects = only('pay', 'delete', 'send', 'secret')
const past = matcher([
  'sent., posted, published, shared., uploaded, ordered, booked, paid, bought, sold, printed, replied, forwarded, ' +
    'erased, cleared, emptied, closes without, 已发, 已删, 已付',
])
export function riskyEffect(text) {
  const raw = clean(text)
  return match(raw, effects) || (past(raw) ? 'send' : '')
}

// A line that Enter would run in a terminal. Some commands delete or change a lot and
// never ask.
const shell =
  /(?:^|[;&|(]\s*)(?:sudo|doas|su|rmdir|rd|del|erase|dd|mkfs\S*|format|diskutil|shutdown|reboot|halt|kill|killall|pkill|truncate|shred|chmod|chown|mv)(?=\s|$)|\brm\b|\s-delete\b|\|\s*(?:sudo\s+)?(?:ba|z|da)?sh\b|\bgit\s+(?:checkout|switch|reset|clean|restore|rebase|stash)\b/i
export const riskyLine = (text) => (shell.test(text) ? 'delete' : riskyEffect(text))

// A dialog that asks about something risky. Then even "Cancel" and "Keep" get
// their own question, because the name alone does not say what they do there.
const asking = only('pay', 'delete', 'send', 'confirm')
const answers = new Set([
  ...cancels,
  ...'yes no ok okay keep not now 取消 是 否 확인 취소 キャンセル'.split(' '),
  'not now',
])
export function riskyQuestion(texts) {
  const lines = texts.map(clean)
  if (lines.some((line) => warned(line) || (doubtful(line) && match(line, asking)))) return true
  if (!lines.some((line) => answers.has(spaced(line)))) return false
  return lines.some((line) => /[?？؟;]\s*$/u.test(line) && match(line, asking))
}

// Is there a field for a password, a card or a code? `near` are the words around the
// place where the text goes, and `far` is the rest of the screen, for the field with
// the cursor can be anywhere. The hashes and ids of developers never count: "2fa8d84"
// and "a5c0d4" contain such words by chance.
const secrets = only('secret')
const ids = /(?:\p{L}+\d+|\d+\p{L}+){2,}[\p{L}\d]*/gu
const secret = (text, list = secrets) => !!match(clean(text).replace(ids, ' '), list)

// Far away, a label is short, and a sentence has to say more than one word of it: "enter
// the code", "your password". So an article about passwords does not count, and neither
// do lines of a program and names of files.
const phrases = words.secret.join(', ').split(',')
const inFull = [['secret', matcher(phrases.filter((entry) => !entry.includes('=') && entry.trim().includes(' ')))]]
const code =
  /(?<!=)={1,3}(?!=)|[{}`]|(?<![\p{L}\p{N}_$.])[a-z_$][\w$.]*\(|[!-~];\s*$|["'][\w.-]+["']\s*:|^\s*(?:\/\/|\/\*|#|--|<!--)|<\/?[a-z]/u
const file = /[\p{L}\p{N}_./\\-]*\.[a-z][a-z0-9]{0,4}(?![\p{L}\p{N}_])/gu
const wide = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{Script=Thai}]/gu
const isLong = (text) => spaced(text).split(' ').length + (text.match(wide)?.length ?? 0) / 4 > 9
function label(text) {
  if (code.test(text)) return false
  const rest = text.replace(file, ' ')
  return secret(rest, isLong(rest) ? inFull : secrets)
}
export const secretWords = (near, far = []) => near.some((text) => secret(text)) || far.some(label)

function cardNumber(digits) {
  if (!/^\d{13,19}$/.test(digits)) return false
  const sum = [...digits].reverse().reduce((total, c, i) => {
    const n = Number(c) * (i % 2 ? 2 : 1)
    return total + (n > 9 ? n - 9 : n)
  }, 0)
  return sum % 10 === 0
}

// Text to type that looks like a password, a key, a card or account number, or one
// of the short codes that arrive by phone.
export function secretText(text) {
  const s = text.trim()
  if (/^\d{3}[ -]?\d{3}$/.test(s)) return true
  if (cardNumber(s.replace(/[ -]/g, ''))) return true
  if (/^[a-z]{2}\d{2}[a-z0-9]{11,30}$/i.test(s.replaceAll(' ', ''))) return true
  if (/-----BEGIN|(?:^|\s)(?:sk|pk|ghp|gho|ghs|xox[abp]|glpat|AKIA|AIza|eyJ)[-_A-Za-z0-9]{12,}/.test(s))
    return true
  if (/\s/.test(s) || /^(?:https?:\/\/|www\.)/i.test(s) || /^[^@]+@[\w-]+(?:\.[\w-]+)+$/.test(s)) return false
  const kinds = [/\p{Ll}/u, /\p{Lu}/u, /\d/, /[^\p{L}\p{M}\d]/u].filter((kind) => kind.test(s)).length
  return s.length >= 8 && (kinds > 2 || (s.length >= 20 && /\d/.test(s) && /[a-z]/i.test(s)))
}

// Enter sends, Delete deletes, Space presses the button with the focus, and a
// single letter can be the shortcut of an app. The others only move the caret or
// the selection, open something new, or change the look of selected text.
const harmless = new Set([
  ...[...staysInWindow].filter((key) => key !== 'backspace' && key !== 'delete'),
  'escape',
  ...'z shift+z f b i u s l t shift+t n tab shift+tab'.split(' ').map((key) => 'primary+' + key),
])
export const riskyKey = (key) => !harmless.has(key)

// The reviews that FreeDive itself writes only say how a name was found.
const local = /^(?:OCR|Accessibility|Voice) · /

// What the step itself gives away, before anybody looks at the screen. `step` is
// the step as it was asked for, `a` the same step after its name was found.
// Returns the reason, or the words of the model that asked for a review.
export function ownRisk(a, step = a) {
  if (a.review && !local.test(a.review)) return a.review
  if (a[caution]) return reasons[a[caution]] ?? reasons.unknown
  if (a.expectedEffect) {
    const risk = riskyEffect(a.expectedEffect)
    if (risk) return reasons[risk]
  }
  if (a.name === 'drag') return reasons.drag
  if (a.name === 'key') return riskyKey(a.key) ? reasons.key : ''
  if (a.name === 'type') {
    if ([...a.text.trim()].length < 2) return reasons.key
    return secretText(a.text) ? reasons.secret : ''
  }
  const names = [step.name === 'locate' && step.label, a[ocrTarget]].filter(Boolean)
  for (const name of names) {
    const risk =
      riskOf(name) || ((step.gesture ?? a.name) === 'doubleClick' && script.test(clean(name)) && 'confirm')
    if (risk) return reasons[risk]
  }
  return ''
}
