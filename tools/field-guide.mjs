import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

export async function fieldGuide(zh) {
  // Static reading material, without search, form fields or input handlers.
  // The familiar landscape comes from the practice canvas.
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../ui/art.mjs', import.meta.url))],
    bundle: true,
    format: 'esm',
    charset: 'utf8',
    write: false,
  })
  const art = outputFiles[0].text
  const font = await readFile(new URL('../ui/fonts/inter.woff2', import.meta.url), 'base64')
  const slides = zh
    ? [
        ['sea', '01', '蓝湖栈道', '港口台阶', '07:30', '沿着湖边栈道，慢慢走到水边。'],
        ['forest', '02', '杉林山口', '北门', '11:00', '循着溪水，穿过古老的杉树林。'],
        ['dusk', '03', '日落山脊', '西门', '17:40', '在山脊上，看夕阳落入山谷。'],
      ]
    : [
        ['sea', '01', 'Blue Lake', 'Harbour steps', '07:30', 'A leisurely walk along the water’s edge.'],
        ['forest', '02', 'Cedar Pass', 'North gate', '11:00', 'Follow the stream through the old forest.'],
        ['dusk', '03', 'Sunset Ridge', 'West gate', '17:40', 'Watch the last light fall across the valley.'],
      ]
  return `<!doctype html><html lang="${zh ? 'zh-CN' : 'en'}"><meta charset=utf-8><meta name="google" content="notranslate"><title>${zh ? '徒步手册 · ' : ''}Field Guide</title>
<style>
@font-face{font-family:Inter;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900}
*{box-sizing:border-box} html{color-scheme:dark} body{margin:0;background:#030303;color:#ebebeb;font-family:Inter,-apple-system,'Segoe UI','PingFang SC','Microsoft YaHei','Noto Sans CJK SC',Arial,sans-serif;-webkit-font-smoothing:antialiased}
section{height:100vh;display:grid;grid-template-columns:44% 56%;align-items:center}
article{padding:0 0 0 5vw}
section:last-of-type{height:calc(100vh + 150px)}
section:last-of-type div.card{height:calc(100% - 48px)}
small{display:block;color:#8a8a8a;font-size:15px;font-weight:500;letter-spacing:2px}
h1{margin:22px 0;font-size:5vw;line-height:1.05;font-weight:500;letter-spacing:-.035em}
p{font-size:21px;line-height:1.45;width:85%;color:#d0d0d0;margin:0}
dl{display:flex;margin:9vh 0 0;gap:5vw}
dt{font-size:13px;color:#8a8a8a;font-weight:500;letter-spacing:1.2px}
dd{margin:10px 0 0;font-size:27px;font-weight:500;letter-spacing:-.02em}
.card{position:relative;height:calc(100vh - 48px);margin-right:24px;border-radius:72px;overflow:hidden;background:#1c1c1c;box-shadow:0 0 0 1px #262626}
canvas{display:block;width:100%;height:100%}
</style>
${slides
  .map(
    ([color, n, title, place, time, copy]) => `<section><article>
<small>${zh ? '徒步手册' : 'FIELD GUIDE'}　 /　 ${n}</small><h1>${title}</h1><p>${copy}</p>
<dl><div><dt>${zh ? '集合地点' : 'MEET AT'}</dt><dd>${place}</dd></div><div><dt>${zh ? '出发时间' : 'START'}</dt><dd>${time}</dd></div></dl>
</article><div class="card"><canvas id="${color}"></canvas></div></section>`,
  )
  .join('')}
<script type=module>${art}
// Drawn again for a new size, so the squares stay square.
const seen=new ResizeObserver(all=>all.forEach(e=>paint(e.target,e.target.id)))
for(const c of document.querySelectorAll('canvas'))seen.observe(c)
</script></html>`
}
