import assert from 'node:assert/strict'
import test from 'node:test'
import { PassThrough } from 'node:stream'
import { clientName, createBridgeClient, createMcpServer, TOOLS } from '../desktop/mcp.mjs'
import { english } from '../ui/words.mjs'
import { fakeApp, PICTURE, TOKEN } from './fake-app.mjs'

const NOW = '2026-07-28'
const key = (name) => 'io.modelcontextprotocol/' + name
const modern = (extra = {}, version = NOW) => ({
  [key('protocolVersion')]: version,
  [key('clientCapabilities')]: {},
  ...extra,
})
const CLICK = [{ name: 'click', x: 500, y: 500 }]
const SCROLL = [{ name: 'scroll', dy: 300 }]
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(check) {
  for (let i = 0; i < 400; i++) {
    const value = await check()
    if (value) return value
    await wait(5)
  }
  throw Error('Nothing happened')
}
const read = (reply) => JSON.parse(reply.content.find((c) => c.type === 'text').text)
const stuck = (_a, signal) =>
  new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))

// A FreeDive app and a server for one AI app.
async function pair(t, { waitMs = 2000, agent = { name: 'Claude Code' }, launcher = null, fetcher, ...options } = {}) {
  const app = await fakeApp(options)
  t.after(() => app.close())
  const bridge = createBridgeClient({ url: app.url, token: TOKEN, agent, fetcher })
  const server = createMcpServer({ bridge, launcher, agent, waitMs })
  return { app, server, act: (args) => server.runTool('freedive_act', { live: true, ...args }) }
}

// The same server behind pipes, as an AI app starts it.
function connect(t, server) {
  const input = new PassThrough()
  const output = new PassThrough()
  const messages = []
  let rest = ''
  output.on('data', (chunk) => {
    const lines = (rest + chunk).split('\n')
    rest = lines.pop()
    messages.push(...lines.map((line) => JSON.parse(line)))
  })
  const lines = server.startStdio(input, output)
  t.after(() => lines.close())
  const send = (msg) => input.write(JSON.stringify(msg) + '\n')
  return { messages, send, reply: (id) => until(() => messages.find((m) => m.id === id)) }
}

test('new clients need no handshake and learn what the server can do', async () => {
  const agent = { name: '' }
  const server = createMcpServer({ bridge: null, agent })
  const ask = (method, params, id = 1) => server.handleMessage({ jsonrpc: '2.0', id, method, params })
  const { result } = await ask('server/discover', {
    _meta: modern({ [key('clientInfo')]: { name: 'claude-code', version: '2.1' } }),
  })
  assert.equal(result.resultType, 'complete')
  assert.deepEqual(result.supportedVersions, [NOW])
  assert.deepEqual(result.capabilities, { tools: {} })
  assert.ok(result.ttlMs > 0 && result.cacheScope === 'public')
  assert.equal(result._meta[key('serverInfo')].name, 'free-dive')
  // Some apps keep only the first 512 characters. They have to be enough.
  assert.match(result.instructions.slice(0, 512), /freedive_observe.*freedive_act.*live: true.*Allow.*0 to 1000/s)
  assert.equal(agent.name, 'Claude Code')

  const listed = await ask('tools/list', { _meta: modern() })
  assert.equal(listed.result.resultType, 'complete')
  assert.equal(listed.result.tools.length, TOOLS.length)
  assert.ok(listed.result.ttlMs > 0)
  const called = await ask('tools/call', { _meta: modern(), name: 'freedive_status', arguments: {} })
  assert.equal(called.result.resultType, 'complete')
  assert.equal(read(called.result).connected, false)

  // Mistakes get the error codes of the protocol.
  assert.equal((await ask('ping', { _meta: modern() })).error.code, -32601)
  assert.equal((await ask('server/discover', {})).error.code, -32602)
  assert.equal((await ask('tools/list', { _meta: { [key('protocolVersion')]: NOW } })).error.code, -32602)
  const { error } = await ask('tools/list', { _meta: modern({}, '2030-01-01') })
  assert.equal(error.code, -32022)
  assert.equal(error.data.requested, '2030-01-01')
  assert.ok(error.data.supported.includes(NOW) && error.data.supported.includes('2025-11-25'))
})

