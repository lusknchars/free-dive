// The last steps an AI app has sent and how they ended. The app asks for the
// end later, so the answer stays until the next steps come in.
export function createJobs() {
  let job = null
  let count = 0
  const view = () =>
    job && { id: job.id, phase: job.phase, text: job.text, outcome: job.outcome, goal: job.goal }

  return {
    view,
    unfinished: (id) => !!job && job.id === id && !job.outcome,

    // submit() starts a task in the session. If it throws, nothing has changed.
    begin(agent, goal, submit) {
      const before = job
      job = { id: ++count, task: null, agent, goal: goal.slice(0, 200), phase: '', text: '', outcome: '' }
      try {
        submit()
      } catch (e) {
        job = before
        throw e
      }
      return view()
    },

    // Takes every state of the session together with its task. Returns the name
    // of the AI app while the state is about its steps.
    follow({ phase, text }, task) {
      if (!job || job.outcome) return ''
      job.task ??= task
      if (job.task !== task) {
        job.outcome = 'replaced'
        return ''
      }
      job.phase = phase
      job.text = text
      job.outcome =
        { done: 'done', error: 'failed', paused: 'taken_over', idle: text === '已取消操作' ? 'refused' : 'stopped' }[
          phase
        ] ?? ''
      return job.agent
    },
  }
}
