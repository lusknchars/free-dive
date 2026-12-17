// Usage: node tools/fetch-native.mjs <target>
// Downloads the pinned Koffi and sherpa-onnx binaries for another OS or CPU,
// checks each tarball against the integrity hash in package-lock.json and
// prints a node_modules folder for FREEDIVE_NATIVE_MODULES. Nothing is executed.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { root } from './stage-app.mjs'

export const targets = ['darwin-arm64', 'darwin-x64', 'win32-x64', 'win32-arm64', 'linux-x64', 'linux-arm64']

export function nativePackages(target) {
  if (!targets.includes(target)) throw Error('Unknown target ' + target + '. Expected ' + targets.join(', '))
  return ['@koromix/koffi-' + target, 'sherpa-onnx-' + target.replace('win32-', 'win-')]
}

function verify(file, integrity) {
  const [algorithm, expected] = integrity.split(/-(.*)/s)
  const actual = createHash(algorithm).update(readFileSync(file)).digest('base64')
  if (actual !== expected) throw Error('Integrity mismatch for ' + file)
}

export function fetchNative(target, dest = join(root, 'out', 'native', target)) {
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')).packages
  const modules = join(dest, 'node_modules')
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  for (const pkg of nativePackages(target)) {
    const pin = lock['node_modules/' + pkg]
    if (!pin?.version || !pin.integrity) throw Error('package-lock.json has no pinned entry for ' + pkg)
    const folder = join(modules, pkg)
    const manifest = join(folder, 'package.json')
    if (existsSync(manifest) && JSON.parse(readFileSync(manifest, 'utf8')).version === pin.version) continue
    rmSync(folder, { recursive: true, force: true })
    mkdirSync(folder, { recursive: true })
    const temp = mkdtempSync(join(dest, '.pack-'))
    try {
      execFileSync(npm, ['pack', pkg + '@' + pin.version, '--silent', '--pack-destination', temp], {
        stdio: ['ignore', 'ignore', 'inherit'],
        shell: process.platform === 'win32',
      })
      const [tarball] = readdirSync(temp).filter((f) => f.endsWith('.tgz'))
      if (!tarball) throw Error('npm pack produced no tarball for ' + pkg)
      verify(join(temp, tarball), pin.integrity)
      execFileSync('tar', ['-xzf', join(temp, tarball), '-C', folder, '--strip-components=1'])
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  }
  return modules
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(fetchNative(process.argv[2]))
}
