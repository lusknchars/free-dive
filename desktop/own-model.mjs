// FreeDive's own AI: a small free model that runs on this computer. This file
// only names the parts and looks for them. It downloads and starts nothing.
import { statSync, statfsSync } from 'node:fs'
import { homedir, release, totalmem } from 'node:os'
import { join } from 'node:path'
import { voiceHome } from './speech.mjs'

export const ownName = 'Qwen3.5-4B'
export const ownHome = join(voiceHome, 'own-ai')

// Fixed versions with their size and checksum. A file that somebody changed
// later at the same address is refused.
const build = 'b13679'
const programs = `https://github.com/ggml-org/llama.cpp/releases/download/${build}/llama-${build}-bin-`
const models =
  'https://huggingface.co/ggml-org/Qwen3.5-4B-GGUF/resolve/8d43d974efc48399cb58957ad49c8b26bf5a109c/'

// The program that runs the model, llama.cpp (MIT licence). There is no
// ready-made one for a Mac with an Intel chip.
const runners = {
  'darwin-arm64': ['macos-arm64.tar.gz', 17906510, '31f03a50fc1ac03d5e8ce485efe79b732dd4e1052aab53807d0b4e0d70cf5126'],
  'win32-x64': ['win-vulkan-x64.zip', 31161463, '4dd14e3b73abe401c0a06ad4822e75fa1cbca4ed7888517a99f896a924d68436'],
  'win32-arm64': ['win-vulkan-arm64.zip', 20319251, 'ba0eb3beaaba24b2ca022d7dca7c59402e755599a053568d18422c429b4e3e55'],
  'linux-x64': ['ubuntu-vulkan-x64.tar.gz', 29504979, 'dcc7c802aa8722629176a45193b89e5c715613d873ef546d7a9c3bb0abc0d7b0'],
  'linux-arm64': ['ubuntu-vulkan-arm64.tar.gz', 24939535, '95f532e1b49b45a4a035cc08e864ac033ccfca751077e43e704ed2fc3bd48f29'],
}

// The smallest part comes first: if the program does not start here, nobody
// has to wait for the model.
export function ownParts(platform = process.platform, arch = process.arch) {
  const runner = runners[platform + '-' + arch]
  if (!runner) return
  const [archive, bytes, sha256] = runner
  return [
    {
      kind: 'runner',
      name: 'runner-' + build,
      bytes,
      sha256,
      url: programs + archive,
      folder: 'llama-' + build,
      program: platform === 'win32' ? 'llama-server.exe' : 'llama-server',
      // An ARM processor alone needed three minutes for one look, which is too slow
      // to be of use. On every Mac with an Apple chip the graphics chip helps.
      needsGraphics: platform !== 'darwin' && arch === 'arm64',
    },
    {
      kind: 'eyes',
      name: 'mmproj-Qwen3.5-4B-BF16.gguf',
      bytes: 675569120,
      sha256: 'aebc8a348f0be53d0eb7efc28fd2a42aa224c800a6c83fc9d42d5b96c7fa47c0',
      url: models + 'mmproj-Qwen3.5-4B-BF16.gguf',
    },
    {
      kind: 'model',
      name: 'Qwen3.5-4B-Q4_K_M.gguf',
      bytes: 3032091584,
      sha256: '217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14',
      url: models + 'Qwen3.5-4B-Q4_K_M.gguf',
    },
  ]
}

export function fileSize(path) {
  try {
    const info = statSync(path)
    return info.isFile() ? info.size : 0
  } catch {
    return 0
  }
}

export const partFile = (home, part) => join(home, part.name + '.part')

// A part gets its last name only after its checksum was compared. So a part
// with that name and the right size is complete.
export function partReady(home, part) {
  return part.folder
    ? fileSize(join(home, part.name, part.program)) > 0
    : fileSize(join(home, part.name)) === part.bytes
}

export function ownFiles(home = ownHome, parts = ownParts()) {
  if (!parts?.every((part) => partReady(home, part))) return
  return Object.fromEntries(
    parts.map((part) => [part.kind, part.folder ? join(home, part.name, part.program) : join(home, part.name)]),
  )
}

// Counts a stopped download as well, because it goes on from there.
export function ownLoaded(home = ownHome, parts = ownParts() ?? []) {
  let done = 0,
    total = 0
  for (const part of parts) {
    total += part.bytes
    done += partReady(home, part) ? part.bytes : Math.min(part.bytes, fileSize(partFile(home, part)))
  }
  return { done, total }
}

// Free space on the disk that will hold the files. The folder may not exist yet.
export function diskSpace(paths = [ownHome, homedir()]) {
  for (const path of paths) {
    try {
      const disk = statfsSync(path)
      return disk.bavail * disk.bsize
    } catch {
      continue
    }
  }
}

const gigabyte = 2 ** 30

// Why the own AI cannot run on this computer, or nothing. The model takes
// about 4.5 GB of memory while it works, next to everything else that is open.
export function ownGap({
  platform = process.platform,
  arch = process.arch,
  system = release(),
  memory = totalmem(),
  missing = 0,
  free,
} = {}) {
  if (!ownParts(platform, arch)) return platform === 'darwin' ? 'intelMac' : 'system'
  // Darwin 22.4 is macOS 13.3.
  if (platform === 'darwin') {
    const [major, minor] = system.split('.').map(Number)
    if (major < 22 || (major === 22 && minor < 4)) return 'oldMac'
  }
  // A computer sold with 12 GB reports a little less.
  if (memory < 11 * gigabyte) return 'memory'
  if (missing && free != null && free < missing + gigabyte) return 'disk'
}

// The runner gets what a program needs to find its folders and the graphics
// driver. It gets no keys, and none of the settings that llama.cpp itself reads.
const passed = new RegExp(
  '^(?:PATH|HOME|USER|LOGNAME|USERNAME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|' +
    'PROGRAMFILES.*|COMMONPROGRAMFILES.*|SYSTEMROOT|SYSTEMDRIVE|WINDIR|TEMP|TMP|TMPDIR|NUMBER_OF_PROCESSORS|' +
    'PROCESSOR_.*|LANG|LC_.*|DISPLAY|WAYLAND_DISPLAY|XDG_.*|VK_.*|LD_LIBRARY_PATH)$',
  'i',
)

export const plainEnv = (env = process.env) =>
  Object.fromEntries(Object.entries(env).filter(([name]) => passed.test(name)))