test('older clients keep their handshake and their version', async () => {
  const agent = { name: '' }
  const server = createMcpServer({ bridge: null, agent })
  const ask = (method, params) => server.handleMessage({ jsonrpc: '2.0', id: 1, method, params })
  for (const version of ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25']) {
    const { result } = await ask('initialize', { protocolVersion: version, capabilities: {}, clientInfo: { name: 'Cursor' } })
    assert.equal(result.protocolVersion, version)
    assert.equal(result.serverInfo.name, 'free-dive')
    assert.ok(result.instructions.length > 100)
    assert.equal(result.resultType, undefined)
  }
  assert.equal(agent.name, 'Cursor')
  assert.equal((await ask('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25')
  assert.deepEqual((await ask('ping')).result, {})
  assert.deepEqual(Object.keys((await ask('tools/list')).result), ['tools'])
})

test('the tools of version 0.5.0 keep their names and parameters', () => {
  const before = {
    freedive_observe: ['include_ocr', 'ocr_lang', 'image_path', 'image_url'],
    freedive_locate: ['target', 'model', 'annotate', 'color', 'label', 'image_path', 'image_url'],
    freedive_decide: ['questions', 'text', 'include_screen', 'model', 'temperature', 'image_path', 'image_url'],
    freedive_annotate: ['actions'],
    freedive_act: ['actions', 'command', 'goal', 'live', 'ocr_lang', 'image_path', 'image_url'],
    freedive_stop: ['clear'],
  }
  for (const [name, parameters] of Object.entries(before)) {
    const { inputSchema } = TOOLS.find((tool) => tool.name === name)
    for (const p of parameters) assert.ok(inputSchema.properties[p], name + ' lost ' + p)
    const needed = { freedive_locate: ['target'], freedive_decide: ['questions'], freedive_annotate: ['actions'] }[name]
    assert.deepEqual(inputSchema.required ?? [], needed ?? [])
  }
  for (const { name, description } of TOOLS) {
    assert.match(name, /^freedive_[a-z]+$/)
    assert.ok(description.length < 1000, name)
  }
})

test('names of AI apps are known, short and plain', () => {
  assert.equal(clientName({ name: 'claude-code' }), 'Claude Code')
  assert.equal(clientName({ name: 'claude-ai' }), 'Claude')
  assert.equal(clientName({ name: 'codex-mcp-client', title: 'Codex' }), 'Codex')
  assert.equal(clientName({ name: 'Visual Studio Code' }), 'VS Code')
  assert.equal(clientName({ name: 'my\nhelper ' + 'x'.repeat(100) }).length, 40)
  for (const nothing of [undefined, {}, { name: ' ' }, { name: 5 }]) assert.equal(clientName(nothing), '')
})

test('a live step is answered with the way it ended', async (t) => {
  const { app, server, act } = await pair(t)
  assert.equal(read(await act({ actions: SCROLL, goal: 'Look further down' })).outcome, 'done')
  assert.deepEqual(app.done, ['scroll'])
  assert.ok(app.steps.every((s) => s.agent === 'Claude Code'))

  // The user decides about every click.
  const yes = act({ actions: CLICK })
  await until(() => app.session.state.phase === 'review')
  app.answer(true)
  assert.equal(read(await yes).outcome, 'done')
  const no = act({ actions: CLICK })
  await until(() => app.session.state.phase === 'review')
  app.answer(false)
  const refused = read(await no)
  assert.equal(refused.outcome, 'refused')
  assert.match(refused.note, /Do not repeat/)
  assert.deepEqual(app.done, ['scroll', 'click'])

  const status = read(await server.runTool('freedive_status'))
  assert.deepEqual([status.connected, status.last_step.outcome], [true, 'refused'])
})

test('one yes can cover a list of steps from an AI app, but not the ones it flags', async (t) => {
  const launcher = { open: async () => ({ desktop: (app.desktop = true), lists: true }) }
  const { app, server, act } = await pair(t, { lists: true, desktop: false, launcher })
  // The AI app hears of it before its first step. It cannot choose it.
  const { note } = read(await server.runTool('freedive_observe'))
  assert.match(note, /a whole list of steps at once/)
  assert.ok(read(await server.runTool('freedive_status')).note.endsWith(note))

  const order = { ...CLICK[0], x: 900, review: 'Places the order.\nIt costs 20 euros. ' + 'x'.repeat(200) }
  const answer = act({ actions: [CLICK[0], { name: 'type', text: 'Ada' }, SCROLL[0], { ...CLICK[0], x: 100 }, order] })
  const ask = () => until(() => app.session.state.phase === 'review' && app.session.state)
  const { id, steps } = await ask()
  assert.deepEqual(steps.map((line) => line.asks), [false, false, false, false, true])
  app.answer(true)
  const alone = await until(() => app.session.state.id !== id && ask())
  assert.deepEqual(app.done, ['click', 'type', 'scroll', 'click'])
  assert.equal(alone.steps, undefined)
  assert.match(alone.review, /^Places the order\. It costs 20 euros\. x+$/)
  app.answer(false)
  const result = await answer
  assert.equal(read(result).outcome, 'refused')
  assert.doesNotMatch(JSON.stringify(result), /asks/)
  assert.equal(app.done.length, 4)

  const usual = await pair(t, { launcher: { open: async () => {} } })
  assert.equal(read(await usual.server.runTool('freedive_observe')).note, undefined)
  assert.match(read(await usual.server.runTool('freedive_status')).note, /approves each click/)
})

test('an AI app hears that only risky steps ask, and when it has to look again', async (t) => {
  // With both switches on, this one counts.
  const launcher = { open: async () => ({ desktop: true, alone: true, lists: true }) }
  const { app, server, act } = await pair(t, { alone: true, lists: true, launcher })
  const { note } = read(await server.runTool('freedive_observe'))
  assert.match(note, /without a question, except before risky steps/)
  assert.ok(read(await server.runTool('freedive_status')).note.endsWith(note))

  let yes = true
  const asked = []
  app.onQuestion = ({ review }) => {
    asked.push(english(review))
    setImmediate(() => app.answer(yes))
  }
  // How a call has ended, what was wrong, and the questions that the user saw meanwhile.
  const send = async (actions, to = act) => {
    const { outcome, problem } = read(await to({ actions }))
    return [outcome, ...(problem ? [problem] : []), asked.splice(0)]
  }
  const first = 'After your yes, only risky steps ask again.'
  const TAB = [{ name: 'key', key: 'tab' }]
  const form = [...TAB, { name: 'type', text: 'Ada' }]
  assert.deepEqual(await send(form), ['done', [first]])
  assert.deepEqual(await send(form), ['done', []])
  assert.deepEqual(app.done, ['key', 'type', 'key', 'type'])
  // It names the risk itself. After a no, it has to ask again for its next step.
  const order = [{ ...CLICK[0], review: 'Places the order.' }]
  assert.deepEqual(await send(order), ['done', ['Places the order.']])
  yes = false
  assert.deepEqual(await send(order), ['refused', ['Places the order.']])
  yes = true
  assert.deepEqual(await send(TAB), ['done', [first]])

  // Another window has come up by itself.
  app.window = 2
  assert.deepEqual(await send(TAB), ['failed', 'The window has changed. Look at the screen again.', []])
  await server.runTool('freedive_observe')
  assert.deepEqual(await send(TAB), ['done', []])

  // Each AI app has to be allowed by itself.
  const agent = { name: 'Cursor' }
  const bridge = createBridgeClient({ url: app.url, token: TOKEN, agent })
  const other = createMcpServer({ bridge, agent, waitMs: 2000 })
  const cursor = (args) => other.runTool('freedive_act', { live: true, ...args })
  assert.deepEqual(await send(TAB, cursor), ['done', [first]])
  assert.deepEqual(await send(TAB, cursor), ['done', []])
  assert.deepEqual(await send(TAB), ['done', []])
})

test('a step that takes longer is answered in time, and the status tells its end', async (t) => {
  const { app, server, act } = await pair(t, { waitMs: 60 })
  const open = read(await act({ command: 'click "Save"' }).catch(() => act({ actions: CLICK })))
  assert.equal(open.outcome, 'waiting')
  assert.equal(app.session.state.phase, 'review')
  assert.equal(read(await server.runTool('freedive_status', { wait: true })).last_step.outcome, 'waiting')
  setTimeout(() => app.answer(true), 10)
  await wait(20)
  assert.equal(read(await server.runTool('freedive_status', { wait: true })).last_step.outcome, 'done')
})

test('a takeover, a failure, a stop and a new task are told apart', async (t) => {
  const { app, act } = await pair(t, { perform: stuck })
  const ends = {
    taken_over: () => app.session.takeOver(),
    stopped: () => app.session.stop(),
    replaced: () => app.session.submit('scroll up'),
  }
  for (const [outcome, end] of Object.entries(ends)) {
    const step = act({ actions: SCROLL })
    await until(() => app.session.state.phase === 'running' && app.jobs.view()?.outcome === '')
    end()
    assert.equal(read(await step).outcome, outcome)
  }
  app.session.stop()

  const broken = await pair(t, {
    perform: async () => {
      throw Error('无法确认目标窗口，已取消输入')
    },
  })
  const { outcome, problem } = read(await broken.act({ actions: SCROLL }))
  assert.equal(outcome, 'failed')
  assert.match(problem, /window/i)
  assert.doesNotMatch(problem, /[\u4e00-\u9fff]/)
})

test('a picture can come with the result, but not after a no', async (t) => {
  const { app, act } = await pair(t)
  const { content } = await act({ actions: SCROLL, observe: true })
  assert.deepEqual(content.map((c) => c.type), ['text', 'image'])
  assert.equal(content[1].data, PICTURE.split(',')[1])
  assert.deepEqual(app.seen, ['Claude Code'])
  const no = act({ actions: CLICK, observe: true })
  await until(() => app.session.state.phase === 'review')
  app.answer(false)
  assert.equal((await no).content.length, 1)
})

test('keys are understood the way models write them', async (t) => {
  const { server } = await pair(t)
  const keyOf = async (key) => read(await server.runTool('freedive_act', { actions: [{ name: 'key', key }] })).actions[0].key
  for (const [asked, pressed] of [
    ['Ctrl+S', 'primary+s'],
    ['cmd + shift + z', 'primary+shift+z'],
    ['Return', 'enter'],
    ['ArrowLeft', 'left'],
    ['Esc', 'escape'],
    ['primary+a', 'primary+a'],
  ])
    assert.equal(await keyOf(asked), pressed)
  await assert.rejects(keyOf('alt+f4'), /cannot press "alt\+f4"/)
  await assert.rejects(keyOf(undefined), /cannot press/)
})

test('a call the app takes back leaves no question and gets no answer', async (t) => {
  const { app, server } = await pair(t)
  const { messages, send, reply } = connect(t, server)
  const call = (id, name, args) => send({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })
  call('one', 'freedive_act', { actions: CLICK, live: true })
  await until(() => app.session.state.phase === 'review')
  send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'one' } })
  await until(() => app.session.state.phase === 'idle')
  // Cancelling twice, or something unknown, does no harm.
  send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'one' } })
  send({ jsonrpc: '2.0', method: 'notifications/cancelled' })
  call('two', 'freedive_status', {})
  assert.equal(read((await reply('two')).result).last_step.outcome, 'stopped')
  await wait(30)
  assert.equal(messages.some((m) => m.id === 'one'), false)
  assert.deepEqual(app.done, [])
})

