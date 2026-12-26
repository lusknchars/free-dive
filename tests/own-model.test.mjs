import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ownFiles, ownGap, ownLoaded, ownParts, partReady, plainEnv } from '../desktop/own-model.mjs'
import { installOwn } from '../tools/model-install.mjs'
import { tarProgram } from '../tools/voice-install.mjs'

const gigabyte = 2 ** 30
const targets = ['darwin-arm64', 'win32-x64', 'win32-arm64', 'linux-x64', 'linux-arm64']

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'free-dive-own-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const part = (kind, name, data, more = {}) => ({
  kind,
  name,
  bytes: data.length,
  sha256: createHash('sha256').update(data).digest('hex'),
  url: 'https://example.com/' + name,
  ...more,
})

// A small archive like the real one. Its server only answers `--version`.
function archive(dir, script = '[ "$1" = --version ] || exit 9') {
  const from = join(dir, 'llama-b1')
  mkdirSync(from)
  for (const name of ['LICENSE', 'README.md', 'llama-cli', 'libllama.dylib', 'libggml.so.0', 'libllama-cli-impl.dylib'])
    writeFileSync(join(from, name), name)
  writeFileSync(join(from, 'llama-server'), `#!/bin/sh\n${script}\n`)
  chmodSync(join(from, 'llama-server'), 0o755)
  execFileSync(tarProgram(), ['-czf', join(dir, 'runner.tgz'), '-C', dir, 'llama-b1'])
  return readFileSync(join(dir, 'runner.tgz'))
}

// The three parts as small files, and a server for them that can break off.
function shop(t, script) {
  const dir = folder(t)
  const files = { runner: archive(dir, script), 'eyes.gguf': Buffer.from('eyes '.repeat(50)), 'model.gguf': Buffer.from('model '.repeat(90)) }
  const parts = [
    part('runner', 'runner', files.runner, { folder: 'llama-b1', program: 'llama-server' }),
    part('eyes', 'eyes.gguf', files['eyes.gguf']),
    part('model', 'model.gguf', files['model.gguf']),
  ]
  const asked = []
  const get = async (url, file) => {
    const name = url.slice(url.lastIndexOf('/') + 1)
    const from = existsSync(file) ? statSync(file).size : 0
    asked.push(`${name} ${from}`)
    appendFileSync(file, files[name].subarray(from))
    return 0
  }
  return { home: join(dir, 'home'), parts, files, asked, get, gap: () => undefined, pause: 0 }
}

