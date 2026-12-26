import { createHash } from 'node:crypto'
import { caution, delay, ocrTarget, toPoint, treeTarget } from '../src/actions.mjs'
import { checkReplan, checkRisk, confirmListSelection, stepEvidence, createDecider, decideSpeech, decisionReviewer, expectedEffect, routeSpeech } from './dual-brain.mjs'
import { decisionProvider, developmentDecisions } from './decision-provider.mjs'
import { DuplexPreview } from './duplex-preview.mjs'
import { speechEvidence, SpeechTurns } from './duplex.mjs'
import { IncrementalPlan, speechRoute, VoiceOnset } from './incremental.mjs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join, dirname } from 'node:path'
import { accessSync, constants } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createSetup } from './setup.mjs'
import { listModels, probeConnection } from './probe.mjs'
import { SpeechPool } from './speech-pool.mjs'
import electron from 'electron'
import { viewport } from '../src/viewport.mjs'
import { canvasGoal, canvasGoalMet, paletteNames } from '../src/canvas-state.mjs'
import { Session, defaults } from '../src/session.mjs'
import { StalePlan } from '../src/planning-turn.mjs'
import { planLocal } from '../src/local.mjs'
import { ownRisk } from '../src/risk.mjs'
import { asShown, changedRows, closeUps, snapshot, visualEvidence, compareEvidence, selectionPanels, revalidateAction } from './capture.mjs'
import { VisualStream } from './visual-stream.mjs'
import { keyboardSides, lastLooks, watchPlanning } from './planning-watch.mjs'
import { VoiceFlow, literalClicks } from './voice-flow.mjs'
import { cancelled, unfinished, voiceLabel } from './voice-intent.mjs'
import { Control } from './control.mjs'
import { giveBack } from './macos.mjs'
import { Pill } from './pill.mjs'
import { createMenuCard } from './menu-card.mjs'
import { AccessibilityTree, confirmControl, pickControl } from './accessibility.mjs'
import { adoptLegacyEnv, adoptSettingsFile, defaultVisionSlot, loadConfig, modelMenu, registerShortcut, selectModel } from './config.mjs'
import {
  closerBoxes,
  confirmLabel,
  createOcrReader,
  findTesseract,
  labelsFor,
  matchingLabels,
  readRows,
  resolveLabel,
} from './ocr.mjs'
import { clearImages, sharpReader } from './sharp.mjs'
import { SystemOcr, textReaders } from './system-ocr.mjs'
import { createStepCheck, listGap, pixelReader } from './step-check.mjs'
import { HandsFree } from './hands-free.mjs'
import { screenRows, textPlan } from './text-model.mjs'
import { executionSettings, nativePlanner as createNativePlanner, visualReviewer } from './native-route.mjs'
import { landmarks } from './landmarks.mjs'
import { indexDeepSeek } from './deepseek-vision.mjs'
import { ControlIndex } from './control-index.mjs'
import { createGoalVerifier, nativeGoalVerifier, planWithGoalCheck, requiresSave } from './goal-check.mjs'
import { MAC_SETTINGS_URLS, runDoctor, tesseractLanguages } from './doctor.mjs'
import { modelFiles } from './speech.mjs'
import { startBridge } from './bridge.mjs'
import { OwnAi } from './own-ai.mjs'
import { ownName } from './own-model.mjs'
import { sameWindowUrl } from './window-policy.mjs'
import { createJobs } from './jobs.mjs'
import {
  AGENT_APPS,
  addedAgentApps,
  agentName,
  agentSnippets,
  answerFile,
  bridgeFile,
  connectAgentApp,
  installedAgentApps,
  newToken,
  readBridgeRecord,
  removeBridgeRecord,
  serverCommand,
  writeAnswer,
  writeBridgeRecord,
} from './agents.mjs'

const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  clipboard,
  globalShortcut,
  ipcMain,
  nativeImage,
  nativeTheme,
  screen,
  shell,
  systemPreferences,
} = electron
const root = dirname(dirname(fileURLToPath(import.meta.url)))
adoptLegacyEnv(process.env)

// A second start only wakes the FreeDive that is already there.
if (!app.requestSingleInstanceLock({ agent: agentName(process.argv) })) {
  app.exit(0)
  await new Promise(() => {})
}
const settingsFile = join(app.getPath('userData'), 'settings.env')
adoptSettingsFile(settingsFile)
const base = loadConfig(join(root, '.env'))
// FreeDive lives in its floating pill. Only the checks start with the practice window.
const pillFirst = base.start !== 'window'
const development = await developmentDecisions(base, app.isPackaged)
const goalVerifier = createGoalVerifier(base, development)
const fastProvider = decisionProvider(base, development)
const fastDecider = fastProvider && createDecider(fastProvider, fetch, timing)
const fastGoalVerifier = fastProvider && nativeGoalVerifier(fastProvider)
let config = base,
  setup,
  installing = false
// The free AI of this computer, once the user has downloaded it.
const ownAi = new OwnAi({ changed: () => send('own', ownAi.status()) })
// Every change of the connection brings a new config. The own AI is not a part of it.
function adoptSetup() {
  const address = (signal) => ownAi.address(signal)
  config = { ...setup.config, own: ownAi.ready ? { model: ownName, address } : undefined }
}
// Named controls come from the accessibility tree when the platform has a
// reader; OCR stays the fallback everywhere. On by default on Linux (AT-SPI).
// The macOS reader (AX) is opt-in with FREEDIVE_ACCESSIBILITY=1 until it has
// been checked against real apps; FREEDIVE_ACCESSIBILITY=0 turns it off.
const treeSetting = process.env.FREEDIVE_ACCESSIBILITY
const accessibility =
  treeSetting === '0' ||
  !(process.platform === 'linux' || (process.platform === 'darwin' && treeSetting === '1'))
    ? null
    : new AccessibilityTree(() =>
        electron.utilityProcess.fork(fileURLToPath(new URL('./accessibility-helper.mjs', import.meta.url)), [], {
          serviceName: 'FreeDive accessibility',
          stdio: 'ignore',
        }),
      )

// Macs and Windows can read a picture themselves, with nothing to install. Apple's own
// chips do it about twice as fast as Tesseract, and Windows is about as fast. An Intel
// Mac can take seconds, so there it only stands in for a missing Tesseract. Whoever
// names a Tesseract in the settings gets that one.
const intelMac = process.platform === 'darwin' && process.arch === 'x64'
const systemOcr =
  ['darwin', 'win32'].includes(process.platform) && !process.env.FREEDIVE_TESSERACT
    ? new SystemOcr(
        () =>
          electron.utilityProcess.fork(fileURLToPath(new URL('./system-ocr-helper.mjs', import.meta.url)), [], {
            serviceName: 'FreeDive text reader',
            stdio: 'ignore',
          }),
        { timeout: intelMac ? 20000 : 4000 },
      )
    : null
const windowsOcr = process.platform === 'win32' && systemOcr
// The screen is read as it is, and not in the smaller picture for the AI models.
function shown(frame) {
  const whole = asShown(frame)
  if (whole) return whole
  const picture = nativeImage.createFromDataURL(frame)
  return { pixels: picture.toBitmap({ scaleFactor: 1 }), ...picture.getSize() }
}
const macOcr = process.platform === 'darwin' && !intelMac && !!systemOcr
const readers = textReaders(systemOcr, { full: sharpReader(shown), last: intelMac, shown })
// For a name that the first look has missed. Windows and most Macs look again themselves, a Mac
// twice as close. After them Tesseract looks, if it is there. Everywhere else Tesseract looks
// again, twice as close.
const closer = sharpReader(shown, { larger: !systemOcr || intelMac || !!windowsOcr })
const secondReader = windowsOcr || macOcr ? [readers.again, closer] : closer
// The free AI has had the close look of a Mac already.
const otherReader = windowsOcr ? readers.again : closer
const clear = clearImages(nativeImage, shown)

// A spoken control name resolved through the accessibility tree, or null.
// With `near`, the approved point after hovering, it only confirms that point.
async function accessibleTarget(command, signal, near) {
  if (!control || !accessibility || command.gesture === 'mark') return null
  const result = await accessibility.find(command.label, signal, {
    exclude: process.pid,
    // On macOS the controlled app is known by its process id.
    ...(process.platform === 'darwin' && control.target && { pid: control.target }),
  })
  signal.throwIfAborted()
  // AT-SPI reports physical pixels, AX reports points like Electron.
  const scale = process.platform === 'darwin' ? 1 : control.display.scaleFactor
  const found = near
    ? confirmControl(result, control.area, near, scale)
    : pickControl(result, control.area, scale, [control.panel.getBounds()])
  if (process.env.FREEDIVE_TIMINGS === '1') {
    const items = result?.items.map((i) => [i.role, i.x, i.y, i.width, i.height])
    console.info('accessibility', found ? 'picked' : 'skipped', JSON.stringify(items ?? null), result?.seen ?? '')
  }
  if (!found) return null
  return {
    name: command.gesture,
    x: found.x,
    y: found.y,
    review: 'Accessibility · ' + found.text,
    [ocrTarget]: found.text,
    [treeTarget]: true,
  }
}
const index = join(root, 'ui/index.html')
const winURL = pathToFileURL(index).href
const prefs = (file) => ({
  preload: join(root, 'desktop', file),
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  webSecurity: true,
  backgroundThrottling: false,
  spellcheck: false,
})
let selecting = null
// The first page load opens the pill. A later one, as after a change of
// language, stays what it was.
let startAs = pillFirst ? 'pill' : 'window'
let opened = !pillFirst // The first try to open the pill is over.
let choice = { brain: 'single', vision: false, own: false } // What the user has agreed to.
let pillSettings = null // The last settings of the pill, for the next time.
let away = '' // The pill left by itself: 'sleep', 'lock' or 'display'.
let wanted = null // What to do as soon as the pill can be seen.
let ask = null // An AI app that waits for a yes.
const jobs = createJobs() // What AI apps have sent.
let lists = false // One yes for a whole list of steps. Only the user's own switch sets this.
let alone = false // Only a risky step asks. Also only the user's own switch.
let listsWork = false // This computer can read its screen well enough for both.
let free = false // Hands-free: the microphone stays open for its name. Also only the user's own switch.
const handsFree = () => free && !!control
let pageLang = 'en'
let comeback, tray, trayMenu, menuCard
let win,
  pill,
  overlay,
  control,
  bridge,
  geometry,
  shortcut = '',
  voiceShortcut = ''
const speech = new SpeechPool()
const ocr = createOcrReader(readers.screen)
globalThis.labLabels = (frame) => everyWord.scan(frame, AbortSignal.timeout(20000), config.ocrLang)
const everyWord = macOcr ? createOcrReader(readers.every) : ocr
const stepCheck = createStepCheck({
  // Without the permission, macOS would open its question at every look.
  ready: () =>
    listsWork &&
    !readers.slow &&
    (process.platform !== 'darwin' || systemPreferences.getMediaAccessStatus('screen') === 'granted'),
  place: (a) => toPoint(a, control.area),
  pointer: () => control.pointer(),
  closeUps: (points, signal) => closeUps(electron, control, pill, points, signal),
  screenWords: async (signal) =>
    (await ocr.scan(await image(signal), signal, config.ocrLang)).map((o) => o.text),
  read: pixelReader(nativeImage, readers, () => config.ocrLang),
  // A Mac can miss a short line of small letters. From closer it finds it.
  again: macOcr && pixelReader(nativeImage, readers, () => config.ocrLang, 'every'),
  secure: () => host.secureField(),
})
let mic = false,
  openedMicAt = -Infinity,
  utteranceId = 0,
  onset,
  callId = 0,
  voiceRun = 0
const requests = new Map()
const canvasStarts = new WeakMap()
const decisionScenes = new WeakMap()
const executedActions = new WeakMap()
// The rows of text that the free AI has read in a task, see `readRows`.
const knownRows = new WeakMap()
const send = (op, value) => {
  if (win && !win.isDestroyed()) win.webContents.send('event', op, value)
}
function restrict(w) {
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  w.webContents.on('will-attach-webview', (e) => e.preventDefault())
}

