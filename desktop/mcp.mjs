#!/usr/bin/env node
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { lstat, readFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { action, describe } from '../src/actions.mjs'
import { planLocal } from '../src/local.mjs'
import { overlayActions } from './bridge.mjs'
import { createOcrReader, resolveLabel } from './ocr.mjs'
import { askValen, locateWithValen } from './valen-decision.mjs'
import { adoptLegacyEnv } from './config.mjs'

const exec = promisify(execFile)
const PROTOCOL = '2024-11-05'
const VERSION = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || '0.0.0'
  } catch {
    return '0.0.0'
  }
})()
const NOT_RUNNING =
  'FreeDive is not connected. Ask the user to open FreeDive and turn on Settings > AI apps & agents > "Let AI apps use FreeDive".'
const MAX_IMAGE_BYTES = 10 * 1024 * 1024

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
}

function splitDataUrl(dataUrl) {
  const m = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/]+=*)$/i.exec(String(dataUrl || ''))
  if (!m) throw Error('Expected a base64 PNG, JPEG, or WebP image data URL')
  return { mimeType: m[1].toLowerCase(), data: m[2] }
}

async function readImageFile(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw Error('image_path must be a non-empty string')
  }
  const mime = MIME_BY_EXT[extname(filePath).toLowerCase()]
  if (!mime) throw Error('Unsupported image extension (use .png, .jpg, .jpeg or .webp)')
  const st = await lstat(filePath)
  if (!st.isFile()) throw Error('image_path must be a regular file (symlinks are not allowed)')
  if (st.size > MAX_IMAGE_BYTES) throw Error('image_path exceeds 10 MiB limit')
  const buf = await readFile(filePath)
  return `data:${mime};base64,${buf.toString('base64')}`
}

export async function captureNative(signal) {
  const file = join(tmpdir(), `free-dive-mcp-${randomUUID()}.jpg`)
  try {
    if (process.platform === 'darwin') {
      await exec('screencapture', ['-x', '-t', 'jpg', file], { signal, timeout: 10000 })
      const buf = await readFile(file)
      return `data:image/jpeg;base64,${buf.toString('base64')}`
    }
    if (process.platform === 'linux') {
      try {
        const { stdout } = await exec('import', ['-window', 'root', 'jpg:-'], {
          signal,
          timeout: 10000,
          encoding: 'buffer',
          maxBuffer: 20 * 1024 * 1024,
        })
        return `data:image/jpeg;base64,${stdout.toString('base64')}`
      } catch {
        await exec('scrot', ['-o', file], { signal, timeout: 10000 })
        const buf = await readFile(file)
        return `data:image/jpeg;base64,${buf.toString('base64')}`
      }
    }
    if (process.platform === 'win32') {
      const escaped = file.replace(/'/g, "''")
      const ps = [
        'Add-Type -AssemblyName System.Windows.Forms,System.Drawing;',
        '$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;',
        '$bmp=New-Object System.Drawing.Bitmap($b.Width,$b.Height);',
        '$g=[System.Drawing.Graphics]::FromImage($bmp);',
        '$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size);',
        `$bmp.Save('${escaped}',[System.Drawing.Imaging.ImageFormat]::Jpeg);`,
        '$g.Dispose();$bmp.Dispose();',
      ].join(' ')
      await exec('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], {
        signal,
        timeout: 10000,
      })
      const buf = await readFile(file)
      return `data:image/jpeg;base64,${buf.toString('base64')}`
    }
    throw Error(`Unsupported platform for native capture: ${process.platform}`)
  } finally {
    await unlink(file).catch(() => {})
  }
}

function bridgeUrlFromEnv() {
  const raw = process.env.FREEDIVE_MCP_PORT?.trim()
  if (!raw) return ''
  const port = Number(raw)
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw Error('FREEDIVE_MCP_PORT must be an integer between 1 and 65535')
  }
  return `http://127.0.0.1:${port}`
}

