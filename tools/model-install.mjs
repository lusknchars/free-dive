// Downloads FreeDive's own AI, about 3.7 GB, and only on an explicit request.
// A download that was stopped goes on where it ended. No part is used before
// its checksum was compared.
import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import {
  diskSpace,
  fileSize,
  ownFiles,
  ownGap,
  ownHome,
  ownLoaded,
  ownParts,
  partFile,
  partReady,
  plainEnv,
} from '../desktop/own-model.mjs'
import { move, tarProgram } from './voice-install.mjs'

const messages = {
  intelMac: 'This needs a Mac with an Apple chip and FreeDive for Apple silicon',
  oldMac: 'This needs macOS 13.3 or newer',
  system: 'There is no ready-made program for this computer',
  memory: 'This computer has too little memory. It needs about 12 GB',
  disk: 'The disk has too little free space',
  network: 'The download stopped. Check the network and start again. It goes on from here',
  damaged: 'A part does not have the expected checksum. It was removed. Start again',
  runtime: "Windows needs Microsoft's Visual C++ runtime first",
  start: 'The program that runs the AI does not start on this system',
  slow: 'It would be too slow: this computer has no graphics chip that the AI can use',
}

const problem = (code) => Object.assign(Error(messages[code]), { code })

// Resolves with the exit code of a program that shows no window.
function run(program, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { stdio: 'ignore', windowsHide: true, ...options })
    child.once('error', reject)
    child.once('exit', resolve)
  })
}

// curl knows the proxy settings of the computer. `-C -` goes on at the end of
// the file. A line that stands still for a minute counts as broken.
const curl = (url, file, signal) =>
  run(
    'curl',
    ['-fL', '-C', '-', '--connect-timeout', '30', '--speed-limit', '1000', '--speed-time', '60',
      '--proto', '=https', '--proto-redir', '=https', '-o', file, url],
    { signal },
  )

async function fetchRest(url, file, signal) {
  const from = fileSize(file)
  const response = await fetch(url, { headers: from ? { Range: `bytes=${from}-` } : {}, signal })
  if (!response.ok || !response.body) throw Error('HTTP ' + response.status)
  // 206 means that the server goes on from there. Otherwise it starts again.
  const flags = response.status === 206 ? 'a' : 'w'
  await pipeline(response.body, createWriteStream(file, { flags }), { signal })
}

async function load(part, file, { get, signal, pause }) {
  let here = false
  for (let vain = 0; fileSize(file) < part.bytes; ) {
    const before = fileSize(file)
    try {
      // 33: this server cannot go on in the middle of a file.
      if (here) await fetchRest(part.url, file, signal)
      else if ((await get(part.url, file, signal)) === 33) rmSync(file, { force: true })
    } catch (error) {
      if (error.code === 'ENOSPC') throw problem('disk')
    }
    signal?.throwIfAborted()
    if (fileSize(file) >= part.bytes) return
    if (diskSpace([dirname(file)]) < 2 ** 26) throw problem('disk')
    // A long download may break often, as long as every try brings something.
    if (fileSize(file) >= before + 2 ** 20) vain = 0
    else if (++vain === 6) throw problem('network')
    else here = !here
    await delay(vain * pause, undefined, { signal })
  }
}

async function checksum(file, signal) {
  const hash = createHash('sha256')
  for await (const data of createReadStream(file, { highWaterMark: 2 ** 20, signal })) hash.update(data)
  return hash.digest('hex')
}

// Of the archive only the server, its libraries and the licences are kept.
const wanted = /^(?:llama-server(?:\.exe)?|LICENSE.*|[\w.-]+\.(?:dylib|dll)|[\w.-]+\.so(?:\.\d+)*)$/
const otherPrograms = /-(?:batched-bench|bench|cli|completion|fit-params|perplexity|quantize)-impl\./

// The program lists each graphics chip that it can use in a line of its own,
// such as "Vulkan0: the name of the chip (its memory)".
const seesGraphics = (program, options) =>
  new Promise((resolve) =>
    execFile(program, ['--list-devices'], { windowsHide: true, ...options }, (_, text) =>
      resolve(/^\s*Vulkan\d+:/m.test(text)),
    ),
  )

