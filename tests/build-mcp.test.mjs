import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, inflateRawSync } from 'node:zlib'
import { TOOLS } from '../desktop/mcp-server.mjs'
import { mcpFiles, smoke, unpack, zip } from '../tools/build-mcp.mjs'

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const { version } = JSON.parse(read('package.json'))
const files = await mcpFiles()

// Reads an archive back through its directory, as other programs do.
function unzip(data) {
  const end = data.lastIndexOf('PK\x05\x06')
  const found = {}
  let at = data.readUInt32LE(end + 16)
  for (let left = data.readUInt16LE(end + 10); left > 0; left--) {
    assert.equal(data.toString('latin1', at, at + 4), 'PK\x01\x02')
    const [sum, packed, size, nameSize] = [16, 20, 24].map((o) => data.readUInt32LE(at + o)).concat(data.readUInt16LE(at + 28))
    const name = data.toString('utf8', at + 46, at + 46 + nameSize)
    const start = data.readUInt32LE(at + 42)
    assert.equal(data.toString('latin1', start, start + 4), 'PK\x03\x04')
    assert.equal(data.toString('utf8', start + 30, start + 30 + nameSize), name)
    const content = inflateRawSync(data.subarray(start + 30 + nameSize, start + 30 + nameSize + packed))
    assert.equal(content.length, size)
    assert.equal(crc32(content), sum)
    found[name] = { content, mode: data.readUInt32LE(at + 38) >>> 16 }
    at += 46 + nameSize
  }
  assert.equal(at, end)
  return found
}

test('both packages hold one server that starts by itself and offers every tool', async () => {
  assert.equal(files.npm['server/index.js'], files.claude['server/index.js'])
  const folder = mkdtempSync(join(tmpdir(), 'free-dive-package-'))
  try {
    unpack(files.npm, folder)
    await smoke(folder)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('the npx package names its start file and carries the license', () => {
  const about = JSON.parse(files.npm['package.json'])
  assert.equal(about.version, version)
  assert.ok(files.npm[about.bin[about.name]].startsWith('#!/usr/bin/env node\n'))
  assert.match(String(files.npm.LICENSE), /Apache License/)
  assert.match(String(files.npm.NOTICE), /Open Skydive/)
})

test('the Claude Desktop file is a sound archive that describes every tool', () => {
  const packed = zip(files.claude)
  assert.deepEqual(zip(files.claude), packed)
  const inside = unzip(packed)
  assert.deepEqual(Object.keys(inside), Object.keys(files.claude))
  for (const [path, content] of Object.entries(files.claude))
    assert.ok(inside[path].content.equals(Buffer.from(content)), path)
  const about = JSON.parse(inside['manifest.json'].content)
  assert.equal(about.version, version)
  assert.equal(inside[about.server.entry_point].mode & 0o111, 0o111)
  assert.ok(inside[about.icon])
  assert.deepEqual(about.tools.map((tool) => tool.name), TOOLS.map((tool) => tool.name))
  for (const tool of about.tools) assert.match(tool.description, /^[A-Z].{10,}[.]$/)
})

test('every button, line and settings text that adds FreeDive starts the same program', () => {
  const page = read('docs/connect.html')
  const links = [...page.matchAll(/href="((?:cursor|vscode|lmstudio):[^"]+)"/g)].map(([, link]) => link)
  const servers = links.map((link) => {
    if (link.startsWith('vscode:')) return JSON.parse(decodeURIComponent(link.slice(link.indexOf('?') + 1)))
    const query = new URL(link).searchParams
    assert.equal(query.get('name'), 'free-dive')
    return JSON.parse(Buffer.from(query.get('config'), 'base64').toString())
  })
  assert.equal(servers.length, 3)
  const [{ command, args }] = servers
  for (const server of servers) assert.deepEqual([server.command, server.args], [command, args])
  const line = [command, ...args].join(' ')
  assert.ok(line.endsWith('/releases/latest/download/free-dive-mcp.tgz'))
  assert.ok(files.npm['README.md'].includes('\n' + line + '\n'))

  const texts = [...page.matchAll(/<code>([^<]+)<\/code>/g)].map(([, text]) => text)
  assert.equal(texts.length, 5)
  for (const text of texts)
    if (text.startsWith('{')) assert.deepEqual(JSON.parse(text), { mcpServers: { 'free-dive': { command, args } } })
    else assert.ok(text.includes(' mcp add ') && text.includes(' free-dive ') && text.endsWith(' ' + line), text)

  // The file for Claude Desktop comes from the same release.
  assert.ok(page.includes(`href="${args.at(-1).replace('free-dive-mcp.tgz', 'free-dive.mcpb')}"`))
})
