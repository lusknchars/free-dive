// The small card above the pill: speech, AI apps, the free AI of this computer
// and one field for a key.
// Nothing in it has to be filled in, and it always says what would leave the
// computer before a button makes that happen.
import { en, t, connectionMessage } from './language.mjs'
import { icons } from './icons.mjs'
import { serviceAt, serviceOf } from './keys.mjs'
import { DEFAULT_MODELS, NAMES, PROBLEMS, dualDisclosure, preferredBrain } from './launch.mjs'

const $ = (id) => document.getElementById(id)

export const AGENT_NAMES = {
  claudeCode: 'Claude Code',
  claudeDesktop: 'Claude Desktop',
  cursor: 'Cursor',
  codex: 'ChatGPT & Codex',
  vscode: 'VS Code',
  gemini: 'Gemini CLI',
  lmstudio: 'LM Studio',
}

/** One button for every AI app on this computer. A tick shows where FreeDive is in it. */
export const agentButtons = ({ apps = {}, added = {} }, busy, plug) =>
  Object.keys(AGENT_NAMES)
    .filter((app) => apps[app])
    .map((app) => {
      const button = document.createElement('button')
      const icon = document.createElement('i')
      icon.dataset.icon = added[app] ? 'check' : 'plus'
      button.type = 'button'
      button.dataset.app = app
      button.disabled = busy
      button.setAttribute('aria-pressed', String(!!added[app]))
      button.append(icon, AGENT_NAMES[app])
      button.onclick = () => plug(app)
      return button
    })

/** What a click on one of them has done. */
export function agentMessage(app, code) {
  const name = AGENT_NAMES[app]
  const done = en
    ? `${name} can use FreeDive now. Restart it if it is open.`
    : `${name} 现在可以使用 FreeDive。如果它已打开，请重启它。`
  const messages = {
    added: done,
    updated: done,
    opened: en ? `Confirm in ${name}. Then it can use FreeDive.` : `请在 ${name} 中确认，然后就能使用 FreeDive。`,
    copied: en ? 'Copied. Paste it into a terminal and press Enter.' : t('已复制。粘贴到终端并按回车。'),
    missing: en ? `${name} was not found on this computer.` : `这台电脑上没有找到 ${name}。`,
    unreadable: en
      ? `The settings of ${name} could not be read, so nothing was changed. Use “Other app” and paste it there.`
      : `无法读取 ${name} 的设置，没有做任何更改。请点“其他应用”后手动粘贴。`,
  }
  return {
    text: messages[code] ?? messages.unreadable,
    error: !['added', 'updated', 'opened', 'copied'].includes(code),
  }
}

// Why this computer cannot run the free AI, and what can go wrong with it.
const OWN_NOTES = {
  intelMac: '需要 Apple 芯片的 Mac 和 Apple 芯片版 FreeDive。',
  oldMac: '需要 macOS 13.3 或更高版本。',
  system: '这台电脑还没有可用的版本。',
  memory: '需要约 12 GB 内存。',
  network: '下载中断，请检查网络。可以从中断处继续。',
  damaged: '有一个文件已损坏，已将其删除。请重新下载。',
  runtime: 'Windows 需要先安装 Microsoft Visual C++ 运行库。',
  start: '它无法在这台电脑上启动。',
  slow: '这台电脑没有它能使用的显卡，运行会太慢。',
}
const gigabytes = (bytes) => (bytes / 1e9).toFixed(1)
// The graphics chip looks at the pictures. Every Mac with an Apple chip has a fast one.
export const lookTime = ({ platform }) =>
  platform === 'darwin' ? '每看一次屏幕需要几秒钟。' : '没有较强的显卡时，每看一次屏幕需要一分钟或更久。'
// A service on the internet, or a server of the user's own. The free AI is neither.
const connectedTo = (cfg) => cfg.mode === 'vision' && cfg.modelSlot !== 'own'

function say(id, text, error = false) {
  $(id).textContent = text
  $(id).hidden = !text
  $(id).dataset.error = error ? 'yes' : 'no'
}

