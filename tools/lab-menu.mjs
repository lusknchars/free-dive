// The menu card as a picture (temporary test): node tools/lab-menu.mjs <folder>
import { chromium } from 'playwright-core'
import { start } from './look/serve.mjs'

const [folder] = process.argv.slice(2)
const server = await start()
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 252, height: 232 }, deviceScaleFactor: 2 })
await page.goto(`http://127.0.0.1:${server.address().port}/new/ui/menu.html?lang=en`)
await page.addStyleTag({ content: 'body{background:#030303!important}' })
await page.waitForSelector('#menu [role=menuitem]')
await page.waitForTimeout(1200)
console.log(JSON.stringify(await page.locator('#menu [role=menuitem]').allInnerTexts()))
console.log(JSON.stringify(await page.locator('#menu').boundingBox()))
await page.screenshot({ path: folder + '/menu.png' })
await browser.close()
server.close()