test('each system with a ready-made program has three fixed parts of about 3.7 GB', () => {
  for (const target of targets) {
    const [platform, arch] = target.split('-')
    const parts = ownParts(platform, arch)
    assert.deepEqual(parts.map((p) => p.kind), ['runner', 'eyes', 'model'], target)
    for (const { bytes, sha256, url } of parts) {
      assert(bytes > 1e7)
      assert.match(sha256, /^[0-9a-f]{64}$/)
      assert.match(url, /^https:\/\/(github\.com|huggingface\.co)\/ggml-org\//)
    }
    // The files of the model are named by their exact version, never by "latest".
    assert.match(parts[2].url, /\/resolve\/[0-9a-f]{40}\//)
    assert.equal(parts[0].program, platform === 'win32' ? 'llama-server.exe' : 'llama-server')
    assert.equal(parts[0].needsGraphics, ['win32-arm64', 'linux-arm64'].includes(target))
    assert.equal((parts.reduce((sum, p) => sum + p.bytes, 0) / 1e9).toFixed(1), '3.7')
  }
  assert.equal(new Set(targets.map((target) => ownParts(...target.split('-'))[0].sha256)).size, targets.length)
  assert.equal(ownParts('darwin', 'x64'), undefined)
  assert.equal(ownParts('linux', 'ia32'), undefined)
})

test('it knows why a computer cannot run it', () => {
  const mac = { platform: 'darwin', arch: 'arm64', system: '25.0.0', memory: 16 * gigabyte }
  for (const [change, gap] of [
    [{}, undefined],
    [{ arch: 'x64' }, 'intelMac'],
    [{ platform: 'freebsd' }, 'system'],
    [{ system: '21.6.0' }, 'oldMac'],
    [{ system: '22.3.0' }, 'oldMac'],
    [{ system: '22.4.0' }, undefined],
    [{ platform: 'linux', system: '5.15.0-91-generic' }, undefined],
    [{ memory: 8 * gigabyte }, 'memory'],
    [{ memory: 11.6 * gigabyte }, undefined],
    [{ missing: 3.7e9, free: 4e9 }, 'disk'],
    [{ missing: 3.7e9, free: 5e9 }, undefined],
    [{ missing: 3.7e9 }, undefined],
    // Everything is there already, so a full disk does not matter.
    [{ missing: 0, free: 1e6 }, undefined],
  ])
    assert.equal(ownGap({ ...mac, ...change }), gap, JSON.stringify(change))
})

test('the program that runs the model gets no keys and no foreign settings', () => {
  const kept = { PATH: '/bin', HOME: '/home/a', 'ProgramFiles(x86)': 'C:\\P', VK_ICD_FILENAMES: '/a.json', LANG: 'en' }
  const dropped = {
    OPENAI_API_KEY: 'a',
    ANTHROPIC_AUTH_TOKEN: 'b',
    HF_TOKEN: 'c',
    LLAMA_ARG_HOST: '0.0.0.0',
    LLAMA_API_KEY: 'd',
    NODE_OPTIONS: '--inspect',
    ELECTRON_RUN_AS_NODE: '1',
    DYLD_INSERT_LIBRARIES: '/a.dylib',
    HTTPS_PROXY: 'http://user:pass@example.com',
  }
  assert.deepEqual(plainEnv({ ...kept, ...dropped }), kept)
})

test('a stopped download counts, and only a file of the right size is complete', (t) => {
  const home = folder(t)
  const parts = [part('eyes', 'eyes', Buffer.alloc(10)), part('model', 'model', Buffer.alloc(30))]
  assert.deepEqual(ownLoaded(join(home, 'not there'), parts), { done: 0, total: 40 })
  writeFileSync(join(home, 'eyes'), Buffer.alloc(10))
  writeFileSync(join(home, 'model.part'), Buffer.alloc(12))
  assert.deepEqual(ownLoaded(home, parts), { done: 22, total: 40 })
  assert.equal(ownFiles(home, parts), undefined)
  writeFileSync(join(home, 'model'), Buffer.alloc(29))
  assert.equal(partReady(home, parts[1]), false)
  writeFileSync(join(home, 'model'), Buffer.alloc(30))
  assert.deepEqual(ownFiles(home, parts), { eyes: join(home, 'eyes'), model: join(home, 'model') })
  assert.equal(ownFiles(home, undefined), undefined)
})

// The small server is a shell script, which Windows does not start.
const posix = { skip: process.platform === 'win32' && 'needs a shell script' }

test('the download checks each part, keeps what the server needs and cleans up', posix, async (t) => {
  const { home, parts, asked, ...rest } = shop(t)
  const reports = []
  const files = await installOwn({ home, parts, ...rest, report: (now) => reports.push(now) })
  assert.deepEqual(files, {
    runner: join(home, 'runner', 'llama-server'),
    eyes: join(home, 'eyes.gguf'),
    model: join(home, 'model.gguf'),
  })
  assert.deepEqual(readdirSync(home).sort(), ['eyes.gguf', 'model.gguf', 'runner'])
  assert.deepEqual(readdirSync(join(home, 'runner')).sort(), ['LICENSE', 'libggml.so.0', 'libllama.dylib', 'llama-server'])
  assert.deepEqual(asked, ['runner 0', 'eyes.gguf 0', 'model.gguf 0'], 'the smallest part comes first')
  const total = parts.reduce((sum, p) => sum + p.bytes, 0)
  assert.deepEqual(reports.at(-1), { done: total, total, checking: false })
  assert(reports.some((now) => now.checking))
  // The next start has nothing to do.
  await installOwn({ home, parts, ...rest })
  assert.equal(asked.length, 3)
})

test('a stopped download goes on where it ended', posix, async (t) => {
  const { home, parts, files, asked, get, ...rest } = shop(t)
  const stop = new AbortController()
  const half = async (url, file) => {
    if (!url.endsWith('model.gguf')) return get(url, file)
    appendFileSync(file, files['model.gguf'].subarray(0, 200))
    stop.abort()
  }
  await assert.rejects(installOwn({ home, parts, get: half, ...rest, signal: stop.signal }), { name: 'AbortError' })
  assert.deepEqual(readdirSync(home).sort(), ['eyes.gguf', 'model.gguf.part', 'runner'])
  asked.length = 0
  // Left behind by a computer that was switched off while it unpacked.
  mkdirSync(join(home, 'unpack-old'))
  assert(await installOwn({ home, parts, get, ...rest }))
  assert.deepEqual(asked, ['model.gguf 200'])
  assert.deepEqual(readFileSync(join(home, 'model.gguf')), files['model.gguf'])
  assert.deepEqual(readdirSync(home).sort(), ['eyes.gguf', 'model.gguf', 'runner'])
})

test('a part with the wrong content is removed and never used', posix, async (t) => {
  const { home, parts, files, ...rest } = shop(t)
  files['eyes.gguf'][3] ^= 1
  await assert.rejects(installOwn({ home, parts, ...rest }), { code: 'damaged' })
  assert.deepEqual(readdirSync(home), ['runner'])
})

test('a program that does not start here is noticed before the model is loaded', posix, async (t) => {
  const { home, parts, asked, ...rest } = shop(t, 'exit 1')
  await assert.rejects(installOwn({ home, parts, ...rest }), { code: 'start' })
  assert.deepEqual(asked, ['runner 0'])
  assert.equal(ownFiles(home, parts), undefined)
  assert(!readdirSync(home).some((name) => name.startsWith('unpack-')))
})

test('a computer that would be too slow is noticed before the model is loaded', posix, async (t) => {
  for (const [line, asks] of [
    ['(none)', 1],
    ['Vulkan0: Some chip (8192 MiB, 8000 MiB free)', 3],
  ]) {
    const { home, parts, asked, ...rest } = shop(t, `[ "$1" = --version ] || echo "Available devices:\n  ${line}"`)
    parts[0].needsGraphics = true
    const install = installOwn({ home, parts, ...rest })
    if (asks === 1) await assert.rejects(install, { code: 'slow' })
    else await install
    assert.equal(asked.length, asks, line)
  }
})

// One part that is no archive is enough for the ways to load it.
function single(t, data = Buffer.from('0123456789'.repeat(9))) {
  return { home: folder(t), parts: [part('model', 'model.gguf', data)], gap: () => undefined, pause: 0, data }
}

test('a computer without curl gets the files too, also from a server that always starts at the beginning', async (t) => {
  for (const ranges of [true, false]) {
    const { data, ...options } = single(t)
    const asked = []
    t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
      asked.push(headers.Range)
      const from = Number(headers.Range?.match(/\d+/)[0] ?? 0)
      // The first answer breaks off after 40 bytes.
      if (asked.length === 1) return new Response(data.subarray(0, 40))
      return ranges ? new Response(data.subarray(from), { status: 206 }) : new Response(data)
    })
    const get = async () => {
      throw Object.assign(Error('no curl'), { code: 'ENOENT' })
    }
    const { model } = await installOwn({ ...options, get })
    assert.deepEqual(readFileSync(model), data)
    assert.deepEqual(asked, [undefined, 'bytes=40-'])
    t.mock.restoreAll()
  }
})

test('a line that brings nothing ends the download after a few tries', async (t) => {
  const { data, ...options } = single(t)
  let tries = 0
  t.mock.method(globalThis, 'fetch', async () => {
    tries++
    throw TypeError('fetch failed')
  })
  await assert.rejects(installOwn({ ...options, get: async () => (tries++, 6) }), { code: 'network' })
  assert.equal(tries, 6)
})

test('nothing is loaded for a computer that cannot use it', async (t) => {
  const { data, ...options } = single(t)
  const get = () => assert.fail('it must not load')
  for (const reason of ['memory', 'disk', 'oldMac'])
    await assert.rejects(installOwn({ ...options, get, gap: () => reason }), { code: reason })
  await assert.rejects(installOwn({ ...options, parts: null, get, gap: () => 'intelMac' }), { code: 'intelMac' })
  assert.deepEqual(readdirSync(options.home), [])
})
