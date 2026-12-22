import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { endpoint, modelMenu, selectModel } from '../desktop/config.mjs'
import { catalogRequest, draftConfig } from '../desktop/setup.mjs'
import { listModels, probeConnection } from '../desktop/probe.mjs'
import { planChatVision } from '../desktop/chat-vision.mjs'
import {
  AGENT_APPS,
  addAgentApp,
  addedAgentApps,
  addToClaudeDesktop,
  agentConfigFile,
  agentName,
  agentSnippets,
  answerFile,
  claudeDesktopFile,
  connectAgentApp,
  installedAgentApps,
  readAnswer,
  readBridgeRecord,
  removeBridgeRecord,
  serverCommand,
  writeAnswer,
  writeBridgeRecord,
} from '../desktop/agents.mjs'
import { startBridge } from '../desktop/bridge.mjs'
import { createFileBridgeClient, createMcpServer, TOOLS } from '../desktop/mcp.mjs'

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/openai'
const NO_APPS = Object.fromEntries(AGENT_APPS.map((name) => [name, false]))
const IMAGE = 'data:image/png;base64,iVBORw0KGgo='

test('compatible addresses keep their own version segment', () => {
  assert.equal(endpoint(GEMINI, 'chat/completions').href, GEMINI + '/chat/completions')
  assert.equal(endpoint(GEMINI + '/', 'models').href, GEMINI + '/models')
  assert.equal(endpoint(GEMINI + '/chat/completions', 'chat/completions').href, GEMINI + '/chat/completions')
  // Everything else still gets /v1 exactly once.
  assert.equal(endpoint('https://api.groq.com/openai', 'models').href, 'https://api.groq.com/openai/v1/models')
  assert.equal(endpoint('https://openrouter.ai/api/v1', 'chat/completions').href, 'https://openrouter.ai/api/v1/chat/completions')
  assert.equal(endpoint('http://127.0.0.1:11434', 'models').href, 'http://127.0.0.1:11434/v1/models')
})

test('Gemini is a fixed hosted connection that needs a key and keeps it out of the menu', () => {
  assert.throws(() => draftConfig({ provider: 'gemini', model: 'gemini-3.8-flash', token: '' }), /API key/)
  const config = draftConfig({ provider: 'gemini', model: 'gemini-3.8-flash', token: 'gm-secret', baseUrl: 'https://evil.invalid' })
  assert.equal(selectModel(config, 'chat').chatUrl.href, GEMINI + '/chat/completions')
  const menu = modelMenu(config)
  assert.equal(menu.chat.endpoint, 'https://generativelanguage.googleapis.com')
  assert.equal(menu.chat.model, 'gemini-3.8-flash')
  assert.doesNotMatch(JSON.stringify(menu), /gm-secret/)
})

test('Gemini probe and vision calls ask for little reasoning and leave room for the answer', async () => {
  let probe
  const ok = { choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] }
  assert.equal(
    await probeConnection(
      { provider: 'gemini', model: 'gemini-3.8-flash', token: 'gm-secret' },
      {
        send: async (url, init) => {
          probe = { url: String(url), init }
          return Response.json(ok)
        },
      },
    ),
    'text',
  )
  assert.equal(probe.url, GEMINI + '/chat/completions')
  assert.equal(probe.init.headers.Authorization, 'Bearer gm-secret')
  const body = JSON.parse(probe.init.body)
  assert.equal(body.reasoning_effort, 'low')
  assert.ok(body.max_tokens >= 512)

  let vision
  await planChatVision(
    { chatUrl: GEMINI + '/chat/completions', chatKey: 'gm-secret', model: 'gemini-3.8-flash' },
    { text: 'click save', config: {} },
    IMAGE,
    undefined,
    async (url, init) => {
      vision = JSON.parse(init.body)
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"actions":[{"name":"done"}]}' } }] })
    },
  ).catch(() => {})
  assert.equal(vision.reasoning_effort, 'low')
  assert.ok(vision.max_tokens >= 2048)

  // Other services keep their exact request.
  let other
  await planChatVision(
    { chatUrl: 'http://127.0.0.1:11434/v1/chat/completions', chatKey: '', model: 'qwen2.5vl' },
    { text: 'click save', config: {} },
    IMAGE,
    undefined,
    async (url, init) => {
      other = JSON.parse(init.body)
      return Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"actions":[{"name":"done"}]}' } }] })
    },
  ).catch(() => {})
  assert.equal(other.reasoning_effort, undefined)
  assert.equal(other.max_tokens, 1400)
})