function request(op, value, signal) {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const id = ++callId
    const onAbort = () => finish(null, signal.reason)
    const timer = setTimeout(() => finish(null, Error('界面响应超时')), 12000)
    function finish(result, error) {
      clearTimeout(timer)
      requests.delete(id)
      signal?.removeEventListener('abort', onAbort)
      if (error) reject(error)
      else if (result?.error) reject(Error(result.error))
      else resolve(result)
    }
    requests.set(id, finish)
    signal?.addEventListener('abort', onAbort, { once: true })
    send('request', { op, value, id })
  })
}

async function image(signal, compact = false) {
  if (control) {
    control.assertDisplay()
    return snapshot(electron, control, pill, session.config.region, signal, compact)
  }
  const box = await request('bounds', null, signal)
  const native = await win.webContents.capturePage(box)
  if (native.isEmpty()) throw Error('练习画布还未准备好')
  const photo = native.getSize().width > 900 ? native.resize({ width: 900 }) : native
  return 'data:image/jpeg;base64,' + photo.toJPEG(76).toString('base64')
}

function timing(stage, start) {
  if (process.env.FREEDIVE_TIMINGS === '1')
    console.info('timing', stage, Math.round(performance.now() - start))
}

// Only a digest crosses the observation boundary. Never cache a previous frame as new evidence.
const digest = (value) => createHash('sha256').update(value).digest('hex')
async function observeFrame(task, signal, compact) {
  let after = task.inputAt ?? -Infinity
  const previous = task.history.at(-1)
  // The watcher and pre-dispatch checks need evidence in all desktop modes.
  // Keep the stronger post-click effect requirement on its original routes.
  const checking = task.priorEvidence && previous?.name === 'click' && !task.config.localOcr &&
    (task.flow || task.config.brain === 'dual')
  const literal = checking && !task.flow && !requiresSave(task.goal) && literalClicks(task)
  let evidence,
    relevant = !checking
  const frame = await task.observeAfterInput(
    async () => {
      const frame = task.config.modelSlot === 'own' && task.inputAt != null
        ? await restingImage(signal, compact, task.inputAt)
        : await recentImage(signal, compact, after)
      // An unchanged retry may bypass sufficient(). Do not attribute a
      // transient pressed-state frame to a later, reverted observation.
      evidence = undefined
      relevant = !checking
      task.targetUpdated = false
      after = performance.now()
      // A cleared canvas preview can survive for one compositor frame. Read
      // again only on mismatch. Reuse still requires an exact digest match.
      const draft = !control && currentDraft(task)
      if (draft?.route === 'vision' && draft.job?.target && draft.job.scene !== digest(frame))
        return image(signal, compact)
      return frame
    },
    digest,
    (sample) => {
      if (!checking) return true
      evidence = targets.describeFrame(sample)
      const change = compareEvidence(task.priorEvidence, evidence, previous, {
        allowListUpdate: task.flow
          ? !task.flow.tail && task.flow.index < task.flow.units.length
          : task.history.length < (literal?.length ?? 0),
      })
      relevant = change.relevant
      task.targetUpdated = change.target
      // The first compositor frame can be a pressed button with the old
      // page still underneath. Use the existing bounded second observation
      // before binding another request to that in-between state.
      if (task.config.fastDecision && (literal || task.flow?.sequence || task.flow?.started) &&
          performance.now() - task.inputAt < 100) return false
      return relevant
    },
  )
  if (checking && !relevant) {
    const { flow } = task
    const ack = executedActions.get(task.activity)
    const completed = flow?.ended && flow.sequence && !flow.tail && flow.index === flow.units.length
      ? flow.completed.at(-1)
      : literal && literal.length === task.history.length && ack?.scene?.literalIndex === literal.length - 1
        ? literal.at(-1) : null
    if (!task.config.fastDecision || ack?.action !== previous || !completed?.label ||
        completed.gesture !== 'click' || completed.desired || requiresSave(task.goal) ||
        !compareEvidence(task.priorEvidence, evidence, previous, { allowListUpdate: true }).relevant)
      throw Error('未能确认目标变化，请检查屏幕')
    task.verifySelection = completed.label
  }
  if (control && !task.config.guide) {
    const next = evidence || targets.describeFrame(frame)
    if (!next) throw Error('屏幕帧已过期，请重新下令')
    sides.remember(next)
    task.recordEvidence(next)
    task.observedEvidence = next
  }
  return frame
}

const focusToken = () => control && control.front()
const sides = keyboardSides(() => !!control?.panelFocused(), async (signal) => control?.restore(signal))
const targets = new ControlIndex({
  focus: focusToken,
  capture: (signal) => image(signal, true),
  describe: (frame) => visualEvidence(electron.nativeImage, frame),
  read: (frame, signal) =>
    indexDeepSeek(
      selectModel(config, 'deepseek'),
      frame,
      signal,
      fetch,
      landmarks(electron.nativeImage, frame),
    ),
  trace(name, value) {
    if (process.env.FREEDIVE_TIMINGS === '1') console.info('timing', name, Math.round(value))
  },
})
const stream = new VisualStream({
  capture: image,
  digest,
  focus: focusToken,
  wants: () =>
    !!(
      control &&
      session.config.continuous &&
      session.state.phase !== 'review' &&
      ((session.controller && session.task?.flow) || (mic && turns.current && !turns.current.committed))
    ),
})
function recentImage(signal, compact = false, after = -Infinity) {
  return stream.active
    ? stream.read(signal, { after, maxAge: after === -Infinity ? 110 : 360, slowMaxAge: 3000 })
    : image(signal, compact)
}
// The AI of this computer thinks for seconds, and a page that still moves would make
// its answer useless. So its picture waits until two looks after an input are alike.
async function restingImage(signal, compact, since) {
  const left = since + 400 - performance.now()
  if (left > 0) await delay(left, signal)
  for (let before; ; ) {
    const frame = await image(signal, compact)
    const now = targets.describeFrame(frame)
    const alike = before && now && before.sourceWidth === now.sourceWidth && before.sourceHeight === now.sourceHeight &&
      !compareEvidence(before, now, undefined, { bodyFraction: 0.03 }).body
    if (alike || performance.now() > since + 2500) return frame
    before = now
    await delay(250, signal)
  }
}
function startStream(turn) {
  if (control && session.config.continuous) stream.start(turn, !session.config.localOcr)
}
const fingerprint = (value) => digest(JSON.stringify(value))
const screenshotSize = (frame) => nativeImage.createFromDataURL(frame).getSize()
const nativePlanner = (slot, provider) => createNativePlanner(slot, provider, screenshotSize)

// Reuse only a first-turn proposal belonging to this very speech activity.
// A typed command, a resumed task and a subsequent observation cannot claim it.
function currentDraft(task, round = 1) {
  const draft = turns.current?.draft
  return task.voice && task.rounds === round && draft?.activity === task.activity ? draft : null
}

async function textScene(signal, task) {
  if (!control) {
    const read = () => request('controls', null, signal)
    const controls = task ? await task.observeAfterInput(read, fingerprint) : await read()
    return { controls, id: fingerprint(controls) }
  }
  const frame = task ? await observeFrame(task, signal, false) : await image(signal)
  task?.watchFrame(frame, false)
  const labels = await everyWord.scan(frame, signal, config.ocrLang)
  return { labels: labels.slice(0, 160), id: digest(frame) }
}

function prepareSpeech(turn) {
  const settings = session.config
  if (!settings.incremental) return
  const provider = selectModel(config, settings.modelSlot)
  const route = speechRoute(settings, provider)
  if (!route) return
  const memory = session.memory.slice()
  // If another task was just paused, submit() will change the conversation
  // history. Only prelocate in this case, never plan against old history.
  const interrupted = !!session.task
  return new IncrementalPlan({
    route,
    settings,
    timing,
    focus: () => (control ? focusToken() : 'canvas'),
    stage: (stage) => send('voiceStage', stage),
    preview: (a) => (control ? mark(a) : send('voicePreview', a)),
    async read(signal, intent) {
      if (settings.prelocate && intent && !intent.desired) {
        const goal = (intent.gesture === 'mark' ? 'Mark ' : 'Click ') + intent.label
        if (targets.hasCandidate(goal)) {
          const frame = await recentImage(signal, true)
          const indexed = targets.matchesFrame(goal, frame)
          if (indexed || route === 'vision') return { indexed, frame, id: digest(frame) }
        }
      }
      if (route !== 'vision') return textScene(signal)
      const [frame, controls] = await Promise.all([
        recentImage(signal, settings.speed === 'fast'),
        control ? undefined : request('controls', null, signal),
      ])
      return { frame, id: digest(frame), controls }
    },
    plan(goal, scene, signal, activity) {
      if (interrupted) return null
      const draft = {
        goal,
        config: settings,
        history: [],
        rounds: 1,
        memory,
        activity,
        voice: true,
        controls: scene.controls,
      }
      return route === 'text'
        ? textPlan(provider, draft, scene.labels, signal)
        : nativePlanner(settings.modelSlot, provider)(draft, scene.frame, signal)
    },
  })
}

function bindReview(task, frame, earlySignal, plannerFrame = frame) {
  if (task.config.brain !== 'dual' || task.config.guide) return
  const run = nativePlanner(task.config.modelSlot, selectModel(config, task.config.modelSlot))
  const view = { ...task, controls: control ? undefined : (task.controls ?? geometry) }
  const fallback = visualReviewer(run, view, plannerFrame, task.config.fastDecision ? undefined : earlySignal, timing)
  const scene = decisionScenes.get(task.activity)
  const controls = task.controls ?? scene?.controls ?? (!control ? geometry : undefined)
  const labels = scene?.frame === frame ? scene.labels : null
  task.setReviewer(task.config.fastDecision
    ? decisionReviewer(fastDecider, view, frame, controls, fallback, labels, earlySignal, timing)
    : fallback)
}

function tagStep(step, unit, frame) {
  if (step.config.modelSlot !== 'deepseek' || unit.desired || /(?: icon|图标)$/i.test(unit.label))
    return frame
  const map = landmarks(electron.nativeImage, frame, !!step.streamTag)
  if (!map) return frame
  step.landmarks = map.points
  step.label = unit.label
  return map.image
}

