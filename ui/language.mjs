import { english } from './words.mjs'

// English on every computer. Chinese only after the user has chosen it in the settings.
const requested = new URLSearchParams(location.search).get('lang') || localStorage.getItem('speaks') || 'en'
export const en = !requested.toLowerCase().startsWith('zh')

const setupErrors = {
  'Choose a provider.': '请选择服务商',
  'Enter a valid API key.': '请输入有效的 API 密钥',
  'Enter a valid model ID.': '请检查模型名称',
  'Use an HTTPS base URL or local HTTP.': '请使用 HTTPS 服务地址。HTTP 仅限本机。',
  'Secure storage is unavailable.': '系统加密存储不可用',
  'Could not update the saved connection.': '无法更新已保存的连接',
}

export function connectionMessage(message) {
  return en ? t(message) : (setupErrors[message] ?? message)
}

export const t = (text) => (en ? english(text) : text)

export function localize() {
  document.documentElement.lang = en ? 'en' : 'zh-CN'
  if (en) {
    const it = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (it.nextNode()) {
      const node = it.currentNode,
        key = node.nodeValue.trim()
      if (key) node.nodeValue = node.nodeValue.replace(key, t(key))
    }
    for (const attr of ['title', 'placeholder', 'aria-label', 'data-prompt']) {
      for (const el of document.querySelectorAll('[' + attr + ']'))
        el.setAttribute(attr, t(el.getAttribute(attr)))
    }
  }
  const language = document.getElementById('language')
  language.value = en ? 'en' : 'zh'
  language.onchange = () => {
    localStorage.setItem('speaks', language.value)
    if (window.sky) {
      window.sky.call('reloadLanguage')
      return
    }
    const url = new URL(location.href)
    if (url.searchParams.has('lang')) {
      url.searchParams.set('lang', language.value)
      location.replace(url)
    } else location.reload()
  }
}