// FreeDive writes its bridge port and token to a private file when the user
// turns on AI apps. Read it on every call so a restart or new port just works.
export function createFileBridgeClient(file, { fetcher = fetch, read = (f) => readFile(f, 'utf8') } = {}) {
  async function connect() {
    let record
    try {
      record = JSON.parse(await read(file))
    } catch {
      throw Error(NOT_RUNNING)
    }
    if (record?.version !== 1 || !Number.isInteger(record.port) || typeof record.token !== 'string')
      throw Error(NOT_RUNNING)
    return createBridgeClient({ url: `http://127.0.0.1:${record.port}`, token: record.token, fetcher })
  }
  const via =
    (name) =>
    async (...args) => {
      const client = await connect()
      try {
        return await client[name](...args)
      } catch (e) {
        if (e?.bridge || e?.name === 'AbortError') throw e
        throw Error(NOT_RUNNING)
      }
    }
  return Object.fromEntries(['status', 'observe', 'annotate', 'act', 'submit', 'stop'].map((n) => [n, via(n)]))
}

function defaultBridge() {
  if (process.env.FREEDIVE_MCP_PORT?.trim()) return createBridgeClient()
  const file = process.env.FREEDIVE_BRIDGE_FILE?.trim()
  return file ? createFileBridgeClient(file) : null
}

export function createBridgeClient({
  url = bridgeUrlFromEnv(),
  token = process.env.FREEDIVE_MCP_TOKEN || '',
  fetcher = fetch,
} = {}) {
  if (!url) return null
  const base = new URL(url)
  if (!['http:', 'https:'].includes(base.protocol)) {
    throw Error('Bridge URL must use http or https')
  }
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(base.hostname)) {
    throw Error('Bridge URL must point to localhost / 127.0.0.1 / ::1')
  }
  const cleanToken = String(token || '').trim()
  if (!cleanToken) throw Error('Bridge token is required when bridge URL is set')
  const origin = base.origin
  async function call(method, path, body, signal) {
    const headers = { authorization: `Bearer ${cleanToken}` }
    const init = { method, headers, signal }
    if (body !== undefined) {
      headers['content-type'] = 'application/json'
      init.body = JSON.stringify(body)
    }
    const res = await fetcher(origin + path, init)
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      // A reply from FreeDive itself, as opposed to no reply at all.
      const err = Error(data.error || `Desktop bridge returned HTTP ${res.status}`)
      err.bridge = true
      throw err
    }
    return data
  }
  return {
    status: (signal) => call('GET', '/v1/status', undefined, signal),
    observe: async (signal) => (await call('GET', '/v1/observe', undefined, signal)).image,
    annotate: (actions, signal) => call('POST', '/v1/annotate', { actions }, signal),
    act: (actions, goal, signal) => call('POST', '/v1/act', { actions, goal }, signal),
    submit: (command, signal) => call('POST', '/v1/act', { command }, signal),
    stop: (clear, signal) => call('POST', '/v1/stop', { clear }, signal),
  }
}

