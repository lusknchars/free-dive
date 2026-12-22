import test from 'node:test'
import assert from 'node:assert/strict'
import { serviceAt, serviceOf } from '../ui/keys.mjs'

test('a key goes to the service its shape belongs to', () => {
  // Built from parts, so no scanner mistakes these examples for real keys.
  const hex = '0123456789abcdef'.repeat(2)
  assert.equal(serviceOf('sk-ant-' + 'api03-example'), 'anthropic')
  assert.equal(serviceOf('  sk-or-' + 'v1-' + hex + '\n'), 'openrouter')
  assert.equal(serviceOf('AIza' + 'x'.repeat(35)), 'gemini')
  assert.equal(serviceOf('sk-proj-' + 'example'), 'openai')
  assert.equal(serviceOf('sk-svcacct-' + 'example'), 'openai')
  assert.equal(serviceOf('sk-' + 'abcT3Blbk' + 'FJdef'), 'openai')
  assert.equal(serviceOf('sk-' + hex), 'deepseek')
})

test('an unclear key belongs to nobody until the user says so', () => {
  for (const key of ['', '   ', 'sk-', 'sk-' + 'x'.repeat(48), 'hello', 'AIza-short', 'T3BlbkFJ'])
    assert.equal(serviceOf(key), null, key)
})

test('only the real address of a service gets its name', () => {
  assert.equal(serviceAt('https://api.anthropic.com'), 'Anthropic')
  assert.equal(serviceAt('https://generativelanguage.googleapis.com/v1beta/openai'), 'Google Gemini')
  assert.equal(serviceAt('https://api.openai.com.example.net/v1'), 'api.openai.com.example.net')
  assert.equal(serviceAt('http://api.openai.com/v1'), 'api.openai.com')
  assert.equal(serviceAt('https://openrouter.ai:8443/api'), 'openrouter.ai:8443')
  assert.equal(serviceAt('http://192.168.1.20:8000/v1'), '192.168.1.20:8000')
  assert.equal(serviceAt('not an address'), 'not an address')
})
