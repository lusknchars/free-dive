import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { modelFiles, modelName } from '../desktop/speech.mjs'
import { bunzip2 } from '../tools/unpack.mjs'
import { installVoice, tarProgram } from '../tools/voice-install.mjs'

// Two tiny speech packs with the real folder name, as .tar.bz2. The first uses
// the long names of GNU tar like the real pack. The second uses the ones of
// POSIX and consists of two bzip2 streams. Both hold files with bad names too.
const packs = Object.entries({
  gnu: `
    QlpoOTFBWSZTWe8oz7oAA5Z//++256zNo//V/zj/b/////4IhUp8JiOOE18m6TsoYm+oUANeKBIAiCSqjUYRgaE2pk8owmJpk2p6h6aTJ6gbRG
    TNEepsoegag9Qepo9Aj1HqHqPU09R5EYyDCiDJgmmTBGhiMJk0yAGATJgJkaMRiDRkZMQAMTCMmEwAEwEYgyYJpkwRoYjCZNMgBgEyYCZGjEYg
    0ZGTEADEwjJhMABMBGIMmCaZMEaGIwmTTIAYBMmAmRoxGINGRkxAAxMIyYTAATARgVKSJtRMaaJk1NkJ4U000whibUGj0jEyNPUek00aZB6gPU
    BptRoMgDTT1GmmT1MTTJp63IyHbVMqTZKWNcihgaHJZlkR6kovo1VCI9eiSFtQ2m2t021W1sNvamrtC0wyNu1qxXYurvEtIvKkUiQxVHZpYIoo
    5bjTXsGak260h9czmxXyi8iklDkq9Veo+qeDYYqKoBJXfIh7lZjQlmMdcZKYnZIfFOtOS3aN0jGGduqn7uZMpjyzxm8nUfNOrL5uAoOIPCHxje
    DRGkPnFYtCgzB0pznb4PHWpfrzlzd1eSpSZNdTyqZA4FaEqvaiEucD3fc2E33nXViRHBFJMvX8kKqhY/iZrzLmguL28phL0V7mZ8sCu6pJMxdr
    dil32GPKrQvPgYWquxS1x1xe2sZf2BaXd7VZvboVi1ZFTDFVS1apUpSyrqrr2SG2OVOmGWokEgkIrV6xgeMfnzIA1Iy9pxzPcuC9fr7HoXvK0l
    qWWkwo1FGq4jP4jEglwSCEt5VJIIa4CsU1YJAO3ypz3cOU0p4DFRwhwmlnpwxnCtG/H6y6nO4wr72lBpsGZef6s8seJNnLgo9K4K95ZvtMdAVW
    FYw3Zmya0b6VjPZox8IY6kw2AMIZSsd+xcTtNnOVquQ0+5s86a8ZYxuGLQ6SndDLRfSLks3YsoxpGbKS/yp0V/iu4FOiMV9ujNdiC2Lsfg6jSa
    tq0c1kixIXAxRUOfL8azeuvKhobnUyP+7eQtzBFtko1g9l75kjARiE2BaFQrmQcyeCNwOojHn7LnVUaK8/pqNiwVwUhrD+2BOxLoNN2H3zNaU0
    Z03izpuu3r7JqOKtz/HeUkjrhGSjEpcIzJo4OmrEeDtbhDN45KfTzmqeMzZNJS1omQvAR14jXXWG+UtE/o+W2YRPTQoFsTS8Toep0N15E2JROX
    +LhT0wIa1CgUqzz8H3MlTDpJ6qg4DoERQCCW5uZ1mdOa8d0G/n5O1LjitCdebR2Vyb1G1dVVPhcSVITMU/8XckU4UJDvKM+6A=`,
  posix: `
    QlpoOTFBWSZTWSDKfewAAJRZhMiSQAP/xX/v3lAAIAgIMADZoMNDIaZNAMQ000aGjBqnqZGmmgANAAaAAqqZEehE8mUyPImg0ek08U71V2wUJp
    rLsl22orjBSpIEIHCEXL8jxK3J4fK5zZP1JtQdk/BhaTQ8kSZfhPMdEOXMvPIWcBLQqQckJJ5TqAsg6DAlJKcesMOh9isBgrCXmofWboxSe0lm
    buoWqWi2tJUoadvF89i5ioXNFKfYnWKeO9o3NqdJaqJFaK1um1xpWK2Xok3v7Yiz1YNWxJdE3+6H+LuSKcKEgQZT72BCWmg5MUFZJlNZMCWb1Q
    ACQX//77bnrM2j/9T/OP9v7/f//giFSnwmI44DXybpOyhmb6hAAvxQSAhCSqo9QA9JtQPRM1APSaYTCMExPUD0R6jaRtT00maR6J6hk9IYNQw0
    NE9T0Rh6aTGkQMmCMmBGmIaYRiGmACMCMBBk0yGjIaAxMBMQwExGmmJgTAgZMEZMCNMQ0wjENMAEYEYCDJpkNGQ0BiYCYhgJiNNMTAmARSiNJq
    eaTIxJknsoTTEH6o9Q00eUabUybU0PSHqPU09RoxqHqMhpgmRoxA9GjU2Sek2pmnzXdgzjbjuolgCArfRnG9oAJxWCo04FQ40CITkF6rF6Ty5S
    hUAgrzLNYAPMLfmyUaeDRApyAQghaINeJQCI5h8TtCw6jeJlek5Z45VdbtG+Oe/YaSgFiUq0F8CWvYfkylPOoTB8PDoplX5KMlMrEO0BLOg4xh
    ND4zIdQ5zrPpGMDA5g70fvHHH7R5o88aQzDA7wdN/Q2OF8hMznNfTqexENylIcHNWYD5YASptAJABLGh9dBycqQQOEMDt8qOMONA3Ro9t3xX5J
    fVyrJTHz332QZ61IGaCe3JrmIz2FqcsqUwM4w5palQZinPLJQ2Uo0BnGLK31KWaAobkDVPVdY4joGgfcN1kDYhHuP2RCvJCjHLIdzaFZCWmRV9
    xwMJgqJhw1oHdXEofo5xFO4SiMpqbkoy1OKVUF4D3njjKSUx9TLViOQLwd/xDhj7gzAcAdFo5gzbuIHsF+7b3ec5Q+o7pvxgrDNJsuwP9jJKZo
    4B4HcFsclpDlnrDXHZkOAVhrjdJhvFrBg8hzTpuEOKNrhjij2yLo3AMBCq3wygW0MdhuOkWS0MaQ2Tpclw7I1Rvh/Y7hyyyWAOgXBlVwwbYyD+
    7OOQd5wh4+rc8Oxcna4zl0C0PFM92o1gLImKzDINJuv4OMN4e4BiOiV/9IM8p6hqm4LBXGFtvdL977RB/g7503IO057pm1dM7xdEdbpfFIppeL
    YNNTimWifxTh0Ty1O8nIyPltmUMlOoDQ7TQ6P6ZK3VDPSvWaigmYrsfqGbJBX+LoaToonYN8rU9IKelomFZEsoL/jtNJsfZfgonHWKahIH6YLN
    QlzBkryOoh8ikVmmD1KOXZJPKpBhTk4IBEUxVw8W+cIMBi8d0keUZjIoPiF3JFOFCQMCWb1Q==`,
}).map(([kind, text]) => [kind, Buffer.from(text, 'base64')])
const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const parts = ['tokens.txt', 'encoder.int8.onnx', 'decoder.onnx', 'joiner.int8.onnx']

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'free-dive-voice-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function fill(dir, files = parts, content = 'x') {
  mkdirSync(dir, { recursive: true })
  for (const name of files) writeFileSync(join(dir, name), content)
}

