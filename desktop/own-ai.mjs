// FreeDive's own AI on this computer: its download, and the program that runs
// it. Both work in a process of their own and end together with FreeDive.
import { fork } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { untilAbort } from '../src/planning-turn.mjs'
import { diskSpace, ownFiles, ownGap, ownHome, ownLoaded, ownName, ownParts } from './own-model.mjs'

const root = join(import.meta.dirname, '..')

const helper = (file) =>
  fork(join(root, file), [], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    windowsHide: true,
  })

// Only this computer can reach it, with a new key for each start. It keeps no
// questions, and it frees the memory of the model after five minutes of rest.
export const runnerArgs = ({ model, eyes }) => [
  '--host', '127.0.0.1', '--port', '0', '-m', model, '--mmproj', eyes, '-c', '8192', '-np', '1',
  '--jinja', '--reasoning', 'off', '--no-ui', '--no-slots', '--offline', '--cache-ram', '0',
  '--sleep-idle-seconds', '300',
]
// If the graphics chip or its driver ends the program at its start, the processor does all the work.
export const withoutChip = ['--device', 'none', '--no-mmproj-offload']

const ended = (child) =>
  new Promise((resolve) => {
    child.on('exit', resolve)
    child.on('error', resolve)
  })

export class OwnAi {
  constructor({ home = ownHome, parts = ownParts(), gap = ownGap, start = helper, changed = () => {} } = {}) {
    Object.assign(this, { home, parts, gap, start, changed })
  }

  get ready() {
    return !!ownFiles(this.home, this.parts) && !this.gap()
  }

  // What the page shows: sizes and short codes, no folders.
  status() {
    const { done, total, checking = false } = this.progress ?? ownLoaded(this.home, this.parts)
    return {
      name: ownName,
      done,
      total,
      ready: this.ready,
      gap: this.gap({ missing: total - done, free: diskSpace() }),
      loading: !!this.progress,
      checking,
      problem: this.problem,
    }
  }

  // Resolves with true when every part is there and checked.
  install() {
    this.installing ??= this.#install().finally(() => {
      this.installing = this.loader = this.progress = undefined
      this.changed()
    })
    return this.installing
  }

  async #install() {
    if (this.ready) return true
    this.problem = undefined
    this.paused = false
    this.progress = ownLoaded(this.home, this.parts)
    this.changed()
    this.loader = this.start('tools/model-install.mjs')
    let result = {}
    this.loader.on('message', (message) => {
      if (message.total) {
        this.progress = message
        this.changed()
      } else result = message
    })
    await ended(this.loader)
    if (result.finished) return this.ready
    if (!this.paused) this.problem = result.problem ?? 'network'
    return false
  }

  // What is there stays. The next download goes on from it.
  pause() {
    this.paused = true
    if (this.loader?.connected) this.loader.disconnect()
  }

  async remove() {
    this.pause()
    await Promise.all([this.installing, this.stop()])
    this.problem = undefined
    // On Windows a file can be in use for a moment after its program has ended.
    await rm(this.home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }

  // Where the running model answers, and its key. The first request starts it.
  address(signal) {
    const { address } = (this.running ??= this.#run())
    return signal ? untilAbort(address, signal) : address
  }

  #run() {
    const files = ownFiles(this.home, this.parts)
    if (!files) throw Error('本机 AI 的文件不完整，请重新下载')
    const key = randomBytes(24).toString('hex')
    const child = this.start('desktop/own-runner.mjs')
    const running = { child, ended: ended(child) }
    running.address = new Promise((resolve, reject) => {
      child.once('message', ({ address }) => resolve({ address, key }))
      running.ended.then(() => {
        if (this.running === running) this.running = undefined
        reject(Error('本机 AI 没有启动，请重试'))
      })
    })
    running.address.catch(() => {})
    child.send({ program: files.runner, args: runnerArgs(files), spare: withoutChip, key, limit: 180000 })
    return running
  }

  stop() {
    const { running } = this
    this.running = undefined
    if (running?.child.connected) running.child.disconnect()
    return running?.ended
  }

  close() {
    this.pause()
    this.stop()
  }
}
