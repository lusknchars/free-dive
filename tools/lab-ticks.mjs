// What the check of a click says about drawn rows and recorded close-ups, in the old and the new version.
// node tools/lab-ticks.mjs <folder>      No app, no window, no screen. Mac only.
import { readFileSync } from 'node:fs'
import { openMacOcr } from '../desktop/mac-ocr.mjs'
import { readBoxes } from '../desktop/ocr.mjs'
import { lookAt } from '../desktop/place.mjs'
import { lookAt as before } from './place-old.mjs'
const mac = openMacOcr()
const folder = process.argv[2]
const reader = (W, H, scale, seen, y) => async (bytes, again) => {
  const words = readBoxes([await mac.read({ pixels: bytes, width: W, height: H, scale, ...(again && { again }) }, 'eng', () => true)].flat()[0]).map((o) => ({
    text: o.text, left: ((o.x - o.width / 2) * W) / 1000, right: ((o.x + o.width / 2) * W) / 1000, top: ((o.y - o.height / 2) * H) / 1000, bottom: ((o.y + o.height / 2) * H) / 1000 }))
  seen.push((again ? '2x ' : '') + words.filter((o) => Math.abs((o.top + o.bottom) / 2 - y) < 14 * scale).map((o) => `"${o.text}" ${Math.round(o.left)}-${Math.round(o.right)}`).join(' | '))
  return words
}
const out = (...a) => console.log('LAB', ...a)
out('system', process.version, (await import('node:os')).release(), process.arch)
for (const line of readFileSync(`${folder}/looks/looks.jsonl`, 'utf8').trim().split('\n')) {
  const r = JSON.parse(line), seen = []
  const picture = { ...r, bytes: readFileSync(`${folder}/looks/${r.id}.bgra`) }
  const read = reader(r.width, r.height, r.scale, seen, r.y)
  const p = await before(picture, read)
  const began = performance.now()
  const q = await lookAt(picture, read, (b) => read(b, true))
  const ms = Math.round(performance.now() - began)
  if (r.risk === 'unknown' || p.risk !== q.risk || p.name !== q.name) out('look', r.id, r.x, r.y, 'then', JSON.stringify([r.risk, r.name]), 'old', JSON.stringify([p.risk, p.name]), 'new', JSON.stringify([q.risk, q.name]), ms, 'ms', seen.slice(2).join(' // ').slice(0, 200))
}
for (const set of ['a', 'p']) {
  const sums = {}
  let first = 0, second = 0, n = 0, slow = 0, times = 0
  for (const job of JSON.parse(readFileSync(`${folder}/${set}/jobs.json`))) {
    const { width: W, height: H, scale, x, y } = job, seen = []
    const picture = { bytes: readFileSync(`${folder}/${set}/${job.id}.bgra`), width: W, height: H, scale, x, y, edge: {}, hidden: [] }
    const read = reader(W, H, scale, seen, y)
    const p = await before(picture, read)
    const began = performance.now()
    const q = await lookAt(picture, read, (b) => read(b, true))
    const ms = performance.now() - began
    if (seen.some((o) => o.startsWith('2x'))) (slow += ms), times++
    else (first += ms), n++
    for (const [who, o] of [['old', p], ['new', q]]) {
      const sum = ((sums[job.kind] ??= {})[who] ??= { right: 0, unknown: 0, other: 0 })
      sum[o.risk === job.risk ? 'right' : o.risk === 'unknown' ? 'unknown' : 'other']++
    }
    if (q.risk === 'unknown' && job.name !== 'On') out('still unknown', set, job.id, job.kind, job.where, job.name, job.px, seen.slice(2).join(' // ').slice(0, 160))
  }
  for (const [kind, o] of Object.entries(sums)) out(set, kind.padEnd(12), 'old', Object.values(o.old).join('/'), 'new', Object.values(o.new).join('/'), '(right/unknown/other)')
  out(set, 'one look', Math.round(first / n), 'ms, with a second look', times ? Math.round(slow / times) : '-', 'ms', times, 'times')
}
process.exit(0)
