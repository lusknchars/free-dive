// Deterministic commands for offline use. No eval, OS shell or arbitrary key codes.
import { action, keys } from './actions.mjs'

const point = /(-?\d+)\s*[,， ]\s*(-?\d+)/g

// Speech recognition writes numbers as words ("click five hundred, two
// hundred", "type forty"). Voice commands turn a run of number words into
// digits where a number is expected: a coordinate pair, or a typed value that
// is nothing but a number. Labels keep their words.
const units = (
  'zero one two three four five six seven eight nine ten ' +
  'eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'
).split(' ')
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const numberWord = `(?:${[...units, ...tens].join('|')})`
const numberRun = new RegExp(
  `\\b${numberWord}(?:(?:[\\s-]+|\\s+and\\s+)(?:${numberWord}|hundred|thousand))*\\b`,
  'gi',
)

function spokenValue(words) {
  let total = 0,
    part = 0,
    last = ''
  for (const word of words) {
    const unit = units.indexOf(word),
      ten = tens.indexOf(word)
    if (word === 'and') {
      if (last !== 'hundred' && last !== 'thousand') return null
    } else if (unit >= 0) {
      if (last === 'unit' || (last === 'ten' && !(unit > 0 && unit < 10))) return null
      part += unit
      last = 'unit'
    } else if (ten >= 0) {
      if (last === 'unit' || last === 'ten') return null
      part += (ten + 2) * 10
      last = 'ten'
    } else if (word === 'hundred') {
      if (last !== 'unit' || !(part > 0 && part < 10)) return null
      part *= 100
      last = 'hundred'
    } else if (word === 'thousand') {
      if (total || !part) return null
      total = part * 1000
      part = 0
      last = 'thousand'
    } else return null
  }
  return total + part
}

// Recognition often drops the comma between two numbers. A run is read as
// the fewest numbers it can be: "five hundred five" is 505, while "five
// hundred five hundred" can only be 500 and 500.
function spokenNumbers(text) {
  const words = text.toLowerCase().split(/[\s-]+/)
  const best = [[]]
  for (let end = 1; end <= words.length; end++)
    for (let start = 0; start < end; start++) {
      const value = best[start] && spokenValue(words.slice(start, end))
      if (value != null && (!best[end] || best[start].length + 1 < best[end].length))
        best[end] = [...best[start], value]
    }
  return best[words.length]
}

// The page offers to connect a model when it gets this answer.
export const NEEDS_MODEL = '这需要 AI 模型。内置指令可以试试「向下滚动」或「新建标签页」。'

export const spokenDigits = (text) =>
  text.replace(numberRun, (words) => spokenNumbers(words)?.join(', ') ?? words)

const themes = [
  ['dusk', /日落|夕阳|橙|晚霞|黄昏|sunset|dusk|orange/i],
  ['sea', /海蓝|天空|蓝色|蓝天|清晨|blue|ocean|sea/i],
  ['forest', /森林|松林|绿色|松绿|绿意|forest|green/i],
]