export const TOOLS = [
  {
    name: 'freedive_status',
    description:
      'Check whether FreeDive is connected and whether the user has turned on screen control. Call this first. If desktop is false, ask the user to click "Control my computer" in FreeDive.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'freedive_observe',
    description:
      'See the screen FreeDive is working on (or load a local image) and optionally read text labels with local OCR. Positions for freedive_act and freedive_annotate use 0 to 1000 across this image: x from left to right, y from top to bottom.',
    inputSchema: {
      type: 'object',
      properties: {
        include_ocr: { type: 'boolean', description: 'Run local Tesseract OCR and return text boxes.' },
        ocr_lang: { type: 'string', description: 'Tesseract language code (e.g. eng or eng+chi_sim).' },
        image_path: { type: 'string', description: 'Optional local image file path instead of capturing screen.' },
        image_url: { type: 'string', description: 'Optional base64 data:image/... URL instead of capturing screen.' },
      },
    },
  },
  {
    name: 'freedive_locate',
    description:
      'Locate any UI element, icon or button on screen by natural language using Valen-Decision bbox (free API by default, no key required). Returns normalized 0..1000 coordinates.',
    inputSchema: {
      type: 'object',
      required: ['target'],
      properties: {
        target: { type: 'string', description: 'Natural language description of the UI target to locate.' },
        model: { type: 'string', description: 'Valen-Decision model ID (default: valen-2b).' },
        annotate: {
          type: 'boolean',
          description: 'Circle the located target on the live desktop overlay when the bridge is connected.',
        },
        color: { type: 'string', enum: ['blue', 'red', 'green', 'amber', 'white', 'black'] },
        label: { type: 'string', description: 'Optional label text shown on the overlay annotation.' },
        image_path: { type: 'string' },
        image_url: { type: 'string' },
      },
    },
  },
  {
    name: 'freedive_decide',
    description:
      'Ask 1 to 8 typed questions (predicate, choice, score, bbox) about the current screen or text using Valen-Decision in a single forward pass.',
    inputSchema: {
      type: 'object',
      required: ['questions'],
      properties: {
        questions: {
          type: 'array',
          minItems: 1,
          maxItems: 8,
          items: { type: 'object' },
          description: 'Valen /v1/decisions question objects ({ name, type, instructions, ... }).',
        },
        text: { type: 'string', description: 'Optional accompanying text context.' },
        include_screen: {
          type: 'boolean',
          description: 'Send a screenshot to Valen. Defaults to false with text, true without text. An explicit image takes precedence.',
        },
        model: { type: 'string', description: 'Valen-Decision model ID (default: valen-2b).' },
        temperature: { type: 'number' },
        image_path: { type: 'string' },
        image_url: { type: 'string' },
      },
    },
  },
  {
    name: 'freedive_annotate',
    description:
      'Draw click-through visual annotations (mark, arrow, draw, clear) on the desktop overlay without clicking anything. Uses dry-run validation if no desktop bridge is connected.',
    inputSchema: {
      type: 'object',
      required: ['actions'],
      properties: {
        actions: {
          type: 'array',
          minItems: 1,
          maxItems: 8,
          items: { type: 'object' },
          description: 'FreeDive visual actions: mark, arrow, draw, or clear.',
        },
      },
    },
  },
  {
    name: 'freedive_act',
    description:
      'Validate and optionally run desktop actions or a simple command. Actions: {name:"click"|"doubleClick"|"rightClick"|"move", x, y}, {name:"drag", x, y, x2, y2}, {name:"scroll", dy}, {name:"type", text}, {name:"key", keys:"ctrl+s"}, {name:"wait"}. x and y run from 0 to 1000 across the image from freedive_observe. A command is plain words such as "scroll down", "new tab" or "type hello then press enter". Dry-run by default; pass live: true to run it in FreeDive, where the user approves clicks and can take over the mouse at any time.',
    inputSchema: {
      type: 'object',
      properties: {
        actions: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'object' } },
        command: { type: 'string', description: 'Natural local command in English or Chinese (e.g. "scroll down").' },
        goal: { type: 'string', description: 'Short label shown in the desktop approval bar.' },
        live: { type: 'boolean', description: 'Set true to dispatch to the running FreeDive desktop bridge.' },
        ocr_lang: { type: 'string' },
        image_path: { type: 'string' },
        image_url: { type: 'string' },
      },
    },
  },
  {
    name: 'freedive_stop',
    description: 'Stop any active FreeDive desktop task, cancel pending approvals, and optionally clear overlays.',
    inputSchema: {
      type: 'object',
      properties: {
        clear: { type: 'boolean', description: 'Also clear screen annotations (default: true).' },
      },
    },
  },
]

const TOOL_NAMES = new Set(TOOLS.map((t) => t.name))