test('a call taken back before FreeDive has answered leaves no question either', async (t) => {
  // FreeDive has the steps and asks already. Only its answer is slow to arrive.
  const fetcher = async (url, init) => {
    const res = await fetch(url, init)
    if (!url.endsWith('/v1/act')) return res
    const cut = new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)))
    return Promise.race([wait(80).then(() => res), cut])
  }
  for (const args of [{ actions: CLICK }, { command: 'press enter' }]) {
    const { app, server } = await pair(t, { fetcher })
    const { messages, send, reply } = connect(t, server)
    const params = { name: 'freedive_act', arguments: { ...args, live: true } }
    send({ jsonrpc: '2.0', id: 'one', method: 'tools/call', params })
    await until(() => app.session.state.phase === 'review')
    send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 'one' } })
    await until(() => app.session.state.phase === 'idle')
    send({ jsonrpc: '2.0', id: 'two', method: 'tools/call', params: { name: 'freedive_status' } })
    assert.equal(read((await reply('two')).result).last_step.outcome, 'stopped')
    assert.equal(messages.some((m) => m.id === 'one'), false)
    assert.deepEqual(app.done, [])
  }
})

test('long calls report progress, and several messages in one line work', async (t) => {
  const { app, server } = await pair(t)
  const { messages, send, reply } = connect(t, server)
  const params = { name: 'freedive_act', arguments: { actions: CLICK, live: true }, _meta: { progressToken: 'p1' } }
  send([
    { jsonrpc: '2.0', id: 1, method: 'ping' },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
  ])
  assert.deepEqual((await reply(1)).result, {})
  await until(() => app.session.state.phase === 'review' && messages.some((m) => m.method === 'notifications/progress'))
  app.answer(true)
  assert.equal(read((await reply(2)).result).outcome, 'done')
  const progress = messages.filter((m) => m.method === 'notifications/progress').map((m) => m.params)
  assert.ok(progress.every((p) => p.progressToken === 'p1' && /approve|working/.test(p.message)))
  assert.deepEqual(progress.map((p) => p.progress), progress.map((_, i) => i + 1))
})