export function createHub(options) {
  const { call, state, changed, connected, install, settings, setup, approveLists, workAlone, handsFree } = options
  const card = $('hub')
  let agents = null // What the main process knows about the AI apps.
  let editing = false // The field for a key is open.
  let busy = false
  let usesLists = false
  let sure = false // The first click on “Remove” only asks.
  // Someone who knows the large window of older versions hears that this is all.
  let moved = false

  // --- Speech ---

  function showVoice({ caps, voiceState }) {
    const loading = voiceState === 'loading'
    const failed = voiceState === 'failed'
    $('hubVoice').hidden = !!caps.voice
    $('hubVoiceGet').hidden = loading || !caps.canInstallVoice
    $('hubVoiceGet').textContent = failed ? t('重新下载') : (en ? 'Download' : '下载') + ' · 134 MB'
    say(
      'hubVoiceNote',
      loading
        ? t('正在下载并校验语音包…')
        : failed
          ? t('下载失败')
          : caps.canInstallVoice
            ? t('直接说，不用打字。语音只在本机识别。')
            : t('请检查语音包路径'),
      failed,
    )
  }

  // --- AI apps ---

  function showApps() {
    $('hubApps').replaceChildren(...agentButtons(agents ?? {}, busy, plug))
    icons($('hubApps'))
  }
  async function loadApps() {
    try {
      agents = await call('agents')
    } catch {
      agents = null // The button for other apps still works.
    }
    showApps()
  }
  async function plug(app) {
    if (busy) return
    busy = true
    showApps()
    try {
      const { text, error } = agentMessage(app, await call('addAgent', app))
      say('hubAppNote', text, error)
    } catch (e) {
      say('hubAppNote', connectionMessage(e.message), true)
    } finally {
      busy = false
      await loadApps()
    }
  }
  $('hubCopy').onclick = async () => {
    try {
      if (!agents?.enabled && !agents?.managed) agents = await call('setAgents', true)
      const copied = await call('copyAgent', 'json')
      say('hubAppNote', copied ? t('已复制。粘贴到任何 AI 应用的 MCP 设置中。') : t('无法复制，请在全部设置中手动复制。'), !copied)
      showApps()
    } catch (e) {
      say('hubAppNote', connectionMessage(e.message), true)
    }
  }

  // --- The free AI of this computer ---

  function showOwn({ caps, cfg }) {
    const own = caps.ownAi
    $('hubOwn').hidden = !own
    if (!own) return
    const { done, total, ready, gap, loading, checking, problem } = own
    const never = !!gap && gap !== 'disk'
    const on = cfg.mode === 'vision' && !connectedTo(cfg)
    const part = !ready && done > 0
    const get = $('hubOwnGet')
    get.hidden = never
    get.disabled = busy
    get.classList.toggle('calm', on || loading)
    get.textContent = on
      ? t('停用')
      : ready
        ? t('使用')
        : loading
          ? t('停止下载')
          : part
            ? t('继续下载')
            : (en ? 'Download' : '下载') + ` · ${gigabytes(total)} GB`
    $('hubOwnLoad').hidden = never || !(loading || part)
    $('hubOwnBar').value = total ? done / total : 0
    $('hubOwnDone').textContent = checking ? t('正在校验…') : `${gigabytes(done)} / ${gigabytes(total)} GB`
    const room = gigabytes(total - done + 2 ** 30)
    const lines = on
      ? ['已启用。', lookTime(caps), '它可能出错，请检查结果。', '所有内容都留在本机。']
      : ['听懂你自己的说法，一步步完成。', '免费、无需账号、可离线。', '所有内容都留在本机。', lookTime(caps)]
    const note = never
      ? t(OWN_NOTES[gap])
      : loading
        ? t('准备好后会自动启用。你可以继续使用 FreeDive。')
        : gap || problem === 'disk'
          ? en
            ? `Needs ${room} GB of free space on the disk.`
            : `磁盘需要 ${room} GB 可用空间。`
          : problem
            ? t(OWN_NOTES[problem])
            : lines.map(t).join(en ? ' ' : '')
    say('hubOwnNote', note, !loading && !never && !!problem)
    $('hubOwnHelp').hidden = loading || problem !== 'runtime'
    $('hubOwnRemove').hidden = loading || !done
    $('hubOwnRemove').disabled = busy
    $('hubOwnRemove').textContent = sure
      ? t('再次点击即可删除')
      : en
        ? `Remove it (frees ${gigabytes(done)} GB)`
        : `删除（释放 ${gigabytes(done)} GB）`
  }
  const useOwn = (on) => work(() => call('useOwn', on), on)
  $('hubOwnGet').onclick = () => {
    const { caps, cfg } = state()
    const { ready, loading } = caps.ownAi
    sure = false
    if (ready) return useOwn(cfg.mode !== 'vision' || connectedTo(cfg))
    say('hubOwnError', '')
    call(loading ? 'stopOwn' : 'installOwn').catch((e) => say('hubOwnError', t(e.message), true))
  }
  $('hubOwnRemove').onclick = () => {
    sure = !sure
    if (sure) return refresh()
    work(() => call('removeOwn'), false)
  }
  $('hubOwnHelp').onclick = () => call('openHelp', 'runtime').catch(() => {})

  // --- The model ---

  // Who gets the words and pictures: the service in use, the saved one, or
  // the one whose key is in the field.
  function recipient({ caps, cfg }) {
    if (editing) {
      const service = serviceOf($('hubKey').value) ?? $('hubService').value
      return { to: NAMES[service] }
    }
    const slot = connectedTo(cfg) ? cfg.modelSlot : caps.defaultVisionSlot
    const profile = slot === 'primary' ? caps : caps[slot]
    const endpoint = slot === 'alternate' ? caps.endpoint : profile?.endpoint
    return {
      name: slot === 'deepseek' ? t('DeepSeek 视觉') : profile?.model,
      to: endpoint && serviceAt(endpoint),
      local: !!profile?.local,
      plain: !!endpoint?.startsWith('http:') && !profile?.local,
    }
  }
  function consent({ caps, cfg }, who) {
    if (who.local) return t('所有内容都留在本机。')
    const parts = [
      en
        ? `${who.to} gets your words and pictures of the main screen, and may charge you.`
        : `${who.to} 会收到你的指令和主屏截图，可能计费。`,
    ]
    if (who.plain) parts.push(t('当前连接使用明文 HTTP。'))
    if (editing) parts.push(t(caps.connection.canPersist ? '密钥加密保存在本机。' : '密钥仅本次运行有效。'))
    if ((connectedTo(cfg) && !editing ? cfg.brain : preferredBrain()) === 'dual')
      parts.push(dualDisclosure(caps.fastDecider))
    return parts.join(' ')
  }
  function showModel(now) {
    const { caps, cfg } = now
    const { source, unreadable } = caps.connection
    const locked = source === 'locked'
    if (locked) editing = false
    const using = connectedTo(cfg)
    const saved = !locked && !unreadable && (using || !!caps.defaultVisionSlot)
    const known = serviceOf($('hubKey').value)
    const who = recipient(now)
    $('hubKeyTitle').textContent = t(saved || locked ? 'AI 模型' : '或使用自己的 AI 模型')
    $('hubModel').textContent = locked ? t('密钥已锁定') : saved ? who.name || '' : 'OpenAI, Claude, Gemini, Ollama…'
    $('hubModel').hidden = editing || !$('hubModel').textContent
    $('hubUse').textContent = t(locked ? '解锁' : editing ? '取消' : using ? '换一个' : saved ? '使用' : '添加')
    $('hubUse').classList.toggle('calm', editing || using)
    $('hubUse').disabled = busy
    $('hubForm').hidden = $('hubOther').hidden = !editing
    $('hubService').hidden = !!known || $('hubKey').value.trim().length < 12
    $('hubConnect').disabled = busy || !$('hubKey').value.trim() || !who.to
    // Nothing leaves the computer before this line has been on the screen.
    say('hubConsent', (editing || saved) && who.to ? consent(now, who) : '')
  }

  // `own` says that the free AI was switched on or off. Without it, somebody
  // has started a service of their own.
  async function work(task, own) {
    if (busy) return
    const note = own === undefined ? 'hubKeyNote' : 'hubOwnError'
    busy = true
    say(note, '')
    refresh()
    try {
      const next = await task()
      if (!next) return
      editing = false
      // The pill reads this at the next start. A service from before the free
      // AI only comes back when somebody starts it again.
      if (own) localStorage.setItem('own', 'yes')
      else localStorage.removeItem('own')
      if (own) localStorage.setItem('launchPath', 'none')
      else if (own === undefined) localStorage.removeItem('launchPath')
      connected(next)
    } catch (e) {
      say(note, connectionMessage(e.message), true)
    } finally {
      busy = false
      refresh()
    }
  }
  function edit(on) {
    editing = on
    $('hubKey').value = $('hubService').value = ''
    say('hubKeyNote', '')
    refresh()
    if (on) $('hubKey').focus()
    if (on) $('hubOther').scrollIntoView({ block: 'nearest' })
  }
  $('hubUse').onclick = () => {
    const { caps, cfg } = state()
    if (caps.connection.source === 'locked')
      return work(() => call('unlockConnection', { start: true, brain: preferredBrain() }))
    if (!connectedTo(cfg) && caps.defaultVisionSlot && !editing)
      return work(() => call('useModel', { brain: preferredBrain() }))
    edit(!editing)
  }
  $('hubKey').oninput = $('hubService').onchange = () => {
    say('hubKeyNote', '')
    refresh()
  }
  $('hubForm').onsubmit = (e) => {
    e.preventDefault()
    const token = $('hubKey').value.trim()
    const provider = serviceOf(token) ?? $('hubService').value
    if (!token || !provider) return
    const draft = { provider, token }
    if (provider !== 'deepseek') draft.model = DEFAULT_MODELS[provider]
    work(async () => {
      $('hubKeyNote').hidden = false
      $('hubKeyNote').textContent = t('正在测试连接…')
      const code = await call('testConnection', draft)
      if (code !== 'text') {
        say('hubKeyNote', t(PROBLEMS[code] ?? PROBLEMS.network), true)
        return null
      }
      const save = (persist) => call('saveConnection', { ...draft, persist, start: true, brain: preferredBrain() })
      const { canPersist } = state().caps.connection
      const next = await save(canPersist).catch((error) => {
        // Without the key store the key still works until FreeDive quits.
        if (canPersist) return save(false)
        throw error
      })
      $('hubKey').value = ''
      say('hubKeyNote', t('已连接。点击小条，说出你想做的事。'))
      return next
    })
  }

  // --- The card ---

  function refresh() {
    if (card.hidden) return
    const now = state()
    $('hubHint').textContent = moved
      ? t('FreeDive 现在就在这个小条里。点击它，然后说话或打字。')
      : t(now.free ? '说“FreeDive，向下滚动”。随时可以说“停”。' : '点击小条，说出你想做的事，或直接打字。')
    showVoice(now)
    showOwn(now)
    showModel(now)
    $('hubFree').checked = now.free
    $('hubFreeNote').textContent = t(
      now.caps.voice
        ? '麦克风保持打开，只等你说“FreeDive”。声音不会离开这台电脑。'
        : '先下载语音包（134 MB），然后开始聆听。声音不会离开这台电脑。',
    )
    $('hubAlone').checked = now.alone
    $('hubAloneNote').textContent = now.aloneNote
    $('hubAloneHelp').hidden = !now.alone || !now.gap
    $('hubAppsRule').textContent = t(
      now.alone && !now.gap
        ? '它可以使用这台电脑。第一步会先问你，之后只在有风险的步骤前询问。'
        : '它可以使用这台电脑，操作前会先问你。',
    )
    // Without a question for most steps, there is no list to approve. The settings have this
    // switch too, so the card only shows it to those who use it, and until the card closes.
    $('hubLists').hidden = now.alone || !(usesLists ||= now.lists)
    $('hubList').checked = now.lists
    $('hubListNote').textContent = now.listNote
    $('hubListHelp').hidden = !now.lists || !now.gap
    changed()
  }
  function open(part) {
    if (card.hidden) {
      card.hidden = false
      card.querySelector('.scroll').scrollTop = 0
      say('hubAppNote', '')
      say('hubKeyNote', '')
      say('hubOwnError', '')
      loadApps()
      // What was missing may be there by now.
      if (state().alone) workAlone(true)
      else if (state().lists) approveLists(true)
    }
    refresh()
    if (part === 'voice') $('hubVoice').scrollIntoView({ block: 'nearest' })
    if (part !== 'model') return
    const { ownAi, defaultVisionSlot, connection } = state().caps
    // The free AI needs no key and no account, so it comes first.
    if (ownAi && (!ownAi.gap || ownAi.ready)) $('hubOwn').scrollIntoView({ block: 'nearest' })
    else if (!defaultVisionSlot && connection.source !== 'locked') edit(true)
  }
  function close() {
    if (card.hidden) return
    card.hidden = true
    moved = editing = usesLists = sure = false
    $('hubKey').value = ''
    changed()
  }
  $('hubClose').onclick = close
  $('hubVoiceGet').onclick = () => install()
  $('hubList').onchange = () => approveLists($('hubList').checked)
  $('hubFree').onchange = () => handsFree($('hubFree').checked)
  $('hubAlone').onchange = () => workAlone($('hubAlone').checked)
  for (const id of ['hubAloneHelp', 'hubListHelp'])
    $(id).onclick = () => call('openHelp', en ? 'lists' : 'listsZh').catch(() => {})
  $('hubMore').onclick = () => settings()
  $('hubOther').onclick = () => setup()
  $('hubQuit').onclick = () => call('quit', true)
  return {
    get shown() {
      return !card.hidden
    },
    open,
    // The first time the pill is on the screen.
    welcome() {
      moved = localStorage.getItem('brain') !== null || localStorage.getItem('launchPath') !== null
      open()
    },
    close,
    toggle: () => (card.hidden ? open() : close()),
    refresh,
    useOwn,
  }
}
