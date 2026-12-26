// Download only on explicit request. Never unpack a speech pack that was not checked.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync } from 'node:fs'
import { dirname, join, resolve, win32 } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { modelFiles, modelName, modelSha256, voiceHome } from '../desktop/speech.mjs'
import { unpack } from './unpack.mjs'

const source = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/' + modelName + '.tar.bz2'

// Git for Windows brings a tar that reads "C:" as the name of a computer. The
// one of Windows itself is found by its full path.
export function tarProgram({ platform = process.platform, env = process.env, exists = existsSync } = {}) {
  const windows = platform === 'win32' && (env.SystemRoot || env.windir)
  const own = windows && win32.join(windows, 'System32', 'tar.exe')
  return own && exists(own) ? own : 'tar'
}

// curl knows the proxy settings and tries again. Without it, or if it fails,
// download here. The checksum covers both ways.
async function download(file, run) {
  const https = ['--proto', '=https', '--proto-redir', '=https']
  try {
    run('curl', ['-fL', '--retry', '3', ...https, source, '-o', file], { stdio: 'inherit', windowsHide: true })
  } catch {
    const response = await fetch(source)
    if (!response.ok || !response.body) throw Error('The download failed (HTTP ' + response.status + ')')
    await pipeline(response.body, createWriteStream(file))
  }
}

// On Windows a virus scanner may still hold the new files for a moment.
export async function move(from, to) {
  for (let tries = 20; ; tries--) {
    try {
      return renameSync(from, to)
    } catch (error) {
      if (!tries || !['EACCES', 'EBUSY', 'EPERM'].includes(error.code)) throw error
      await delay(250)
    }
  }
}

export async function installVoice({ archive, home = voiceHome, sha256 = modelSha256, run = execFileSync } = {}) {
  mkdirSync(home, { recursive: true })
  const target = join(home, modelName)
  const temp = mkdtempSync(join(home, 'download-'))
  try {
    const file = archive ? resolve(archive) : join(temp, 'speech.tar.bz2')
    if (!archive) await download(file, run)
    const hash = createHash('sha256')
    for await (const data of createReadStream(file)) hash.update(data)
    if (hash.digest('hex') !== sha256) throw Error('The speech pack does not have the expected checksum')
    const dir = join(temp, modelName)
    try {
      run(tarProgram(), ['-xjf', file, '-C', temp], { windowsHide: true, stdio: 'ignore' })
    } catch {
      rmSync(dir, { recursive: true, force: true })
      unpack(file, modelName, dir)
    }
    if (!modelFiles(dir)) throw Error('The speech pack is not complete')
    // Make room if an earlier installation was interrupted.
    rmSync(target, { recursive: true, force: true })
    await move(dir, target)
    return target
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const files = modelFiles()
  if (files) console.log('The speech pack is already installed:', dirname(files.tokens))
  else console.log('The speech pack is installed:', await installVoice({ archive: process.argv[2] }))
}