test('Windows uses its own tar, because the one of Git reads a drive as a computer name', () => {
  const env = { SystemRoot: 'C:\\Windows' }
  const own = 'C:\\Windows\\System32\\tar.exe'
  assert.equal(tarProgram({ platform: 'win32', env, exists: (path) => path === own }), own)
  assert.equal(tarProgram({ platform: 'win32', env, exists: () => false }), 'tar')
  assert.equal(tarProgram({ platform: 'win32', env: {}, exists: () => true }), 'tar')
  assert.equal(tarProgram({ platform: 'linux', env, exists: () => true }), 'tar')
})

test('a speech pack with a missing or an empty file does not count as installed', (t) => {
  const dir = join(folder(t), modelName)
  assert.equal(modelFiles(dir), undefined)
  writeFileSync(dir, 'not a folder')
  assert.equal(modelFiles(dir), undefined)
  rmSync(dir)
  fill(dir)
  assert.equal(modelFiles(dir).encoder, join(dir, 'encoder.int8.onnx'))
  for (const name of parts) {
    writeFileSync(join(dir, name), '')
    assert.equal(modelFiles(dir), undefined, name)
    rmSync(join(dir, name))
    assert.equal(modelFiles(dir), undefined, name)
    writeFileSync(join(dir, name), 'x')
  }
  assert.ok(modelFiles(dir))
})