test('model lists use each service address and never need a model yet', () => {
  const cases = [
    [{ provider: 'openai', token: 'k' }, 'https://api.openai.com/v1/models'],
    [{ provider: 'gemini', token: 'k' }, GEMINI + '/models'],
    [{ provider: 'openrouter', token: 'k' }, 'https://openrouter.ai/api/v1/models'],
    [{ provider: 'ollama', token: '' }, 'http://127.0.0.1:11434/v1/models'],
    [{ provider: 'lmstudio', token: '' }, 'http://127.0.0.1:1234/v1/models'],
    [{ provider: 'proxy', token: 'k', baseUrl: 'https://service.invalid/custom/v1' }, 'https://service.invalid/custom/v1/models'],
    [{ provider: 'anthropic', token: 'k' }, 'https://api.anthropic.com/v1/models?limit=1000'],
  ]
  for (const [input, url] of cases) assert.equal(catalogRequest(input).url.href, url)
  assert.equal(catalogRequest({ provider: 'anthropic', token: 'k' }).headers['x-api-key'], 'k')
  assert.equal(catalogRequest({ provider: 'gemini', token: 'k' }).headers.Authorization, 'Bearer k')
  assert.deepEqual(catalogRequest({ provider: 'ollama', token: '' }).headers, {})
  assert.throws(() => catalogRequest({ provider: 'openai', token: '' }), /API key/)
  assert.throws(() => catalogRequest({ provider: 'ollama', token: '', baseUrl: 'https://remote.invalid/v1' }), /HTTPS|local/)
})

test('a model list returns only clean IDs that can see images, and constant codes on failure', async () => {
  const reply = {
    data: [
      { id: 'models/gemini-3.8-flash' },
      { id: 'text-embedding-004' },
      { id: 'vision-model', architecture: { input_modalities: ['text', 'image'] } },
      { id: 'text-only', architecture: { input_modalities: ['text'] } },
      { id: '<script>alert(1)</script>' },
      { id: 'leaks-gm-secret-here' },
      { id: 'a-model' },
      { id: 'a-model' },
      { name: 'qwen2.5vl:latest' },
    ],
  }
  const result = await listModels(
    { provider: 'gemini', token: 'gm-secret' },
    { send: async () => Response.json(reply) },
  )
  assert.deepEqual(result, { models: ['a-model', 'gemini-3.8-flash', 'qwen2.5vl:latest', 'vision-model'] })

  const status = (code) => async () => new Response('secret server text', { status: code })
  assert.equal(await listModels({ provider: 'openai', token: 'k' }, { send: status(401) }), 'access')
  assert.equal(await listModels({ provider: 'openai', token: 'k' }, { send: status(429) }), 'quota')
  assert.equal(await listModels({ provider: 'openai', token: 'k' }, { send: status(503) }), 'service')
  assert.equal(await listModels({ provider: 'openai', token: 'k' }, { send: async () => new Response('<html>') }), 'invalid')
  assert.equal(
    await listModels({ provider: 'ollama', token: '' }, { send: async () => { throw Error('ECONNREFUSED 127.0.0.1') } }),
    'network',
  )
  assert.equal(
    await listModels(
      { provider: 'openai', token: 'k' },
      { timeout: 5, send: (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('x')))) },
    ),
    'timeout',
  )
})

