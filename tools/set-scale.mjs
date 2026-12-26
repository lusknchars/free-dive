// Usage: node tools/set-scale.mjs <width> <height> <percent>
// Gives the display of a throwaway Windows computer another size and scale.
import koffi from 'koffi'

if (!process.env.CI) throw Error('Only for a throwaway computer, with CI=1.')
const [width, height, percent] = process.argv.slice(2).map(Number)
const lib = koffi.load('user32.dll')
const settings = lib.func('int32_t EnumDisplaySettingsW(void *, uint32_t, void *)')
const change = lib.func('int32_t ChangeDisplaySettingsW(void *, uint32_t)')
const mode = Buffer.alloc(220) // DEVMODEW
mode.writeUInt16LE(220, 68)
console.log('RESULT known', settings(null, 0xffffffff, mode), mode.readUInt32LE(172), 'x', mode.readUInt32LE(176))
mode.writeUInt32LE(0x80000 | 0x100000, 72) // only the width and the height
mode.writeUInt32LE(width, 172)
mode.writeUInt32LE(height, 176)
console.log('RESULT size', change(mode, 0))

// The scale has no documented call. The Settings app uses these two numbers, -3 and -4.
const count = lib.func('int32_t GetDisplayConfigBufferSizes(uint32_t, void *, void *)')
const query = lib.func('int32_t QueryDisplayConfig(uint32_t, void *, void *, void *, void *, void *)')
const get = lib.func('int32_t DisplayConfigGetDeviceInfo(void *)')
const set = lib.func('int32_t DisplayConfigSetDeviceInfo(void *)')
const [paths, modes] = [Buffer.alloc(4), Buffer.alloc(4)]
console.log('RESULT displays', count(2, paths, modes), paths.readUInt32LE(), modes.readUInt32LE())
const path = Buffer.alloc(72 * paths.readUInt32LE())
const all = Buffer.alloc(64 * modes.readUInt32LE())
console.log('RESULT query', query(2, paths, path, modes, all, null))
const ask = Buffer.alloc(32)
ask.writeInt32LE(-3, 0)
ask.writeUInt32LE(32, 4)
path.copy(ask, 8, 0, 12)
console.log('RESULT scale now', get(ask), [20, 24, 28].map((at) => ask.readInt32LE(at)).join(' '))
const steps = [100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500]
const wanted = Buffer.alloc(24)
wanted.writeInt32LE(-4, 0)
wanted.writeUInt32LE(24, 4)
path.copy(wanted, 8, 0, 12)
wanted.writeInt32LE(Math.min(steps.indexOf(percent) + ask.readInt32LE(20), ask.readInt32LE(28)), 20)
console.log('RESULT scale set', set(wanted))
console.log('RESULT scale after', get(ask), [20, 24, 28].map((at) => ask.readInt32LE(at)).join(' '))
