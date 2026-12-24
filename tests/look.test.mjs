import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { LIGHT, VIVID, createWave, height } from '../ui/wave.mjs'

const root = join(import.meta.dirname, '..')
const read = (path) => readFileSync(join(root, path), 'utf8')
const colours = Object.fromEntries(
  [...read('ui/look.css').matchAll(/--([a-z-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name, value]),
)
// How well one colour can be read on another, from 1 to 21. Text needs 4.5.
const light = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const part = parseInt(hex.slice(i, i + 2), 16) / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y)
  return (high + 0.05) / (low + 0.05)
}

test('every text colour can be read where it is used', () => {
  const places = {
    strong: ['page', 'card', 'chip', 'button'],
    text: ['page', 'card', 'chip', 'button'],
    quiet: ['page', 'card', 'chip', 'button'],
    hint: ['page', 'card'],
  }
  for (const [text, grounds] of Object.entries(places))
    for (const ground of grounds) {
      const found = contrast(colours[text], colours[ground])
      assert.ok(found >= 4.5, `${text} on ${ground}: ${found.toFixed(2)}`)
    }
  for (const ground of [colours.strong, ...VIVID, ...LIGHT]) {
    const found = contrast(colours.dark, ground)
    assert.ok(found >= 4.5, `dark on ${ground}: ${found.toFixed(2)}`)
  }
})

test('the wave and the style sheet share the same 16 colours', () => {
  const names = ['magenta', 'pink', 'red', 'orange', 'teal', 'cyan', 'blue', 'violet']
  assert.deepEqual(names.map((name) => colours[name]), VIVID)
  assert.deepEqual(names.map((name) => colours['light-' + name]), LIGHT)
})

test('the wave of the voice follows how loud it is', () => {
  const top = (level) => Math.max(...Array.from({ length: 100 }, (_, i) => height('listen', i / 100, 1, { level })))
  assert.ok(top(0.02) < top(0.06))
  assert.ok(top(0.06) < top(0.2))
})

// A page without a screen: it keeps which colours the squares of one picture have.
function paper(t, now) {
  const seen = []
  const frames = []
  const canvas = () => {
    const pen = { clearRect() {}, fillRect: () => pen.sharp && seen.push(pen.fillStyle) }
    return { style: {}, pen, getContext: () => pen, getBoundingClientRect: () => ({ x: 0, y: 0 }) }
  }
  const made = []
  const fakes = {
    document: { createElement: () => made[made.push(canvas()) - 1] },
    window: { devicePixelRatio: 1 },
    performance: { now: () => now },
    requestAnimationFrame: (next) => frames.push(next),
    cancelAnimationFrame() {},
    setTimeout: (next) => frames.push(next),
    clearTimeout() {},
  }
  const kept = Object.keys(fakes).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  for (const [name, value] of Object.entries(fakes))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  t.after(() => {
    for (const [name, was] of kept) was ? Object.defineProperty(globalThis, name, was) : delete globalThis[name]
  })
  const wave = createWave({ replaceChildren: () => (made[1].pen.sharp = true) })
  return {
    wave,
    // Runs the wave for a while and returns the colours of its last picture.
    run(seconds) {
      for (const end = now + seconds * 1000; now < end; now += 33) {
        seen.length = 0
        for (const next of frames.splice(0)) next(now)
        for (const next of frames.splice(0)) next(now)
      }
      return seen.filter((colour) => colour !== '#fff')
    },
  }
}

test('the wave has the same colours in the first minute and after a whole day', (t) => {
  const vivid = (hours) => {
    const page = paper(t, hours * 3600_000)
    page.wave.set({ mode: 'act' })
    const colours = page.run(3)
    assert.ok(colours.length > 50, String(colours.length))
    for (const colour of colours) assert.ok([...VIVID, ...LIGHT].includes(colour), String(colour))
    return colours.filter((colour) => VIVID.includes(colour)).length / colours.length
  }
  const first = vivid(0.01)
  assert.ok(first > 0.5, 'Most squares have a strong colour: ' + first)
  for (const hours of [2, 3, 9, 24]) assert.ok(Math.abs(vivid(hours) - first) < 0.1, hours + ' hours')
})

test('the project page has the same wave and letters as the app', () => {
  assert.equal(read('docs/media/wave.mjs'), read('ui/wave.mjs'), 'Run npm run build:demo -- --docs')
  const bytes = (path) => readFileSync(join(root, path))
  assert.ok(bytes('docs/media/inter.woff2').equals(bytes('ui/fonts/inter.woff2')))
})

test('nothing of the old look is left in the app and on the project page', () => {
  const files = [
    ...readdirSync(join(root, 'ui'))
      .filter((name) => /\.(css|html|mjs)$/.test(name))
      .map((name) => 'ui/' + name),
    'assets/icon.svg',
    ...['index.html', 'connect.html', 'free-dive.html', 'field-guide.html'].map((name) => 'docs/' + name),
    ...['banner.svg', 'banner-animated.svg', 'wordmark.svg', 'wordmark-dark.svg'].map((name) => 'docs/media/' + name),
  ]
  for (const file of files) assert.doesNotMatch(read(file), /bricolage|parachute|#2f72f6|#0b111e/i, file)
})

test('FreeDive starts in English on every computer', async () => {
  const start = async (search, saved) => {
    const fakes = {
      location: { search },
      localStorage: { getItem: (key) => saved[key] ?? null },
      navigator: { language: 'zh-CN', languages: ['zh-CN'] },
    }
    for (const [name, value] of Object.entries(fakes))
      Object.defineProperty(globalThis, name, { value, configurable: true })
    return (await import(`../ui/language.mjs?${search}${JSON.stringify(saved)}`)).en
  }
  assert.equal(await start('', {}), true)
  assert.equal(await start('', { language: 'zh' }), true, 'a click on the old button does not count any more')
  assert.equal(await start('?lang=en', { language: 'zh' }), true)
  assert.equal(await start('?lang=zh', {}), false, 'the checks can still open the Chinese page')
  assert.doesNotMatch(read('ui/index.html'), /id="language"|>中文/, 'nothing offers another language')
})

test('no English text holds a Chinese word', () => {
  const words = read('ui/words.mjs')
  const pairs = [...words.matchAll(/^ {2}(?:'[^'\n]*'|[^\s':]+):\s*(?:'((?:[^'\\\n]|\\.)*)'|"([^"\n]*)")/gm)]
  assert.ok(pairs.length > 300, String(pairs.length))
  for (const [, single, double] of pairs) assert.doesNotMatch(single ?? double, /\p{Script=Han}/u)
})
