// Every moment of the pill and its cards, as the main process would send it.
// `play` is a list of [wait in ms, what, data]. "send" is a message from the
// main process, "click", "type" and "open" are what a person does.
const say = (state) => ['send', 'state', state]
const hover = [60, 'send', 'pill', { hover: true }]
const talk = (text) => [
  [60, 'send', 'voiceToggle'],
  ...(text ? [[500, 'words', text]] : []),
]
const step = (text, more) => [60, ...say({ phase: 'review', id: 5, text, ...more })]
const report = {
  actions: 3,
  elapsedMs: 6240,
  reported: 2,
  requests: [{}, {}],
  tokens: { total: 4210, input: 3890, output: 320 },
  steps: [
    { phase: 'thinking', ms: 1480 },
    { phase: 'running', kind: 'click', ms: 420 },
    { phase: 'thinking', ms: 1960 },
    { phase: 'running', kind: 'type', ms: 910 },
    { phase: 'review', ms: 640 },
    { phase: 'running', kind: 'key', ms: 120 },
  ],
}
const list = [
  { text: '点击 “Name”', asks: false },
  { text: '输入 “Total for March”', asks: false },
  { text: '点击 “Budget 2027”', asks: false },
  { text: '按下 enter', asks: true },
]
export const MODEL = 'model'

export const STATES = [
  { id: 'rest', name: 'At rest', note: 'No squares, nothing moves', h: 76 },
  { id: 'ear', name: 'Waits for its name', note: 'Hands-free: a short row of squares that stands still', h: 76, store: { handsFree: 'yes' } },
  { id: 'dot', name: 'Asks only before risky steps', note: 'The orange dot stays there all the time', h: 76, store: { onlyRisky: 'yes' } },
  { id: 'seen', name: 'An AI app takes a picture', note: 'The button flashes like a camera', h: 76, play: [[500, 'send', 'pill', { seen: 'Claude' }]], flash: true },
  { id: 'ready', name: 'Ready', note: 'No squares, nothing moves', caps: MODEL, play: [hover] },
  { id: 'typed', name: 'Ready, with text', note: 'The arrow is the main button now', caps: MODEL, play: [hover, [200, 'type', 'Add a total to the budget sheet']] },
  { id: 'hear', name: 'Listening', note: 'The hump follows your voice', play: talk() },
  { id: 'words', name: 'Listening, with your words', note: 'New words come in from blurred to sharp', play: talk('Open the budget sheet and add a total') },
  { id: 'think', name: 'Thinking', note: 'A patch of light runs from side to side', caps: MODEL, play: [[60, ...say({ phase: 'thinking', text: 'Open the budget sheet' })]] },
  { id: 'act', name: 'Working', note: 'A low wave runs one way', caps: MODEL, play: [[60, ...say({ phase: 'running', text: '点击 “Budget 2027”', kind: 'click' })]] },
  { id: 'long', name: 'Working, two lines', note: 'The wave stays below the words', caps: MODEL, play: [[60, ...say({ phase: 'running', text: '输入 “Total for March, April and May, without the trip to Gdansk and the new chairs”', kind: 'type', agent: 'Claude' })]] },
  { id: 'tune', name: 'Working, you add something', note: 'Same rows and buttons as today', caps: MODEL, play: [[60, ...say({ phase: 'running', text: '点击 “Budget 2027”', kind: 'click' })], [200, 'type', 'use the second sheet']] },
  { id: 'ask', name: 'Needs your yes', note: 'Calm orange, almost still', play: [step('点击 “Send”', { review: '可能会发送内容' })] },
  { id: 'asksay', name: 'Needs your yes, hands-free', note: 'It says how to answer', store: { handsFree: 'yes' }, play: [[500, ...say({ phase: 'review', id: 5, text: '点击 “Send”', review: '可能会发送内容', word: 'chocolate', agent: 'Claude' })]] },
  { id: 'list', name: 'Needs your yes for a list', note: '', h: 268, store: { approveList: 'yes' }, play: [step('执行这 4 步？', { steps: list, review: '', agent: 'Claude' })] },
  { id: 'app', name: 'An AI app wants to use FreeDive', note: '', h: 176, play: [step('Claude wants to use FreeDive', { ask: true, review: 'It can see your main screen and suggest steps. You approve every click.' })] },
  { id: 'hold', name: 'Paused', note: 'Grey, everything stands still', play: [[60, ...say({ phase: 'paused', text: '已由你接管' })]] },
  { id: 'done', name: 'Done', note: 'One teal sweep, then still', play: [[60, ...say({ phase: 'done', text: 'Added a total of 4,280 in cell D14.' })]] },
  { id: 'reply', name: 'Done, with details', note: '', h: 214, caps: MODEL, play: [[60, ...say({ phase: 'done', text: 'The March total is 4,280. It is in cell D14, below the list of trips.', report })]] },
  { id: 'error', name: 'Something went wrong', note: 'Red and still, and a sign on the button', play: [[60, ...say({ phase: 'error', text: '目标已变化，请重新下令' })]] },
  { id: 'fix', name: 'Something went wrong, with a way out', note: '', h: 160, play: [[60, ...say({ phase: 'error', text: '无法获取主屏画面，请检查录屏权限' })]] },
]

