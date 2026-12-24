// Main process only. Let AI apps on this computer (Claude, Codex, VS Code and
// other MCP clients) use FreeDive through the loopback desktop bridge.
//
// The port and token live in one private file. Agent configs point at that
// file instead of holding the token, so a shared or committed config never
// carries a secret, and turning agents off revokes every config at once.
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { delimiter, dirname, join, resolve } from 'node:path'

export const SERVER_NAME = 'free-dive'
const MAX_CONFIG = 1024 * 1024

export const bridgeFile = (userData) => join(userData, 'agent-bridge.json')

export function readBridgeRecord(file) {
  try {
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (!stat?.isFile() || stat.size > 4096) return null
    const record = JSON.parse(readFileSync(file, 'utf8'))
    if (
      record?.version !== 1 ||
      !Number.isInteger(record.port) ||
      record.port < 1 ||
      record.port > 65535 ||
      typeof record.token !== 'string' ||
      !/^[a-f0-9]{64}$/.test(record.token)
    )
      return null
    return { port: record.port, token: record.token }
  } catch {
    return null
  }
}

function writeAtomic(file, text, mode) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const temp = file + '.' + randomBytes(6).toString('hex') + '.tmp'
  try {
    writeFileSync(temp, text, { flag: 'wx', mode, flush: true })
    renameSync(temp, file)
  } catch (e) {
    try {
      unlinkSync(temp)
    } catch {}
    throw e
  }
}

export function writeBridgeRecord(file, { port, token }) {
  writeAtomic(file, JSON.stringify({ version: 1, port, token }) + '\n', 0o600)
}

