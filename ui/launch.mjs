import { en, t, connectionMessage } from './language.mjs'

const $ = (id) => document.getElementById(id)

// Services offered on the start screen, grouped by where the AI runs.
const CLOUD = ['deepseek', 'openai', 'anthropic', 'gemini', 'openrouter', 'proxy']
const LOCAL = ['ollama', 'lmstudio']
export const DEFAULT_MODELS = {
  openai: 'gpt-5-mini',
  anthropic: 'claude-sonnet-4-5',
  gemini: 'gemini-3.8-flash',
  openrouter: 'anthropic/claude-sonnet-4.5',
  ollama: 'qwen2.5vl',
  lmstudio: 'qwen2.5-vl-7b-instruct',
  proxy: 'deepseek-v4.1-flash',
}
export const LOCAL_URLS = { ollama: 'http://127.0.0.1:11434/v1', lmstudio: 'http://127.0.0.1:1234/v1' }
export const NAMES = {
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  gemini: 'Google Gemini',
  openrouter: 'OpenRouter',
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
}
// The saved model slot each service becomes. Everything else is a chat slot.
const SLOTS = { deepseek: 'deepseek', openai: 'primary', proxy: 'primary', anthropic: 'anthropic' }
export const PROBLEMS = {
  access: '请核对密钥和模型访问权限。',
  quota: '请检查余额、配额和请求频率，稍后重试。',
  service: '服务暂不可用，请稍后重试。',
  model: '请求未通过，请核对主模型和接口地址。',
  invalid: '服务未返回有效回复，请核对接口兼容性和模型。',
  timeout: '连接超时，请检查网络后重试。',
  network: '无法连接，请检查网络和服务地址。',
  busy: '请等待上一次测试完成。',
}

export function preferredBrain() {
  return localStorage.getItem('brain') === 'dual' ? 'dual' : 'single'
}

export function dualDisclosure(fast) {
  if (!fast) return t('同一模型独立核对点击位置，共用密钥，可能额外计费。')
  const name = [fast.name, fast.model].filter(Boolean).join(' · ')
  const notice = en
    ? `${name} (${fast.endpoint}) also receives screenshots and speech transcripts to check actions.`
    : `快脑 ${name}（${fast.endpoint}）也会收到截图和语音转写，用于核对指令和动作。`
  return fast.endpoint?.startsWith('http:') ? notice + ' ' + t('当前连接使用明文 HTTP。') : notice
}

// Ask a service which models it offers and fill a <datalist>. Only constant
// codes come back from the main process, never a server reply.
export async function findModels(call, draft, { list, note, input }) {
  const local = LOCAL.includes(draft.provider)
  note.hidden = false
  note.dataset.error = 'no'
  note.textContent = t('正在查找模型…')
  let result
  try {
    result = await call('listModels', draft)
  } catch (e) {
    result = { message: e.message }
  }
  list.replaceChildren()
  if (Array.isArray(result?.models)) {
    for (const id of result.models) list.append(new Option(id, id))
    note.textContent = result.models.length
      ? en
        ? `Found ${result.models.length} models. Click the box to pick one.`
        : `找到 ${result.models.length} 个模型。点击输入框即可选择。`
      : t('没有找到模型。')
    if (result.models.length && !result.models.includes(input.value.trim())) {
      const preferred = result.models.find((id) => /vl|vision|gemini|claude|gpt-[45]|llava|gemma3|qwen3/i.test(id))
      input.value = preferred || result.models[0]
    }
    if (result.models.length) input.focus()
    return
  }
  note.dataset.error = 'yes'
  note.textContent =
    result?.message
      ? connectionMessage(result.message)
      : local && ['network', 'timeout'].includes(result)
        ? t('无法连接本机模型服务。请先打开 Ollama 或 LM Studio。')
        : t(PROBLEMS[result] ?? PROBLEMS.network)
}