// The moments in the pictures of the guides.
const lunch = [
  { text: '点击 “To”', asks: false },
  { text: '输入 “maria@example.com”', asks: false },
  { text: '点击 “Message”', asks: false },
  { text: '输入 “Are you free for lunch on Friday?”', asks: false },
  { text: '点击 “Send”', asks: true },
]
const lunchZh = ['点击 “收件人”', '输入 “maria@example.com”', '点击 “正文”', '输入 “星期五一起吃午饭吗？”', '点击 “发送”'].map(
  (text, i) => ({ text, asks: i === 4 }),
)
export const GUIDES = [
  { id: 'docaskzh', play: [step('Claude Code 想使用 FreeDive', { ask: true, review: '它可以查看你的主屏并提出操作。每次点击都会先问你。' })] },
  { id: 'docfreezh', store: { handsFree: 'yes' }, play: [[500, ...say({ phase: 'review', id: 5, text: '点击 “发送”', review: '可能会发送内容', word: '老虎', agent: 'Claude' })]] },
  { id: 'doclistzh', store: { approveList: 'yes' }, play: [step('执行这 5 步？', { steps: lunchZh, review: '', agent: 'Claude Code' })] },
  { id: 'doccardzh', novoice: true, added: {}, play: [[60, 'send', 'hub']] },
  { id: 'docask', h: 176, play: [step('Claude Code wants to use FreeDive', { ask: true, review: 'It can see your main screen and suggest steps. You approve every click.' })] },
  { id: 'docfree', store: { handsFree: 'yes' }, play: [[500, ...say({ phase: 'review', id: 5, text: '点击 “Send”', review: '可能会发送内容', word: 'maple', agent: 'Claude' })]] },
  { id: 'doclist', store: { approveList: 'yes' }, play: [step('执行这 5 步？', { steps: lunch, review: '', agent: 'Claude Code' })] },
  { id: 'doccard', novoice: true, added: {}, h: 1000, play: [[60, 'send', 'hub']] },
  { id: 'docpill', caps: MODEL, cfg: { brain: 'single', incremental: true }, play: [] },
]

export const CARDS = [
  { id: 'hub', name: 'Start card above the pill', note: 'One low wave that stands still', h: 800, play: [[60, 'send', 'hub']] },
  { id: 'hubkey', name: 'Start card, adding a key', note: '', h: 900, play: [[60, 'send', 'hub'], [200, 'click', '#hubUse']] },
  { id: 'settings', name: 'Settings', note: 'With Language, all in English', h: 700, caps: MODEL, play: [[60, 'send', 'hub'], [150, 'click', '#hubMore']] },
  { id: 'full', name: 'Settings, everything open', note: '', h: 2100, caps: MODEL, tall: true, play: [[60, 'send', 'hub'], [150, 'click', '#hubMore'], [100, 'open', '#settings details']] },
]
// The window with the start screen and the practice page. Its size is the one of the app.
const win = { w: 1120, h: 820, window: true }
const practice = [100, 'click', '#launchPractice']
export const WINDOWS = [
  { id: 'start', name: 'Start screen', note: '', ...win },
  { id: 'startfree', name: 'Start screen, without AI', note: '', ...win, play: [[100, 'click', '#pathNone']] },
  { id: 'startlocal', name: 'Start screen, AI on this computer', note: '', ...win, play: [[100, 'click', '#pathComputer']] },
  { id: 'startset', name: 'Settings in the window', note: '', ...win, play: [[100, 'click', '#launchSettings']] },
  { id: 'sea', name: 'Practice canvas, Sky', note: '', ...win, play: [practice] },
  { id: 'dusk', name: 'Practice canvas, Sunset', note: '', ...win, play: [practice, [200, 'click', '[data-target=dusk]']] },
  { id: 'forest', name: 'Practice canvas, Forest', note: '', ...win, play: [practice, [200, 'click', '[data-target=forest]']] },
  { id: 'marked', name: 'Practice canvas with a mark', note: '', ...win, wait: 1800, play: [practice, [200, 'mark', 'Favorite']] },
  { id: 'moon', name: 'Moon Beat, music', note: '', ...win, play: [practice, [200, 'click', '#openStudio']] },
  { id: 'moonposter', name: 'Moon Beat, poster', note: '', ...win, play: [practice, [200, 'click', '#openStudio'], [200, 'click', '.mb-tabs button:nth-child(2)']] },
  { id: 'moonseats', name: 'Moon Beat, seats', note: '', ...win, play: [practice, [200, 'click', '#openStudio'], [200, 'click', '.mb-tabs button:nth-child(3)']] },
]
export const ALL = [...STATES, ...CARDS, ...WINDOWS]