test('when the AI app closes, open questions are taken back', async (t) => {
  const { app, server } = await pair(t, { waitMs: 60_000 })
  const { send } = connect(t, server)
  const params = { name: 'freedive_act', arguments: { actions: CLICK, live: true } }
  send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params })
  await until(() => app.session.state.phase === 'review')
  await server.settle(20)
  assert.equal(app.session.state.phase, 'idle')
  assert.deepEqual(app.done, [])
})

test('FreeDive is opened for a tool that needs the screen, and only then', async (t) => {
  const opened = []
  const launcher = {
    about: () => ({ installed: true, note: 'Not running' }),
    open: async ({ agent, status, again }) => {
      opened.push([agent, !!status, !!again])
      app.desktop = true
    },
    install: async () => ({ installed: false, note: 'Downloading FreeDive: 10%' }),
  }
  const { app, server, act } = await pair(t, { desktop: false, launcher })
  await server.runTool('freedive_status')
  await server.runTool('freedive_act', { actions: CLICK })
  await server.runTool('freedive_observe', { image_url: PICTURE })
  assert.deepEqual(opened, [])
  assert.match(read(await server.runTool('freedive_status')).note, /not on the screen/)

  assert.equal((await server.runTool('freedive_observe')).content[0].type, 'image')
  assert.deepEqual(opened, [['Claude Code', true, false]])
  // It is open now, so nothing asks again.
  await act({ actions: SCROLL })
  await server.runTool('freedive_annotate', { actions: [{ name: 'clear' }] })
  assert.equal(opened.length, 1)
  app.desktop = false
  assert.equal(read(await server.runTool('freedive_start')).ready, true)
  assert.deepEqual(opened[1], ['Claude Code', true, true])
  assert.match(read(await server.runTool('freedive_start', { install: true })).note, /10%/)

  // Not running at all: the status still answers.
  await app.close()
  assert.deepEqual(read(await server.runTool('freedive_status')), { connected: false, installed: true, note: 'Not running' })
})

test('a "Not now" reaches the AI app as an error it can read', async (t) => {
  const launcher = {
    about: () => ({}),
    open: async () => {
      throw Error('The user said "Not now" to FreeDive.')
    },
  }
  const { app, server } = await pair(t, { desktop: false, launcher })
  const reply = await server.handleMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'freedive_observe' },
  })
  assert.equal(reply.result.isError, true)
  assert.match(reply.result.content[0].text, /Not now/)
  assert.deepEqual(app.seen, [])
})
