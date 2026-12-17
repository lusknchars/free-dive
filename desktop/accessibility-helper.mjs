// The accessibility reader's own process (an Electron utility process, or a
// plain Node child in tests). It reads the tree only when asked, answers one
// request at a time, and holds no screen images or recordings.
import { cleanName } from './accessibility.mjs'

const port = process.parentPort ?? {
  on: (event, listener) => process.on(event, (data) => listener({ data })),
  postMessage: (message) => process.send(message),
}

let tree
async function open() {
  if (process.platform === 'linux') return (await import('./atspi.mjs')).openAtspi()
  if (process.platform === 'darwin') return (await import('./ax.mjs')).openAx()
  throw Error('No accessibility reader for ' + process.platform)
}

let queue = Promise.resolve()
port.on('message', ({ data }) => {
  queue = queue.then(() => handle(data))
})

async function handle({ type, id, label, exclude, pid } = {}) {
  const started = performance.now()
  try {
    tree ??= await open()
    if (type !== 'find') return
    const result = tree.find(cleanName(label), cleanName, { exclude, pid })
    port.postMessage({ id, result, ms: Math.round(performance.now() - started) })
  } catch (error) {
    // A missing library or permission will not fix itself within a session.
    if (!tree) port.postMessage({ id, unavailable: true, error: String(error?.message ?? error) })
    else port.postMessage({ id, error: String(error?.message ?? error) })
  }
}
