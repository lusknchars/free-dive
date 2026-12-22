import test from 'node:test'
import assert from 'node:assert/strict'
import { sameWindowUrl } from '../desktop/window-policy.mjs'

const page = 'file:///C:/Users/Me/AppData/Local/Programs/FreeDive/resources/app/ui/index.html'

test('Windows accepts its own page in another spelling and no other page', () => {
  const other = 'file:///c:/users/me/appdata/local/programs/freedive/resources/app/ui/index.html'
  assert.equal(sameWindowUrl(page, page, 'win32'), true)
  assert.equal(sameWindowUrl(other, page, 'win32'), true)
  for (const wrong of [
    other.replace('index', 'overlay'),
    other + '?a=1',
    other + '#x',
    other.replace('file:///', 'file://server/'),
    other.replace('file:///', 'https://example.com/'),
    'about:blank',
    '',
    undefined,
  ])
    assert.equal(sameWindowUrl(wrong, page, 'win32'), false, String(wrong))
})

test('other systems need the exact page', () => {
  assert.equal(sameWindowUrl(page, page, 'linux'), true)
  assert.equal(sameWindowUrl(page.toLowerCase(), page, 'linux'), false)
  assert.equal(sameWindowUrl(page.toLowerCase(), page, 'darwin'), false)
})