// A known step is a fresh interpretation of this scene. Coordinates from
// an earlier click cannot be replayed on a new window or a changed display.
async function unitPlan(task, frame, signal) {
  const flow = task.flow
  const unit = flow.units[flow.index]
  if (!unit) return [{ name: 'done', text: '已完成' }]
  if (unit.gesture === 'other') {
    if (process.env.FREEDIVE_TIMINGS === '1') console.info('timing', 'voiceTailStep', flow.index + 1)
    flow.tail = { goal: unit.goal, offset: task.history.length }
    return null
  }
  if (unit.gesture === 'scroll') return flow.issueWhenReady(unit, [{ name: 'scroll', dy: unit.dy }], signal)
  const step = { ...task, goal: unit.goal, rounds: 1, history: [], unit: true }
  if (!control) {
    const controls = await request('controls', null, signal)
    const target = controls[unit.target]
    if (!target || (unit.desired && controls.selected === unit.target))
      throw Error('无法确认后续步骤，请重新下令')
    bindReview({ ...step, controls }, frame)
    return flow.issueWhenReady(
      unit,
      [{ name: unit.gesture, x: target.x, y: target.y, width: target.width, height: target.height }],
      signal,
      controls,
    )
  }
  // Refresh the sampler, watcher and reviewer together. A timed-out
  // lookup must never donate evidence to its replacement.
  const refresh = async (after) => {
    const next = { ...task, inputAt: after }
    const fresh = await observeFrame(next, signal, true)
    signal.throwIfAborted()
    task.watchFrame(fresh, true)
    if (task.config.fastDecision) {
      const scene = await decisionScene(next, fresh, signal)
      signal.throwIfAborted()
      decisionScenes.set(task.activity, scene)
    }
    return fresh
  }
  const ready = flow.claim(unit, digest(frame))
  if (ready) {
    const { actions, error } = await ready.proposal
    signal.throwIfAborted()
    if (flow.hold) await flow.wait(signal, true)
    signal.throwIfAborted()
    ready.signal.throwIfAborted()
    if (focusToken() !== flow.origin) throw Error('无法确认目标窗口，已取消输入')
    if (!error && performance.now() - ready.start <= 2200) {
      if (ready.reviewer) step.setReviewer(ready.reviewer)
      timing('clauseMatch', ready.start)
      if (flow.index) timing('rollingMatch', ready.start)
      return flow.issueWhenReady(unit, actions, signal)
    }
    // A speculative request may fail before the clause is released.
    // Stop its independent reviewer and use the normal fresh-frame path.
    ready.controller.abort()
    timing('clauseMiss', ready.start)
    if (error && !flow.index) throw error
    frame = await refresh(performance.now())
  }
  let indexed = task.config.prelocate && targets.lookup(unit.goal, frame)
  if (!indexed && flow.index && task.config.prelocate && targets.hasCandidate(unit.goal)) {
    // During a repaint, Chromium may still show the previous review marker.
    // Recheck once against a later frame before paying for another proposal.
    const after = performance.now()
    await new Promise((resolve) => setTimeout(resolve, 105))
    signal.throwIfAborted()
    frame = await refresh(after)
    indexed = targets.lookup(unit.goal, frame)
    if (indexed) timing('targetRecovered', after)
  }
  if (unit.gesture === 'click') {
    const raw = frame
    if (!indexed || task.config.brain === 'dual') frame = tagStep(step, unit, frame)
    bindReview(step, task.config.fastDecision ? raw : frame, signal, frame)
  }
  if (indexed) return flow.issueWhenReady(unit, [indexed], signal)
  const run = nativePlanner(task.config.modelSlot, selectModel(config, task.config.modelSlot))
  const actions = await run(step, frame, signal)
  signal.throwIfAborted()
  return flow.issueWhenReady(unit, actions, signal)
}

async function decisionScene(task, frame, signal, tagged = false) {
  const controls = control ? null : await request('controls', null, signal)
  // Text evidence for the saved-receipt guard is optional in native mode.
  // Without it, a Save task stays with the planner for goal verification.
  const save = requiresSave(task.goal)
  // A spoken sequence already binds every step to a fresh screenshot.
  // Do not rescan the first clause's label before each later step.
  const shouldRead = control && !tagged && !readers.slow && (save || (!task.flow?.sequence && !task.flow?.started && voiceLabel(task.goal)))
  const readSignal = shouldRead && AbortSignal.any([signal, AbortSignal.timeout(700)])
  const labels = shouldRead ? await ocr.scan(frame, readSignal, config.ocrLang).catch(() => null) : null
  signal.throwIfAborted()
  const state = controls ? {
    theme: controls.themeLabel,
    themeNames: paletteNames[controls.selected],
    title: controls.currentTitle,
    favorite: controls.favorite,
    hasAnnotations: controls.hasAnnotations,
    focusedTarget: controls.focusedTarget,
  } : {
    ...(save && { ocrRows: labels?.length ? screenRows(labels).map((row) => row.map(([, text]) => text)) : [] }),
  }
  return { frame, state, controls, labels, evidence: task.observedEvidence ?? visualEvidence(electron.nativeImage, frame) }
}

async function planNativeDual(task, scene, run, signal, retried = false) {
  const previous = executedActions.get(task.activity)
  const effect = previous && expectedEffect(previous.action)
  const observation = effect && stepEvidence({ action: previous.action, effect, before: previous.scene, current: scene })
  const plan = (requestSignal, stepFeedback) =>
    run(stepFeedback ? { ...task, stepFeedback } : task, scene.frame, requestSignal)
  const visibleState = {
    ...scene.state,
    ...(previous && { lastAction: previous.action.name }),
    ...(control && { latestScreenAttached: true }),
  }
  const retry = async (requestSignal, stepFeedback) => {
    // A delayed UI update can resolve a contradiction. Rebind the reviewer
    // and risk assessment to the fresh frame before using any new proposal.
    const next = { ...task, inputAt: performance.now(), stepFeedback }
    const frame = await observeFrame(next, requestSignal, task.config.speed === 'fast' && !task.config.localOcr)
    requestSignal.throwIfAborted()
    if (frame === scene.frame) return
    next.watchFrame(frame, task.config.speed === 'fast' && !task.config.localOcr)
    const updated = await decisionScene(next, frame, requestSignal)
    decisionScenes.set(task.activity, updated)
    next.controls = updated.controls ?? undefined
    bindReview(next, frame)
    return planNativeDual(next, updated, run, requestSignal, true)
  }
  return planWithGoalCheck({
    verifier: fastGoalVerifier, task, visibleState, image: scene.frame, plan, signal,
    outcome: previous && { observation, effect, retry, retried },
  })
}

