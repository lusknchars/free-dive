// Draw the app icon and the menu bar icon from the squares in ui/logo.mjs, each at its own size.
// The .icns file needs iconutil, which only macOS has.
import { chromium } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { writeFile, mkdir } from 'node:fs/promises'
import { bar, icon } from '../ui/logo.mjs'
const dir = 'out/AppIcon.iconset'
await mkdir(dir, { recursive: true })
await writeFile('assets/icon.svg', icon(1024) + '\n')
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' })
const sizes = [16, 32, 48, 64, 128, 256, 512, 1024]
const png = new Map()
try {
  const page = await browser.newPage()
  const draw = async (svg, width) => {
    await page.setViewportSize({ width, height: width })
    await page.setContent('<body style="margin:0"><style>svg{display:block}</style>' + svg + '</body>')
    return page.screenshot({ omitBackground: true })
  }
  for (const width of sizes) png.set(width, await draw(icon(width), width))
  await writeFile('assets/trayTemplate.png', await draw(bar(18), 18))
  await writeFile('assets/trayTemplate@2x.png', await draw(bar(36), 36))
} finally {
  await browser.close()
}
for (const n of [16, 32, 128, 256, 512]) {
  await writeFile(dir + '/icon_' + n + 'x' + n + '.png', png.get(n))
  await writeFile(dir + '/icon_' + n + 'x' + n + '@2x.png', png.get(n * 2))
}
await writeFile('assets/icon.png', png.get(512))
if (process.platform === 'darwin') execFileSync('iconutil', ['-c', 'icns', '-o', 'assets/icon.icns', dir])
const win = sizes.filter((n) => n <= 256)
const header = Buffer.alloc(6 + 16 * win.length)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(win.length, 4)
let offset = header.length
win.forEach((n, i) => {
  const pos = 6 + i * 16
  header[pos] = header[pos + 1] = n % 256
  header.writeUInt16LE(1, pos + 4)
  header.writeUInt16LE(32, pos + 6)
  header.writeUInt32LE(png.get(n).length, pos + 8)
  header.writeUInt32LE(offset, pos + 12)
  offset += png.get(n).length
})
await writeFile('assets/icon.ico', Buffer.concat([header, ...win.map((n) => png.get(n))]))