test('agent setup snippets point at the bridge file and never hold a token', () => {
  const root = '/Applications/FreeDive.app/Contents/Resources/app'
  const built = serverCommand({
    execPath: '/Applications/FreeDive.app/Contents/MacOS/FreeDive',
    root,
    file: '/Users/me/Library/Application Support/FreeDive/agent-bridge.json',
  })
  // The script path uses the separator of the computer running the test.
  assert.deepEqual(built.args, [join(root, 'desktop', 'mcp.mjs')])
  assert.equal(built.env.ELECTRON_RUN_AS_NODE, '1')
  const server = { ...built, args: [root + '/desktop/mcp.mjs'] }
  const s = agentSnippets(server, 'darwin')
  assert.equal(
    s.claudeCode,
    "claude mcp add --env ELECTRON_RUN_AS_NODE=1 --env 'FREEDIVE_BRIDGE_FILE=/Users/me/Library/Application Support/FreeDive/agent-bridge.json' --transport stdio --scope user free-dive -- /Applications/FreeDive.app/Contents/MacOS/FreeDive /Applications/FreeDive.app/Contents/Resources/app/desktop/mcp.mjs",
  )
  assert.match(s.codex, /^\[mcp_servers\.free-dive\]\ncommand = "\/Applications/)
  assert.match(s.codex, /\[mcp_servers\.free-dive\.env\]\nELECTRON_RUN_AS_NODE = "1"/)
  assert.match(s.vscode, /^code --add-mcp '\{"name":"free-dive","type":"stdio","command":/)
  assert.deepEqual(JSON.parse(s.json).mcpServers['free-dive'].env, server.env)
  for (const text of Object.values(s)) assert.doesNotMatch(text, /token|[a-f0-9]{64}/i)
  const win = agentSnippets(
    { command: 'C:\\Program Files\\FreeDive\\FreeDive.exe', args: ['C:\\x\\mcp.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } },
    'win32',
  )
  assert.match(win.claudeCode, /-- "C:\\Program Files\\FreeDive\\FreeDive.exe" C:\\x\\mcp.mjs$/)
  assert.ok(JSON.parse(win.vscode).servers['free-dive'])
})

test('Add to Claude Desktop keeps other servers, backs up once changed, and leaves broken files alone', (t) => {
  const appData = mkdtempSync(join(tmpdir(), 'free-dive-agents-'))
  t.after(() => rmSync(appData, { recursive: true, force: true }))
  const server = { command: '/bin/free-dive', args: ['/x/mcp.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } }
  assert.equal(addToClaudeDesktop(appData, server), 'missing')
  mkdirSync(join(appData, 'Claude'))
  const file = claudeDesktopFile(appData)
  assert.equal(addToClaudeDesktop(appData, server), 'added')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { mcpServers: { 'free-dive': server } })

  const mine = { mcpServers: { other: { command: 'x' } }, theme: 'dark' }
  writeFileSync(file, JSON.stringify(mine))
  assert.equal(addToClaudeDesktop(appData, server), 'added')
  const merged = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(merged.theme, 'dark')
  assert.deepEqual(merged.mcpServers.other, { command: 'x' })
  assert.deepEqual(JSON.parse(readFileSync(file + '.free-dive.bak', 'utf8')), mine)
  assert.equal(addToClaudeDesktop(appData, server), 'updated')

  writeFileSync(file, '{ broken')
  assert.equal(addToClaudeDesktop(appData, server), 'unreadable')
  assert.equal(readFileSync(file, 'utf8'), '{ broken')
  writeFileSync(file, '{"mcpServers": []}')
  assert.equal(addToClaudeDesktop(appData, server), 'unreadable')
})

test('one click adds FreeDive to Cursor and Codex without touching other settings', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'free-dive-home-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const dirs = { home, appData: join(home, 'AppData') }
  const server = { command: '/Apps/Free Dive', args: ['/x/mcp.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } }
  assert.deepEqual(installedAgentApps(dirs), NO_APPS)
  assert.deepEqual(addedAgentApps(dirs), NO_APPS)
  assert.equal(addAgentApp('cursor', dirs, server), 'missing')
  assert.equal(addAgentApp('codex', dirs, server), 'missing')
  assert.equal(addAgentApp('elsewhere', dirs, server), 'missing')

  mkdirSync(join(home, '.cursor'))
  writeFileSync(join(home, '.cursor', 'mcp.json'), '{"mcpServers":{"other":{"url":"x"}}}')
  assert.equal(addAgentApp('cursor', dirs, server), 'added')
  const cursor = JSON.parse(readFileSync(join(home, '.cursor', 'mcp.json'), 'utf8'))
  assert.deepEqual(Object.keys(cursor.mcpServers), ['other', 'free-dive'])
  assert.equal(addAgentApp('cursor', dirs, server), 'updated')
  assert.deepEqual(addedAgentApps(dirs), { ...NO_APPS, cursor: true })

  mkdirSync(join(home, '.codex'))
  const file = join(home, '.codex', 'config.toml')
  const mine = 'model = "o3"\n\n[mcp_servers.other]\ncommand = "x"'
  writeFileSync(file, mine)
  assert.equal(addAgentApp('codex', dirs, server), 'added')
  const once = readFileSync(file, 'utf8')
  assert.ok(once.startsWith(mine + '\n\n# >>> free-dive'))
  assert.match(once, /\[mcp_servers\.free-dive\]\ncommand = "\/Apps\/Free Dive"\nargs = \["\/x\/mcp\.mjs"\]/)
  assert.match(once, /\[mcp_servers\.free-dive\.env\]\nELECTRON_RUN_AS_NODE = "1"\n# <<< free-dive\n$/)
  assert.equal(readFileSync(file + '.free-dive.bak', 'utf8'), mine)
  assert.equal(addAgentApp('codex', dirs, { ...server, command: '/New' }), 'updated')
  const twice = readFileSync(file, 'utf8')
  assert.equal(twice.match(/# >>> free-dive/g).length, 1)
  assert.match(twice, /command = "\/New"/)

  // A free-dive entry FreeDive did not write is left alone.
  writeFileSync(file, '[mcp_servers."free-dive"]\ncommand = "mine"\n')
  assert.equal(addAgentApp('codex', dirs, server), 'unreadable')
  assert.equal(readFileSync(file, 'utf8'), '[mcp_servers."free-dive"]\ncommand = "mine"\n')
  assert.deepEqual(installedAgentApps(dirs), { ...NO_APPS, cursor: true, codex: true })
  assert.deepEqual(addedAgentApps(dirs), { ...NO_APPS, cursor: true, codex: true })
})

test('one click hands FreeDive to apps that ask the user themselves', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'free-dive-home-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const dirs = { home, appData: join(home, 'AppData') }
  const server = { command: '/Apps/Free Dive', args: ['/x/ü&.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } }
  const opened = []
  const connect = (name) => connectAgentApp(name, dirs, server, { open: async (link) => opened.push(new URL(link)) })
  assert.equal(await connect('vscode'), 'missing')
  assert.equal(await connect('elsewhere'), 'missing')
  assert.deepEqual(opened, [])

  mkdirSync(join(dirs.appData, 'Code', 'User'), { recursive: true })
  mkdirSync(join(home, '.lmstudio'))
  assert.equal(await connect('vscode'), 'opened')
  assert.equal(await connect('lmstudio'), 'opened')
  const [code, studio] = opened
  assert.equal(code.protocol + code.pathname, 'vscode:mcp/install')
  assert.deepEqual(JSON.parse(decodeURIComponent(code.search.slice(1))), { name: 'free-dive', type: 'stdio', ...server })
  assert.equal(studio.protocol + '//' + studio.host, 'lmstudio://add_mcp')
  assert.equal(studio.searchParams.get('name'), 'free-dive')
  assert.deepEqual(JSON.parse(Buffer.from(studio.searchParams.get('config'), 'base64')), server)

  // Those apps write the entry after the user has said yes there.
  assert.deepEqual(addedAgentApps(dirs), NO_APPS)
  writeFileSync(agentConfigFile('vscode', dirs), JSON.stringify({ servers: { 'free-dive': server } }))
  assert.deepEqual(addedAgentApps(dirs), { ...NO_APPS, vscode: true })
})

test('Claude Code changes its own settings, or the user pastes one line', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'free-dive-home-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const dirs = { home, appData: join(home, 'AppData') }
  const server = { command: '/Apps/Free Dive', args: ['/x/mcp.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } }
  const program = join(home, '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude')
  mkdirSync(join(home, '.claude'))
  mkdirSync(join(home, '.local', 'bin'), { recursive: true })
  writeFileSync(program, '')
  const settings = join(home, '.claude.json')
  writeFileSync(settings, '{"projects":{}}')
  let ran = []
  let copied = ''
  const run = async (file, args, options) => {
    ran.push([file, ...args.slice(0, 5)])
    assert.equal(options.cwd, home)
    assert.ok(options.env.PATH.startsWith(join(home, '.local', 'bin')))
    if (args[1] === 'add-json') {
      assert.deepEqual(JSON.parse(args[5]), { type: 'stdio', ...server })
      writeFileSync(settings, JSON.stringify({ projects: {}, mcpServers: { 'free-dive': server } }))
    }
  }
  const connect = (how = run) => connectAgentApp('claudeCode', dirs, server, { run: how, copy: (text) => (copied = text) })
  assert.equal(await connect(), 'added')
  assert.deepEqual(ran, [[program, 'mcp', 'add-json', '--scope', 'user', 'free-dive']])
  assert.deepEqual(addedAgentApps(dirs), { ...NO_APPS, claudeCode: true })
  ran = []
  assert.equal(await connect(), 'updated')
  assert.deepEqual(ran.map((call) => call[2]), ['remove', 'add-json'])
  assert.equal(copied, '')
  const broken = async () => {
    throw Error('exit code 1')
  }
  assert.equal(await connect(broken), 'copied')
  assert.match(copied, /^claude mcp add .* free-dive -- /)
})

test('an app that starts FreeDive is named in plain text and gets a readable answer', (t) => {
  const start = ['FreeDive', '--type=x']
  assert.equal(agentName(start), null)
  assert.equal(agentName([...start, '--agent=Claude Code']), 'Claude Code')
  assert.equal(agentName(['--agent=Codex (VS Code) 2.0+1']), 'Codex (VS Code) 2.0+1')
  assert.equal(agentName(['--agent=小助手']), '小助手')
  // The name is only for display: no markup, no line breaks, no long text.
  assert.equal(agentName(['--agent=<b>Ready</b>\n\u202eok']), 'b Ready b ok')
  assert.equal(agentName(['--agent=' + 'a'.repeat(200)]).length, 40)
  for (const empty of ['--agent=', '--agent=  ', '--agent=<>']) assert.equal(agentName([empty]), 'An AI app')

  const dir = mkdtempSync(join(tmpdir(), 'free-dive-answer-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = answerFile(dir)
  assert.equal(readAnswer(file), null)
  const before = Date.now()
  writeAnswer(file, false)
  const no = readAnswer(file)
  assert.equal(no.allowed, false)
  assert.ok(no.at >= before && no.at <= Date.now())
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  writeAnswer(file, true)
  assert.equal(readAnswer(file).allowed, true)
  for (const broken of ['', '{', '{"version":2,"allowed":true,"at":1}', '{"version":1,"allowed":"yes","at":1}']) {
    writeFileSync(file, broken)
    assert.equal(readAnswer(file), null)
  }
})

test('the bridge file is private and the MCP server reads it on every call', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'free-dive-bridge-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'agent-bridge.json')
  const token = 'a'.repeat(64)
  const client = createFileBridgeClient(file)
  // Not running yet: a plain instruction, never a stack or address.
  await assert.rejects(client.status(), /open FreeDive/)

  let desktop = false
  const bridge = await startBridge({
    token,
    status: () => ({ desktop, guide: false, phase: 'idle' }),
    observe: () => IMAGE,
    annotate: () => {},
    act: () => ({ phase: 'done' }),
    stop: () => {},
  })
  t.after(() => bridge.close())
  writeBridgeRecord(file, { port: bridge.port, token })
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.deepEqual(readBridgeRecord(file), { port: bridge.port, token })
  assert.equal(readBridgeRecord(join(dir, 'missing.json')), null)

  const server = createMcpServer({ bridge: client })
  assert.ok(TOOLS.some((tool) => tool.name === 'freedive_status'))
  let reply = await server.runTool('freedive_status')
  assert.match(reply.content[0].text, /"connected": true/)
  assert.match(reply.content[0].text, /Control my computer/)
  desktop = true
  reply = await server.runTool('freedive_status')
  assert.match(reply.content[0].text, /Ready/)

  // A wrong token is FreeDive's own answer, not "not running".
  writeBridgeRecord(file, { port: bridge.port, token: 'b'.repeat(64) })
  await assert.rejects(client.status(), /Unauthorized/)

  removeBridgeRecord(file)
  removeBridgeRecord(file)
  await assert.rejects(client.status(), /not connected/)
})