function cleanLabel(text) {
  return String(text || '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .slice(0, 60)
}

export function createMcpServer({
  capture = captureNative,
  ocr = createOcrReader(),
  bridge = defaultBridge(),
  valen = { ask: askValen, locate: locateWithValen },
  env = process.env,
} = {}) {
  let pending = new AbortController()

  async function getImage(args = {}, signal) {
    if (args.image_url !== undefined) {
      splitDataUrl(args.image_url)
      return args.image_url
    }
    if (args.image_path !== undefined) return readImageFile(args.image_path)
    if (bridge) return bridge.observe(signal)
    return capture(signal)
  }

  async function runTool(name, args = {}, signal) {
    for (const key of ['live', 'annotate', 'include_screen', 'include_ocr', 'clear']) {
      if (args[key] !== undefined && typeof args[key] !== 'boolean') throw Error(key + ' must be a boolean')
    }
    if (name !== 'freedive_stop') {
      signal = signal ? AbortSignal.any([pending.signal, signal]) : pending.signal
      signal.throwIfAborted()
    }
    if (name === 'freedive_status') {
      if (!bridge) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                { connected: false, note: 'Standalone mode: screenshots work, actions are dry-run only. ' + NOT_RUNNING },
                null,
                2,
              ),
            },
          ],
        }
      }
      const status = await bridge.status(signal)
      const ready = !!status.desktop
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                connected: true,
                ...status,
                note: ready
                  ? status.guide
                    ? 'Ready. FreeDive is in "only point" mode: annotations work, clicks are blocked until the user turns that off.'
                    : 'Ready. Observe, then act with live: true. The user approves each click in FreeDive.'
                  : 'FreeDive is open, but screen control is off. Ask the user to click "Control my computer" in FreeDive.',
              },
              null,
              2,
            ),
          },
        ],
      }
    }

    if (name === 'freedive_observe') {
      const dataUrl = await getImage(args, signal)
      signal.throwIfAborted()
      const { mimeType, data } = splitDataUrl(dataUrl)
      const meta = { source: args.image_url || args.image_path ? 'input' : bridge ? 'bridge' : 'native', mimeType }
      if (args.include_ocr) {
        const lang = args.ocr_lang || env.FREEDIVE_OCR_LANG || 'eng'
        meta.ocr = await ocr.scan(dataUrl, signal, lang)
      }
      return {
        content: [
          { type: 'image', data, mimeType },
          { type: 'text', text: JSON.stringify(meta, null, 2) },
        ],
      }
    }

    if (name === 'freedive_locate') {
      const dataUrl = await getImage(args, signal)
      signal.throwIfAborted()
      const result = await valen.locate({
        image: dataUrl,
        target: args.target,
        model: args.model || env.VALEN_MODEL,
        baseUrl: env.VALEN_API_URL,
        apiKey: env.VALEN_API_KEY,
        signal,
      })
      signal.throwIfAborted()
      if (args.annotate) {
        const label = cleanLabel(args.label || args.target)
        const markAction = action({
          name: 'mark',
          x: result.x,
          y: result.y,
          width: Math.max(24, result.width),
          height: Math.max(24, result.height),
          shape: 'box',
          color: args.color || 'blue',
          ...(label && { label }),
        })
        if (bridge) {
          await bridge.annotate([markAction], signal)
          result.annotated = true
        } else {
          result.annotated = false
          result.annotation = markAction
        }
      }
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }
    }

    if (name === 'freedive_decide') {
      const attach = args.image_url !== undefined || args.image_path !== undefined || (args.include_screen ?? args.text === undefined)
      const dataUrl = attach ? await getImage(args, signal) : undefined
      signal.throwIfAborted()
      const result = await valen.ask({
        image: dataUrl,
        text: args.text,
        questions: args.questions,
        model: args.model || env.VALEN_MODEL,
        baseUrl: env.VALEN_API_URL,
        apiKey: env.VALEN_API_KEY,
        temperature: args.temperature,
        signal,
      })
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] }
    }

    if (name === 'freedive_annotate') {
      if (!Array.isArray(args.actions) || !args.actions.length || args.actions.length > 8) {
        throw Error('actions must be an array of 1 to 8 visual actions')
      }
      const list = args.actions.map(action)
      if (list.some((a) => !overlayActions.has(a.name))) {
        throw Error('freedive_annotate only accepts visual actions: mark, arrow, draw, clear')
      }
      if (!bridge) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  mode: 'dry-run',
                  actions: list,
                  descriptions: list.map(describe),
                  note: 'Dry-run only. ' + NOT_RUNNING,
                },
                null,
                2,
              ),
            },
          ],
        }
      }
      const res = await bridge.annotate(list, signal)
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ mode: 'live', count: res.count, descriptions: list.map(describe) }, null, 2),
          },
        ],
      }
    }

    if (name === 'freedive_act') {
      if (args.actions !== undefined && args.command !== undefined) {
        throw Error('Provide either actions or command, not both')
      }
      const live = args.live === true
      const cmd = !args.actions && typeof args.command === 'string' ? args.command.trim() : ''
      if (live && cmd) {
        if (!bridge) {
          throw Error(NOT_RUNNING)
        }
        // Validate syntax locally first, then hand the command to the desktop Session so
        // local OCR and post-hover verifyOcrClick execute against the live screen.
        const planned = planLocal(cmd).filter((a) => a.name !== 'done')
        if (!planned.length || planned.length > 8) throw Error('Command did not produce 1 to 8 actions')
        const res = await bridge.submit(cmd, signal)
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ mode: 'live', command: cmd, state: res.state }, null, 2),
            },
          ],
        }
      }
      const raw = args.actions || (cmd ? planLocal(cmd).filter((a) => a.name !== 'done') : null)
      if (!Array.isArray(raw) || !raw.length || raw.length > 8) {
        throw Error('Provide 1 to 8 actions or a valid local command')
      }
      const resolved = []
      let labels = null
      for (const item of raw) {
        if (item?.name === 'locate') {
          if (live) throw Error('Use command (not raw locate actions) for live OCR label clicks')
          if (!labels) {
            const dataUrl = await getImage(args, signal)
            labels = await ocr.scan(dataUrl, signal, args.ocr_lang || env.FREEDIVE_OCR_LANG || 'eng')
          }
          resolved.push(action(resolveLabel(item, labels)))
        } else {
          resolved.push(action(item))
        }
      }
      if (!live) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  mode: 'dry-run',
                  actions: resolved,
                  descriptions: resolved.map(describe),
                  note: 'Pass live: true with an active FreeDive desktop bridge to execute with approval and pointer takeover.',
                },
                null,
                2,
              ),
            },
          ],
        }
      }
      if (!bridge) {
        throw Error(NOT_RUNNING)
      }
      const res = await bridge.act(resolved, args.goal || 'MCP action', signal)
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              { mode: 'live', count: res.count, state: res.state, descriptions: resolved.map(describe) },
              null,
              2,
            ),
          },
        ],
      }
    }

    if (name === 'freedive_stop') {
      const previous = pending
      pending = new AbortController()
      previous.abort(Error('Cancelled by freedive_stop'))
      if (!bridge) {
        return {
          content: [{ type: 'text', text: JSON.stringify({ mode: 'dry-run', stopped: false }, null, 2) }],
        }
      }
      await bridge.stop(args.clear !== false, signal)
      return {
        content: [{ type: 'text', text: JSON.stringify({ mode: 'live', stopped: true }, null, 2) }],
      }
    }

    throw Error(`Unknown tool: ${name}`)
  }

  async function handleMessage(msg, signal) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC request' } }
    }
    const { id, method, params } = msg
    if (id === undefined) return null
    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL,
            capabilities: { tools: {} },
            serverInfo: { name: 'free-dive', version: VERSION },
          },
        }
      }
      if (method === 'ping') return { jsonrpc: '2.0', id, result: {} }
      if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } }
      if (method === 'tools/call') {
        if (!TOOL_NAMES.has(params?.name)) {
          return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${params?.name}` } }
        }
        if (params.arguments !== undefined && (typeof params.arguments !== 'object' || params.arguments === null || Array.isArray(params.arguments))) {
          return { jsonrpc: '2.0', id, error: { code: -32602, message: 'arguments must be an object' } }
        }
        try {
          const result = await runTool(params.name, params.arguments || {}, signal)
          return { jsonrpc: '2.0', id, result }
        } catch (err) {
          return {
            jsonrpc: '2.0',
            id,
            result: { isError: true, content: [{ type: 'text', text: err?.message || 'Tool execution failed' }] },
          }
        }
      }
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } }
    } catch (err) {
      return { jsonrpc: '2.0', id, error: { code: -32603, message: err?.message || 'Internal error' } }
    }
  }

  function startStdio(input = process.stdin, output = process.stdout) {
    const rl = createInterface({ input, crlfDelay: Infinity })
    let queue = Promise.resolve()
    const emit = (obj) => {
      if (!output.destroyed && output.writable) output.write(JSON.stringify(obj) + '\n')
    }
    rl.on('line', (line) => {
      const trimmed = line.trim()
      if (!trimmed) return
      let parsed
      try {
        parsed = JSON.parse(trimmed)
      } catch {
        emit({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
        return
      }
      // Keep ping and emergency stop responsive even if a network tool call is in flight.
      const immediate =
        parsed?.method === 'ping' ||
        (parsed?.method === 'tools/call' && parsed?.params?.name === 'freedive_stop')
      // Bind queued calls to their original stop signal before they start.
      const signal = pending.signal
      const run = async () => {
        const reply = await handleMessage(parsed, immediate ? undefined : signal)
        if (reply) emit(reply)
      }
      if (immediate) {
        const response = run().catch(() => {})
        // A valid stop starts a fresh queue, independent of slow cancelled providers.
        if (signal.aborted) queue = response
      } else {
        queue = queue.then(run).catch(() => {})
      }
    })
    return rl
  }

  return { handleMessage, runTool, startStdio }
}

function isMain() {
  if (!process.argv[1]) return false
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])
  } catch {
    return false
  }
}

if (isMain()) {
  adoptLegacyEnv(process.env)
  createMcpServer().startStdio()
}
