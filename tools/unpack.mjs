// Opens a .tar.bz2 file without any other program. The tar of Windows 10 and of
// small Linux systems cannot, and nobody should have to install one for a voice.
import { closeSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'

const damaged = () => Error('This archive is damaged')

// The checksum of bzip2 runs from the highest bit to the lowest.
const checksum = new Int32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i << 24
  for (let k = 0; k < 8; k++) c = (c << 1) ^ (c < 0 ? 0x04c11db7 : 0)
  checksum[i] = c
}

class Bits {
  at = 0
  hold = 0
  held = 0

  constructor(bytes) {
    this.bytes = bytes
  }

  // Up to 24 bits at once.
  take(count) {
    while (this.held < count) {
      if (this.at >= this.bytes.length) throw damaged()
      this.hold = (this.hold << 8) | this.bytes[this.at++]
      this.held += 8
    }
    this.held -= count
    return (this.hold >>> this.held) & ((1 << count) - 1)
  }
}

// A code has 1 to 20 bits. Most are short, so the first ten bits are looked up at once.
function codeTable(lengths) {
  const count = new Int32Array(21),
    first = new Int32Array(21),
    offset = new Int32Array(21)
  for (const n of lengths) count[n]++
  for (let n = 1, code = 0, at = 0; n <= 20; n++) {
    if (code + count[n] > 2 ** n) throw damaged()
    first[n] = code
    offset[n] = at
    at += count[n]
    code = (code + count[n]) * 2
  }
  const next = Int32Array.from(offset)
  const symbols = new Uint16Array(lengths.length)
  const quick = new Uint16Array(1024)
  for (const [symbol, n] of lengths.entries()) {
    const at = next[n]++
    symbols[at] = symbol
    if (n > 10) continue
    const from = (first[n] + at - offset[n]) << (10 - n)
    quick.fill((symbol << 5) | n, from, from + (1 << (10 - n)))
  }
  return { count, first, offset, symbols, quick }
}

// Fill `words` with one block. Each word holds a byte and the place of the next word.
function readBlock(bits, words) {
  if (bits.take(1)) throw damaged()
  const start = bits.take(24)
  const rows = bits.take(16)
  const used = []
  for (let row = 0; row < 16; row++) {
    if (!(rows & (0x8000 >> row))) continue
    const cells = bits.take(16)
    for (let cell = 0; cell < 16; cell++) if (cells & (0x8000 >> cell)) used.push(row * 16 + cell)
  }
  const kinds = used.length + 2
  const tables = bits.take(3),
    turns = bits.take(15)
  if (!used.length || tables < 2 || tables > 6 || !turns) throw damaged()

  // Every 50 symbols another table may take over.
  const order = Array.from({ length: tables }, (_, i) => i)
  const chosen = new Uint8Array(turns)
  for (let i = 0; i < turns; i++) {
    let place = 0
    while (bits.take(1)) if (++place >= tables) throw damaged()
    order.unshift(...order.splice(place, 1))
    chosen[i] = order[0]
  }
  const codes = Array.from({ length: tables }, () => {
    const lengths = new Uint8Array(kinds)
    let length = bits.take(5)
    for (let i = 0; i < kinds; i++) {
      for (;;) {
        if (length < 1 || length > 20) throw damaged()
        if (!bits.take(1)) break
        length += bits.take(1) ? -1 : 1
      }
      lengths[i] = length
    }
    return codeTable(lengths)
  })

  const { bytes } = bits
  const recent = Uint8Array.from(used)
  const totals = new Uint32Array(256)
  let { at, hold, held } = bits
  let table,
    left = 0,
    turn = 0,
    size = 0,
    run = 0,
    weight = 1
  for (;;) {
    if (!left) {
      if (turn === turns) throw damaged()
      table = codes[chosen[turn++]]
      left = 50
    }
    left--
    while (held < 24) {
      hold = (hold << 8) | (at < bytes.length ? bytes[at] : 0)
      at++
      held += 8
    }
    const peek = (hold >>> (held - 20)) & 0xfffff
    const hit = table.quick[peek >>> 10]
    let symbol
    if (hit) {
      held -= hit & 31
      symbol = hit >>> 5
    } else {
      let n = 11,
        place = 0
      for (; n <= 20; n++) {
        place = (peek >>> (20 - n)) - table.first[n]
        if (place < table.count[n]) break
      }
      if (n > 20 || place < 0) throw damaged()
      held -= n
      symbol = table.symbols[table.offset[n] + place]
    }
    // The first two symbols count how often the latest byte repeats.
    if (symbol < 2) {
      run += weight << symbol
      weight *= 2
      if (size + run > words.length) throw damaged()
      continue
    }
    if (run) {
      words.fill(recent[0], size, size + run)
      totals[recent[0]] += run
      size += run
      run = 0
      weight = 1
    }
    if (symbol === kinds - 1) break
    if (size === words.length) throw damaged()
    let place = symbol - 1
    const byte = recent[place]
    for (; place; place--) recent[place] = recent[place - 1]
    recent[0] = byte
    totals[byte]++
    words[size++] = byte
  }
  if (at > bytes.length || start >= size) throw damaged()
  Object.assign(bits, { at, hold, held })

  // Undo the sorting: link every byte to the one that follows it.
  for (let i = 0, sum = 0; i < 256; i++) {
    const n = totals[i]
    totals[i] = sum
    sum += n
  }
  for (let i = 0; i < size; i++) words[totals[words[i] & 255]++] |= i << 8
  return { start, size }
}

