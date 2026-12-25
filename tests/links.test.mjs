import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

const root = join(import.meta.dirname, '..')
const read = (path) => readFileSync(path, 'utf8').replace(/```[\s\S]*?```/g, '')
const pages = [root, join(root, 'docs'), join(root, 'tools/demo')].flatMap((dir) =>
  readdirSync(dir, { recursive: dir !== root })
    // The page of the app itself is built, and its links are code.
    .filter((name) => /\.(md|html)$/.test(name) && name !== 'free-dive.html')
    .map((name) => join(dir, name)),
)
const own = [
  /^https:\/\/github\.com\/lusknchars\/free-dive\/(?:blob|raw)\/main\//,
  /^https:\/\/raw\.githubusercontent\.com\/lusknchars\/free-dive\/main\//,
]
const site = /^https:\/\/lusknchars\.github\.io\/free-dive\/?/

// The names that a link can jump to: its own marks and, as on GitHub, the headings.
function places(path) {
  const text = read(path)
  const headings = [...text.matchAll(/^#{1,6} +(.*?)\r?$/gm)].map(([, title]) =>
    title
      .toLowerCase()
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[^\p{L}\p{N}_ -]/gu, '')
      .replaceAll(' ', '-'),
  )
  return [...headings, ...[...text.matchAll(/(?:id|name)="([^"]+)"/g)].map(([, name]) => name)]
}

test('every link between the pages of the project leads somewhere', () => {
  let count = 0
  for (const page of pages) {
    const links = [/\]\(<?([^)\s>]+)>?\)/g, /(?:href|src)="([^"]+)"/g].flatMap((kind) =>
      [...read(page).matchAll(kind)].map(([, link]) => link),
    )
    for (const link of links) {
      let from = dirname(page)
      let to = link
      for (const start of own) if (start.test(link)) [from, to] = [root, link.replace(start, '')]
      if (site.test(link)) [from, to] = [join(root, 'docs'), link.replace(site, '') || 'index.html']
      if (/^(?:[a-z]+:|\/\/|\$\{)/i.test(to)) continue
      const [file, place] = to.split('#').map(decodeURIComponent)
      const target = file ? join(from, file.split('?')[0]) : page
      const name = `${relative(root, page)} → ${link}`
      assert.ok(existsSync(target), name)
      if (place && /\.(md|html)$/.test(target)) assert.ok(places(target).includes(place), name)
      count++
    }
  }
  assert.ok(count > 250, String(count))
})
