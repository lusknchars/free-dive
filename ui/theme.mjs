import { t } from './language.mjs'
import { icons } from './icons.mjs'

// Light or dark. The computer decides until somebody presses the button. A
// press that leads back to what the computer shows hands the choice back to it.
const computer = matchMedia('(prefers-color-scheme: dark)')
const page = document.documentElement

export function theme(button) {
  const wanted = () => (computer.matches ? 'dark' : 'light')
  const other = () => ((page.dataset.mode || wanted()) === 'dark' ? 'light' : 'dark')
  const label = () => {
    button.title = t(other() === 'dark' ? '深色模式' : '浅色模式')
    button.firstElementChild.dataset.icon = other() === 'dark' ? 'moon' : 'sun'
    icons(button)
  }
  const choose = (mode) => {
    if (mode === 'dark' || mode === 'light') page.dataset.mode = mode
    label()
  }
  button.onclick = () => {
    const mode = other()
    if (mode === wanted()) localStorage.removeItem('theme')
    else localStorage.setItem('theme', mode)
    delete page.dataset.mode
    choose(localStorage.getItem('theme'))
  }
  computer.addEventListener('change', label)
  choose(localStorage.getItem('theme'))
}