// Keep setup separate from the active desktop. Editing the draft, unlocking
// a key and installing speech must never open a mic or start screen sharing.
export function createLaunch({ call, connected, settings, practice, agents, onlyRisky }) {
  let caps,
    brain,
    path = localStorage.getItem('launchPath') === 'none' ? 'none' : null,
    editing = false,
    busy = false

  function setBrain(value) {
    brain = value
    const dual = value === 'dual'
    $('brainSingle').setAttribute('aria-pressed', String(!dual))
    $('brainDual').setAttribute('aria-pressed', String(dual))
    $('brainHint').textContent = dual ? dualDisclosure(caps?.fastDecider) : t('一个视觉模型直接定位目标，响应更快。')
  }
  $('brainSingle').onclick = () => setBrain('single')
  $('brainDual').onclick = () => setBrain('dual')

  // Show only the services that match the chosen path, with sensible defaults.
  function setProvider(provider) {
    const select = $('launchProvider')
    for (const option of select.options) option.hidden = !(path === 'computer' ? LOCAL : CLOUD).includes(option.value)
    select.value = provider
    const local = LOCAL.includes(provider)
    $('launchModelId').value = provider === 'proxy' ? '' : DEFAULT_MODELS[provider] || ''
    $('launchModelId').placeholder = provider === 'proxy' ? t('模型名称') : ''
    $('launchBase').value = ''
    $('launchModels').replaceChildren()
    $('launchFindNote').hidden = true
    $('launchKey').value = local ? '' : $('launchKey').value
    $('launchLocalHint').replaceChildren()
    if (local) {
      const command = document.createElement('code')
      command.textContent = provider === 'ollama' ? 'ollama pull ' + DEFAULT_MODELS.ollama : DEFAULT_MODELS.lmstudio
      // The key row is hidden for local apps, so the download link lives here.
      const download = document.createElement('button')
      download.type = 'button'
      download.className = 'link'
      download.textContent = (en ? 'Get ' : '下载 ') + NAMES[provider]
      download.onclick = () => call('openHelp', provider).catch(() => {})
      $('launchLocalHint').append(
        en
          ? provider === 'ollama'
            ? 'Install Ollama and keep it open, then get a model that can see images: '
            : 'Open LM Studio, load a model that can see images and start its server, for example '
          : provider === 'ollama'
            ? '安装并打开 Ollama，然后下载一个能看图的模型：'
            : '打开 LM Studio，加载一个能看图的模型并启动服务，例如 ',
        command,
        ' ',
        download,
      )
    }
  }
  $('launchProvider').onchange = () => {
    setProvider($('launchProvider').value)
    $('launchError').hidden = true
    update()
  }

  function setPath(next) {
    path = next
    for (const id of ['pathCloud', 'pathComputer', 'pathNone'])
      $(id).setAttribute('aria-pressed', String($(id).dataset.path === path))
    const provider = $('launchProvider').value
    if (path === 'computer' && !LOCAL.includes(provider)) setProvider('ollama')
    else if (path === 'cloud' && !CLOUD.includes(provider)) setProvider('deepseek')
    else setProvider(provider)
  }
  for (const id of ['pathCloud', 'pathComputer', 'pathNone'])
    $(id).onclick = () => {
      const chosen = $(id).dataset.path
      // Picking the other kind of AI means setting up a new connection.
      if (chosen !== 'none' && ready()) editing = chosen !== savedPath()
      if (chosen !== path) setPath(chosen)
      $('launchError').hidden = true
      update()
    }

  const ready = () =>
    !!caps?.defaultVisionSlot && caps.connection.source !== 'locked' && !caps.connection.unreadable
  const savedPath = () => (caps.defaultVisionSlot === 'chat' && caps.chat?.local ? 'computer' : 'cloud')

  // Where the current or drafted connection sends screen images.
  function recipient(form, slot) {
    if (form) {
      const provider = $('launchProvider').value
      if (provider === 'proxy') {
        try {
          return new URL($('launchBase').value.trim()).host || t('该服务')
        } catch {
          return t('该服务')
        }
      }
      if (LOCAL.includes(provider))
        return NAMES[provider] + ' (' + new URL(LOCAL_URLS[provider]).host + ')'
      return NAMES[provider]
    }
    if (slot === 'deepseek') return 'DeepSeek'
    const model = slot === 'primary' ? caps : caps[slot]
    return ['primary', 'alternate'].includes(slot) ? caps.endpoint : model?.endpoint
  }

  function formComplete() {
    const provider = $('launchProvider').value
    const local = LOCAL.includes(provider)
    if (!local && !$('launchKey').value.trim()) return false
    if (provider !== 'deepseek' && !$('launchModelId').value.trim()) return false
    if (provider === 'proxy' && !$('launchBase').value.trim()) return false
    return true
  }

  function update(voiceState) {
    if (!caps) return
    const slot = caps.defaultVisionSlot
    const { source, canPersist } = caps.connection
    const locked = source === 'locked'
    const connectedNow = ready()
    // Show the saved connection under the kind of AI it is.
    if (!path || (connectedNow && !editing && path !== 'none' && path !== savedPath())) setPath(savedPath())
    const offline = path === 'none'
    const form = !offline && !locked && (editing || !connectedNow)
    const provider = $('launchProvider').value
    const local = LOCAL.includes(provider)
    $('launchOffline').hidden = !offline
    $('launchCredentials').hidden = !form
    $('launchBaseLabel').hidden = $('launchBase').hidden = provider !== 'proxy'
    $('launchKeyRow').hidden = local
    $('launchModelRow').hidden = provider === 'deepseek'
    $('launchHelp').hidden = provider === 'proxy'
    $('launchLocalHint').hidden = !local
    $('rememberRow').hidden = !canPersist
    if (caps.platform === 'darwin')
      $('rememberRow').title = $('launchUnlock').title = t('保存或解锁可能需要允许访问钥匙串。')
    $('launchConnected').hidden = offline || (form && !editing)
    $('launchReady').hidden = !connectedNow
    $('launchUnlock').hidden = !locked
    $('launchChange').hidden = locked
    $('launchUsingLabel').hidden = !connectedNow
    const model = slot === 'primary' ? caps : caps[slot]
    $('launchModel').textContent = locked
      ? t('连接已锁定')
      : connectedNow
        ? slot === 'deepseek'
          ? t('DeepSeek 视觉')
          : model.model
        : t('请在更多设置中选择视觉模型')
    const ai = !offline && (form || connectedNow)
    $('brainSingle').parentElement.hidden = $('brainHint').hidden = offline
    const to = ai ? recipient(form, slot) : ''
    $('launchDisclosure').hidden = !offline && !ai
    $('launchDisclosure').textContent = offline
      ? en
        ? `Nothing leaves this computer. ${onlyRisky() ? 'Risky steps' : 'Clicks'} ask you first. Press Esc twice to exit.`
        : `所有内容都留在本机。${onlyRisky() ? '有风险的步骤' : '点击'}前会先问你。双按 Esc 退出。`
      : en
        ? `Audio stays local. ${to} receives partial transcripts, commands, recent actions and main screen images.` +
          (form && local ? '' : ' API fees may apply.') +
          ` Steps can run as you speak. Approve ${onlyRisky() ? 'risky ones' : 'clicks'}. Press Esc twice to exit.`
        : `语音在本机识别。${to} 接收转写片段、指令、近期操作和主屏截图${form && local ? '' : '，可能计费'}。边说边执行，${onlyRisky() ? '有风险的步骤' : '点击'}需确认。双按 Esc 退出。`
    const endpoint = form ? (provider === 'proxy' ? $('launchBase').value.trim() : '') : to
    if (ai && endpoint?.startsWith('http:')) $('launchDisclosure').textContent += t('当前连接使用明文 HTTP。')
    $('launchPrelocateRow').hidden = offline || (form ? provider !== 'deepseek' : slot !== 'deepseek' || !connectedNow)
    $('launchStartLabel').textContent = offline ? t('开始使用内置指令') : t('允许截图并开启桌面控制')
    $('launchStart').disabled = busy || (!offline && (form ? !formComplete() : !connectedNow))
    for (const id of [
      'pathCloud',
      'pathComputer',
      'pathNone',
      'launchProvider',
      'launchBase',
      'launchKey',
      'launchModelId',
      'launchFind',
      'launchPersist',
      'launchUnlock',
      'launchChange',
      'brainSingle',
      'brainDual',
      'launchPrelocate',
      'launchSettings',
      'launchPractice',
      'launchAgents',
    ])
      $(id).disabled = busy
    $('launchChange').textContent = editing ? t('取消') : t('换一个')
    $('launchPractice').hidden = !!caps.pillFirst
    if (!voiceState) return
    const loading = voiceState === 'loading'
    const failed = voiceState === 'failed'
    $('launchVoice').hidden = caps.voice || loading || !caps.canInstallVoice
    $('launchVoice').textContent = failed ? t('重新下载') : (en ? 'Download' : t('下载语音包')) + ' · 134 MB'
    $('launchVoice').title = t('从 GitHub 下载，仅用文字可跳过')
    $('launchVoiceState').hidden = !$('launchVoice').hidden && !failed
    $('launchVoiceState').textContent = t(
      caps.voice ? '已就绪' : loading ? '正在下载并校验语音包…' : failed ? '下载失败' : '请检查语音包路径',
    )
    $('launchVoiceState').dataset.ready = String(!!caps.voice)
  }

  function show(visible) {
    document.body.classList.toggle('starting', visible)
    $('launchSettings').hidden = $('launch').hidden = !visible
    $('home').hidden = visible
    $('launchKey').value = ''
    $('launchPersist').checked = $('launchPrelocate').checked = false
    $('launchError').hidden = true
    editing = false
    if (visible) {
      setBrain(preferredBrain())
      update()
      $('launch').scrollTop = 0
    }
  }

  function draft() {
    const provider = $('launchProvider').value
    const local = LOCAL.includes(provider)
    const data = { provider, token: local ? '' : $('launchKey').value.trim(), persist: $('launchPersist').checked }
    if (provider !== 'deepseek') data.model = $('launchModelId').value.trim()
    if (provider === 'proxy') data.baseUrl = $('launchBase').value.trim()
    if (local) data.baseUrl = LOCAL_URLS[provider]
    return data
  }

  async function begin(unlock) {
    if (busy) return
    busy = true
    const prelocate = $('launchPrelocate').checked
    $('launchError').hidden = true
    update()
    try {
      localStorage.removeItem('own')
      if (path === 'none' && !unlock) {
        localStorage.setItem('launchPath', 'none')
        await call('configure', {
          desktop: true,
          mode: 'local',
          region: null,
          speed: 'fast',
          quick: true,
          localOcr: true,
          guide: false,
        })
        return
      }
      localStorage.removeItem('launchPath')
      if (unlock || !$('launchCredentials').hidden) {
        const provider = $('launchProvider').value
        const next = unlock ? await call('unlockConnection') : await call('saveConnection', draft())
        $('launchKey').value = ''
        editing = false
        connected(next)
        // Unlocking can reveal a different endpoint. Get fresh consent, and
        // also when the saved service is not the one this screen described.
        if (unlock || next.defaultVisionSlot !== (SLOTS[provider] || 'chat')) return
      }
      const modelSlot = caps.defaultVisionSlot
      if (!modelSlot) return
      await call('configure', {
        desktop: true,
        mode: 'vision',
        modelSlot,
        brain,
        region: null,
        speed: 'fast',
        incremental: true,
        continuous: true,
        prelocate: modelSlot === 'deepseek' && prelocate,
        quick: true,
      })
    } catch (e) {
      $('launchError').textContent = connectionMessage(e.message)
      $('launchError').hidden = false
    } finally {
      busy = false
      update()
    }
  }
  for (const id of ['launchKey', 'launchModelId', 'launchBase'])
    $(id).oninput = () => {
      $('launchError').hidden = true
      update()
    }
  $('launchFind').onclick = async () => {
    if (busy) return
    const { provider, token, baseUrl } = draft()
    $('launchFind').disabled = true
    try {
      await findModels(
        call,
        { provider, token, baseUrl },
        { list: $('launchModels'), note: $('launchFindNote'), input: $('launchModelId') },
      )
    } finally {
      $('launchFind').disabled = busy
      update()
    }
  }
  $('launchHelp').onclick = () => call('openHelp', $('launchProvider').value).catch(() => {})
  $('launchChange').onclick = () => {
    editing = !editing
    $('launchKey').value = ''
    $('launchError').hidden = true
    update()
    if (editing) $('launchProvider').focus()
  }
  $('launchUnlock').onclick = () => begin(true)
  $('launchStart').onclick = () => begin(false)
  $('launchPractice').onclick = () => {
    show(false)
    practice()
  }
  $('launchAgents').onclick = () => agents()
  $('launchSettings').onclick = () => {
    $('launchKey').value = ''
    $('launchPrelocate').checked = false
    update()
    settings($('launchReady').hidden ? null : caps.defaultVisionSlot, brain)
  }
  return {
    show,
    refresh(next, voiceState) {
      if (caps !== next) $('launchPrelocate').checked = false
      caps = next
      update(voiceState)
    },
  }
}