const host = {
  timing,
  focusToken,
  watchPlanning({ frame, compact, initialFocus, ...options }) {
    // Local only. Reuse the speech sampler when active, but require each
    // acquisition to start after the check. Never start a second video feed.
    const baseline = options.baseline ?? targets.describeFrame(frame)
    return watchPlanning({
      ...options,
      initialFocus: initialFocus === undefined ? focusToken() : initialFocus,
      focus: focusToken,
      baseline,
      away: () => sides.isOther(baseline),
      evidence: (sample) => sample === frame ? baseline : targets.describeFrame(sample),
      read: (signal) => recentImage(signal, compact, performance.now()),
    })
  },
  discardPlan(task) {
    currentDraft(task)?.cancel()
    task.flow?.discardProposal()
    decisionScenes.delete(task.activity)
    if (stream.active) stream.invalidate()
    mark({ name: 'clearPreview' })
  },
  forget: () => [ocr, everyWord].forEach((o) => o.clear()),
  anchors: () => (control ? null : geometry),
  async locate(command, signal, near) {
    const started = performance.now()
    // The check after hovering asks the source that found the target first,
    // so a control's center is never compared with its text's center.
    if (!near || command.tree) {
      const found = await accessibleTarget(command, signal, near)
      if (found) {
        timing('locateTree', started)
        return found
      }
      if (near) throw Error('目标已移动，已取消点击，请重新下令')
    }
    if (near && control) {
      const found = await confirmLabel(command, near, await image(signal), signal, config.ocrLang, {
        ocr,
        more: secondReader,
        strip: readers.strip,
        zoom: readers.zoom,
        nativeImage: readers.own && !windowsOcr ? nativeImage : clear,
      })
      timing('locateNear', started)
      return found
    }
    // The menu or page that has the label can still be opening. Look three
    // times, a tenth of a second apart. An unchanged picture is not read twice.
    for (let look = 1; ; look++) {
      const last = look === 3
      const labels = await labelsFor(command.label, await image(signal), signal, config.ocrLang, {
        ocr,
        more: last && secondReader,
      })
      if (last || matchingLabels(command.label, labels).length) {
        timing('locateOcr', started)
        return resolveLabel(command, labels)
      }
      await delay(100, signal)
    }
  },
  previewAnnotation(a) {
    if (control) mark(a)
  },
  clearPreview() {
    mark({ name: 'clearPreview' })
  },
  // After a click on Approve the keyboard is with FreeDive, and selected words or an active field
  // look different then. So the app gets it back before the look, not only before the next input.
  giveBack: (signal, look) => sides.giveBack(look, signal),
  async recheck(before, a, signal, compact, asked = false, watched = false) {
    mark({ name: 'clearPreview' })
    // Approval may have been open for minutes. Clear the overlay, acquire
    // a fresh frame after approval, and fail closed if the target moved.
    // Do not start a new video stream underneath the approval marker.
    // A cached compositor frame may still contain our own overlay.
    session.update('thinking', '正在核对目标…', { checkingTarget: true })
    await host.giveBack(signal, before)
    const reason = await lastLooks({
      before,
      action: a,
      // A person's yes to this step counts for a place with nothing on it too.
      blank: asked,
      watched,
      async look() {
        signal.throwIfAborted()
        const frame = await image(signal, compact)
        signal.throwIfAborted()
        return visualEvidence(electron.nativeImage, frame)
      },
    })
    if (reason) throw new StalePlan(reason)
  },
  async assessAction(a, task, signal) {
    const scene = decisionScenes.get(task.activity)
    if (!scene) throw Error('没有当前界面，已取消操作')
    if (a.name === 'click' && scene.labels?.length) {
      const matching = scene.labels.filter((b) =>
        Math.abs(a.x - b.x) <= b.width / 2 && Math.abs(a.y - b.y) <= b.height / 2,
      )
      if (matching.length === 1) a[ocrTarget] = matching[0].text
    }
    const risk = await (task.reviewer?.preparedRisk?.(a, scene) ??
      checkRisk(fastDecider, { action: a, scene, signal, activity: task.activity }))
    signal.throwIfAborted()
    if (risk !== 'low') {
      a[caution] = 'confirm'
      a.review ||= fastProvider.name + (risk === 'needs_review' ? ' · 需确认' : ' · 风险待确认')
    }
    return a
  },
  async revalidatePlan(a, task, signal) {
    const planned = decisionScenes.get(task.activity)
    if (!planned?.evidence) return false
    const verifyTarget = !!control && ['click', 'doubleClick', 'rightClick'].includes(a.name)
    mark({ name: 'clearPreview' })
    return revalidateAction({
      planned, action: a, signal, verifyTarget,
      settle: verifyTarget ? [40, 115, 160] : [0],
      async capture(ms = 0) {
        if (ms) await delay(ms, signal)
        const frame = await image(signal, true)
        signal.throwIfAborted()
        return { frame, evidence: visualEvidence(electron.nativeImage, frame), state: { latestScreenAttached: true } }
      },
      review: (current) => checkReplan(fastDecider, {
        goal: task.goal, action: a, planned, current, signal, activity: task.activity,
      }),
    })
  },
  recordAction(action, task) {
    executedActions.set(task.activity, { action, scene: decisionScenes.get(task.activity) })
  },
  async plan(task, signal) {
    const flow = task.flow
    let feedback
    if (flow) {
      if (flow.issued)
        flow.acknowledge(task.history.at(-1), control ? null : await request('controls', null, signal))
      if (
        !flow.ended &&
        flow.index >= flow.ready &&
        task.priorEvidence &&
        task.history.at(-1)?.name === 'click'
      ) {
        // Verify the click while the user finishes the next clause. A
        // long pause still requires a fresh frame for the next proposal.
        const at = performance.now()
        const observation = observeFrame(task, signal, true).then((frame) => {
          signal.throwIfAborted()
          flow.observed(task.inputAt, signal)
          return frame
        })
        const [sample] = await Promise.all([observation, flow.wait(signal)])
        signal.throwIfAborted()
        if (performance.now() - at <= 110) feedback = sample
      } else await flow.wait(signal)
      if (flow.finalText) task.useGoal(flow.finalText)
      if (flow.tail) {
        task = {
          ...task,
          goal: flow.tail.goal,
          history: task.history.slice(flow.tail.offset),
          rounds: task.rounds - flow.tail.offset,
        }
      }
    }
    const started = performance.now()
    const previous =
      !control && task.history.length === 1 && task.history[0].name === 'click' ? currentDraft(task, 2) : null
    const provider = selectModel(config, task.config.modelSlot)
    if (task.config.mode === 'vision' && provider.textOnly) {
      const scene = await textScene(signal, task)
      const { controls, labels } = scene
      signal.throwIfAborted()
      const confirmed = previous?.confirm(task.goal, controls)
      if (confirmed) return confirmed
      const prepared = await currentDraft(task)?.match(task.goal, scene, signal)
      signal.throwIfAborted()
      if (prepared) return prepared
      let completion
      if (controls && !task.config.guide && typeof task.goal === 'string') {
        if (!canvasStarts.has(task.activity)) canvasStarts.set(task.activity, controls)
        completion = canvasGoal(task.goal, canvasStarts.get(task.activity))
      }
      timing(control ? 'screenAndOcr' : 'controls', started)
      const start = performance.now()
      const plan = (requestSignal) => textPlan(provider, { ...task, controls, completion }, labels, requestSignal)
      let actions
      if (task.config.verifyGoal && goalVerifier) {
        const visibleState = controls
          ? {
              theme: controls.themeLabel,
              themeNames: paletteNames[controls.selected],
              title: controls.currentTitle,
              favorite: controls.favorite,
              hasAnnotations: controls.hasAnnotations,
            }
          : labels?.length
            ? { ocrRows: screenRows(labels).map((row) => row.map(([, text]) => text)) }
            : null
        const localCompletion = completion ? canvasGoalMet(completion, controls) : undefined
        actions = await planWithGoalCheck({ verifier: goalVerifier, task, visibleState, localCompletion, plan, signal })
      } else actions = await plan(signal)
      timing('inference', start)
      return actions
    }
    const frame =
      feedback ?? (await observeFrame(task, signal, task.config.speed === 'fast' && !task.config.localOcr))
    timing('capture', started)
    signal.throwIfAborted()
    task.watchFrame(frame, task.config.speed === 'fast' && !task.config.localOcr)
    const index = task.history.length
    if (task.verifySelection) {
      const action = task.history.at(-1)
      const verified = await confirmListSelection(fastDecider, {
        label: task.verifySelection, action, signal, activity: task.activity,
        frame: selectionPanels(electron.nativeImage, executedActions.get(task.activity)?.scene?.frame, frame, action),
      })
      if (!verified) throw Error('未能确认目标变化，请检查屏幕')
      const current = targets.describeFrame(await recentImage(signal, true, performance.now()))
      signal.throwIfAborted()
      const options = { allowListUpdate: true }
      if (!current || !compareEvidence(task.priorEvidence, current, action, options).relevant ||
          compareEvidence(task.observedEvidence, current, action, options).relevant)
        throw new StalePlan('settling')
      return [{ name: 'done', text: '已核对选中状态和列表变化' }]
    }
    const previousStep = executedActions.get(task.activity)?.scene?.literalIndex
    const units = control && (!index || previousStep === index - 1) && !requiresSave(task.goal) && literalClicks(task)
    if (units && index === units.length && task.priorEvidence) {
      // A literal click has no implicit business outcome. Require a driver
      // receipt and two consistent observations, never ask for another click.
      const after = performance.now()
      await delay(56, signal)
      const latest = targets.describeFrame(await recentImage(signal, true, after))
      signal.throwIfAborted()
      const last = task.history.at(-1)
      if (!latest || !compareEvidence(task.priorEvidence, latest, last).relevant ||
          compareEvidence(task.observedEvidence, latest, last).relevant)
        throw new StalePlan('settling')
      return [{ name: 'done', text: '已按指令单击 ' + index + ' 次，界面已更新' }]
    }
    const unit = units?.[index]
    const step = unit && { ...task, goal: unit.goal, unit: true, streamTag: true, rounds: 1, history: [] }
    const annotated = step && tagStep(step, unit, frame)
    const scene = task.config.fastDecision ? await decisionScene(task, frame, signal, !!step?.landmarks) : null
    if (scene) decisionScenes.set(task.activity, scene)
    if (step?.landmarks) {
      scene.literalIndex = index
      // Two independent readers: the planner sees numbered controls and
      // the decision model receives the original, unannotated screenshot.
      const read = AbortSignal.any([signal, AbortSignal.timeout(700)])
      step.tagLabels = readers.slow ? null : ocr.scan(frame, read, config.ocrLang).catch(() => null)
      bindReview(step, frame, signal, annotated)
      const run = nativePlanner(task.config.modelSlot, provider)
      timing('numberedStep', started)
      return task.streamActions((onStreamAction, generation) =>
        run({ ...step, onStreamAction }, annotated, generation), signal)
    }
    // A literal click can be acknowledged locally after actual driver
    // dispatch and a persistent change at that location. Do not infer a
    // higher-level outcome (sent, saved, etc.) from a repaint.
    if (
      flow?.confirmedSingle &&
      task.targetUpdated &&
      task.history.length === 1 &&
      task.history[0].name === 'click' &&
      voiceLabel(task.goal)?.gesture === 'click' &&
      !voiceLabel(task.goal).desired &&
      !task.config.instructions
    ) {
      const started = performance.now()
      await new Promise((resolve) => setTimeout(resolve, 54))
      const stable = await recentImage(signal, true, started + 36)
      signal.throwIfAborted()
      const point = task.history[0]
      const second = visualEvidence(electron.nativeImage, stable)
      if (
        compareEvidence(task.priorEvidence, second, point).target &&
        !compareEvidence(visualEvidence(electron.nativeImage, frame), second, point).target
      ) {
        timing('targetConfirmed', started)
        return [{ name: 'done', text: '已单击，目标区域已更新' }]
      }
    }
    if (flow && !flow.tail && (!flow.ended || flow.sequence)) {
      const actions = await unitPlan(task, frame, signal)
      if (actions) return actions
      task = { ...task, goal: flow.tail.goal, history: [], rounds: 1 }
    }
    if (previous?.expected) {
      const confirmed = previous.confirm(task.goal, await request('controls', null, signal))
      signal.throwIfAborted()
      if (confirmed) return confirmed
    }
    const explicitClick = task.config.fastDecision && voiceLabel(task.goal)?.gesture === 'click'
    bindReview({ ...task, controls: scene?.controls }, frame, explicitClick && !task.history.length ? signal : undefined)
    const draft = currentDraft(task)
    if (flow && task.rounds === 1 && task.config.prelocate) {
      const indexed = targets.lookup(task.goal, frame)
      if (indexed) {
        draft?.cancel()
        return indexed.name === 'mark' ? [indexed, { name: 'done', text: '已标注' }] : [indexed]
      }
    }
    if (draft?.route === 'vision') {
      const controls = control ? undefined : await request('controls', null, signal)
      const prepared = await draft.match(task.goal, { id: digest(frame), controls }, signal)
      signal.throwIfAborted()
      if (prepared) return prepared
    }
    const inference = performance.now()
    const native = nativePlanner(task.config.modelSlot, provider)
    const plan = (request, snapshot, requestSignal) =>
      request.streamActions(
        (onStreamAction, generation) => native({ ...request, onStreamAction }, snapshot, generation),
        requestSignal,
        !!scene && executedActions.has(task.activity),
      )
    let second
    const view = {
      ...task,
      controls: control ? undefined : (scene?.controls ?? geometry),
      // For the free AI: the words around a place, and how much its last step has changed.
      // `closer` is a second look, for what the first one has missed.
      words: async (near, closer) => {
        let labels = await everyWord.scan(frame, signal, config.ocrLang)
        if (closer) {
          second ??= otherReader(frame, signal, config.ocrLang).catch(() => [])
          labels = closerBoxes(await second, labels)
        }
        // The Mac's reader misses short rows of small letters. Larger, it finds them.
        const again = !readers.own ? undefined : windowsOcr ? null : readers.strip
        const { ocrLang } = config
        const known = knownRows.get(task.activity) ?? []
        knownRows.set(task.activity, known)
        const rows = await readRows(frame, near, labels, signal, ocrLang, nativeImage, again, readers.zoom, known).catch(() => labels)
        if (process.env.FREEDIVE_LAB_ROWS) {
          const { appendFileSync } = await import('node:fs')
          const { wordPlaces } = await import('./ocr.mjs')
          const parts = (o) => (wordPlaces(o) ?? []).map(({ text, left, right }) => [text, +left.toFixed(1), +right.toFixed(1)])
          const seen = rows.map((o) => [o.text, o.x, o.y, o.width, o.height, o.aside ? 1 : 0, parts(o), o.mark ?? null, o.cursor ?? null])
          appendFileSync(process.env.FREEDIVE_LAB_ROWS, JSON.stringify({ at: Date.now(), near, closer: !!closer, own: readers.own, seen }) + '\n')
        }
        return rows
      },
      changedRows: (place) => changedRows(task.priorEvidence, targets.describeFrame(frame), place),
      screenHeight: control?.display.bounds.height,
    }
    const actions = scene
      ? await planNativeDual(view, scene, plan, signal)
      : await plan(view, frame, signal)
    timing('inference', inference)
    return actions
  },
  async perform(a, cfg, signal, assertFocus, beforePress) {
    const started = performance.now()
    if (cfg.desktop) {
      if (!control) throw Error('桌面控制已退出')
      mark({ name: 'clearPreview' })
      await control.perform(a, cfg, signal, assertFocus, beforePress)
      if (stream.active) stream.invalidate()
      timing(a.name, started)
      return
    }
    await request('perform', { action: a, speed: cfg.speed }, signal)
    timing(a.name, started)
  },
  // One yes for a whole list of steps: what is at their places? See step-check.mjs.
  survey: (a, steps, signal) => unmarked(signal, () => stepCheck.survey(a, steps, signal)),
  stepRisk: (a, step, seen, signal) => unmarked(signal, () => stepCheck.stepRisk(a, step, seen, signal)),
  spokenRisk: (a, step, typed, signal) => unmarked(signal, () => stepCheck.spokenRisk(a, step, typed, signal)),
  risky: (a) => !!ownRisk(a),
  secureField: () => control?.driver.secure?.() === true,
  usersWindow: () => control && control.working,
  preview(a, steps) {
    // Ask for the permission now, not after the user has approved the click.
    if (!session.config.guide) control?.driver.ready?.()
    if (steps) previewList(steps)
    else if (a.x != null)
      mark({
        name: 'mark',
        x: a.x,
        y: a.y,
        shape: 'circle',
        width: 42,
        height: 60,
        color: 'amber',
        label: '待确认',
        preview: true,
      })
  },
  cancel() {
    session.task?.flow?.cancel()
    const draft = turns.current?.draft
    if (draft && session.task?.activity === draft.activity) draft.cancel()
    control?.release()
    mark({ name: 'clearPreview' })
    send('cancel')
  },
  exit: leave,
}

let asking = false // The pill has a card open: a question or a break.
const session = new Session(host, (state) => {
  const open = state.phase === 'review' || state.phase === 'paused'
  if (asking && !open) pill?.answered()
  asking = open
  const agent = jobs.follow(state, session.task)
  ears.follow(state.phase, session.task)
  // A question from an AI app waits until FreeDive has nothing else to do.
  if (ask && control && restful(state.phase)) return showAsk()
  const word = ears.ask(state.phase === 'review' ? state.id : null, {
    hard: !!state.risky,
    lang: pageLang,
  })
  if (state.checkingTarget || !['thinking', 'running'].includes(state.phase)) stream.stop()
  else if (state.phase === 'thinking' && session.task?.flow) startStream(turns.current)
  // Growing the panel before the fresh screenshot would invalidate a valid
  // draft by changing the mask. Only the first planning status stays inline.
  const draft = control && state.phase === 'thinking' && session.task && currentDraft(session.task)
  const compact = draft?.route === 'vision' && (draft.job?.scene || session.task.flow?.lookup)
  send('state', {
    ...state,
    ...(compact ? { compactVoice: true } : agent && { agent }),
    // Only the pill gets this word. An AI app never sees it.
    ...(free && word && { word }),
  })
})

// Until when a picture of the screen can have FreeDive's own marks in it.
const inked = { preview: 0, lasting: 0 }
function mark(a) {
  if (!control || !overlay || overlay.isDestroyed()) return
  // Windows keeps this window off the taskbar, so the marks need the place of the whole
  // screen in it. If it covered everything, Windows would take it for a full-screen app
  // and put the taskbar, and all that floats with it, behind the other windows.
  const { x, y, width, height } = control.area
  const at = overlay.getContentBounds()
  overlay.webContents.send('mark', a, { left: x - at.x, top: y - at.y, width, height })
  const soon = performance.now() + 60
  if (a.preview) inked.preview = Infinity
  else if (a.name === 'clear') inked.preview = inked.lasting = soon
  else if (a.name === 'clearPreview') inked.preview = Math.min(inked.preview, soon)
  else if (a.name !== 'hide') inked.lasting = soon + 12000
}

