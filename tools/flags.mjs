// Which keys does a new pointer event hold down, before and after a shortcut? (lab only)
import { createRequire } from 'node:module'
if (process.env.CI !== '1' && process.env.CI !== 'true') throw Error('Only on a throwaway computer, with CI=1.')
const koffi = createRequire(import.meta.url)('koffi')
const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics')
const point = koffi.struct({ x: 'double', y: 'double' })
const mouse = cg.func('CGEventCreateMouseEvent', 'void *', ['void *', 'uint32_t', point, 'uint32_t'])
const keyboard = cg.func('void *CGEventCreateKeyboardEvent(void *, uint16_t, bool)')
const setFlags = cg.func('void CGEventSetFlags(void *, uint64_t)')
const getFlags = cg.func('uint64_t CGEventGetFlags(void *)')
const post = cg.func('void CGEventPost(uint32_t, void *)')
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const source = cg.func('void *CGEventSourceCreate(int)')(-1)
const now = () => '0x' + getFlags(mouse(source, 1, { x: 5, y: 5 }, 0)).toString(16)
const key = (code, flags) => {
  for (const down of [true, false]) {
    const e = keyboard(source, code, down)
    setFlags(e, flags)
    post(1, e)
  }
}
const say = (what) => console.log('FLAGS', what, now())
say('fresh')
key(105, 1 << 20) // Command+F13 does nothing
say('right after Command+F13')
await sleep(500)
say('half a second later')
await sleep(3000)
say('3.5 seconds later')
key(105, 0)
say('after F13 alone')
key(105, 1 << 17)
say('after Shift+F13')
