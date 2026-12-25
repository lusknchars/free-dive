import test from 'node:test'
import assert from 'node:assert/strict'
import { forWindows, guid, oneLanguage } from '../desktop/windows-ocr.mjs'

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
