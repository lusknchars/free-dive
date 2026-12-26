import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { devNull, tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { loadConfig, modelMenu, selectModel } from '../desktop/config.mjs'
import { executionSettings, nativePlanner } from '../desktop/native-route.mjs'
import { OwnAi, runnerArgs, withoutChip } from '../desktop/own-ai.mjs'
import { asksPlace, guideSchema, ownQuestion, planOwn, schema } from '../desktop/own-vision.mjs'
import { needsReview, ocrTarget } from '../src/actions.mjs'
import { plainPlan } from '../src/fast.mjs'
import { Session } from '../src/session.mjs'

const image = 'data:image/jpeg;base64,QUJDRA=='

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'free-dive-own-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

// --- The two processes ---

const parts = [
  { kind: 'runner', name: 'runner', folder: 'llama-b1', program: 'llama-server', bytes: 5 },
  { kind: 'model', name: 'model.gguf', bytes: 10 },
]
const fill = (home) => {
  mkdirSync(join(home, 'runner'), { recursive: true })
  writeFileSync(join(home, 'runner', 'llama-server'), 'x')
  writeFileSync(join(home, 'model.gguf'), Buffer.alloc(10))
}

// Stands in for the helper processes and writes down what they are told.
function helpers() {
  const started = []
  const start = (file) => {
    const child = Object.assign(new EventEmitter(), {
      file,
      sent: [],
      connected: true,
      send: (message) => child.sent.push(message),
      disconnect() {
        child.connected = false
        setImmediate(() => child.emit('exit', 0))
      },
    })
    started.push(child)
    return child
  }
  return { started, start }
}

test('the model starts with the first question, once, and again after it has ended', async (t) => {
  const home = folder(t)
  const { started, start } = helpers()
  const own = new OwnAi({ home, parts, gap: () => undefined, start })
  assert.equal(own.ready, false)
  assert.throws(() => own.address(), /文件不完整/)
  fill(home)
  assert.equal(own.ready, true)
  assert.equal(started.length, 0)

  const first = [own.address(), own.address()]
  assert.equal(started.length, 1)
  const [{ program, args, key }] = started[0].sent
  assert.equal(program, join(home, 'runner', 'llama-server'))
  assert(args.includes(join(home, 'model.gguf')))
  assert.match(key, /^[0-9a-f]{48}$/)
  started[0].emit('message', { address: 'http://127.0.0.1:1234' })
  for (const answer of await Promise.all(first)) assert.deepEqual(answer, { address: 'http://127.0.0.1:1234', key })

  started[0].emit('exit', 1)
  await delay(0)
  const second = own.address()
  assert.equal(started.length, 2)
  assert.notEqual(started[1].sent[0].key, key, 'a new start has a new key')
  started[1].emit('exit', 1)
  await assert.rejects(second, /没有启动/)

  const third = own.address()
  own.close()
  assert.equal(started[2].connected, false, 'the helper hears that FreeDive is gone')
  await assert.rejects(third, /没有启动/)
})

test('a question that is taken back does not wait for the start', async (t) => {
  const home = folder(t)
  fill(home)
  const own = new OwnAi({ home, parts, gap: () => undefined, start: helpers().start })
  const stop = new AbortController()
  const address = own.address(stop.signal)
  stop.abort()
  await assert.rejects(address, { name: 'AbortError' })
  assert(own.running, 'the next question can use it')
})

test('only this computer reaches the model, and it stays offline', () => {
  const args = runnerArgs({ model: 'm', eyes: 'e' })
  assert.equal(args[args.indexOf('--host') + 1], '127.0.0.1')
  for (const flag of ['--offline', '--no-ui', '--no-slots']) assert(args.includes(flag), flag)
})

test('the download tells how far it is, stops, goes on and names a problem', async (t) => {
  const home = folder(t)
  const { started, start } = helpers()
  const seen = []
  const own = new OwnAi({ home, parts, gap: () => undefined, start, changed: () => seen.push(own.status()) })
  const { name, ...before } = own.status()
  assert.equal(name, 'Qwen3.5-4B')
  assert.deepEqual(before, { done: 0, total: 15, ready: false, gap: undefined, loading: false, checking: false, problem: undefined })

  let loading = own.install()
  assert.equal(own.install(), loading, 'a second click changes nothing')
  assert.equal(started.length, 1)
  assert.equal(started[0].file, 'tools/model-install.mjs')
  started[0].emit('message', { done: 7, total: 15, checking: false })
  assert.deepEqual([seen[0].done, seen[0].loading, seen[1].done], [0, true, 7])
  own.pause()
  assert.equal(await loading, false)
  assert.deepEqual([own.status().loading, own.status().problem], [false, undefined])

  for (const [message, problem] of [[{ problem: 'damaged' }, 'damaged'], [null, 'network']]) {
    loading = own.install()
    assert.equal(own.status().problem, undefined)
    if (message) started.at(-1).emit('message', message)
    started.at(-1).emit('exit', 1)
    assert.equal(await loading, false)
    assert.equal(seen.at(-1).problem, problem)
  }

  loading = own.install()
  fill(home)
  started.at(-1).emit('message', { finished: true })
  started.at(-1).emit('exit', 0)
  assert.equal(await loading, true)
  assert.deepEqual([seen.at(-1).ready, seen.at(-1).done, seen.at(-1).problem], [true, 15, undefined])
  assert.equal(await own.install(), true)
  assert.equal(started.length, 4, 'nothing is loaded twice')

  const address = own.address()
  await Promise.all([assert.rejects(address), own.remove()])
  assert.equal(existsSync(home), false)
  assert.equal(own.status().done, 0)
})

// A small server that behaves like the real one.
const server = `
  import { createServer } from 'node:http'
  let asked = 0
  createServer((request, response) => {
    if (request.url === '/health') return response.writeHead(asked++ ? 200 : 503).end()
    response.end(JSON.stringify({ pid: process.pid, env: process.env, args: process.argv.slice(2) }))
  }).listen(0, '127.0.0.1', function () {
    console.error('main: server is listening on http://127.0.0.1:' + this.address().port)
  })
`
const alive = (pid) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}
const gone = async (pid) => {
  for (let i = 0; i < 100 && alive(pid); i++) await delay(50)
  return !alive(pid)
}

