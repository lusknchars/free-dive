// Usage: node tools/build-mcp.mjs
// Packs the MCP server, so any AI app can start it without a copy of the source:
//   out/free-dive-mcp.tgz  npx runs it straight from the address of this file
//   out/free-dive.mcpb     a double-click adds it to Claude Desktop
// Both hold the same single script for macOS, Windows and Linux. It finds, opens
// and, after a yes, installs FreeDive.
import { build } from 'esbuild'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateRawSync } from 'node:zlib'
import { TOOLS } from '../desktop/mcp-server.mjs'

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const { version, license } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const HOME = 'https://github.com/lusknchars/free-dive'
const PAGE = 'https://lusknchars.github.io/free-dive/connect.html'
const NODE = '>=20.3.0'
const about = {
  name: 'free-dive-mcp',
  version,
  description: 'Lets any AI app see and use your screen through FreeDive. You approve every click.',
  license,
}
const text = (value) => JSON.stringify(value, null, 2) + '\n'

async function script() {
  const { outputFiles } = await build({
    stdin: {
      contents: "import { run } from './desktop/mcp-server.mjs'\nrun({ plugin: true })\n",
      resolveDir: root,
      sourcefile: 'index.mjs',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20.3',
    charset: 'utf8',
    write: false,
    // Readable on purpose: people can check what their AI app starts.
    minify: false,
    banner: { js: `#!/usr/bin/env node\n// FreeDive ${version}, ${license}. Source: ${HOME}` },
  })
  return outputFiles[0].text
}

const readme = `# FreeDive MCP server

Lets any AI app see and use your screen. You approve every click in a small floating pill.

\`\`\`sh
npx -y --allow-remote=all ${HOME}/releases/latest/download/free-dive-mcp.tgz
\`\`\`

This is the start command for the MCP settings of your AI app. The first time, it opens FreeDive or offers to
install it. One-click buttons and the settings for each app: ${PAGE}

FreeDive is free and open source: ${HOME}
`

// The files of both packages, by path.
export async function mcpFiles() {
  const same = {
    'server/index.js': await script(),
    LICENSE: readFileSync(join(root, 'LICENSE')),
    NOTICE: readFileSync(join(root, 'NOTICE')),
  }
  return {
    npm: {
      'package.json': text({
        ...about,
        type: 'module',
        bin: { 'free-dive-mcp': 'server/index.js' },
        engines: { node: NODE },
        homepage: PAGE,
        repository: { type: 'git', url: `git+${HOME}.git` },
        keywords: ['mcp', 'mcp-server', 'computer-use', 'desktop', 'automation'],
      }),
      'README.md': readme,
      ...same,
    },
    claude: {
      'manifest.json': text({
        manifest_version: '0.3',
        ...about,
        name: 'free-dive',
        display_name: 'FreeDive',
        long_description:
          'Claude can look at your screen, click, type and scroll. You approve every click in a small floating pill, ' +
          'and moving the mouse takes over at once.\n\nThe first time, FreeDive opens and asks for your permission. If ' +
          'it is not on this computer yet, Claude offers to install it.\n\nScreen pictures go to Claude only when it ' +
          'looks. The tools freedive_locate and freedive_decide are for models that cannot see pictures: they send the ' +
          'picture to the Valen-Decision service.',
        author: { name: 'FreeDive contributors', url: HOME },
        repository: { type: 'git', url: `${HOME}.git` },
        homepage: HOME,
        documentation: `${HOME}/blob/main/docs/mcp.md`,
        support: `${HOME}/issues`,
        icon: 'icon.png',
        server: {
          type: 'node',
          entry_point: 'server/index.js',
          mcp_config: { command: 'node', args: ['${__dirname}/server/index.js'] },
        },
        // The first sentence says what a tool is for.
        tools: TOOLS.map(({ name, description }) => ({ name, description: /^.*?[.](?= |$)/.exec(description)[0] })),
        keywords: ['computer use', 'screen', 'desktop', 'automation'],
        compatibility: { platforms: ['darwin', 'win32', 'linux'], runtimes: { node: NODE } },
      }),
      'package.json': text({ ...about, private: true, type: 'module' }),
      'icon.png': readFileSync(join(root, 'assets/icon.png')),
      ...same,
    },
  }
}

// A plain ZIP file. The fixed date makes equal content give equal files.
export function zip(files) {
  const DATE = 0x21 // 1 January 1980
  const parts = []
  const list = []
  let offset = 0
  for (const [path, content] of Object.entries(files)) {
    const name = Buffer.from(path)
    const data = Buffer.from(content)
    const packed = deflateRawSync(data, { level: 9 })
    const common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0) // Needs version 2.0
    common.writeUInt16LE(0x800, 2) // Names are UTF-8
    common.writeUInt16LE(8, 4) // Deflate
    common.writeUInt16LE(DATE, 8)
    common.writeUInt32LE(crc32(data), 10)
    common.writeUInt32LE(packed.length, 14)
    common.writeUInt32LE(data.length, 18)
    common.writeUInt16LE(name.length, 22)
    parts.push(Buffer.from('PK\x03\x04'), common, name, packed)
    const entry = Buffer.alloc(14)
    entry.writeUInt32LE(((path === 'server/index.js' ? 0o100755 : 0o100644) << 16) >>> 0, 6)
    entry.writeUInt32LE(offset, 10)
    list.push(Buffer.from('PK\x01\x02'), Buffer.from([20, 3]), common, entry, name)
    offset += 30 + name.length + packed.length
  }
  const directory = Buffer.concat(list)
  const end = Buffer.alloc(18)
  const count = Object.keys(files).length
  end.writeUInt16LE(count, 4)
  end.writeUInt16LE(count, 6)
  end.writeUInt32LE(directory.length, 8)
  end.writeUInt32LE(offset, 12)
  return Buffer.concat([...parts, directory, Buffer.from('PK\x05\x06'), end])
}

