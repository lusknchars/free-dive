// FreeDive without a screen: the real bridge, session and list of steps, wired
// like desktop/main.mjs. The MCP tests talk to it over HTTP.
import { startBridge } from '../desktop/bridge.mjs'
import { createJobs } from '../desktop/jobs.mjs'
import { Session } from '../src/session.mjs'

export const TOKEN = 'a'.repeat(64)
export const PICTURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

export async function fakeApp({ perform = async () => {}, desktop = true, port = 0, lists = false } = {}) {
  const jobs = createJobs()
  const app = { desktop, waiting: false, asked: [], seen: [], marks: [], steps: [], done: [] }
  // With one yes for a whole list, only the steps that are flagged ask alone here.
  const flag = async (a) => a.review ?? ''
  const survey = async (a, steps) => ({
    risks: await Promise.all(steps.map((step, i) => flag(i ? step : a))),
    names: steps.map(() => ''),
    seen: new Map(),
  })
  const act = async (a, _config, signal) => {
    await perform(a, signal)
    app.done.push(a.name)
  }
  const host = { perform: act, plan: async () => [], focusToken: () => 1, survey, stepRisk: flag }
  const session = new Session(host, (state) => {
    const agent = jobs.follow(state, session.task)
    app.steps.push({ phase: state.phase, agent })
  })
  session.config = { ...session.config, desktop: true, countdown: false, mode: 'local', approveList: lists }
  const mayAct = () => {
    if (!app.desktop) throw Error('控制已关闭')
  }
  const carryOut = (agent, goal, submit) => {
    mayAct()
    const job = jobs.begin(agent, goal, submit)
    const { steps, ...state } = session.state
    return { ...state, job }
  }
  const bridge = await startBridge({
    port,
    token: TOKEN,
    status: () => ({
      desktop: app.desktop,
      guide: session.config.guide,
      phase: session.state.phase,
      waiting: app.waiting,
      job: jobs.view(),
      ...(lists && { lists }),
    }),
    start: ({ agent }) => {
      app.asked.push(agent)
      app.onAsk?.()
    },
    observe: (_signal, { agent }) => {
      mayAct()
      app.seen.push(agent)
      return PICTURE
    },
    annotate: (item, { agent }) => {
      mayAct()
      app.marks.push({ name: item.name, agent })
    },
    act: (actions, goal, { agent }) => carryOut(agent, goal, () => session.submitActions(actions, goal)),
    submit: (command, { agent }) => carryOut(agent, command, () => session.submitLocalCommand(command)),
    stop: ({ job }) => {
      if (job !== undefined && !jobs.unfinished(job)) return
      session.stop()
    },
  })
  return Object.assign(app, {
    session,
    jobs,
    port: bridge.port,
    url: `http://127.0.0.1:${bridge.port}`,
    close: () => bridge.close(),
    answer: (yes) => session.review(session.state.id, yes),
  })
}