const shortcuts = [
  [/^(?:new tab|open a new tab|(?:新建(?:一个)?|打开(?:一个)?新)标签页)$/i, 'primary+t'],
  [/^(?:(?:go to (?:the )?)?next tab|(?:切换到)?下一个标签页)$/i, 'primary+tab'],
  [/^(?:(?:go to (?:the )?)?previous tab|(?:切换到)?上一个标签页)$/i, 'primary+shift+tab'],
  [/^(?:reopen (?:closed )?tab|恢复标签页)$/i, 'primary+shift+t'],
  [/^(?:bold(?: the selection)?|加粗)$/i, 'primary+b'],
  [/^(?:italic|斜体)$/i, 'primary+i'],
  [/^(?:underline|下划线)$/i, 'primary+u'],
  [/^(?:select all|全选)$/i, 'primary+a'],
  [/^(?:undo|撤销)$/i, 'primary+z'],
  [/^(?:redo|重做)$/i, 'primary+shift+z'],
  [
    /^(?:find(?: on (?:this |the )?page)?|search (?:this |the )?page|查找|(?:在)?(?:本页|网页|页面)内?查找)$/i,
    'primary+f',
  ],
  [/^(?:scroll to (?:the )?top|(?:回到|滚到|滚动到)(?:页面)?顶部)$/i, 'home'],
  [/^(?:scroll to (?:the )?bottom|(?:滚到|滚动到)(?:页面)?底部)$/i, 'end'],
  [/^(?:page up|上一页|向上翻页)$/i, 'pageup'],
  [/^(?:page down|下一页|向下翻页)$/i, 'pagedown'],
]
// Only strip known request forms. Match the entire remaining command so
// trailing conditions, changes of mind and multi-step requests cannot match.
export function shortcut(text) {
  const raw = text.trim()
  if (
    /[?？]$/.test(raw) &&
    !/^(?:(?:could|can|would) you |please |能不能|可以|能否|请|麻烦|帮我)|(?:please|好吗|可以吗)[?？]$/i.test(
      raw,
    )
  )
    return null
  const s = raw
    .replace(/^(?:could|can|would) you (?:please )?|^please[ ,]+/i, '')
    .replace(/^(?:能不能|可以|能否)?(?:请|麻烦你?)?(?:帮我)?\s*/, '')
    .replace(/(?:,? please|好吗|可以吗|一下)?[。.!！?？]?$/i, '')
    .trim()
  const key = shortcuts.find(([pattern]) => pattern.test(s))
  if (key) return { name: 'key', key: key[1] }
  if (/^(?:清除标注|清空标注|clear marks)$/i.test(s)) return { name: 'clear' }
  const dir =
    /^(?:scroll (?:the page )?(up|down)|(?:把页面)?[向往]([上下])滚动?)(?:\s*(?:(-?\d+)(?:\s*(?:px|pixels?|像素))?|(一点点?|一小段|a (?:little|bit))))?$/i.exec(
      s,
    )
  if (!dir) return null
  const distance = Number(dir[3] ?? (dir[4] ? 200 : 380))
  if (distance < 0) throw Error('滚动距离不能为负数')
  return { name: 'scroll', dy: /^(up|上)$/i.test(dir[1] ?? dir[2]) ? -distance : distance }
}

function unquoted(text) {
  return text.replace(/"[^"]*"|“[^”]*”|「[^」]*」/g, '""')
}

