import test from 'node:test'
import assert from 'node:assert/strict'
import { findTesseract, tesseractEnv } from '../desktop/ocr.mjs'

const only = (...files) => (file) => files.includes(file)

test('a user-set FREEDIVE_TESSERACT wins', () => {
  const env = { FREEDIVE_TESSERACT: '/custom/tesseract', PATH: '/usr/bin' }
  assert.equal(findTesseract({ env, platform: 'linux', exists: () => true }), '/custom/tesseract')
})

test('PATH is searched first', () => {
  const env = { PATH: '/home/me/bin:/usr/bin' }
  const exists = only('/home/me/bin/tesseract', '/usr/bin/tesseract')
  assert.equal(findTesseract({ env, platform: 'linux', exists }), '/home/me/bin/tesseract')
})

test('a Mac app opened from the Dock still finds Homebrew and MacPorts installs', () => {
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' }
  assert.equal(
    findTesseract({ env, platform: 'darwin', exists: only('/opt/homebrew/bin/tesseract') }),
    '/opt/homebrew/bin/tesseract',
  )
  assert.equal(
    findTesseract({ env, platform: 'darwin', exists: only('/usr/local/bin/tesseract') }),
    '/usr/local/bin/tesseract',
  )
  assert.equal(
    findTesseract({ env, platform: 'darwin', exists: only('/opt/local/bin/tesseract') }),
    '/opt/local/bin/tesseract',
  )
})

test('Windows finds the standard installer folder without PATH changes', () => {
  const env = { Path: 'C:\\Windows\\system32', ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }
  assert.equal(
    findTesseract({ env, platform: 'win32', exists: only('C:\\Program Files\\Tesseract-OCR\\tesseract.exe') }),
    'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
  )
  assert.equal(
    findTesseract({
      env,
      platform: 'win32',
      exists: only('C:\\Users\\me\\AppData\\Local\\Programs\\Tesseract-OCR\\tesseract.exe'),
    }),
    'C:\\Users\\me\\AppData\\Local\\Programs\\Tesseract-OCR\\tesseract.exe',
  )
})

test('falls back to the bare name so the error message stays the same', () => {
  assert.equal(findTesseract({ env: { PATH: '/usr/bin' }, platform: 'linux', exists: () => false }), 'tesseract')
})

test('the child keeps SystemRoot on Windows and nothing secret', () => {
  const temp = 'C:\\Users\\me\\AppData\\Local\\Temp'
  const env = tesseractEnv({
    Path: 'C:\\bin',
    SystemRoot: 'C:\\Windows',
    TEMP: temp,
    TMP: temp,
    DEEPSEEK_API_KEY: 'secret',
  })
  assert.equal(env.PATH, 'C:\\bin')
  assert.equal(env.SystemRoot, 'C:\\Windows')
  // Without them Tesseract writes the picture into the Windows folder and fails.
  assert.equal(env.TEMP, temp)
  assert.equal(env.TMP, temp)
  assert.ok(!Object.values(env).includes('secret'))
})
