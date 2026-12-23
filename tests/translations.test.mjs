import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// ui/language.mjs reads the page language on import. Pretend to be an English page.
Object.defineProperty(globalThis, 'location', { value: { search: '?lang=en' }, configurable: true })
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => 'en' }, configurable: true })
const { en, t } = await import('../ui/language.mjs')
const { keyCap } = await import('../ui/words.mjs')
const { reasons } = await import('../src/risk.mjs')

const root = join(import.meta.dirname, '..')
const han = /[\u4e00-\u9fff]/

// Return the source text of the argument passed to Error( starting at index `from`.
function argument(src, from) {
  let depth = 0,
    quote = null
  for (let i = from; i < src.length; i++) {
    const c = src[i]
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = null
    } else if (c === "'" || c === '"' || c === '`') quote = c
    else if (c === '(') depth++
    else if (c === ')' && depth-- === 0) return src.slice(from, i)
  }
  return ''
}

// Messages a desktop Error can show, with a sample number for any dynamic part.
function messages(expression) {
  const literals = [...expression.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) =>
    m[2].replace(/\$\{[^}]*\}/g, '500'),
  )
  const outside = expression.replace(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g, '""')
  if (outside.includes('?')) return literals
  return literals.length ? [literals.join('500')] : []
}

function desktopErrors() {
  const found = []
  for (const dir of ['desktop', 'src'])
    for (const name of readdirSync(join(root, dir)).filter((f) => f.endsWith('.mjs'))) {
      const src = readFileSync(join(root, dir, name), 'utf8')
      for (const match of src.matchAll(/\bError\(/g)) {
        for (const text of messages(argument(src, match.index + match[0].length)))
          if (han.test(text)) found.push({ file: dir + '/' + name, text })
      }
    }
  return found
}

test('the English page translates every Chinese error raised by the desktop process', () => {
  assert.equal(en, true)
  const errors = desktopErrors()
  assert.ok(errors.length > 50, 'expected to find the desktop error messages')
  const missing = errors.filter(({ text }) => t(text) === text || han.test(t(text)))
  assert.deepEqual(
    missing.map(({ file, text }) => file + ': ' + text),
    [],
    'Add these messages to the translations table in ui/words.mjs',
  )
})

test('a question about a list and each reason to ask alone have an English text', () => {
  for (const reason of Object.values(reasons)) assert.match(t(reason), /^[A-Z][ -~]+\.$/)
  assert.equal(t('执行这 5 步？'), 'Do these 5 steps?')
})

test('HTTP failures keep their status code in English', () => {
  assert.match(t('模型请求失败 (HTTP 429)，请检查模型名称、权限和额度'), /HTTP 429/)
  assert.match(t('TypeSafe Jev 请求失败 (HTTP 503)'), /HTTP 503/)
  assert.match(t('DeepSeek 请求失败 (HTTP 401)，请检查密钥、权限和额度'), /HTTP 401/)
})

test('keys are named as on the keyboard of the user', () => {
  const names = ['primary+s', 'primary+shift+z', 'primary+shift+tab', 'shift+tab', 'enter', 'pagedown', 'left', 'f', '5']
  const on = (mac) => names.map((name) => keyCap(name, mac)).join(' ')
  assert.equal(on(false), 'Ctrl+S Ctrl+Shift+Z Ctrl+Shift+Tab Shift+Tab Enter Page Down ← F 5')
  assert.equal(on(true), '⌘S ⇧⌘Z ⌃⇧Tab ⇧Tab Enter Page Down ← F 5')
})
