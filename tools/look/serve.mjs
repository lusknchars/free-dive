// The test page. /now/ is the app before the new look (a copy in out/old), /new/ is the
// app as it is. Only for this computer.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join, normalize } from 'node:path'

const root = fileURLToPath(new URL('../../', import.meta.url))
const look = join(root, 'tools/look')
const types = { css: 'text/css', mjs: 'text/javascript', js: 'text/javascript', html: 'text/html', woff2: 'font/woff2', svg: 'image/svg+xml', png: 'image/png' }
async function first(files) {
  for (const file of files)
    try {
      return await readFile(file)
    } catch {
      // The next place.
    }
}
export function start(port = 0) {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent((req.url || '').split('?')[0]))
    const [, side, ...rest] = path.split('/')
    const file = rest.join('/')
    let data
    if (path === '/') data = await first([join(look, 'index.html')])
    else if (side === 'look' && /^[\w./-]+$/.test(file) && !file.includes('..')) data = await first([join(look, file)])
    else if (['now', 'new'].includes(side) && /^(ui|src)\/[\w./-]+$/.test(file) && !file.includes('..')) {
      if (file === 'ui/media.mjs') data = await first([join(look, 'media.mjs')])
      else data = await first([join(side === 'now' ? join(root, 'out/old') : root, file)])
      if (data && file === 'ui/index.html')
        data = String(data).replace('<script type="module"', '<script type="module" src="/look/stage.mjs"></script>\n<script type="module"')
    }
    if (!data) return res.writeHead(path === '/favicon.ico' ? 204 : 404).end()
    const type = path === '/' ? 'text/html' : (types[path.split('.').at(-1)] ?? 'application/octet-stream')
    res.writeHead(200, { 'Content-Type': type.startsWith('text/') ? type + '; charset=utf-8' : type, 'Cache-Control': 'no-store' })
    res.end(data)
  })
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)))
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = await start(Number(process.env.PORT || 4180))
  console.log('http://127.0.0.1:' + server.address().port + '/')
}