test('without a tar that can open it, FreeDive unpacks the speech pack on its own', async (t) => {
  for (const [kind, archive] of packs) {
    const home = join(folder(t), 'home')
    const file = join(folder(t), 'pack.tar.bz2')
    writeFileSync(file, archive)
    const used = []
    const run = (program) => {
      used.push(program)
      throw Error('unable to run program "bzip2 -d"')
    }
    const target = await installVoice({ archive: file, home, sha256: sha256(archive), run })
    assert.equal(used.length, 1, kind)
    assert.equal(target, join(home, modelName))
    // Nothing outside the folder of the pack, and no folder inside it.
    assert.deepEqual(readdirSync(target).sort(), [...parts].sort(), kind)
    assert.deepEqual(readdirSync(home), [modelName])
    assert.equal(readFileSync(join(target, 'tokens.txt'), 'utf8'), '<blk> 0\nhello 1\n' + 'a'.repeat(700) + '\n')
    assert.deepEqual(
      [...readFileSync(join(target, 'encoder.int8.onnx'))],
      Array.from({ length: 600 }, (_, i) => (i * i) % 251),
    )
  }
})

test('a download without curl still arrives, and a wrong one is never opened', async (t) => {
  const [, archive] = packs[0]
  const home = folder(t)
  const asked = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    asked.push(url)
    return new Response(archive)
  })
  const used = []
  const run = (program) => {
    used.push(program)
    throw Object.assign(Error('spawn ENOENT'), { code: 'ENOENT' })
  }
  await assert.rejects(installVoice({ home, sha256: sha256('something else'), run }), /checksum/)
  assert.deepEqual(used, ['curl'])
  assert.deepEqual(readdirSync(home), [])
  assert.ok(modelFiles(await installVoice({ home, sha256: sha256(archive), run })))
  assert.equal(asked.length, 2)
  assert.match(asked[0], /^https:\/\/github\.com\/k2-fsa\/sherpa-onnx\/releases\/download\//)
})

test('installing again repairs what an interrupted installation left behind', async (t) => {
  const archive = join(folder(t), 'pack.tar.bz2')
  writeFileSync(archive, 'the archive')
  const run = (_program, args) => fill(join(args.at(-1), modelName))
  for (const damage of ['part', 'empty', 'file']) {
    const home = folder(t)
    const target = join(home, modelName)
    if (damage === 'part') fill(target, ['tokens.txt', 'old.onnx'])
    if (damage === 'empty') fill(target, parts, '')
    if (damage === 'file') writeFileSync(target, 'not a folder')
    assert.equal(modelFiles(target), undefined)
    await installVoice({ archive, home, sha256: sha256('the archive'), run })
    assert.ok(modelFiles(target), damage)
    assert.equal(existsSync(join(target, 'old.onnx')), false)
  }
  // An archive without the needed files leaves the old state alone.
  const home = folder(t)
  const target = join(home, modelName)
  fill(target, ['tokens.txt'])
  const half = (_program, args) => fill(join(args.at(-1), modelName), ['tokens.txt'])
  await assert.rejects(installVoice({ archive, home, sha256: sha256('the archive'), run: half }), /not complete/)
  assert.deepEqual(readdirSync(home), [modelName])
})

test('the built-in reader refuses a damaged or cut-off archive', () => {
  const [, archive] = packs[0]
  const read = (bytes) => Array.from(bunzip2(bytes), (piece) => piece.length)
  assert.ok(read(archive).length)
  for (const at of [0, 3, 5, 12, 30, 200, archive.length - 3]) {
    const broken = Buffer.from(archive)
    broken[at] ^= 16
    assert.throws(() => read(broken), /damaged/, 'byte ' + at)
  }
  for (const size of [0, 3, 20, 300, archive.length - 1])
    assert.throws(() => read(archive.subarray(0, size)), /damaged/, size + ' bytes')
})
