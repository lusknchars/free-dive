// The text reader's own process (an Electron utility process, or a plain Node
// child in tests). It reads one picture at a time, keeps none of them, and has
// no window and no network.
const port = process.parentPort ?? {
  on: (event, listener) => process.on(event, (data) => listener({ data })),
  postMessage: (message) => process.send(message),
}

let reader
async function open() {
  if (process.platform === 'darwin') return (await import('./mac-ocr.mjs')).openMacOcr()
  if (process.platform === 'win32') return (await import('./windows-ocr.mjs')).openWindowsOcr()
  throw Error('No text reader for ' + process.platform)
}

const waiting = new Set()
let queue = Promise.resolve()
port.on('message', ({ data }) => {
  if (data?.type === 'cancel') return waiting.delete(data.id)
  if (data?.type === 'read') waiting.add(data.id)
  // A turn of the event loop between two pictures lets a cancel come through.
  queue = queue.then(() => new Promise(setImmediate)).then(() => handle(data))
})

async function handle({ type, id, bytes, language } = {}) {
  try {
    reader ??= await open()
    if (type === 'warm') {
      reader.warm()
      return port.postMessage({ ready: true })
    }
    if (type === 'reads') return port.postMessage({ id, table: reader.reads(language) })
    if (type !== 'read' || !waiting.delete(id)) return
    port.postMessage({ id, table: await reader.read(bytes.pixels ? bytes : Buffer.from(bytes), language) })
  } catch (error) {
    // A missing library will not appear while FreeDive is open.
    port.postMessage({ id, unavailable: !reader, error: String(error?.message ?? error) })
  }
}