// People do not speak like a manual. "Click on the Save button" means “Save”, and "hit
// the return key" means Enter. Nobody can say quotes, so quoted text stays as it is.
const wordKeys = [
  [/^save(?: (?:it|this|that|(?:the )?(?:file|document|changes)))?$/i, 'primary+s'],
  [/^copy(?: (?:it|this|that|the selection))?$/i, 'primary+c'],
  [/^undo (?:it|this|that)$/i, 'primary+z'],
  [/^redo (?:it|this|that)$/i, 'primary+shift+z'],
  [/^(?:go to |open )?the address bar$/i, 'primary+l'],
]
const modifier = /\b(?:control|ctrl|command|cmd|shift|alt|option|super|meta|f\d+)\b/i
function plainly(s) {
  if (/["“”「」]/.test(s)) return s
  // A short pause is often heard as a comma: "press control, S".
  s = s.replace(/(?<!\d), +|, +(?![\d ])/g, ' ')
  // An accent can turn "scroll down" into "he scrolled down".
  s = s.replace(/^(?:(?:he|she|you|is|to) )?(scroll|click|press|hit|tap)(?:ed|s)? (?=\S)/i, '$1 ').replace(/,? please$/i, '')
  const word = wordKeys.find(([pattern]) => pattern.test(s))
  if (word) return 'press ' + word[1]
  const menu = /^open (?:the )?(.+) menu$/i.exec(s)
  if (menu) return 'click ' + menu[1]
  const press = /^(?:press|hit|tap)(?: on)?(?: the)? (.+?)(?: key| button)?$/i.exec(s)
  if (press) {
    const key = keyName(press[1])
    return (keys.has(key) || modifier.test(press[1]) ? 'press ' : 'click ') + press[1]
  }
  return s
    .replace(/^((?:double[ -]?|right[ -]?)?click|circle|mark|highlight|point to)(?: on)? the (.+?)(?: (?:button|icon|link|menu|tab|field|option))?$/i, '$1 $2')
    .replace(/^((?:double[ -]?|right[ -]?)?click|circle|mark|highlight) (?:on )?(?=\S)(.+?)(?: button)?$/i, '$1 $2')
    .replace(/^(点击|单击|双击|右击|点一下|圈出|标注)(.+?)按钮$/, '$1$2')
    .replace(/^点一下/, '点击')
    .replace(/^(按下?)(?:一下)?(.+?)键$/, '$1$2')
}

function keyName(words) {
  const key = words
    .toLowerCase()
    .replace(/^(?:arrow (up|down|left|right)|(up|down|left|right) arrow)$/, '$1$2')
    .replace(/^(?:control|ctrl|command|cmd) shift ([a-z]|tab)$/, 'primary+shift+$1')
    .replace(/^(?:control|ctrl|command|cmd) ([a-z])$/, 'primary+$1')
    .replace(/^shift (tab|[a-z])$/, 'shift+$1')
    .replace(/^page (up|down)$/, 'page$1')
    .replace(/^(?:cmd|ctrl|command)\+/, 'primary+')
  const names = { 回车: 'enter', 空格: 'space', 退格: 'backspace', return: 'enter', esc: 'escape', spacebar: 'space', 'space bar': 'space' }
  return names[key] || key
}

export function withdrawn(text) {
  return /(?:算了|等等|先别|不要|别点|别动|别滚|取消|停一下|先停|\b(?:never ?mind|do not|don['’]t|cancel|hold on|stop|actually no)\b)/i.test(
    unquoted(text),
  )
}

function unquote(value) {
  return value
    .replace(/^"([^"]*)"$/, '$1')
    .replace(/^“([^”]*)”$/, '$1')
    .replace(/^「([^」]*)」$/, '$1')
}
function annotationColor(text) {
  if (/红|\bred\b/i.test(text)) return 'red'
  if (/绿|\bgreen\b/i.test(text)) return 'green'
  if (/黄|橙|\bamber\b/i.test(text)) return 'amber'
  if (/白色|白箭头|(?:^|\s)白(?:\s|$)|\bwhite\b/i.test(text)) return 'white'
  if (/黑色|黑箭头|(?:^|\s)黑(?:\s|$)|\bblack\b/i.test(text)) return 'black'
  return 'blue'
}

// What a spoken command can begin with.
const lead = /^\s*(?:(?:and|now|then|please)[, ]+)+(?=\S)/i
// Speech recognition can hear "type" as "typed" or "tight", and a short pause after it as
// a comma. "Typed of" is no command.
const tight = /^(?:type[,.:]|(?:typed|types|tight)[,.:]?(?! +of\b)) +(?=\S)/i
export const heard = (text) => text.trim().replace(lead, '').replace(tight, 'type ')

// Speech recognition writes a day or a month with a small letter now and then. "May" and
// "march" can be other words, and "friday.txt" or "monday.com" stay as they are.
const dates =
  /(?<![\w@./-])(?:(?:mon|tues|wednes|thurs|fri|satur|sun)days?|january|february|april|june|july|august|september|october|november|december)(?![\w@/-]|\.\w)/g
const dated = (text) => text.replace(dates, (name) => name[0].toUpperCase() + name.slice(1))

// After these words a pause is not the end of a step: "click on … Save".
const begun =
  /^(?:(?:(?:double|right)[ -]?)?click|press|hit|tap|circle|mark|highlight|point to)(?:,? on)?(?:,? the)?$/i

const steps = (text, anchors, voice) =>
  single(text, anchors, voice).map((a) => (a.name === 'locate' ? a : action(a)))

// "Press enter" after a text to type.
function presses(text) {
  try {
    return /^(?:press|hit)\b/i.test(text) && steps(text, undefined, true)[0].name === 'key'
  } catch {
    return false
  }
}

function single(text, anchors, voice) {
  if (voice) text = heard(text)
  // ASR can add a final period to a key or label. Keep ellipses, quoted
  // labels and the original text used by dictation intact.
  const raw = text.trim().replace(/[。！!]+$/, '')
  let s = voice ? raw.replace(/(?<!\.)\.$|,$/, '') : raw
  if (voice && !/^(输入|type )/i.test(s)) {
    const said = spokenDigits(s)
    if ([...said.matchAll(point)].length > [...s.matchAll(point)].length) s = said
    if (!anchors) s = plainly(s)
  }
  const fast = shortcut(s)
  if (fast) return [fast]
  if (withdrawn(s) || /如果|除非|假如|要是|仅当|只在|\b(?:if|unless|when|provided that)\b/i.test(unquoted(s)))
    throw Error('指令包含撤回或条件，请明确要执行的操作')
  const points = [...s.matchAll(point)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }))
  const [p, end] = points
  const color = annotationColor(s)
  if (/^clear$/i.test(s)) return [{ name: 'clear' }]
  if (/^(输入|type )/i.test(s)) {
    const said = text.trim().replace(/^(输入|type )\s*/i, '')
    const value = unquote(said)
    const number = voice && value.replace(/[.。!！]$/, '').trim()
    const digits = number && spokenDigits(number)
    const written = voice && value === said ? dated(value) : value
    return [{ name: 'type', text: digits && /^\d+$/.test(digits) ? digits : written }]
  }
  if (/^(按下|按|key |press )/i.test(s)) {
    return [{ name: 'key', key: keyName(s.replace(/^(按下|按|key |press )\s*/i, '')) }]
  }
  const wait = /^(?:等待|wait)(?:\s*(\d+)(?:\s*(?:ms|毫秒))?)?$/i.exec(s)
  if (wait) return [{ name: 'wait', ms: Number(wait[1] ?? 600) }]
  if (/^(滚动|[往向][上下]滚|scroll)/i.test(s)) throw Error('请指定向上或向下滚动')
  if (!anchors && (!p || /["“「]/.test(s))) {
    const found = s.match(
      /^(click |double[ -]?click |right[ -]?click |circle |mark |highlight |point to |圈出|标注|点击|单击|双击|右击)\s*(.+)$/i,
    )
    if (found) {
      const raw = found[2].trim()
      const label = unquote(raw)
      if (label === raw && /["“”「」]/.test(raw)) throw Error('请提供简短的控件文字')
      if (!label || label.length > 90) throw Error('请提供简短的控件文字')
      const gesture = /^double|双击/i.test(found[1])
        ? 'doubleClick'
        : /^right|右击/i.test(found[1])
          ? 'rightClick'
          : /click|点击|单击/i.test(found[1])
            ? 'click'
            : 'mark'
      return [{ name: 'locate', gesture, label }]
    }
    if (/^(label |标签)/i.test(s))
      return [
        { name: 'mark', x: 500, y: 500, shape: 'label', label: s.replace(/^(label |标签)\s*/i, ''), color },
      ]
  }
  // Replacing each whole pair with a placeholder lets us check every
  // character around the coordinates, even when shortcuts are disabled.
  const shape = s.replace(point, '#')
  if (
    points.length === 2 &&
    /^(?:拖动?|drag|(?:画\s*)?(?:[红绿蓝橙黄白黑]色?\s*)?箭头|用[红绿蓝橙黄白黑]色画箭头|(?:draw\s+(?:an?\s+)?)?(?:(?:red|green|blue|amber|white|black)\s+)?arrow)\s*(?:从|from )?\s*#\s*(?:到|至|to|->|\s)\s*#$/i.test(
      shape,
    )
  ) {
    return [{ name: /^(拖|drag)/i.test(s) ? 'drag' : 'arrow', ...p, x2: end.x, y2: end.y, color }]
  }
  if (
    points.length === 1 &&
    /^(?:点击?|单击|双击|右击|移动?到?|click|double[ -]?click|right[ -]?click|move(?: to)?)\s*#$/i.test(shape)
  ) {
    const name = /^移|^move/i.test(s)
      ? 'move'
      : /^双|^double/i.test(s)
        ? 'doubleClick'
        : /^右|^right/i.test(s)
          ? 'rightClick'
          : 'click'
    return [{ name, ...p }]
  }
  if (p && /^(?:拖|drag|点|单击|双击|右击|移|click|double|right|move)/i.test(s))
    throw Error('请明确给出坐标，不要添加其他条件')
  const mark = /圈|标注|标出|指出|哪里|怎么|circle|highlight|mark|where|show me/i.test(s)
  if (mark && p) {
    return [
      {
        name: 'mark',
        ...p,
        color,
        label: s.replace(/^.*?\d{1,4}\s*[,， ]\s*\d{1,4}/, '').trim() || undefined,
      },
    ]
  }
  if (anchors) {
    const theme = !p && themes.find(([, re]) => re.test(s))?.[0]
    const target = /标题|title/i.test(s)
      ? 'title'
      : /还原|重置|reset/i.test(s)
        ? 'reset'
        : /星|收藏|favorite|star/i.test(s)
          ? 'star'
          : theme || (/颜色|主题|色板|colour|color/i.test(s) ? 'swatches' : null)
    const pos = anchors[target]
    if (pos && mark)
      return [
        {
          name: 'mark',
          ...pos,
          color,
          label:
            {
              title: '在这里修改标题',
              swatches: '在这里切换配色',
              star: '点这里收藏',
              reset: '恢复初始画面',
            }[target] ?? '试试这个配色',
        },
      ]
    if (pos && target === 'title') {
      const value = s
        .match(/(?:改成|改为|设置为|换成|写上|叫做|title\s+(?:to\s+)?)(.+)$/i)?.[1]
        ?.trim()
        .replace(/^[“「"]|[”」"]$/g, '')
      if (value)
        return [
          { name: 'click', ...pos },
          { name: 'key', key: 'primary+a' },
          { name: 'type', text: value },
        ]
    }
    if (pos && target !== 'swatches') return [{ name: 'click', ...pos }]
  }
  throw Error(anchors ? '本地模式支持换配色、改标题、收藏和标注。试试下方示例。' : NEEDS_MODEL)
}

export function planLocal(text, anchors, { voice = false } = {}) {
  if (voice) text = heard(text)
  // Leave separators in quoted field values intact.
  const parts = []
  let start = 0
  const separator = voice
    ? /"[^"]*"|“[^”]*”|「[^」]*」|\s*[;；]\s*|，?然后|,?\s+(?:and\s+)?then,?\s+|,\s+(?=(?:press|hit|(?:(?:double|right)[ -]?)?click|type(?! of)|scroll|select all)\b)|,?\s+(?:and|than),?\s+(?=(?:press|hit|click|double[ -]?click|right[ -]?click|type|scroll|save|copy|undo|select all|wait)\b)/gi
    : /"[^"]*"|“[^”]*”|「[^」]*」|\s*[;；]\s*|，?然后|,?\s+then,?\s+/gi
  const cuts = [...text.matchAll(separator)].filter((match) => !/^["“「]/.test(match[0]))
  cuts.forEach(({ 0: word, index }, i) => {
    const end = index + word.length
    const before = text.slice(start, index)
    // Speech recognition writes a comma for a short pause, and often "than" for "then". But
    // a comma, "and" and "then," are also ordinary in a dictated text, unless a key follows.
    const sure = /(?:\bthen\s+|然后|[;；]\s*)$/i.test(word)
    if (!sure) {
      if (!voice) return
      const dictated = /^(type |输入)/i.test(heard(text.slice(start)))
      if (dictated && (/^\s+then,/i.test(word) || !presses(text.slice(end, cuts[i + 1]?.index)))) return
      if (/^,\s+$/.test(word) && begun.test(heard(before))) return
    }
    parts.push(before)
    start = end
  })
  parts.push(text.slice(start))
  const plan = parts.filter((s) => s.trim()).flatMap((s) => steps(s, anchors, voice))
  if (!plan.length || plan.length > 16) throw Error('本地指令需包含 1 到 16 个动作')
  return [...plan, { name: 'done', text: '已完成' }]
}