export function unpack(files, folder) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true })
    writeFileSync(join(folder, path), content, { mode: path === 'server/index.js' ? 0o755 : 0o644 })
  }
}

// Starts the packed server the way an AI app does and asks what it offers.
export async function smoke(folder) {
  const home = mkdtempSync(join(tmpdir(), 'free-dive-mcp-home-'))
  try {
    const env = { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, HOME: home, USERPROFILE: home }
    const child = spawn(process.execPath, [join(folder, 'server/index.js')], { env, stdio: ['pipe', 'pipe', 'inherit'] })
    const ended = new Promise((done, failed) => child.once('error', failed).once('close', done))
    let output = ''
    child.stdout.setEncoding('utf8').on('data', (chunk) => (output += chunk))
    const params = { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'build', version } }
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params }) + '\n')
    child.stdin.end(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n')
    const code = await ended
    const [first, second] = output.trim().split('\n').map((line) => JSON.parse(line).result)
    if (code !== 0 || first?.serverInfo?.version !== version || second?.tools?.length !== TOOLS.length)
      throw Error('The packed MCP server does not answer as expected: ' + output.slice(0, 500))
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

async function main() {
  const out = join(root, 'out')
  mkdirSync(out, { recursive: true })
  const temp = mkdtempSync(join(out, '.mcp-'))
  try {
    const { npm, claude } = await mcpFiles()
    const folder = join(temp, 'package')
    unpack(npm, folder)
    await smoke(folder)
    const [packed] = JSON.parse(execFileSync('npm', ['pack', folder, '--json', '--pack-destination', temp], { encoding: 'utf8' }))
    renameSync(join(temp, packed.filename), join(out, 'free-dive-mcp.tgz'))
    writeFileSync(join(out, 'free-dive.mcpb'), zip(claude))
    for (const name of ['free-dive-mcp.tgz', 'free-dive.mcpb'])
      console.log(`Wrote out/${name} (${readFileSync(join(out, name)).length} bytes)`)
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) await main()
