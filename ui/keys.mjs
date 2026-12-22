// The service an API key belongs to, told by its shape alone. Null when the
// shape is not clear: the start card then asks, and no service gets to see a
// key that may belong to another one.
export function serviceOf(key) {
  const text = key.trim()
  if (text.startsWith('sk-ant-')) return 'anthropic'
  if (text.startsWith('sk-or-')) return 'openrouter'
  if (/^AIza[\w-]{30,}$/.test(text)) return 'gemini'
  if (/^sk-(?:proj|svcacct|admin)-/.test(text) || (text.startsWith('sk-') && text.includes('T3BlbkFJ'))) return 'openai'
  if (/^sk-[0-9a-f]{32}$/.test(text)) return 'deepseek'
  return null
}

const HOSTS = {
  'api.anthropic.com': 'Anthropic',
  'api.deepseek.com': 'DeepSeek',
  'api.openai.com': 'OpenAI',
  'generativelanguage.googleapis.com': 'Google Gemini',
  'openrouter.ai': 'OpenRouter',
}

// Who is behind an address: the name of a service everybody knows, else the
// address itself, so nobody else can look like one of them.
export function serviceAt(endpoint) {
  try {
    const { host, protocol } = new URL(endpoint)
    return (protocol === 'https:' && HOSTS[host]) || host
  } catch {
    return endpoint
  }
}
