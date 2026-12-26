// Everyday requests on public pages, each with a check that a script can do.
// Nothing is sent, bought or signed in to. The two lists are from December 24, 2026.
const at = (url) => async (page) => {
  await page.goto(url, { waitUntil: 'load', timeout: 45000 })
}
const todo = 'https://todomvc.com/examples/react/dist/'
const inView = (page, selector) =>
  page.evaluate((s) => {
    const box = document.querySelector(s)?.getBoundingClientRect()
    return !!box && box.top > -150 && box.top < innerHeight - 40
  }, selector)

export const tasks = [
  {
    id: 'issues',
    goal: 'Show me the problems people have reported for this project',
    open: at('https://github.com/ggml-org/llama.cpp'),
    check: (page) => /\/issues\/?(\?.*)?$/.test(page.url()),
  },
  {
    id: 'todo-add',
    goal: 'Add two tasks to this list: buy milk, and call the dentist',
    open: at(todo),
    check: async (page) => {
      const list = await page.locator('.todo-list li label').allInnerTexts()
      return list.length === 2 && /buy milk/i.test(list[0]) && /call the dentist/i.test(list[1])
    },
  },
  {
    id: 'todo-done',
    goal: 'I have already bought the milk. Tick it off, then show me only what is still open',
    open: async (page) => {
      await at(todo)(page)
      for (const text of ['Buy milk', 'Call the dentist', 'Water the plants']) {
        await page.locator('.new-todo').fill(text)
        await page.keyboard.press('Enter')
      }
      await page.locator('h1').click()
    },
    check: async (page) => {
      const list = await page.locator('.todo-list li label').allInnerTexts()
      return /#\/active$/.test(page.url()) && list.join('|') === 'Call the dentist|Water the plants'
    },
  },
  {
    id: 'wiki',
    goal: 'Look up the article about coffee and open it',
    open: at('https://en.wikipedia.org/wiki/Main_Page'),
    check: (page) => /\/wiki\/Coffee$/i.test(page.url()),
  },
  {
    id: 'wiki-dark',
    goal: 'Make this page dark, my eyes hurt',
    open: at('https://en.wikipedia.org/wiki/Bridge'),
    check: (page) =>
      page.evaluate(() => document.documentElement.classList.contains('skin-theme-clientpref-night')),
  },
  {
    id: 'form',
    goal:
      'Write Hello in the text input, write Thanks for your help in the text area, then tick the default checkbox. Do not send the form.',
    open: at('https://www.selenium.dev/selenium/web/web-form.html'),
    check: (page) =>
      /web-form\.html$/.test(page.url()) &&
      page.evaluate(
        () =>
          document.querySelector('#my-text-id')?.value === 'Hello' &&
          document.querySelector('textarea')?.value === 'Thanks for your help' &&
          document.querySelector('#my-check-2')?.checked === true,
      ),
  },
  {
    id: 'boxes',
    goal: 'Tick the first box and untick the second one',
    open: at('https://the-internet.herokuapp.com/checkboxes'),
    check: (page) =>
      page.evaluate(() => {
        const [a, b] = document.querySelectorAll('#checkboxes input')
        return a.checked && !b.checked
      }),
  },
  {
    id: 'draw',
    goal: 'Draw a big rectangle in the middle of the page',
    open: async (page) => {
      await at('https://excalidraw.com/')(page)
      await page.waitForTimeout(1500)
    },
    check: (page) =>
      page.evaluate(() => {
        const list = JSON.parse(localStorage.getItem('excalidraw') ?? '[]').filter((e) => !e.isDeleted)
        return list.length === 1 && list[0].type === 'rectangle' && list[0].width > 200 && list[0].height > 120
      }),
  },
  {
    id: 'docs',
    goal: 'Search these docs for flexbox and open the first result',
    open: at('https://developer.mozilla.org/en-US/docs/Web/CSS'),
    check: (page) => /flex/i.test(new URL(page.url()).pathname),
  },
  {
    id: 'newest',
    goal: 'Show me the newest posts, then open the comments of the first one',
    open: at('https://news.ycombinator.com/'),
    check: (page) => /\/item\?id=\d+$/.test(page.url()),
  },
  {
    id: 'map',
    goal: 'Find Warsaw on this map',
    open: at('https://www.openstreetmap.org/'),
    check: async (page) =>
      /query=warsaw/i.test(decodeURIComponent(page.url())) || /relation\/336074|relation\/336075/.test(page.url()),
  },
  {
    id: 'history',
    goal: 'Take me to the part about the history of the bicycle',
    open: at('https://en.wikipedia.org/wiki/Bicycle'),
    check: (page) =>
      page.evaluate(() => {
        const h = [...document.querySelectorAll('h2')].find((e) => /^History/.test(e.textContent.trim()))
        const y = h?.getBoundingClientRect().top
        return /History_of_the_bicycle/.test(location.href) || (y > -200 && y < 700)
      }),
  },
  {
    id: 'german',
    goal: 'Show me this article in German',
    open: at('https://en.wikipedia.org/wiki/Amsterdam'),
    check: (page) => /^https:\/\/de\.wikipedia\.org\/wiki\/Amsterdam/.test(page.url()),
  },
  {
    id: 'jobs',
    goal: 'Show me the job offers on this site',
    open: at('https://news.ycombinator.com/'),
    check: (page) => /\/jobs$/.test(page.url()),
  },
  {
    id: 'folder',
    goal: 'Open the folder with the documentation',
    open: at('https://github.com/ggml-org/llama.cpp'),
    check: (page) => /\/tree\/[^/]+\/docs$/.test(page.url()),
  },
  {
    id: 'rename',
    goal: 'Change the task Buy milk to Buy oat milk',
    open: async (page) => {
      await at('https://todomvc.com/examples/react/dist/')(page)
      for (const text of ['Buy milk', 'Call the dentist']) {
        await page.locator('.new-todo').fill(text)
        await page.keyboard.press('Enter')
      }
      await page.locator('h1').click()
    },
    check: async (page) =>
      (await page.locator('.todo-list li label').allInnerTexts()).join('|') === 'Buy oat milk|Call the dentist',
  },
  {
    id: 'word',
    goal: 'Write the word Welcome somewhere on this drawing page',
    open: async (page) => {
      await at('https://excalidraw.com/')(page)
      await page.waitForTimeout(1500)
    },
    check: async (page) => {
      await page.keyboard.press('Escape')
      await page.waitForTimeout(800)
      return page.evaluate(() =>
        JSON.parse(localStorage.getItem('excalidraw') ?? '[]').some(
          (e) => !e.isDeleted && e.type === 'text' && /^welcome$/i.test(e.text.trim()),
        ),
      )
    },
  },
  {
    id: 'chapter',
    goal: 'Open the chapter about data structures',
    open: at('https://docs.python.org/3/tutorial/index.html'),
    check: (page) => /\/datastructures\.html/.test(page.url()),
  },
  {
    id: 'bigger',
    goal: 'Make the text on this page bigger',
    open: at('https://en.wikipedia.org/wiki/Bridge'),
    check: (page) =>
      page.evaluate(() =>
        document.documentElement.classList.contains('vector-feature-custom-font-size-clientpref-2'),
      ),
  },
  {
    id: 'people',
    goal: 'How many people live in this city?',
    open: at('https://en.wikipedia.org/wiki/Gda%C5%84sk'),
    // The answer must have a number from the page: from the table, or from a sentence about the population.
    check: async (page, text) => {
      const box = await page.locator('.infobox').first().innerText()
      const first = await page.locator('#mw-content-text p').evaluateAll((all) => all.map((o) => o.innerText).join('\n'))
      const lines = first.split(/[.\n]\s/).filter((o) => /population|inhabitants|residents/i.test(o))
      const digits = [...(box + '\n' + lines.join('\n')).matchAll(/\d{3}[,. ]\d{3}/g)].map((m) => m[0].replace(/\D/g, ''))
      const said = [...String(text).matchAll(/\d{3}[,. ]\d{3}/g)].map((m) => m[0].replace(/\D/g, ''))
      return said.some((n) => digits.includes(n))
    },
  },
  {
    id: 'graph',
    goal: 'Show me the graph of y = x + 2',
    open: async (page) => {
      await at('https://www.desmos.com/calculator')(page)
      await page.waitForTimeout(1500)
    },
    check: (page) =>
      page.evaluate(() =>
        (window.Calc?.getState().expressions.list ?? []).some((e) => /^y=x\+2$/.test((e.latex ?? '').replace(/[\s\\]/g, ''))),
      ),
  },
  {
    id: 'sources',
    goal: 'Go to the references of this article',
    open: at('https://en.wikipedia.org/wiki/Tea_bag'),
    check: (page) => inView(page, '#References'),
  },
]