// A mark can cover the name of a button, and its label can look like one. So can a
// card that still closes after the user's answer.
async function unmarked(signal, look) {
  while (pill.closes()) await delay(16, signal)
  mark({ name: 'hide', on: true })
  try {
    const left = Math.max(inked.preview, inked.lasting) - performance.now()
    if (left > 0) await delay(Math.min(60, left), signal)
    return await look()
  } finally {
    mark({ name: 'hide', on: false })
  }
}

// A ring at the place of each step in the list, with its number there.
function previewList(steps) {
  const { width, height } = control.area
  const rings = []
  steps.forEach(({ x, y }, i) => {
    if (x == null) return
    const near = rings.find((o) => Math.hypot((o.x - x) * width, (o.y - y) * height) < 8000)
    if (near) near.label += ', ' + (i + 1)
    else rings.push({ x, y, label: String(i + 1) })
  })
  const size = (all) => (30 / all) * 1000
  for (const ring of rings)
    mark({
      name: 'mark',
      ...ring,
      shape: 'circle',
      width: size(width),
      height: size(height),
      color: 'amber',
      preview: true,
    })
}

// Only opt-in OCR can use a speculative frame. Neither the partial text
// nor its coordinates are sent to a planner or an input driver.
const preview = new DuplexPreview({
  focus: () => (mic && session.config.localOcr && session.state.phase !== 'review' ? focusToken() : null),
  scan: async (signal) => ocr.scan(await image(signal), signal, config.ocrLang),
  mark,
  clear: () => mark({ name: 'clearPreview' }),
})
const turns = new SpeechTurns({
  preview,
  prepare: prepareSpeech,
  holdInput: (owner) => session.holdVoiceInput(owner),
  classify() {
    if (handsFree() || !session.config.fastDecision) return null
    const id = 'utterance-' + ++utteranceId
    const started = performance.now()
    const task = session.task
    const openedAgo = Math.round(started - openedMicAt)
    openedMicAt = -Infinity
    return async (text, final, signal, activity, readPartial) => {
      const captured = Math.round(performance.now() - started)
      if (!final) {
        // Debounce unstable ASR, keeping local previews and stopping signals
        // independent of the remote service.
        if (unfinished(text) || cancelled(text)) return 'unknown'
        await delay(120, signal)
      }
      const input = speechEvidence({
        id, text, final, captured, openedAgo, fullText: readPartial?.(),
        decision: Math.round(performance.now() - started),
        task: task === session.task ? task : null,
        phase: session.state.phase,
      })
      const result = await decideSpeech(fastDecider, input, signal, activity)
      const route = routeSpeech(result, {
        justOpened: openedAgo <= 8000,
        explicitRevision: final && !!task && /^(?:改口\s*[:：]?\s*\S|revise\s*[:：]\s*\S)/i.test(text),
      })
      if (['revise', 'pause', 'stop', 'resume'].includes(route) && (!task || task !== session.task))
        return 'unknown'
      if (route === 'resume' && session.state.phase !== 'paused') return 'unknown'
      return route
    }
  },
  createFlow(turn) {
    const settings = session.config
    if (!settings.continuous || !turn.draft || (settings.fastDecision && session.task)) return
    startStream(turn)
    return new VoiceFlow({
      config: settings,
      focus: () => (control ? focusToken() : 'canvas'),
      canLocate: (unit) => {
        const current = stream.peek({ maxAge: 900 })
        return current && targets.matchesFrame(unit.goal, current.frame)
      },
      timing,
      prime: (after) => stream.prime({ after, maxAge: 110 }),
      async prepare(unit, signal, after) {
        if (!control || settings.guide || settings.modelSlot !== 'deepseek' || unit.desired) return
        const rolling = after !== undefined
        if (rolling) {
          if (!stream.active || session.task?.flow !== turn.flow) return
          await stream.read(signal, { after, maxAge: 110 })
          signal.throwIfAborted()
          if (session.task?.flow !== turn.flow || turn.flow.closed || turn.flow.hold) return
        } else if (turn.draft.spent || session.task) return
        const current = stream.peek({ after, maxAge: rolling ? 110 : 800 })
        if (!current || current.focus !== turn.flow.origin ||
            (settings.prelocate && targets.matchesFrame(unit.goal, current.frame))) return
        const draft = {
          goal: unit.goal,
          rounds: 1,
          config: settings,
          history: [],
          memory: [],
          voice: true,
          unit: true,
          activity: turn.draft.activity,
        }
        const frame = tagStep(draft, unit, current.frame)
        if (!draft.landmarks) return
        if (!rolling) turn.draft.spent = true
        else {
          timing('rollingStart', turn.start)
          turn.flow.stage('preparing')
        }
        const plan = nativePlanner(settings.modelSlot, selectModel(config, settings.modelSlot))
        const verify = settings.brain === 'dual' &&
          visualReviewer(plan, draft, frame, settings.fastDecision ? undefined : signal, timing)
        const reviewer = settings.brain === 'dual' && (settings.fastDecision
          ? decisionReviewer(fastDecider, draft, current.frame, undefined, verify, undefined, signal, timing)
          : verify)
        const request = rolling ? AbortSignal.any([signal, AbortSignal.timeout(2200)]) : signal
        const proposal = plan(draft, frame, request).then(
          (actions) => ({ actions }),
          (error) => ({ error }),
        )
        return { hash: current.hash, proposal, reviewer }
      },
      start(text) {
        if (turn !== turns.current || !mic || turn.committed) return turn.flow.cancel()
        turn.draft.cancel()
        session.submit(text, { voice: true, voiceActivity: turn.draft.activity, flow: turn.flow })
      },
      stop: () => session.stop('指令已更改，请核对已执行的步骤'),
      stage: (value) => send('voiceStage', value),
    })
  },
  incomplete: (turn) => {
    if (turn.assess) send('transcript', { text: '请再说一遍，或输入完整指令', final: true })
    else session.stop('指令不完整，请补充')
  },
  timing,
  takeover: () => {
    session.takeOver('正在听你的新指令')
  },
  // A spoken command that waits for its first step, most often for a yes.
  undone() {
    const { controller, task } = session
    const waits = controller && task?.voice && !task.flow && !task.revisions && !task.history.length && !task.inputInFlight
    return waits ? task.goal : ''
  },
  transcript: (text, final) => send('transcript', { text, final }),
  submit: (text, route) => {
    if (route === 'pause') return session.takeOver('语音暂停')
    if (route === 'stop') return session.stop()
    if (route === 'resume') return session.resume()
    if (route === 'unknown') {
      send('voiceStage', '')
      send('transcript', { text: '请再说一遍，或输入完整指令', final: true })
      return
    }
    const draft = turns.current?.draft
    const flow = turns.current?.flow
    const result = session.submit(flow?.finalText || text, {
      voice: true,
      voiceActivity: draft?.activity,
      flow,
      route,
    })
    if (draft && session.task?.activity !== draft.activity) draft.cancel()
    return result
  },
  stop: () => session.stop(),
})

// Hands-free: which of all these words are for FreeDive? See hands-free.mjs.
const ears = new HandsFree({
  open: () => !!turns.current?.prefix && !turns.current.committed,
  busy: () => !!(session.controller || session.approval || session.state.phase === 'paused'),
  quick: () => !!(session.controller && session.task?.voice && session.task.local),
  paused: () => session.state.phase === 'paused',
  known(text) {
    try {
      return !!planLocal(text, undefined, { voice: true })
    } catch {
      return false
    }
  },
  say: (text, final) => turns.local(text, final),
  show: (text, final) => send('transcript', { text, final }),
  forget() {
    turns.reset()
    send('transcript', { text: '', final: true })
  },
  answer: (id, yes) => void answer(id, yes).catch((e) => send('error', e.message)),
  stop() {
    if (ask && restful(session.state.phase))
      return void answer(ask.id, false).catch((e) => send('error', e.message))
    hush()
    session.stop()
    mark({ name: 'clear' })
  },
  resume: () => session.resume(),
  awake: (on) => send('pill', { awake: on }),
})

function stopMic() {
  targets.clear()
  stream.stop()
  if (session.task?.flow && session.controller) session.stop()
  turns.reset()
  ears.reset()
  mic = false
  openedMicAt = -Infinity
  onset = null
  ++voiceRun
  speech.stop()
  send('endMic')
}

// A local decoder can still have queued PCM before the first partial.
function supersedeSpeech() {
  if (mic && !handsFree()) return stopMic()
  targets.clear()
  stream.stop()
  turns.reset()
  ears.drop()
}

// Hands-free, only the words end. The microphone stays open.
function hush() {
  if (handsFree()) supersedeSpeech()
  else stopMic()
}

function dispose() {
  stopMic()
  speech.close()
  session.forget()
  control?.close()
  control = null
  if (overlay && !overlay.isDestroyed()) overlay.destroy()
  overlay = null
}

function closeSession() {
  if (ask) answerAsk(false)
  if (control) {
    if (pillFirst) hideAll()
    configure({ ...defaults }).catch((e) => send('error', e.message))
  } else {
    dispose()
    session.config = { ...defaults }
    send('configured', session.config)
    win.hide()
  }
  if (pillFirst) send('veil') // Out of sight the page draws nothing. The pill comes next.
}

// macOS shows the pill above full-screen apps only while FreeDive has no symbol in the Dock, and
// a symbol that has just come cannot go again within a second. So it comes only when it is of use:
// with the page for the setup, and when the user has hidden FreeDive.
function inDock() {
  if (pillFirst && process.platform === 'darwin' && !control && !app.dock.isVisible()) app.dock.show()
}
function outOfDock() {
  if (process.platform === 'darwin' && control && app.dock.isVisible()) app.dock.hide()
}
// The user hides FreeDive. A click on its symbol in the Dock brings it back.
function leave() {
  closeSession()
  setTimeout(inDock, 300) // First the app before gets the keyboard back.
}

function fault(reason) {
  stopMic()
  session.stop(reason)
  send('error', reason)
}

async function chooseRegion(language) {
  if (selecting) return
  stopMic()
  session.takeOver()
  const display = screen.getPrimaryDisplay()
  const picker = (selecting = new BrowserWindow({
    ...display.bounds,
    frame: false,
    transparent: true,
    hasShadow: false,
    show: false,
    resizable: false,
    skipTaskbar: true,
    enableLargerThanScreen: true,
    webPreferences: prefs('picker.cjs'),
  }))
  restrict(picker)
  picker.setAlwaysOnTop(true, 'screen-saver')
  const lang = language === 'zh' ? 'zh' : 'en'
  const result = Promise.withResolvers()
  function onSelect(event, region) {
    if (event.sender !== picker.webContents || event.senderFrame !== picker.webContents.mainFrame) return
    if (region && screen.getPrimaryDisplay().id === display.id) {
      try {
        viewport(display.bounds, region)
        result.resolve({
          ...region,
          displayId: display.id,
          scale: display.scaleFactor,
          screenWidth: display.bounds.width,
          screenHeight: display.bounds.height,
        })
      } catch {
        result.resolve(null)
      }
    }
    picker.destroy()
  }
  ipcMain.on('selection', onSelect)
  picker.once('closed', () => {
    ipcMain.off('selection', onSelect)
    selecting = null
    result.resolve(null)
    if (!win.isDestroyed()) win.show()
  })
  picker.webContents.on('render-process-gone', () => picker.destroy())
  try {
    await picker.loadFile(join(root, 'ui/select.html'), { query: { lang } })
    if (!picker.isDestroyed()) {
      win.hide()
      picker.show()
      picker.focus()
    }
    return await result.promise
  } finally {
    if (!picker.isDestroyed()) picker.destroy()
  }
}

