// The checks begin in the practice window, not in the floating pill.
process.env.FREEDIVE_START ??= 'window'

// Keep test launches in the practice canvas until the caller explicitly
// configures a disposable desktop. Language changes can reload the renderer.
export async function openPractice(page) {
  await page.waitForSelector('body[data-ready=yes]')
  const launch = page.locator('#launchPractice')
  if (await launch.isVisible()) await launch.click()
  await page.locator('#prompt').waitFor({ state: 'visible' })
}

// Chooses the language in the settings, as a person does. The page then starts again.
export async function chooseLanguage(page, lang) {
  if (await page.locator('#settings').isHidden()) await page.locator('#config').click()
  await page.locator('#language').selectOption(lang.startsWith('zh') ? 'zh' : 'en', { noWaitAfter: true })
  await page.waitForSelector(`html[lang="${lang}"] body[data-ready=yes]`)
}