export function removeBridgeRecord(file) {
  try {
    unlinkSync(file)
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
}

export const newToken = () => randomBytes(32).toString('hex')

// The name an AI app gives for itself. The user sees it and says yes to it, so keep it
// short and plain.
export const plainName = (text) =>
  String(text)
    .replace(/[^\p{L}\p{N} ._()+-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)

// The AI app that opens FreeDive (--agent=…), or null without one.
export function agentName(argv) {
  const flag = '--agent='
  const found = argv.find((arg) => typeof arg === 'string' && arg.startsWith(flag))
  return found === undefined ? null : plainName(found.slice(flag.length)) || 'An AI app'
}

// The user's last answer to such an app. It waits for this file or the bridge.
export const answerFile = (userData) => join(userData, 'agent-answer.json')

export function writeAnswer(file, allowed) {
  writeAtomic(file, JSON.stringify({ version: 1, allowed, at: Date.now() }) + '\n', 0o600)
}

export function readAnswer(file) {
  try {
    const { version, allowed, at } = JSON.parse(readFileSync(file, 'utf8'))
    return version === 1 && typeof allowed === 'boolean' && Number.isFinite(at) ? { allowed, at } : null
  } catch {
    return null
  }
}

// The packaged app has no separate Node.js. Its own binary runs the MCP
// server as plain Node when ELECTRON_RUN_AS_NODE is set.
export function serverCommand({ execPath, root, file }) {
  return {
    command: execPath,
    args: [join(root, 'desktop', 'mcp.mjs')],
    env: { ELECTRON_RUN_AS_NODE: '1', FREEDIVE_BRIDGE_FILE: file },
  }
}

const entryOf = ({ command, args, env }) => ({ command, args, env })

function posixQuote(value) {
  return /^[\w./:=@%+-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`
}

function windowsQuote(value) {
  return /^[\w./:=@%+\\-]+$/.test(value) ? value : `"${value.replaceAll('"', '\\"')}"`
}

function codexToml(server) {
  const env = Object.entries(server.env)
    .map(([k, v]) => `${k} = ${JSON.stringify(v)}`)
    .join('\n')
  return (
    `[mcp_servers.${SERVER_NAME}]\n` +
    `command = ${JSON.stringify(server.command)}\n` +
    `args = ${JSON.stringify(server.args)}\n\n` +
    `[mcp_servers.${SERVER_NAME}.env]\n${env}\n`
  )
}

// Ready-to-paste setup for each kind of AI app. None of them holds the token.
export function agentSnippets(server, platform = process.platform) {
  const q = platform === 'win32' ? windowsQuote : posixQuote
  const envFlags = Object.entries(server.env).map(([k, v]) => '--env ' + q(`${k}=${v}`))
  const run = [server.command, ...server.args].map(q).join(' ')
  const entry = entryOf(server)
  const json = JSON.stringify({ mcpServers: { [SERVER_NAME]: entry } }, null, 2)
  const vscodeEntry = { name: SERVER_NAME, type: 'stdio', ...entry }
  return {
    claudeCode: `claude mcp add ${envFlags.join(' ')} --transport stdio --scope user ${SERVER_NAME} -- ${run}`,
    codex: codexToml(server),
    vscode:
      platform === 'win32'
        ? JSON.stringify({ servers: { [SERVER_NAME]: { type: 'stdio', ...entry } } }, null, 2)
        : `code --add-mcp ${posixQuote(JSON.stringify(vscodeEntry))}`,
    json,
  }
}

// The AI apps with a button. sign shows that the app is there, file holds its
// MCP servers under key. The Codex file also serves the ChatGPT app. A link
// opens the app, which asks the user before it adds anything.
const APPS = {
  claudeCode: { at: 'home', sign: '.claude', file: '.claude.json' },
  claudeDesktop: { at: 'appData', sign: 'Claude', file: 'Claude/claude_desktop_config.json' },
  cursor: { at: 'home', sign: '.cursor', file: '.cursor/mcp.json' },
  codex: { at: 'home', sign: '.codex', file: '.codex/config.toml' },
  vscode: {
    at: 'appData',
    sign: 'Code/User',
    file: 'Code/User/mcp.json',
    key: 'servers',
    link: (entry) => 'vscode:mcp/install?' + encodeURIComponent(JSON.stringify({ name: SERVER_NAME, type: 'stdio', ...entry })),
  },
  gemini: { at: 'home', sign: '.gemini/settings.json', file: '.gemini/settings.json' },
  lmstudio: {
    at: 'home',
    sign: '.lmstudio',
    file: '.lmstudio/mcp.json',
    link: (entry) =>
      `lmstudio://add_mcp?name=${SERVER_NAME}&config=` +
      encodeURIComponent(Buffer.from(JSON.stringify(entry)).toString('base64')),
  },
}
export const AGENT_APPS = Object.keys(APPS)

export function agentConfigFile(name, dirs) {
  const app = Object.hasOwn(APPS, name) && APPS[name]
  return app ? join(dirs[app.at], app.file) : null
}

export const claudeDesktopFile = (appData) => agentConfigFile('claudeDesktop', { appData })

// Which of these apps look installed.
export function installedAgentApps(dirs) {
  return Object.fromEntries(AGENT_APPS.map((name) => [name, existsSync(join(dirs[APPS[name].at], APPS[name].sign))]))
}

// Which of them have FreeDive in their settings already.
export function addedAgentApps(dirs) {
  const added = (name) => {
    // Claude Code keeps much more than settings in its file.
    const found = readConfig(agentConfigFile(name, dirs), name === 'claudeCode' ? 32 * MAX_CONFIG : MAX_CONFIG)
    if (!found || found === 'unreadable') return false
    if (name === 'codex') return codexEntry.test(found.text)
    try {
      return !!JSON.parse(found.text)?.[APPS[name].key ?? 'mcpServers']?.[SERVER_NAME]
    } catch {
      return false
    }
  }
  return Object.fromEntries(AGENT_APPS.map((name) => [name, added(name)]))
}

// Read an existing config. Returns null when there is none, or 'unreadable'.
function readConfig(file, limit = MAX_CONFIG) {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile() || stat.size > limit) return 'unreadable'
  try {
    return { text: readFileSync(file, 'utf8'), mode: stat.mode & 0o777 }
  } catch {
    return 'unreadable'
  }
}

// Returns a constant code: added, updated, missing (the app is not installed)
// or unreadable (an existing config is not valid; it is left untouched).
function addToJson(file, server) {
  if (!existsSync(dirname(file))) return 'missing'
  const found = readConfig(file)
  if (found === 'unreadable') return found
  let current = {}
  if (found) {
    try {
      current = found.text.trim() ? JSON.parse(found.text) : {}
    } catch {
      return 'unreadable'
    }
    if (!current || typeof current !== 'object' || Array.isArray(current)) return 'unreadable'
    const servers = current.mcpServers
    if (servers != null && (typeof servers !== 'object' || Array.isArray(servers))) return 'unreadable'
  }
  const existed = !!current.mcpServers?.[SERVER_NAME]
  const next = { ...current, mcpServers: { ...current.mcpServers, [SERVER_NAME]: entryOf(server) } }
  // Keep one copy of the config as it was before FreeDive first changed it.
  if (found && !existed) writeAtomic(file + '.free-dive.bak', found.text, found.mode)
  writeAtomic(file, JSON.stringify(next, null, 2) + '\n', found ? found.mode : 0o600)
  return existed ? 'updated' : 'added'
}

const CODEX_START = `# >>> ${SERVER_NAME} (added by FreeDive)`
const CODEX_END = `# <<< ${SERVER_NAME}`
const codexEntry = new RegExp(`^\\s*\\[\\s*mcp_servers\\s*\\.\\s*["']?${SERVER_NAME}["']?\\s*[\\].]`, 'm')

// Codex settings are TOML. Append one marked block, or replace the block
// FreeDive wrote before. Never touch a free-dive entry someone else wrote.
function addToCodex(file, server) {
  if (!existsSync(dirname(file))) return 'missing'
  const found = readConfig(file)
  if (found === 'unreadable') return found
  const text = found?.text ?? ''
  const block = CODEX_START + '\n' + codexToml(server) + CODEX_END + '\n'
  const start = text.indexOf(CODEX_START)
  const end = start < 0 ? -1 : text.indexOf(CODEX_END, start)
  let next
  if (start >= 0 && end >= 0) {
    const after = end + CODEX_END.length
    next = text.slice(0, start) + block + text.slice(text[after] === '\n' ? after + 1 : after)
  } else {
    if (start >= 0 || codexEntry.test(text) || /^\s*mcp_servers\s*=/m.test(text)) return 'unreadable'
    next = text + (text && !text.endsWith('\n') ? '\n' : '') + (text ? '\n' : '') + block
  }
  if (found && start < 0) writeAtomic(file + '.free-dive.bak', text, found.mode)
  writeAtomic(file, next, found ? found.mode : 0o600)
  return start >= 0 ? 'updated' : 'added'
}

export function addAgentApp(name, dirs, server) {
  const file = agentConfigFile(name, dirs)
  if (!file) return 'missing'
  return name === 'codex' ? addToCodex(file, server) : addToJson(file, server)
}

// Claude Code writes its file all the time, so its own command makes the change.
async function addToClaudeCode(dirs, server, { platform, run }) {
  const places =
    platform === 'win32'
      ? ['.local/bin/claude.exe']
      : ['.local/bin/claude', '.claude/local/claude', '/opt/homebrew/bin/claude', '/usr/local/bin/claude', '/usr/bin/claude']
  const program = places.map((place) => resolve(dirs.home, place)).find((place) => existsSync(place))
  if (!program) return null
  // An app opened from the desktop has a short PATH. The command may need Node.js.
  const PATH = [dirname(program), '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].join(delimiter)
  const options = { cwd: dirs.home, env: { ...process.env, PATH }, timeout: 20_000 }
  const mcp = (command, ...rest) => run(program, ['mcp', command, '--scope', 'user', SERVER_NAME, ...rest], options)
  const existed = addedAgentApps(dirs).claudeCode
  if (existed) await mcp('remove')
  await mcp('add-json', JSON.stringify({ type: 'stdio', ...entryOf(server) }))
  return existed ? 'updated' : 'added'
}

// One click on an app. Also returns opened (the app asks the user now) and
// copied (the user has to paste the command into a terminal).
export async function connectAgentApp(name, dirs, server, { platform = process.platform, run, open, copy }) {
  if (!installedAgentApps(dirs)[name]) return 'missing'
  const { link } = APPS[name]
  if (link) {
    await open(link(entryOf(server)))
    return 'opened'
  }
  if (name !== 'claudeCode') return addAgentApp(name, dirs, server)
  const code = await addToClaudeCode(dirs, server, { platform, run }).catch(() => null)
  if (code) return code
  copy(agentSnippets(server, platform).claudeCode)
  return 'copied'
}

export const addToClaudeDesktop = (appData, server) => addAgentApp('claudeDesktop', { appData }, server)