async function openRunner(part, file, home, signal) {
  const temp = mkdtempSync(join(home, 'unpack-'))
  try {
    const all = join(temp, 'all')
    const kept = join(temp, 'kept')
    mkdirSync(all)
    mkdirSync(kept)
    if ((await run(tarProgram(), ['-xf', file, '-C', all], { signal })) !== 0) throw problem('start')
    // The archives for Windows have no folder inside.
    const from = existsSync(join(all, part.folder)) ? join(all, part.folder) : all
    for (const name of readdirSync(from))
      if (wanted.test(name) && !otherPrograms.test(name)) await move(join(from, name), join(kept, name))
    // The first start can take a while, because the system looks at a new program.
    const program = join(kept, part.program)
    const options = { cwd: kept, env: plainEnv(), signal, timeout: 60000 }
    const code = await run(program, ['--version'], options)
    // 0xC0000135: Windows did not find a library.
    if (code !== 0) throw problem(code === 0xc0000135 ? 'runtime' : 'start')
    if (part.needsGraphics && !(await seesGraphics(program, options))) throw problem('slow')
    const target = join(home, part.name)
    rmSync(target, { recursive: true, force: true })
    await move(kept, target)
  } catch (error) {
    signal?.throwIfAborted()
    throw messages[error.code] ? error : problem('start')
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

export async function installOwn({
  home = ownHome,
  parts = ownParts(),
  gap = ownGap,
  get = curl,
  pause = 1000,
  report = () => {},
  signal,
} = {}) {
  if (!parts) throw problem(gap() ?? 'system')
  mkdirSync(home, { recursive: true })
  // An earlier run may have been cut off here.
  for (const name of readdirSync(home))
    if (name.startsWith('unpack-')) rmSync(join(home, name), { recursive: true, force: true })
  const { done, total } = ownLoaded(home, parts)
  const reason = gap({ missing: total - done, free: diskSpace([home]) })
  if (reason) throw problem(reason)

  let checking = false
  const tell = () => report({ ...ownLoaded(home, parts), checking })
  const timer = setInterval(tell, 500)
  try {
    for (const part of parts) {
      if (partReady(home, part)) continue
      const file = partFile(home, part)
      if (fileSize(file) > part.bytes) rmSync(file, { force: true })
      tell()
      await load(part, file, { get, signal, pause })
      checking = true
      tell()
      if ((await checksum(file, signal)) !== part.sha256) {
        rmSync(file, { force: true })
        throw problem('damaged')
      }
      if (part.folder) {
        await openRunner(part, file, home, signal)
        rmSync(file, { force: true })
      } else await move(file, join(home, part.name))
      checking = false
      tell()
    }
  } finally {
    clearInterval(timer)
  }
  return ownFiles(home, parts)
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const stop = new AbortController()
  if (process.send) {
    // Started by the app. It stops the download by closing the channel, and
    // the channel also closes when the app crashes.
    const send = (message) => process.connected && process.send(message)
    process.once('disconnect', () => stop.abort())
    try {
      await installOwn({ signal: stop.signal, report: send })
      send({ finished: true })
    } catch (error) {
      if (!stop.signal.aborted) send({ problem: messages[error.code] ? error.code : 'network' })
    }
    if (process.connected) process.disconnect()
  } else {
    process.once('SIGINT', () => stop.abort())
    const inGb = (bytes) => (bytes / 1e9).toFixed(1)
    let last = ''
    const report = ({ done, total, checking }) => {
      const line = checking ? 'Checking the files' : `${inGb(done)} of ${inGb(total)} GB`
      if (line !== last) console.log((last = line))
    }
    try {
      const files = await installOwn({ signal: stop.signal, report })
      console.log("FreeDive's own AI is installed:", dirname(files.model))
    } catch (error) {
      console.error(stop.signal.aborted ? 'Stopped. Start again to go on from here' : error.message)
      process.exitCode = 1
    }
  }
}
