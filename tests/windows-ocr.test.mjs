import test from 'node:test'
import assert from 'node:assert/strict'
import { forWindows, guid, oneLanguage, turnedBack } from '../desktop/windows-ocr.mjs'

test('the name of a Windows interface becomes 16 bytes in the order that Windows wants', () => {
  assert.equal(guid('00112233-4455-6677-8899-aabbccddeeff').toString('hex'), '33221100554477668899aabbccddeeff')
})

test('one reader of Windows is chosen for the languages, or none', () => {
  const chosen = (language, ...supported) => oneLanguage(language, supported)
  assert.equal(chosen('eng', 'de-DE', 'en-US'), 'en-US')
  assert.equal(chosen('eng+deu', 'de-DE', 'en-US'), 'de-DE')
  assert.equal(chosen('chi_sim', 'en-US', 'zh-Hans-CN'), 'zh-Hans-CN')
  assert.equal(chosen('deu', 'en-US'), null)
  assert.equal(chosen('deu+fra', 'de-DE', 'fr-FR'), null)
  assert.equal(chosen('hin', 'en-US'), null)
  // A Windows without English still reads English buttons.
  assert.equal(chosen('eng', 'zh-Hans-CN', 'de-DE'), 'de-DE')
  // The other scripts read “Delete” as “Deiete”, which looks harmless.
  assert.equal(chosen('eng+chi_sim', 'en-US', 'zh-Hans-CN'), null)
  assert.equal(chosen('eng', 'zh-Hans-CN', 'ja'), null)
  assert.equal(chosen('eng', 'ru-RU'), null)
  assert.equal(chosen('eng'), null)
})

test('Windows gets small letters twice as large, a sharp screen as it is, and another look in dark on white', () => {
  const [width, height] = [120, 60]
  const pixels = Buffer.alloc(width * height * 4, 40) // A dark window,
  for (let y = 28; y < 38; y++) pixels.fill(240, (y * width + 50) * 4, (y * width + 53) * 4) // and a light letter.
  const size = (o) => [o.width, o.height, o.gray.length]
  const small = forWindows({ pixels, width, height })
  assert.deepEqual(size(small), [240, 120, 28800])
  assert.equal(small.gray[0], 40)
  assert(small.gray[66 * 240 + 103] >= 235, 'The letter keeps its strength')
  for (const scale of [1.25, 2]) {
    const sharp = forWindows({ pixels, width, height, scale })
    assert.deepEqual(size(sharp), [120, 60, 7200])
    assert.deepEqual([sharp.gray[0], sharp.gray[33 * 120 + 51]], [40, 240])
  }
  const again = forWindows({ pixels, width, height, again: true })
  assert.deepEqual(size(again), [120, 60, 7200])
  assert.equal(again.gray[0], 255)
  assert(again.gray[33 * 120 + 51] < 40)
})

test('a very large picture is not made larger', () => {
  const [width, height] = [2561, 1600]
  const { width: same } = forWindows({ pixels: Buffer.alloc(width * height * 4), width, height })
  assert.equal(same, width)
})

// Measured on a real Windows. It took this straight screen of 1440 × 900 for one with a tilt of 1.26 degrees,
// and “eggs” seemed to be a whole row further up. The places are counted from the middle of the screen.
test('the places are right when Windows takes straight rows for tilted ones', () => {
  const [width, height] = [1440, 900]
  const box = ([x, y]) => ({ x: x + 720 - 11, y: y + 450 - 7, w: 22, h: 14 })
  const rows = [
    { word: 'list', there: [-660, -362], told: [-652, -377] },
    { word: 'eggs', there: [-667, -241], told: [-661, -256] },
    { word: 'Col', there: [85, 183], told: [82, 184] },
    { word: 'UTF-8', there: [304, 176], told: [301, 184] },
  ]
  for (const { word, there, told } of rows) {
    const { x, y, w, h } = turnedBack(box(told), -1.26, width, height)
    assert(Math.abs(x + 11 - 720 - there[0]) <= 2 && Math.abs(y + 7 - 450 - there[1]) <= 2, word)
    assert.deepEqual([w, h], [22, 14])
  }
  assert.deepEqual(turnedBack(box([5, 6]), 0, width, height), box([5, 6]))
})