// Hands out the content in pieces. A piece is only valid until the next one.
export function* bunzip2(bytes) {
  const bits = new Bits(bytes)
  const out = Buffer.allocUnsafe(1 << 20)
  // Some programs write several streams in a row into one file.
  do {
    if (bits.take(24) !== 0x425a68) throw damaged()
    const level = bits.take(8) - 48
    if (level < 1 || level > 9) throw damaged()
    const words = new Uint32Array(level * 100000)
    let total = 0
    for (;;) {
      const mark = bits.take(24) * 2 ** 24 + bits.take(24)
      const sum = (bits.take(16) << 16) | bits.take(16)
      if (mark === 0x177245385090) {
        if (sum !== total) throw damaged()
        break
      }
      if (mark !== 0x314159265359) throw damaged()
      const { start, size } = readBlock(bits, words)
      let at = words[start] >>> 8,
        crc = -1,
        last = -1,
        run = 0,
        used = 0
      for (let i = 0; i < size; i++) {
        if (used > out.length - 256) {
          yield out.subarray(0, used)
          used = 0
        }
        const word = words[at]
        const byte = word & 255
        at = word >>> 8
        // Four equal bytes in a row are followed by the number of further ones.
        if (run === 4) {
          for (let k = byte; k; k--) {
            out[used++] = last
            crc = (crc << 8) ^ checksum[(crc >>> 24) ^ last]
          }
          last = -1
          run = 0
          continue
        }
        run = byte === last ? run + 1 : 1
        last = byte
        out[used++] = byte
        crc = (crc << 8) ^ checksum[(crc >>> 24) ^ byte]
      }
      if (~crc !== sum) throw damaged()
      total = ((total << 1) | (total >>> 31)) ^ sum
      yield out.subarray(0, used)
    }
    bits.held -= bits.held % 8
  } while (bits.held || bits.at < bytes.length)
}

// Calls open(name) for every file. It returns a function that takes the content
// in parts and then `null`, or nothing when the file is not wanted.
export function untar(pieces, open) {
  let piece = Buffer.alloc(0)
  const pass = (size, use) => {
    while (size) {
      if (!piece.length) {
        const next = pieces.next()
        if (next.done) throw damaged()
        piece = next.value
        continue
      }
      const part = piece.subarray(0, size)
      piece = piece.subarray(part.length)
      size -= part.length
      use?.(part)
    }
  }
  const take = (size) => {
    const parts = []
    pass(size, (part) => parts.push(Buffer.from(part)))
    return Buffer.concat(parts)
  }
  const text = (bytes) => bytes.toString('utf8').split('\0')[0]

  let long = ''
  for (;;) {
    const head = take(512)
    if (head.every((byte) => !byte)) return
    const size = parseInt(text(head.subarray(124, 136)), 8)
    if (!(size >= 0)) throw damaged()
    const rest = (512 - (size % 512)) % 512
    const kind = String.fromCharCode(head[156])
    // Two ways to announce the name of the next file when it is a long one.
    if (kind === 'L' || kind === 'x') {
      const body = take(size)
      long = kind === 'L' ? text(body) : (/(?:^|\n)\d+ path=([^\n]*)\n/.exec(body.toString('utf8'))?.[1] ?? long)
      pass(rest)
      continue
    }
    const folder = head.toString('latin1', 257, 263) === 'ustar\0' ? text(head.subarray(345, 500)) : ''
    const name = long || (folder && folder + '/') + text(head.subarray(0, 100))
    if (kind !== 'g') long = ''
    const use = kind === '0' || kind === '\0' ? open(name) : undefined
    pass(size, use)
    use?.(null)
    pass(rest)
  }
}

// Take only the files directly inside `folder` of the archive. Their names stay
// plain, so nothing in the archive can choose another place on the disk.
export function unpack(archive, folder, dest) {
  mkdirSync(dest, { recursive: true })
  untar(bunzip2(readFileSync(archive)), (name) => {
    const parts = name.replace(/^\.\//, '').split('/')
    if (parts.length !== 2 || parts[0] !== folder || !/^\w[\w.-]*$/.test(parts[1])) return
    const file = openSync(join(dest, parts[1]), 'w')
    return (part) => {
      if (!part) return closeSync(file)
      for (let done = 0; done < part.length; ) done += writeSync(file, part, done)
    }
  })
}