test('the helper starts the model without foreign keys, and ends it when FreeDive is gone', async (t) => {
  const file = join(folder(t), 'server.mjs')
  writeFileSync(file, server)
  const child = fork(fileURLToPath(new URL('../desktop/own-runner.mjs', import.meta.url)), [], {
    env: { ...process.env, OPENAI_API_KEY: 'private', LLAMA_ARG_HOST: '0.0.0.0' },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  t.after(() => child.kill('SIGKILL'))
  child.send({ program: process.execPath, args: [file], key: 'a key', limit: 20000 })
  const [{ address }] = await once(child, 'message')
  assert.match(address, /^http:\/\/127\.0\.0\.1:\d+$/)
  const { pid, env } = await (await fetch(address)).json()
  assert.equal(env.LLAMA_API_KEY, 'a key')
  assert.equal(env.OPENAI_API_KEY, undefined)
  assert.equal(env.LLAMA_ARG_HOST, undefined)
  assert(alive(pid))
  // The channel closes in the same way when FreeDive crashes.
  child.disconnect()
  await once(child, 'exit')
  assert(await gone(pid), 'the model must not stay in memory')
})

test('when the graphics chip ends the model at its start, it runs without that chip', async (t) => {
  const file = join(folder(t), 'server.mjs')
  writeFileSync(file, `if (!process.argv.includes('none')) process.exit(134)\n` + server)
  const child = fork(fileURLToPath(new URL('../desktop/own-runner.mjs', import.meta.url)), [], {
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  t.after(() => child.kill('SIGKILL'))
  child.send({ program: process.execPath, args: [file, '--jinja'], spare: withoutChip, key: 'a key', limit: 20000 })
  const [{ address }] = await once(child, 'message')
  const { pid, args } = await (await fetch(address)).json()
  assert.deepEqual(args, ['--jinja', '--device', 'none', '--no-mmproj-offload'])
  child.disconnect()
  await once(child, 'exit')
  assert(await gone(pid), 'the model must not stay in memory')
})

test('the helper ends with a model that does not start, or not in time', async (t) => {
  const file = join(folder(t), 'silent.mjs')
  writeFileSync(file, 'setInterval(() => {}, 1000)')
  const broken = join(folder(t), 'broken.mjs')
  writeFileSync(broken, 'process.exit(1)')
  const node = { program: process.execPath, spare: withoutChip }
  for (const program of [
    { program: join(file, 'none'), args: [], limit: 20000 },
    { ...node, args: [file], limit: 200 },
    { ...node, args: [broken], limit: 20000 },
  ]) {
    const child = fork(fileURLToPath(new URL('../desktop/own-runner.mjs', import.meta.url)), [], {
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    t.after(() => child.kill('SIGKILL'))
    child.on('message', () => assert.fail('it has no address'))
    child.send({ key: 'a key', ...program })
    await once(child, 'exit')
  }
})

// --- Its answers ---

// A provider whose model gives these answers, and the requests it got.
function model(...answers) {
  const asked = []
  const provider = { own: { address: async () => ({ address: 'http://127.0.0.1:9', key: 'a key' }) } }
  const send = async (url, options) => {
    asked.push({ url, ...options, body: JSON.parse(options.body) })
    const answer = answers.shift()
    if (answer instanceof Response) return answer
    if (answer instanceof Error) throw answer
    const content = typeof answer === 'string' ? answer : JSON.stringify(answer)
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] })
  }
  const activity = {}
  const plan = (task, signal) =>
    planOwn(provider, { goal: 'Search for lamps', history: [], memory: [], config: {}, activity, ...task }, image, signal, send)
  return { asked, plan }
}
const step = (action) => ({ seen: 'A page', left: 'something', action })
const done = step({ name: 'done', text: 'Lamps are on the screen.' })
const write = { name: 'write', what: 'Search', x: 500, y: 60, text: 'lamps', replace: true, enter: true }

test('a text goes into its field, and the keys for it need no second answer', async () => {
  const { asked, plan } = model(step(write), step({ name: 'click', what: 'Desk lamp', x: 200, y: 300 }), done)
  const history = []
  for (const next of [
    { name: 'click', x: 500, y: 60 },
    { name: 'key', key: 'primary+a' },
    { name: 'type', text: 'lamps' },
    { name: 'key', key: 'enter' },
  ]) {
    assert.deepEqual(await plan({ history }), [next])
    history.push(next)
  }
  assert.equal(asked.length, 1)
  assert.deepEqual(await plan({ history }), [{ name: 'click', x: 200, y: 300 }])
  assert.deepEqual(await plan({ history: [...history, { name: 'click', x: 200, y: 300 }] }), [
    { name: 'done', text: 'Lamps are on the screen.' },
  ])

  const [{ url, method, headers, body }] = asked
  assert.equal(url, 'http://127.0.0.1:9/v1/chat/completions')
  assert.equal(method, 'POST')
  assert.equal(headers.Authorization, 'Bearer a key')
  assert.deepEqual(body.response_format.json_schema.schema, schema)
  assert.equal(body.messages[1].content[0].image_url.url, image)
  // The names of what it clicked help it to see how far it is.
  const words = asked.at(-1).body.messages[1].content[1].text
  assert.match(words, /Request: Search for lamps/)
  assert.match(words, /1\. clicked "Search" at 500,60\n2\. pressed primary\+a\n3\. wrote "lamps"\n4\. pressed enter\n5\. clicked "Desk lamp" at 200,300/)
})

test('an Enter that no longer fits is forgotten', async () => {
  const { asked, plan } = model(step({ ...write, replace: false }), done)
  const [click] = await plan()
  assert.deepEqual(await plan({ history: [click] }), [{ name: 'done', text: 'Lamps are on the screen.' }])
  assert.equal(asked.length, 2)
})

// All steps that FreeDive makes from these answers, and how often the model was asked.
async function whole(...answers) {
  const { asked, plan } = model(...answers, done)
  const history = []
  let free = 0
  for (;;) {
    const next = await plan({ history, sameRound: () => free++ })
    if (next.at(-1).name === 'done') return { history, asked: asked.length - 1, free }
    history.push(...next)
  }
}
const short = (steps) => steps.map((a) => a.text ?? a.key ?? a.name).join(' · ')

test('a text with several lines goes in line by line', async () => {
  const text = { ...write, enter: false, replace: false }
  const { history, asked, free } = await whole(step({ ...text, text: 'Milk\r\nEggs\n\n\n\nOat\tmilk\u0007' }))
  assert.equal(short(history), 'click · Milk · enter · Eggs · enter · enter · Oat milk ')
  assert.deepEqual([asked, free], [1, 5], 'the picture is needed only once')

  for (const [change, steps] of [
    // An Enter at the end is the one that was asked for, not a second one.
    [{ text: 'lamps\n', enter: true }, 'click · lamps · enter'],
    [{ text: 'lamps\n' }, 'click · lamps · enter'],
    [{ text: '\nEggs' }, 'click · enter · Eggs'],
    [{ text: '\nEggs', replace: true }, 'click · primary+a · Eggs'],
    [{ text: '', replace: true }, 'click · primary+a · backspace'],
    [{ text: '' }, 'click'],
  ])
    assert.equal(short((await whole(step({ ...text, ...change }))).history), steps)
  const active = [{ name: 'click', x: 500, y: 60 }]
  assert.deepEqual(await model(step({ ...text, text: '' })).plan({ history: active }), [{ name: 'wait', ms: 1000 }])
})

test('what is left of a text is forgotten when a step did not happen', async () => {
  const lines = step({ ...write, text: 'Milk\n\nEggs', replace: false, enter: false })
  const { asked, plan } = model(lines, done, lines, done)
  let history = await plan()
  assert.equal(short(history), 'click · Milk')
  history = [...history, ...(await plan({ history }))]
  assert.equal((await plan({ history }))[0].key, 'enter')
  // The person took over during the question about the second Enter. It looks the same
  // as the first one, but it is not there.
  assert.equal((await plan({ history }))[0].name, 'done')
  assert.equal(asked.length, 2)
  const after = [...history, ...(await plan({ history }))]
  assert.equal((await plan({ history: [...after.slice(0, -1), { name: 'type', text: 'Bread' }] }))[0].name, 'done')
})

test('a field that was clicked just now is not clicked again', async () => {
  const text = [{ name: 'type', text: 'lamps' }]
  const at = (name, x, y) => ({ name, x, y })
  for (const [history, click] of [
    [[at('doubleClick', 505, 58)], false],
    [[at('click', 500, 60), { name: 'wait', ms: 1000 }], false],
    [[at('click', 500, 90)], true],
    [[at('click', 500, 60), { name: 'type', text: 'desks' }], true],
  ])
    assert.deepEqual(await model(step({ ...write, replace: false })).plan({ history }), [...(click ? [at('click', 500, 60)] : []), ...text])
})

test('every kind of step becomes one that FreeDive knows', async () => {
  for (const [action, steps] of [
    [{ ...write, replace: false, enter: false }, [{ name: 'click', x: 500, y: 60 }, { name: 'type', text: 'lamps' }]],
    [{ name: 'doubleClick', what: 'File', x: 1, y: 2 }, [{ name: 'doubleClick', x: 1, y: 2 }]],
    [{ name: 'drag', x: 1, y: 2, x2: 3, y2: 4 }, [{ name: 'drag', x: 1, y: 2, x2: 3, y2: 4 }]],
    [{ name: 'scroll', x: 5, y: 6, direction: 'up' }, [{ name: 'scroll', x: 5, y: 6, dy: -600 }]],
    [{ name: 'key', key: 'primary+b' }, [{ name: 'key', key: 'primary+b' }]],
    [{ name: 'wait' }, [{ name: 'wait', ms: 1000 }]],
    [{ name: 'done', text: 'Two\nlines' }, [{ name: 'done', text: 'Two lines' }]],
  ])
    assert.deepEqual(await model(step(action)).plan({ history: [{ name: 'click', x: 9, y: 9 }] }), steps)
})

test('a question about the screen gets a mark and an answer, never a click', async () => {
  const config = { guide: true }
  const { asked, plan } = model(
    { seen: 'The button is there.', answer: { name: 'point', what: 'Share', x: 900, y: 40, text: 'Click Share.' } },
    { seen: 'There is no such button.', answer: { name: 'say', text: '' } },
  )
  const [mark, answer] = await plan({ config, goal: 'Where can I share it?' })
  assert.deepEqual([mark.name, mark.x, mark.y, mark.label], ['mark', 900, 40, 'Share'])
  assert.deepEqual(answer, { name: 'done', text: 'Click Share.' })
  assert.deepEqual(await plan({ config }), [{ name: 'done', text: 'There is no such button.' }])
  assert.deepEqual(asked[0].body.response_format.json_schema.schema, guideSchema)
  assert.match(asked[0].body.messages[1].content[1].text, /^Question: Where can I share it\?$/)
})

test('"Where can I …?" is shown and not done, also without the switch for it', async () => {
  const point = { seen: 'A bar', answer: { name: 'point', what: 'Share', x: 900, y: 40, text: 'Click Share.' } }
  const { asked, plan } = model(point, done)
  assert.deepEqual((await plan({ goal: 'where can i share it' })).map((a) => a.name), ['mark', 'done'])
  assert.deepEqual(asked[0].body.response_format.json_schema.schema, guideSchema)
  assert.match(asked[0].body.messages[1].content[1].text, /^Question: where can i share it$/)
  await plan({ goal: 'Share it', history: [{ name: 'click', x: 900, y: 40 }] })
  assert.deepEqual(asked[1].body.response_format.json_schema.schema, schema)

  for (const text of [
    'Where can I change the size of the letters?',
    'Where is the button for a new note',
    "where's the search",
    'Where do I click?',
    'how do i save this',
    'How to export a picture?',
    'Okay, so how can I share this page?',
    'Can you show me where the settings are?',
    'Please tell me how to print this.',
    '在哪里可以修改字体大小',
    '怎么保存这个文件？',
    'Wo kann ich die Sprache ändern?',
    'Wie ändere ich die Schrift?',
    'Où est le bouton Partager ?',
    'Comment changer la langue ?',
    '¿Dónde puedo cambiar el idioma?',
    '¿Cómo puedo guardar?',
    'Como faço para salvar?',
    'Dove trovo le impostazioni?',
    'Gdzie mogę zmienić język?',
    'Jak zapisać plik?',
  ])
    assert(asksPlace(text), text)
  for (const text of [
    'Where can I change the language? Change it to Polish.',
    'Where it says name, write Anna',
    'Open the page where I can pay',
    'How many people live in this city?',
    'How much is the red one?',
    'Tell me how many people live here',
    'Can you open the settings?',
    'Is there a link to donate money?',
    'Show me the newest posts',
    'Write: Where is Anna',
    '这篇文章写得怎么样',
    '打开设置，看看哪里可以改字体',
    'Wie viele Menschen leben hier?',
    'Wo ist Anna',
    'Jak się nazywa to miasto?',
    'Comment s’appelle cette ville ?',
    'Como se chama esta cidade?',
  ])
    assert(!asksPlace(text), text)
})

test('the question names the wishes of the person and what came before', () => {
  const text = ownQuestion({
    goal: 'Now the other one',
    history: [],
    memory: [{ goal: 'Open the news', result: 'The news is open.' }, { goal: { originalRequest: 'Find a lamp' }, result: 'Found.' }],
    config: { instructions: 'Answer in French' },
  })
  assert.match(text, /always wants: Answer in French/)
  assert.match(text, /- "Open the news": The news is open\.\n- "Find a lamp": Found\./)
  assert.match(text, /Request: Now the other one\n\nSteps done so far: none/)
})

test('what goes wrong has its own words, and no half answer becomes a step', async () => {
  const cut = Response.json({ choices: [{ finish_reason: 'length', message: { content: '{"seen":"a' } }] })
  for (const [answer, message] of [
    [new Response('busy', { status: 503 }), /没有回答/],
    [TypeError('fetch failed'), /已停止/],
    [new DOMException('too long', 'TimeoutError'), /5 分钟/],
    [new TypeError('fetch failed', { cause: { code: 'UND_ERR_HEADERS_TIMEOUT' } }), /5 分钟/],
    [cut, /没有完成响应/],
    ['click there', /JSON/],
    [step({ name: 'click', what: 'a', x: 1200, y: 3 }), /./],
  ])
    await assert.rejects(model(answer).plan(), message)
  await assert.rejects(planOwn({}, { config: {} }, 'data:text/html;base64,QQ=='), /截图无效/)
  const stop = new AbortController()
  stop.abort()
  await assert.rejects(model(done).plan({}, stop.signal), { name: 'AbortError' })
})

// --- Its rules inside FreeDive ---

const config = { ...loadConfig(devNull, {}), own: { model: 'Qwen3.5-4B' } }
const wanted = { mode: 'vision', modelSlot: 'own', desktop: true }

test('it is there only with its files, and each click and key waits for a yes', async () => {
  assert.deepEqual(modelMenu(config).own, { model: 'Qwen3.5-4B', textOnly: false, endpoint: '', local: true })
  assert.equal(selectModel(config, 'own').own, config.own)
  assert.equal(modelMenu({ ...config, own: undefined }).own, undefined)
  assert.throws(() => selectModel({ ...config, own: undefined }, 'own'), /未配置/)

  const everything = { brain: 'dual', incremental: true, continuous: true }
  const cfg = executionSettings({ ...wanted, ...everything }, config, false, true)
  assert.deepEqual([cfg.mode, cfg.modelSlot, cfg.brain], ['vision', 'own', 'single'])
  assert(!cfg.incremental && !cfg.continuous && !cfg.prelocate)
  for (const a of [{ name: 'click', x: 1, y: 1 }, { name: 'key', key: 'enter' }, { name: 'type', text: 'a' }]) {
    assert(needsReview(a, cfg))
  }
  assert.equal(typeof nativePlanner(cfg.modelSlot, selectModel(config, 'own')), 'function')
})

test('a command that is one key, one scroll or one name does not wait for the model', () => {
  for (const [text, name] of [['scroll down', 'scroll'], ['press enter', 'key'], ['click Save', 'locate'], ['点击保存', 'locate']])
    assert.equal(plainPlan(text, wanted)?.[0].name, name, text)
  for (const text of ['type hello', 'click Save and then Close', 'click the third picture in the second row', 'find a lamp'])
    assert.equal(plainPlan(text, wanted), null, text)
  for (const change of [{ modelSlot: 'chat' }, { desktop: false }, { mode: 'local' }, { quick: false }, { guide: true }])
    assert.equal(plainPlan('scroll down', { ...wanted, ...change }), null, JSON.stringify(change))
})

function session(host, change = {}) {
  const actions = []
  const s = new Session({ perform: (a) => actions.push(a), ...host }, () => {})
  s.config = { ...s.config, ...wanted, ...change }
  return { s, actions }
}
const answered = async (s, pending, accept = true) => {
  const asked = []
  for (;;) {
    const next = await Promise.race([pending.then(() => 'end'), delay(1).then(() => s.state.phase)])
    if (next === 'end') return asked
    if (next !== 'review' || asked.at(-1) === s.state.id) continue
    asked.push(s.state.id)
    s.review(s.state.id, accept)
  }
}

test('"click Save" asks first, and only an unknown name goes to the model', async () => {
  const plans = []
  const host = (found) => ({
    locate: async ({ gesture, label }) => {
      if (!found) throw Error('no such text')
      return { name: gesture, x: 10, y: 20, [ocrTarget]: label }
    },
    plan: async ({ goal }) => (plans.push(goal), [{ name: 'done', text: 'There is no Save.' }]),
  })
  for (const found of [true, false]) {
    const { s, actions } = session(host(found))
    const asked = await answered(s, s.submit('click Save'))
    assert.equal(s.state.phase, 'done')
    assert.equal(asked.length, found ? 1 : 0)
    assert.deepEqual(actions.map((a) => a.name), found ? ['click'] : [])
    assert.deepEqual(plans, found ? [] : ['click Save'])
  }
})

test('the pointer is free while the model looks, and only then', async () => {
  for (const modelSlot of ['own', 'chat']) {
    let answer
    const plan = async (task) => {
      await new Promise((resolve) => (answer = resolve))
      task.observe({ hash: 'picture' })
      return [{ name: 'click', x: 1, y: 2 }]
    }
    const { s, actions } = session({ plan }, { modelSlot })
    assert.equal(s.looking, false)
    const pending = s.submit('Find a lamp')
    await delay(1)
    assert.deepEqual([s.state.phase, s.looking], ['thinking', modelSlot === 'own'])
    answer()
    await delay(1)
    assert.deepEqual([s.state.phase, s.looking], ['review', false])
    s.review(s.state.id, false)
    await pending
    assert.deepEqual([s.state.phase, s.looking, actions], ['idle', false, []])
  }
})

test('each line and each Enter of a text has its own question, and a long text is no long way', async () => {
  const lines = Array.from({ length: 9 }, (_, i) => 'Line ' + i)
  const ai = model(step({ ...write, text: lines.join('\n'), enter: false }), done)
  let looks = 0
  const plan = async (task) => {
    await task.observeAfterInput(() => ++looks, String)
    return ai.plan(task)
  }
  const { s, actions } = session({ plan })
  const asked = await answered(s, s.submit('Write nine lines'))
  assert.equal(s.state.phase, 'done', s.state.text)
  assert.equal(short(actions), 'click · primary+a · ' + lines.join(' · enter · '))
  assert.equal(asked.length, actions.length)
  assert.equal(ai.asked.length, 2)
})

test('a text goes on when one of its keys changes nothing on the screen', async () => {
  const run = async (...answers) => {
    const ai = model(...answers, done)
    // Selecting everything in an empty field shows nothing new.
    const pictures = ['empty', 'active', 'active', 'lamps']
    const plan = async (task) => {
      const picture = pictures.shift()
      await task.observeAfterInput(() => picture, String)
      return ai.plan(task)
    }
    const { s, actions } = session({ plan })
    await answered(s, s.submit('Search for lamps'))
    return [s.state.phase, short(actions)]
  }
  assert.deepEqual(await run(step({ ...write, enter: false })), ['done', 'click · primary+a · lamps'])
  // A new answer to the same picture is still a reason to stop.
  const key = (name) => step({ name: 'key', key: name })
  assert.deepEqual(await run(key('tab'), key('primary+a'), key('end')), ['error', 'tab · primary+a'])
})

test('a list takes one entry after the other, but the same words twice end the task', async () => {
  const field = { name: 'click', x: 400, y: 200 }
  const entry = (text) => [field, { name: 'type', text }]
  const enter = [{ name: 'key', key: 'enter' }]
  const run = async (...rounds) => {
    const plan = async (task) => {
      task.observe({ hash: 'picture ' + rounds.length })
      return rounds.shift()
    }
    const { s, actions } = session({ plan })
    await answered(s, s.submit('Add these to the list'))
    return [s.state.phase, actions.filter((a) => a.name === 'type').map((a) => a.text), s.state.text]
  }
  const end = [{ name: 'done', text: 'Both are there.' }]
  assert.deepEqual((await run(entry('milk'), enter, entry('bread'), enter, end)).slice(0, 2), ['done', ['milk', 'bread']])
  const twice = await run(entry('milk'), enter, entry('milk'), enter, end)
  assert.deepEqual(twice.slice(0, 2), ['error', ['milk']])
  assert.match(twice[2], /重复/)
  // The same words can belong into a second field, for example in an address.
  const other = [{ ...field, y: 300 }, { name: 'type', text: 'milk' }]
  assert.deepEqual((await run(entry('milk'), other, end)).slice(0, 2), ['done', ['milk', 'milk']])
  // Without a text in between a second click on the same place is still a repetition.
  const back = await run([field], [{ ...field, y: 600 }], [field], end)
  assert.equal(back[0], 'error')
})