// The page and the floating pill share one window. While it changes shape the page draws
// nothing, so neither is seen squeezed into the other's size. At the first start of all,
// macOS can show an old picture of the page seconds late. It also stays invisible there.
let veiled = false
let revealTimer
function veil(notify) {
  veiled = true
  clearTimeout(revealTimer)
  if (process.platform === 'darwin') win.setOpacity(0)
  if (notify) send('veil') // Else the page has asked for the change and knows it.
}
// The page says when it has drawn its new shape. If it never does, the window comes anyway.
function expectPage() {
  if (!veiled) return
  clearTimeout(revealTimer)
  revealTimer = setTimeout(reveal, 1500)
}
function reveal() {
  veiled = false
  clearTimeout(revealTimer)
  if (win.isDestroyed()) return
  if (process.platform === 'darwin') win.setOpacity(1)
  if (!control) return
  // Show the pill, but leave the keyboard with the app the user is in.
  if (process.platform === 'darwin' && app.isHidden()) app.show()
  if (!win.isVisible()) win.showInactive()
  send('pill', { shown: true })
  const next = wanted
  wanted = null
  next?.()
}

function makePanel() {
  win.setResizable(false)
  // On Windows, a floating window is above the others only as long as the taskbar is.
  win.setAlwaysOnTop(true, process.platform === 'win32' ? 'pop-up-menu' : 'floating')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  // That takes the symbol out of the Dock, but not when it has come less than a second ago.
  setTimeout(outOfDock, 1100)
  pill.open()
  inked.preview = inked.lasting = 0
  overlay = new BrowserWindow({
    ...control.area,
    frame: false,
    transparent: true,
    focusable: false,
    hasShadow: false,
    skipTaskbar: true,
    show: false,
    enableLargerThanScreen: true,
    webPreferences: prefs('overlay.cjs'),
  })
  restrict(overlay)
  overlay.setIgnoreMouseEvents(true, { forward: true })
  overlay.setAlwaysOnTop(true, 'pop-up-menu')
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  overlay.loadFile(join(root, 'ui/overlay.html')).then(() => overlay?.showInactive())
}

function makeStudio() {
  const area = screen.getPrimaryDisplay().workArea
  // The page for the setup is one column. Only the practice canvas needs a wide window.
  const width = Math.min(pillFirst ? 680 : 1120, area.width)
  const height = Math.min(pillFirst ? 920 : 820, area.height)
  pill.close()
  win.setAlwaysOnTop(false)
  win.setVisibleOnAllWorkspaces(false, { skipTransformProcessType: pillFirst })
  win.setResizable(true)
  win.setMinimumSize(Math.min(680, width), Math.min(620, height))
  win.setBounds({
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width,
    height,
  })
}

// --- The pill is the app. No window comes first, and nothing needs a setup. ---

function hideAll() {
  win.hide()
  // From the pill, this also gives the keyboard back to the app before.
  if (process.platform === 'darwin') app.hide()
}

// Put the app before in front again, so FreeDive knows where to click and type.
async function stepBack() {
  if (process.platform === 'darwin') await giveBack(electron).catch(() => {}) // Then macOS chooses.
  hideAll()
  await new Promise((resolve) => setTimeout(resolve, 80))
}

// The model the user has agreed to, or else the built-in commands.
function pillOptions() {
  if (pillSettings) return pillSettings
  const common = { desktop: true, region: null, speed: 'fast', quick: true, guide: false }
  // Without its files the built-in commands take over, never a service on the internet.
  if (choice.own && config.own) return { ...common, mode: 'vision', modelSlot: 'own', brain: 'single' }
  const modelSlot = choice.vision && defaultVisionSlot(config)
  if (!modelSlot) return { ...common, mode: 'local', localOcr: true }
  return { ...common, mode: 'vision', modelSlot, brain: choice.brain, incremental: true, continuous: true, prelocate: false }
}

async function openPill(notify = true) {
  if (!control) {
    await stepBack()
    if (control || selecting) return
  }
  try {
    await configure(pillOptions(), notify)
  } catch (e) {
    // Old settings can point to a display or a service that is gone.
    if (!pillSettings && choice.brain !== 'dual') throw e
    pillSettings = null
    choice = { ...choice, brain: 'single' }
    await configure(pillOptions(), notify)
  }
}

// Without the own AI the pill goes back to the built-in commands. A service on
// the internet only comes in when the user starts it.
async function useOwn(on) {
  adoptSetup()
  pillSettings = null
  choice = { brain: 'single', vision: false, own: on }
  if (control) await openPill(false)
  // It needs some seconds to load, so it does that before the first request.
  if (on && control) ownAi.address().catch(() => {})
}

function showProblem(e) {
  inDock()
  win.show()
  send('error', e.message)
}

// What stops control is said in the pill. If it stops again right after that, the pill
// cannot work here, and the page for the setup says so.
let faultAt = -Infinity
function recover(reason) {
  const again = performance.now() - faultAt < 10000
  faultAt = performance.now()
  closeSession()
  if (!pillFirst) return send('error', reason)
  if (again) return showProblem(Error(reason))
  openPill().then(() => send('error', reason), showProblem)
}

// The Dock, the menu bar and a second start all bring FreeDive back.
function wake() {
  clearTimeout(comeback)
  away = ''
  if (!pillFirst) {
    win.show()
    return win.focus()
  }
  if (!opened || selecting) return
  if (control) {
    // Opened once more, FreeDive gets its symbol back from macOS. If it kept it, the pill would
    // take the user from an app in full screen to the desktop.
    outOfDock()
    return summon(true)
  }
  if (win.isMinimized()) win.restore()
  if (win.isVisible()) return win.focus()
  openPill().catch(showProblem)
}

// The shortcut puts the cursor into the pill. Pressed again, it gives the
// keyboard back to the app before.
function summon(on = !win.isFocused()) {
  if (on) {
    if (process.platform === 'darwin') app.focus({ steal: true })
    win.focus()
  } else control.restore(AbortSignal.timeout(1500)).catch(() => win.blur())
  send('pill', { summon: on })
}

// After sleep, a locked screen or a new display the pill returns by itself.
function comeBack(ms = 900) {
  clearTimeout(comeback)
  comeback = setTimeout(() => {
    away = ''
    if (!control && !win.isVisible()) openPill().catch(inDock)
  }, ms)
}

// A key in the key store of the system needs no click. The system may ask
// first, so the pill is already there to show who wants to know.
function unlockSaved() {
  if (!choice.vision || setup.status().source !== 'locked') return
  setTimeout(async () => {
    if (!control || session.controller || (mic && !free)) return
    try {
      setup.unlock()
    } catch {
      return // The card offers it again.
    }
    adoptSetup()
    pillSettings = null
    await configure(pillOptions(), false).catch(() => {})
    send('connection', capabilities())
    if (ask) showAsk()
  }, 600)
}

const restful = (phase) => ['idle', 'done', 'error'].includes(phase)

// An AI app has opened FreeDive. The pill asks first, as it does for a click.
function askAgent(name) {
  ask ??= { id: 'agent-' + Date.now(), name }
  showAsk()
}
function showAsk() {
  if (!ask || !opened) return
  if (!control) return openPill().catch(showProblem)
  if (!restful(session.state.phase)) return
  const zh = pageLang === 'zh'
  ask.trust = session.config.onlyRisky // What the card says is what the yes means.
  send('state', {
    step: 0,
    phase: 'review',
    id: ask.id,
    ask: true,
    ...(free && { word: ears.ask(ask.id, { hard: true, lang: pageLang }) }),
    text: zh ? `${callAgent(ask.name)} 想使用 FreeDive` : `${ask.name} wants to use FreeDive`,
    review: ask.trust
      ? zh
        ? '它可以查看你的主屏。它会直接点击和输入，只在有风险的步骤前询问。'
        : 'It can see your main screen. It clicks and types without asking, except before risky steps.'
      : lists
        ? zh
          ? '它可以查看你的主屏并提出操作。点击和输入都要先经你同意。'
          : 'It can see your main screen and suggest steps. Nothing is clicked or typed before your yes.'
        : zh
          ? '它可以查看你的主屏并提出操作。每次点击都会先问你。'
          : 'It can see your main screen and suggest steps. You approve every click.',
  })
}
async function answerAsk(yes) {
  const { name, trust } = ask
  if (yes && !bridge) await enableAgents()
  ask = null
  if (yes && trust) session.trust(name)
  try {
    writeAnswer(answerFile(app.getPath('userData')), yes)
  } catch {} // The app then waits a little longer.
  if (yes)
    session.update('done', pageLang === 'zh' ? `${callAgent(name)} 现在可以使用 FreeDive` : `${name} can use FreeDive now`)
}
// The answer to the question in the pill, by a click or by voice.
async function answer(id, yes) {
  if (!ask || id !== ask.id) return session.review(id, yes)
  if (yes) return answerAsk(true)
  // Agents may still be allowed from before. Without the pill they can do nothing.
  if (bridge) return leave()
  await answerAsk(false)
  session.update('idle', '')
}
// Not every AI app tells its name.
const callAgent = (name) => (name === 'An AI app' && pageLang === 'zh' ? 'AI 应用' : name)

// While the pill is on the screen macOS shows no Dock icon. This one stays.
const trayActions = {
  show: () => wake(),
  hide: () => (control ? leave() : stepBack()),
  settings: () => once(() => send('hub')),
  quit: () => app.quit(),
}
// Does it at once when FreeDive is on the screen, else as soon as it is.
function once(next) {
  if (control) return next()
  if (win.isVisible()) return win.focus(), next()
  wanted = next
  wake()
}
function makeTray() {
  const mac = process.platform === 'darwin'
  const image = nativeImage.createFromPath(join(root, 'assets', mac ? 'trayTemplate.png' : 'icon.png'))
  tray = new Tray(mac ? image : image.resize({ width: 32, height: 32, quality: 'best' }))
  tray.setToolTip('FreeDive')
  labelTray()
  if (process.platform === 'linux') return tray.on('click', wake)
  // A click opens a card in the look of FreeDive. A right click opens the menu of the system.
  menuCard = createMenuCard({
    BrowserWindow,
    ipcMain,
    screen,
    tray,
    page: join(root, 'ui/menu.html'),
    webPreferences: prefs('menu.cjs'),
    restrict,
    actions: trayActions,
  })
  const system = () => {
    menuCard.close()
    tray.popUpContextMenu(trayMenu)
  }
  if (mac) tray.setIgnoreDoubleClickEvents(true)
  else
    tray.on('double-click', () => {
      menuCard.close()
      wake()
    })
  tray.on('mouse-enter', () => menuCard.prepare(pageLang).catch(() => {}))
  tray.on('click', (e) => (e.ctrlKey ? system() : menuCard.toggle(pageLang).catch(system)))
  tray.on('right-click', system)
}
function labelTray() {
  const zh = pageLang === 'zh'
  trayMenu = Menu.buildFromTemplate([
    { label: zh ? '显示 FreeDive' : 'Show FreeDive', click: trayActions.show },
    { label: zh ? '隐藏' : 'Hide', click: trayActions.hide },
    { type: 'separator' },
    { label: zh ? '设置…' : 'Settings…', click: trayActions.settings },
    { type: 'separator' },
    { label: zh ? '退出 FreeDive' : 'Quit FreeDive', click: trayActions.quit },
  ])
  if (process.platform === 'linux') tray?.setContextMenu(trayMenu)
}

