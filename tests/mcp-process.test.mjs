import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createInterface } from 'node:readline'
import { bridgeFile, writeBridgeRecord } from '../desktop/agents.mjs'
import { fakeApp, TOKEN } from './fake-app.mjs'

const SERVER = join(import.meta.dirname, '..', 'desktop', 'mcp.mjs')

// Start the server as an AI app does, with a folder of its own as home.
function start(t, env = {}) {
  const home = mkdtempSync(join(tmpdir(), 'free-dive-mcp-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const own = { HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, XDG_CONFIG_HOME: home }
  const rest = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^FREEDIVE_/.test(name)))
  const child = spawn(process.execPath, [SERVER], { env: { ...rest, ...own, ...env }, stdio: ['pipe', 'pipe', 'pipe'] })
  t.after(() => child.kill('SIGKILL'))
  const waiting = new Map()
  createInterface({ input: child.stdout }).on('line', (line) => {
    const msg = JSON.parse(line) // Nothing but messages may be written here.
    waiting.get(msg.id)?.(msg)
  })
  let errors = ''
  child.stderr.on('data', (chunk) => (errors += chunk))
  let id = 0
  const ask = (method, params) =>
    new Promise((resolve) => {
      waiting.set(++id, resolve)
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  const call = async (name, args) => {
    const { result } = await ask('tools/call', { name, arguments: args })
    return { ...result, data: result.isError ? result.content[0].text : JSON.parse(result.content.find((c) => c.type === 'text').text) }
  }
  const leave = async () => {
    const began = Date.now()
    child.stdin.end()
    const code = await new Promise((resolve) => child.once('exit', resolve))
    assert.equal(errors, '')
    return { code, ms: Date.now() - began }
  }
  return { ask, call, leave }
}

test('settings from version 0.5.0, with a port and a token, still work', { timeout: 20_000 }, async (t) => {
  const app = await fakeApp()
  t.after(() => app.close())
  const { ask, call, leave } = start(t, { FREEDIVE_MCP_PORT: String(app.port), FREEDIVE_MCP_TOKEN: TOKEN })
  const { result } = await ask('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'claude-code' } })
  assert.deepEqual([result.protocolVersion, result.serverInfo.name], ['2024-11-05', 'free-dive'])
  assert.equal((await call('freedive_observe')).content[0].type, 'image')
  const { data } = await call('freedive_act', { command: 'scroll down', live: true })
  assert.deepEqual([data.mode, data.outcome], ['live', 'done'])
  assert.deepEqual(app.done, ['scroll'])
  assert.deepEqual(app.seen, ['Claude Code'])
  assert.equal((await call('freedive_stop')).data.stopped, true)
  const { code, ms } = await leave()
  assert.equal(code, 0)
  assert.ok(ms < 3000)
})

test('settings that name the private file follow FreeDive to a new port', { timeout: 20_000 }, async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'free-dive-profile-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = bridgeFile(folder)
  const { call, leave } = start(t, { FREEDIVE_BRIDGE_FILE: file })
  assert.equal((await call('freedive_status')).data.connected, false)
  const first = await fakeApp()
  t.after(() => first.close())
  writeBridgeRecord(file, { port: first.port, token: TOKEN })
  assert.equal((await call('freedive_status')).data.connected, true)
  const second = await fakeApp()
  t.after(() => second.close())
  writeBridgeRecord(file, { port: second.port, token: TOKEN })
  assert.equal((await call('freedive_act', { actions: [{ name: 'scroll', dy: 100 }], live: true })).data.outcome, 'done')
  assert.deepEqual([first.done, second.done], [[], ['scroll']])
  assert.equal((await leave()).code, 0)
})

test('a plain checkout works on its own and never touches the mouse', { timeout: 20_000 }, async (t) => {
  const { ask, call, leave } = start(t)
  assert.equal((await ask('tools/list')).result.tools.length, 8)
  assert.match((await call('freedive_status')).data.note, /Standalone mode/)
  assert.equal((await call('freedive_act', { command: 'scroll down' })).data.mode, 'dry-run')
  assert.equal((await call('freedive_act', { command: 'scroll down', live: true })).isError, true)
  assert.equal((await leave()).code, 0)
})
