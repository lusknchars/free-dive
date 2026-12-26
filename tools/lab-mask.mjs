// Which places of saved web pages does the check before a click refuse? (temporary branch)
import { app, nativeImage } from 'electron'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import * as old from '../desktop/capture.mjs'
import * as now from '../desktop/capture-new.mjs'

const folder = process.env.PICTURES
app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  for (const file of readdirSync(folder, { recursive: true }).sort()) {
    if (!/(?:before|after)-[a-z-]+\.png$/.test(file)) continue
    const thumbnail = nativeImage.createFromPath(join(folder, file))
    const size = thumbnail.getSize()
    const display = { id: 1, bounds: { x: 0, y: 0, ...size }, size }
    const panel = { getBounds: () => ({ x: size.width / 2 - 210, y: size.height - 118, width: 420, height: 102 }) }
    const platform = {
      nativeImage,
      desktopCapturer: { getSources: async () => [{ display_id: '1', thumbnail }] },
      screen: { getAllDisplays: () => [display] },
    }
    const line = [file.split('/').pop().padEnd(28)]
    for (const [name, part] of Object.entries({ old, now })) {
      const frame = await part.snapshot(platform, { display, assertDisplay() {} }, panel, null, new AbortController().signal)
      const seen = part.visualEvidence(nativeImage, frame)
      let [refused, all] = [0, 0]
      const at = (x, y) => part.inspectTarget(seen, seen, { x, y }, { blank: true })
      for (let y = 10; y < 1000; y += 10) for (let x = 10; x < 1000; x += 10) (all++, at(x, y) || refused++)
      line.push(`${name}: ${((100 * refused) / all).toFixed(1).padStart(5)} % refused, the check box ${at(390, 345) ? 'ok' : 'REFUSED'}, ${at(390, 350) ? 'ok' : 'REFUSED'}`)
    }
    console.log(line.join('  '))
  }
  app.exit(0)
}).catch((error) => {
  console.log('failed', error)
  app.exit(1)
})