async function configure(options, notify = true) {
  const settings = executionSettings(
    { ...options, approveList: lists && listsWork, onlyRisky: alone && listsWork, handsFree: free },
    config,
    !!goalVerifier,
    !!fastDecider,
  )
  if (app.isPackaged && ((settings.brain === 'dual' && ['proxy', 'jev-proxy'].includes(base.dualDecider)) ||
      (options.verifyGoal && base.goalDecider === 'jev-proxy')))
    throw Error('安装版不支持内部决策代理。使用 Jev 请选择 jev 并设置 TYPESAFE_API_KEY')
  if (settings.brain === 'dual' && base.dualDecider === 'jev' && !fastProvider)
    throw Error('请设置 TypeSafe 官方密钥 TYPESAFE_API_KEY 或 JEV_API_KEY 后重启')
  if (settings.brain === 'dual' && !settings.guide && !fastProvider && base.dualDecider !== 'planner' &&
      !(base.dualDecider === 'valen' && !base.valenUrl))
    throw Error('双脑决策服务配置不完整，请检查 FREEDIVE_DUAL_DECIDER、模型地址和密钥')
  const { region } = settings
  if (region) {
    const d = screen.getPrimaryDisplay()
    if (
      d.id !== region.displayId ||
      d.scaleFactor !== region.scale ||
      d.bounds.width !== region.screenWidth ||
      d.bounds.height !== region.screenHeight
    )
      throw Error('请重新框选屏幕区域')
    viewport(d.bounds, region)
  }
  const wasDesktop = !!control
  dispose()
  // The model takes much memory. It only stays there while it is in use.
  if (settings.mode !== 'vision' || settings.modelSlot !== 'own') ownAi.stop()
  try {
    if (settings.desktop !== wasDesktop) veil(notify)
    if (settings.desktop) {
      accessibility?.warm()
      // An Intel Mac that has Tesseract will not need its own reader.
      if (!intelMac || findTesseract() === 'tesseract') systemOcr?.warm()
      control = new Control(electron, pill, {
        region,
        overlay: mark,
        locate: host.locate,
        escape: () => {
          if (!selecting) {
            hush()
            session.escape()
          }
        },
        user: ({ onPanel, changedFocus }) => {
          if ((session.state.phase !== 'review' && !session.looking) || changedFocus) {
            if (!onPanel && (changedFocus || turns.acoustic || (turns.current && !turns.current.committed))) supersedeSpeech()
            session.takeOver()
          }
        },
        fault: recover,
      })
      makePanel()
    } else if (wasDesktop) makeStudio()
    session.config = settings
    if (settings.desktop) pillSettings = options
  } catch (e) {
    dispose()
    makeStudio()
    session.config = { ...defaults }
    send('configured', session.config)
    expectPage()
    if (win.isVisible()) inDock()
    throw e
  }
  if (notify) send('configured', settings)
  expectPage()
  session.update('idle', '')
}

async function startMic(inStudio = false) {
  if (inStudio && (session.config.mode !== 'local' || control || session.config.guide || session.controller))
    throw Error('请先回到本地练习画布')
  if (mic) stopMic()
  const run = ++voiceRun
  if (process.platform === 'darwin' && !(await systemPreferences.askForMediaAccess('microphone'))) {
    throw Error('麦克风权限未开启')
  }
  if (run !== voiceRun) return
  if (!modelFiles(config.voicePath)) throw Error('运行 npm run voice:install 安装中英语音包')
  const started = performance.now()
  // Hands-free, nothing is drawn, looked at or sent before a command for FreeDive.
  const calm = !inStudio && handsFree()
  if (!inStudio && !calm && (session.config.incremental || session.config.fastDecision)) onset = new VoiceOnset(timing)
  speech.start({
    path: config.voicePath,
    speed: session.config.speed,
    lookahead: calm
      ? 'always'
      : session.config.continuous
        ? 'continuous'
        : session.config.incremental && !session.config.localOcr,
    onError() {
      if (run === voiceRun) fault('语音模型启动失败，请检查模型文件')
    },
    onReady() {
      if (run !== voiceRun || !mic) return
      timing('speechReady', started)
      send('voiceReady')
    },
    onText(text, final) {
      if (run !== voiceRun || !mic) return
      if (inStudio) {
        send('studioTranscript', { text, final })
        return
      }
      if (handsFree()) return ears.hear(text, final)
      onset?.transcript(final)
      turns.local(text, final)
    },
  })
  if (run !== voiceRun) return
  mic = true
  openedMicAt = performance.now()
  ears.reset()
  if (session.config.prelocate && !inStudio && !calm && !session.controller) void targets.warm()
  return 16000
}

function permissionHandlers() {
  const profile = win.webContents.session
  const audioOnly = (wc, permission) => wc === win.webContents && permission === 'media' && mic
  profile.setPermissionCheckHandler(audioOnly)
  profile.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(!!(audioOnly(wc, permission) && details.mediaTypes?.every((t) => t === 'audio')))
  })
}

function capabilities() {
  return {
    connection: setup.status(),
    canInstallVoice: !config.voicePath,
    mode: session.config.mode,
    settings: session.config,
    ...modelMenu(config),
    ownAi: ownAi.status(),
    fastDecider: fastProvider ? { name: fastProvider.name, model: fastProvider.model, endpoint: fastProvider.endpoint } : null,
    goalVerifier: goalVerifier ? { name: goalVerifier.name, endpoint: goalVerifier.endpoint } : null,
    defaultVisionSlot: defaultVisionSlot(config),
    voice: !!modelFiles(config.voicePath),
    hotkey: shortcut,
    voiceHotkey: voiceShortcut,
    platform: process.platform,
    pillFirst,
  }
}

// AI apps (MCP clients) reach FreeDive through a loopback bridge. The user
// allows it once in the pill; FREEDIVE_MCP_PORT and FREEDIVE_MCP_TOKEN still work.
const envBridge = !!(process.env.FREEDIVE_MCP_PORT && process.env.FREEDIVE_MCP_TOKEN?.trim())
const agentFile = bridgeFile(app.getPath('userData'))
const controlOff = 'Screen control is off. Ask the user to open FreeDive so that its pill is on the screen.'
const notAnswered = 'The user has not answered yet. Ask them to answer in the FreeDive pill, then try again.'
function mayAct() {
  if (ask) throw Error(notAnswered)
  if (!control) throw Error(controlOff)
}
function carryOut(agent, goal, submit) {
  mayAct()
  supersedeSpeech()
  const job = jobs.begin(agent, goal, submit)
  // The names that FreeDive has read are for the user only.
  const { steps, ...state } = session.state
  return { ...state, job }
}

async function openBridge(port, token) {
  await bridge?.close()
  bridge = null
  bridge = await startBridge({
    port,
    token,
    status: () => ({
      desktop: !!control && !ask,
      guide: session.config.guide,
      phase: session.state.phase,
      waiting: !!ask,
      job: jobs.view(),
      ...(session.config.approveList && { lists }),
      ...(session.config.onlyRisky && { alone: true }),
    }),
    start({ agent }) {
      if (!control) askAgent(agent || 'An AI app')
    },
    async observe(signal, { agent }) {
      mayAct()
      try {
        const focus = focusToken()
        const image = await snapshot(electron, control, pill, session.config.region, signal)
        session.looked(focus)
        // The user sees in the pill who has looked.
        send('pill', { seen: callAgent(agent || 'An AI app') })
        return image
      } catch (error) {
        // Most often a permission is missing. The pill has the button for it.
        if (!signal.aborted && restful(session.state.phase)) send('error', error.message)
        throw error
      }
    },
    read: (image, signal, language) => everyWord.scan(image, signal, language || config.ocrLang),
    annotate: (a) => {
      mayAct()
      if (!overlay || overlay.isDestroyed()) throw Error(controlOff)
      mark(a)
    },
    act: (actions, goal, { agent }) =>
      carryOut(agent, goal, () => session.submitActions(actions, goal, agent || 'An AI app')),
    submit: (command, { agent }) =>
      carryOut(agent, command, () => session.submitLocalCommand(command, agent || 'An AI app')),
    stop: ({ clear, job }) => {
      // An AI app can take back its own steps. By then others may run.
      if (job !== undefined && !jobs.unfinished(job)) return
      hush()
      session.stop(undefined, false)
      if (clear) mark({ name: 'clear' })
    },
  })
  return bridge
}

// Keep the port and token across restarts so agent configs stay valid.
let bridgeRecord = null
async function enableAgents() {
  const saved = readBridgeRecord(agentFile)
  const token = saved?.token || newToken()
  let opened
  try {
    opened = await openBridge(saved?.port || 0, token)
  } catch {
    // The saved port is taken. Any free port works: agents read the file on every call.
    opened = await openBridge(0, token)
  }
  bridgeRecord = { port: opened.port, token }
  writeBridgeRecord(agentFile, bridgeRecord)
}

async function disableAgents() {
  await bridge?.close()
  bridge = bridgeRecord = null
  removeBridgeRecord(agentFile)
}

const agentDirs = () => ({ appData: app.getPath('appData'), home: app.getPath('home') })

// Pages that explain where to get a key or a local model app. The renderer
// sends only a provider name, never a URL.
const HELP_PAGES = {
  deepseek: 'https://platform.deepseek.com/api_keys',
  openai: 'https://platform.openai.com/api-keys',
  anthropic: 'https://console.anthropic.com/settings/keys',
  gemini: 'https://aistudio.google.com/apikey',
  openrouter: 'https://openrouter.ai/keys',
  ollama: 'https://ollama.com/download',
  lmstudio: 'https://lmstudio.ai',
  lists: 'https://github.com/lusknchars/free-dive/blob/main/docs/getting-started.md#lists',
  listsZh: 'https://github.com/lusknchars/free-dive/blob/main/docs/getting-started.zh-CN.md#lists',
  runtime: 'https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist',
}

const agentServer = () => serverCommand({ execPath: process.execPath, root, file: agentFile })

function agentStatus() {
  return {
    enabled: !!bridge,
    managed: envBridge,
    apps: installedAgentApps(agentDirs()),
    added: addedAgentApps(agentDirs()),
    snippets: agentSnippets(agentServer()),
  }
}

// macOS runs an app from its disk image, or from Downloads, on a read-only path
// that is gone later. No AI app could start FreeDive from there.
function mustStay() {
  if (process.platform !== 'darwin') return
  try {
    accessSync(process.execPath, constants.W_OK)
  } catch (e) {
    if (e.code === 'EROFS') throw Error('请先把 FreeDive 拖到“应用程序”文件夹，再从那里打开它。')
  }
}

// What this computer lacks to read its screen, or ''. The pill may have started while
// FreeDive looked for Tesseract. With a gap, every step asks as it does without a switch.
async function lookGap() {
  const { ocrLang } = config
  const built = systemOcr && !intelMac && (!windowsOcr || (await windowsOcr.reads(ocrLang)))
  const gap = await listGap(app.getPreferredSystemLanguages()[0], ocrLang, built ? null : tesseractLanguages)
  listsWork = !gap
  session.setApproveList(lists && listsWork && !!control)
  session.setOnlyRisky(alone && listsWork && !!control)
  if (ask && control) showAsk() // Its card says how the app would work.
  return gap
}

