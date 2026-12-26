// Runs every way in a program of its own, because some of them may end it.
if (!process.env.CI) throw Error('This opens windows. Only run it on a throwaway computer, with CI=1.')
const { spawnSync } = await import('node:child_process')
const { mkdirSync, readFileSync, rmSync } = await import('node:fs')
const { resolve } = await import('node:path')
const electron = (await import('electron')).default
mkdirSync('pictures/dumps', { recursive: true })
const out = resolve('pictures/focus.txt')
for (const kind of ['sync', 'sync-memory', 'sync-gc', 'async-gc', 'async-memory', 'blur-gc', 'blur-memory']) {
  rmSync(out, { force: true })
  const dumps = resolve('pictures/dumps', kind)
  mkdirSync(dumps, { recursive: true })
  const started = Date.now()
  const ran = spawnSync(electron, ['--js-flags=--expose-gc', resolve('tools/focus-one.mjs'), kind, out, dumps, '300'], {
    timeout: 240_000,
    encoding: 'utf8',
  })
  let last = '(nothing)'
  try {
    last = readFileSync(out, 'utf8').trim().split('\n').slice(-2).join('  //  ')
  } catch {}
  const code = ran.status == null ? ran.signal : '0x' + (ran.status >>> 0).toString(16)
  console.log(`WAY ${kind}: end ${code} after ${((Date.now() - started) / 1000).toFixed(1)} s. ${last}`)
  if (ran.stderr) console.log('  ' + ran.stderr.trim().split('\n').slice(-3).join('\n  ').slice(0, 600))
  spawnSync('taskkill', ['/im', 'notepad.exe', '/f'])
}
