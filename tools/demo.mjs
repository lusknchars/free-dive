import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
const types = {
  css: 'text/css',
  mjs: 'text/javascript',
  js: 'text/javascript',
  html: 'text/html',
  woff2: 'font/woff2',
}

// Deliberate allowlist. Never serve the checkout, desktop bridge, env or dotfiles.
export function start(port = 4173) {
  const server = createServer(async (req, res) => {
    const url = (req.url || '').split('?')[0]
    if (url === '/') return res.writeHead(302, { Location: '/ui/index.html' }).end()
    if (url === '/favicon.ico') return res.writeHead(204).end()
    const file = url
    if (
      !['HEAD', 'GET'].includes(req.method) ||
      !/^\/(?:ui\/(?:index\.html|(?:look|style|ink|studio|pill)\.css|(?:app|launch|hub|dive|logo|wave|keys|art|icons|language|words|lab|ink|media|activity|pill|studio|ripple|moon-art|poster-file)\.mjs|fonts\/inter\.woff2)|src\/(?:actions|canvas-state|local|planning-turn|session|viewport|activity|fast)\.mjs)$/.test(
        file,
      )
    ) {
      res.writeHead(404).end()
      return
    }
    try {
      const data = await readFile(join(root, file))
      const type = types[file.split('.').at(-1)]
      res.writeHead(200, {
        'Content-Type': type.startsWith('text/') ? type + '; charset=utf-8' : type,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        // The same picture rule as in ui/index.html: the small arrows are data in the style sheet.
        'Content-Security-Policy':
          "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'",
      })
      res.end(data)
    } catch {
      res.writeHead(404).end()
    }
  })
  return server.listen(port, '127.0.0.1')
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const server = start(Number(process.env.PORT || 4173))
  server.once('listening', () =>
    console.log('FreeDive · http://127.0.0.1:' + server.address().port + '/ui/index.html'),
  )
}