function register() {
  let probing = false
  const valid = (e) =>
    !win.isDestroyed() &&
    e.sender === win.webContents &&
    e.senderFrame === win.webContents.mainFrame &&
    sameWindowUrl(e.senderFrame.url, winURL)
  ipcMain.on('reply', (e, id, value) => {
    if (valid(e)) requests.get(id)?.(value)
  })
  ipcMain.on('pcm', (e, chunk) => {
    if (!valid(e) || !mic || !(chunk instanceof Float32Array) || chunk.length > 2400) return
    if (onset?.push(chunk)) {
      const { task, controller } = session
      if (session.config.fastDecision) {
        if (turns.onset(() => session.task === task && session.controller === controller)) onset.held()
      } else if (controller && !(task?.flow?.started && !task.flow.ended)) {
        session.takeOver('正在听你的新指令')
        onset.held()
      }
    }
    speech.push(chunk)
  })
  ipcMain.handle('control', async (e, op, data) => {
    if (!valid(e)) return
    try {
      switch (op) {
        case 'boot': {
          // A page that loads in desktop mode has missed where the pill is.
          if (control) pill.open()
          if (data === 'zh' || data === 'en') pageLang = data
          labelTray()
          const start = startAs
          startAs = 'window'
          return { ...capabilities(), start }
        }
        case 'doctor':
          return await runDoctor({
            systemPreferences,
            config,
            settingsFile,
            reads: () => windowsOcr && windowsOcr.reads(config.ocrLang),
            shortcuts: {
              panel: shortcut,
              voice: voiceShortcut,
              wanted: { panel: base.shortcuts, voice: base.voiceShortcuts },
            },
          })
        case 'openSettings':
          if (
            process.platform === 'darwin' &&
            typeof data === 'string' &&
            Object.values(MAC_SETTINGS_URLS).includes(data)
          )
            await shell.openExternal(data)
          else if (process.platform === 'darwin' && Object.hasOwn(MAC_SETTINGS_URLS, String(data)))
            await shell.openExternal(MAC_SETTINGS_URLS[data])
          break
        case 'reloadLanguage':
          if (control || selecting) return
          dispose()
          session.config = { ...defaults }
          // The renderer cannot navigate. Reload only the existing packaged window.
          win.webContents.reload()
          break
        case 'testConnection':
          if (selecting) throw Error('请先退出桌面控制')
          if (probing) return 'busy'
          probing = true
          try {
            return await probeConnection(data)
          } finally {
            probing = false
          }
        case 'listModels':
          if (selecting) throw Error('请先退出桌面控制')
          if (probing) return 'busy'
          probing = true
          try {
            return await listModels(data)
          } finally {
            probing = false
          }
        case 'agents':
          return agentStatus()
        case 'setAgents':
          if (envBridge) return agentStatus()
          if (data === true) await enableAgents()
          else await disableAgents()
          return agentStatus()
        case 'copyAgent': {
          const text = agentSnippets(agentServer())[data]
          if (!['claudeCode', 'codex', 'vscode', 'json'].includes(data) || typeof text !== 'string') return false
          mustStay()
          clipboard.writeText(text)
          return true
        }
        case 'addAgent':
          if (!AGENT_APPS.includes(data)) return 'missing'
          mustStay()
          if (!bridge && !envBridge) await enableAgents()
          return await connectAgentApp(data, agentDirs(), agentServer(), {
            run: promisify(execFile),
            open: (link) => shell.openExternal(link),
            copy: (text) => clipboard.writeText(text),
          })
        case 'approveList': {
          lists = data === true
          session.setApproveList(lists && !!control)
          // The card tells the user what this computer lacks for it.
          return lists ? await lookGap() : ''
        }
        case 'onlyRisky': {
          alone = data === true
          if (alone) return await lookGap()
          session.setOnlyRisky(false)
          if (ask && control) showAsk()
          return ''
        }
        case 'handsFree': {
          const on = data === true
          if (on === free) return ''
          free = on
          session.setHandsFree(handsFree())
          if (mic) stopMic() // The page opens it again in the new way.
          if (free) await lookGap()
          return ''
        }
        case 'openHelp':
          if (typeof data === 'string' && Object.hasOwn(HELP_PAGES, data)) await shell.openExternal(HELP_PAGES[data])
          break
        case 'saveConnection':
        case 'unlockConnection':
        case 'clearConnection':
          if (selecting) throw Error('请先退出桌面控制')
          if (op === 'saveConnection') setup.save(data)
          else if (op === 'unlockConnection') setup.unlock()
          else setup.clear()
          adoptSetup()
          pillSettings = null
          // The card says who gets the pictures before its button starts the
          // model. The full settings ask in a second step.
          choice = {
            brain: data?.brain === 'dual' ? 'dual' : 'single',
            vision: data?.start === true,
            own: choice.own && data?.start !== true,
          }
          if (control) await openPill(false)
          else await configure({ ...defaults }, false)
          return capabilities()
        case 'useModel':
          pillSettings = null
          choice = { brain: data?.brain === 'dual' ? 'dual' : 'single', vision: true, own: false }
          if (control) await openPill(false)
          return capabilities()
        case 'installOwn':
          ownAi.install().then(adoptSetup, () => {})
          return capabilities()
        case 'stopOwn':
          ownAi.pause()
          return capabilities()
        case 'useOwn':
          if (data === true && !ownAi.ready) throw Error('本机 AI 的文件不完整，请重新下载')
          await useOwn(data === true)
          return capabilities()
        case 'removeOwn':
          if (choice.own) await useOwn(false)
          await ownAi.remove()
          adoptSetup()
          return capabilities()
        case 'installVoice':
          if (selecting || installing || config.voicePath) throw Error('请检查语音包路径')
          if (!modelFiles()) {
            installing = true
            try {
              await promisify(execFile)(process.execPath, [join(root, 'tools', 'voice-install.mjs')], {
                env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
                windowsHide: true,
                timeout: 900000,
                maxBuffer: 4 * 1024 * 1024,
              })
              if (!modelFiles()) throw Error()
            } catch {
              throw Error('下载失败，请检查网络后重试')
            } finally {
              installing = false
            }
          }
          return capabilities()
        case 'selectRegion':
          return await chooseRegion(data)
        case 'layout':
          pill.layout(data)
          break
        case 'drag':
          return pill.drag(data)
        case 'painted':
          reveal()
          break
        case 'anchors':
          geometry = data
          break
        case 'openPill':
          choice = {
            brain: data?.brain === 'dual' ? 'dual' : 'single',
            vision: data?.own !== true && data?.vision === true,
            own: data?.own === true,
          }
          try {
            if (!control) await openPill()
            unlockSaved()
          } catch (e) {
            inDock()
            win.show()
            throw e
          } finally {
            opened = true
          }
          if (ask) showAsk()
          return capabilities()
        case 'openWindow':
          if (control) await configure({ ...defaults }, false)
          inDock()
          win.show()
          win.focus()
          return capabilities()
        case 'configure':
          if (pillFirst && data?.desktop === true && !control) await stepBack()
          try {
            await configure(data)
          } catch (e) {
            // The page has room to say what is wrong. It hears it after the new settings.
            if (pillFirst && !control) showProblem(e)
            throw e
          }
          break
        case 'submit':
          if (typeof data === 'string') {
            supersedeSpeech()
            session.submit(data)
          }
          break
        case 'erase':
          mark({ name: 'clear' })
          break
        case 'stop':
          hush()
          session.stop()
          mark({ name: 'clear' })
          break
        case 'escape':
          // Desktop Escape is handled independently by the hardware poll.
          if (!control) {
            stopMic()
            session.escape()
          }
          break
        case 'exit':
          leave()
          break
        case 'mic':
          if (data === 'free' && !handsFree()) return
          if (data === true || data === 'free' || data === 'studio') {
            const rate = await startMic(data === 'studio')
            // A click means: the next words are for you.
            if (rate && data === true && handsFree()) ears.call()
            return rate
          }
          stopMic()
          break
        case 'wake':
          if (handsFree() && mic) ears.call()
          break
        case 'review':
          await answer(data.id, data.accept === true)
          break
        case 'pause':
          supersedeSpeech()
          session.takeOver()
          break
        case 'resume':
          supersedeSpeech()
          session.resume()
          break
        case 'fault':
          fault(String(data).slice(0, 180))
          break
        case 'reset':
          hush()
          session.forget()
          break
        case 'quit':
          // Closing the page for the setup leads back to the pill.
          if (pillFirst && data !== true && !control) await openPill().catch(() => app.quit())
          else app.quit()
          break
        case 'minimize':
          if (!control) win.minimize()
          break
        case 'maximize':
          if (!control) win.isMaximized() ? win.unmaximize() : win.maximize()
          break
      }
    } catch (e) {
      return { error: e.message }
    }
  })
}

app.whenReady().then(async () => {
  // Dark too: the menus and lists that the computer draws itself.
  nativeTheme.themeSource = 'dark'
  setup = createSetup({
    safeStorage: electron.safeStorage,
    directory: app.getPath('userData'),
    base,
  })
  adoptSetup()
  Menu.setApplicationMenu(
    process.platform === 'darwin'
      ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }])
      : null,
  )
  win = new BrowserWindow({
    icon: join(root, 'assets/icon.png'),
    width: 1120,
    height: 820,
    frame: false,
    transparent: true,
    show: false,
    hasShadow: false,
    // One click on the pill is enough while another app is in front.
    acceptFirstMouse: true,
    webPreferences: prefs('preload.cjs'),
  })
  restrict(win)
  pill = new Pill({ win, screen, send, file: join(app.getPath('userData'), 'pill.json') })
  makeStudio()
  permissionHandlers()
  register()
  shortcut = registerShortcut(globalShortcut, base.shortcuts, () => {
    if (pillFirst) {
      if (selecting) return
      if (control) return summon()
      if (win.isVisible()) return stepBack()
      wanted = () => summon(true)
      return wake()
    }
    if (win.isVisible()) {
      closeSession()
      win.hide()
    } else {
      win.show()
      win.focus()
    }
  })
  voiceShortcut = registerShortcut(globalShortcut, base.voiceShortcuts, () => {
    if (!win || win.isDestroyed() || selecting) return
    if (pillFirst && control) return send('voiceToggle')
    if (pillFirst && !win.isVisible()) {
      wanted = () => send('voiceToggle')
      return wake()
    }
    if (!win.isVisible()) win.show()
    win.focus()
    send('voiceToggle')
  })
  win.webContents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' && (input.meta || input.control) && input.key.toLowerCase() === 'q')
      app.quit()
  })
  win.webContents.on('input-event', (_event, { type }) => control?.own(type))
  win.webContents.on('render-process-gone', () => app.quit())
  win.on('close', () => {
    selecting?.destroy()
    menuCard?.destroy()
    dispose()
  })
  app.on('activate', wake)
  app.on('second-instance', (_event, argv, _directory, extra) => {
    const agent = extra?.agent ? agentName(['--agent=' + extra.agent]) : agentName(argv)
    if (!agent) return wake()
    if (!control || (!bridge && !envBridge)) return askAgent(agent)
    // The AI app cannot find a bridge that is open. Tell it again where it is.
    if (bridgeRecord) writeBridgeRecord(agentFile, bridgeRecord)
  })
  if (pillFirst) {
    try {
      makeTray()
    } catch {} // Some Linux desktops have no place for it.
  }
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(event, (_event, _display, changed) => {
      // The Dock or Stage Manager can resize the work area as apps open and
      // close, and macOS reports color and refresh changes with no metric
      // named at all. Control is laid out on the display bounds and scale,
      // so only a change to those ends it.
      if (
        event === 'display-metrics-changed' &&
        Array.isArray(changed) &&
        !changed.some((m) => m === 'bounds' || m === 'scaleFactor' || m === 'rotation')
      )
        return pill.reflow()
      selecting?.destroy()
      if (control) {
        closeSession()
        if (pillFirst) away = 'display'
      }
      if (away === 'display') comeBack()
    })
  }
  // Sleep or a locked screen ends control and stops listening.
  for (const event of ['suspend', 'lock-screen'])
    electron.powerMonitor.on(event, () => {
      clearTimeout(comeback)
      const showing = !!control || !!away
      if (control) closeSession()
      else {
        session.stop()
        stopMic()
      }
      // Waking up is not enough while the screen is still locked.
      if (pillFirst && showing) away = event === 'suspend' && away !== 'lock' ? 'sleep' : 'lock'
    })
  electron.powerMonitor.on('resume', () => away === 'sleep' && comeBack(1500))
  electron.powerMonitor.on('unlock-screen', () => away && comeBack())
  await win.loadFile(index)
  if (!pillFirst) win.show()
  else
    setTimeout(() => {
      // The page has not asked for the pill. Never stay out of sight.
      if (opened) return
      opened = true
      win.webContents.insertCSS('.blank { opacity: 1 !important }').catch(() => {})
      win.show()
    }, 8000)
  if (envBridge) {
    try {
      await openBridge(Number(process.env.FREEDIVE_MCP_PORT), process.env.FREEDIVE_MCP_TOKEN)
    } catch (e) {
      console.error('[free-dive] MCP bridge failed to start:', e?.message || e)
    }
  } else if (readBridgeRecord(agentFile)) {
    await enableAgents().catch(() => {})
  }
})
const opener = agentName(process.argv)
if (pillFirst && opener) app.whenReady().then(() => askAgent(opener))
app.on('window-all-closed', () => app.quit())
app.on('will-quit', () => {
  ownAi.close()
  accessibility?.close()
  systemOcr?.close()
  bridge?.close()
  globalShortcut.unregisterAll()
})
