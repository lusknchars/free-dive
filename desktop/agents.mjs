// Main process only. Let AI apps on this computer (Claude, Codex, VS Code and
// other MCP clients) use FreeDive through the loopback desktop bridge.
//
// The port and token live in one private file. Agent configs point at that
// file instead of holding the token, so a shared or committed config never
// carries a secret, and turning agents off revokes every config at once.
import { randomBytes } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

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

// The name an AI app gives for itself when it opens FreeDive (--agent=…). It
// is only shown to the user, so keep it short and plain. Null without one.
export function agentName(argv) {
  const flag = '--agent='
  const found = argv.find((arg) => typeof arg === 'string' && arg.startsWith(flag))
  if (found === undefined) return null
  const name = found
    .slice(flag.length)
    .replace(/[^\p{L}\p{N} ._()+-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
  return name || 'An AI app'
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
  const entry = { command: server.command, args: server.args, env: server.env }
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

// Where each one-click app keeps its MCP servers:
// Claude Desktop: claude_desktop_config.json in its app data folder (macOS
// Application Support, Windows %APPDATA%, Linux ~/.config), key mcpServers.
// Cursor: ~/.cursor/mcp.json, key mcpServers. Codex: ~/.codex/config.toml.
export const AGENT_APPS = ['claudeDesktop', 'cursor', 'codex']

export function agentConfigFile(name, { appData, home }) {
  if (name === 'claudeDesktop') return join(appData, 'Claude', 'claude_desktop_config.json')
  if (name === 'cursor') return join(home, '.cursor', 'mcp.json')
  if (name === 'codex') return join(home, '.codex', 'config.toml')
  return null
}

export const claudeDesktopFile = (appData) => agentConfigFile('claudeDesktop', { appData })

// Which one-click apps look installed (their settings folder exists).
export function installedAgentApps(dirs) {
  return Object.fromEntries(AGENT_APPS.map((name) => [name, existsSync(dirname(agentConfigFile(name, dirs)))]))
}

// Read an existing config. Returns null when there is none, or 'unreadable'.
function readConfig(file) {
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return null
  if (!stat.isFile() || stat.size > MAX_CONFIG) return 'unreadable'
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
  const entry = { command: server.command, args: server.args, env: server.env }
  const existed = !!current.mcpServers?.[SERVER_NAME]
  const next = { ...current, mcpServers: { ...current.mcpServers, [SERVER_NAME]: entry } }
  // Keep one copy of the config as it was before FreeDive first changed it.
  if (found && !existed) writeAtomic(file + '.free-dive.bak', found.text, found.mode)
  writeAtomic(file, JSON.stringify(next, null, 2) + '\n', found ? found.mode : 0o600)
  return existed ? 'updated' : 'added'
}

const CODEX_START = `# >>> ${SERVER_NAME} (added by FreeDive)`
const CODEX_END = `# <<< ${SERVER_NAME}`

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
    const taken = new RegExp(`^\\s*(?:mcp_servers\\s*=|\\[\\s*mcp_servers\\s*\\.\\s*["']?${SERVER_NAME}["']?\\s*[\\].])`, 'm')
    if (start >= 0 || taken.test(text)) return 'unreadable'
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

export const addToClaudeDesktop = (appData, server) => addAgentApp('claudeDesktop', { appData }, server)
