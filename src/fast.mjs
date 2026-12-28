import { action } from './actions.mjs'
import { heard, planLocal, shortcut } from './local.mjs'

// Exact shortcuts only. The broad offline grammar must not swallow
// conditions or negate a user's model request ("scroll down if ...").
const point = /^(click|move|mark|circle|点击|移动|标注|圈出)\s*(-?\d+)\s*[,，]\s*(-?\d+)$/i
const more = /^(?:a (?:little|bit) more|scroll a little more|再多一点|再滚一点|再滚动一点)$/i
const quotedLabel = /^(click |circle |mark |点击|圈出|标注)\s*("[^"\n]*"|“[^”\n]*”|「[^」\n]*」)$/i

// The only two-step shortcut. Require a single matching pair and consume the
// whole command so a trailing condition or third action cannot be dropped.
const findQuery = /^(?:find then type "([^"“”「」]*)"|查找，然后输入“([^"“”「」]*)”)$/i

// Hands-free, words to type and keys to press need no model: the user has just said them.
// Names on the screen stay with the model, and so does a text that is only described
// ("type a short reply", "type my name into the form").
const plain = new Set(['type', 'key', 'scroll', 'wait', 'clear', 'done'])
const described =
  /^\s*(?:输入\s*(?:[一这那][封个段句条份些]|我的)|type\s+(?:an?|the|my|your|our|his|her|their|this|that|these|it|some\w*|what\w*|in|into)\b)|\b(?:in|into|to|under|next to) (?:the|this|that|my)\b/i
export function spokenPlan(text, cfg) {
  if (!cfg.handsFree || !cfg.desktop || cfg.mode !== 'vision' || cfg.quick === false || described.test(heard(text))) return null
  try {
    const plan = planLocal(text, undefined, { voice: true })
    return plan.every((a) => plain.has(a.name)) ? plan : null
  } catch {
    return null
  }
}

// The AI of this computer needs seconds for every look. A command that is one key, one
// scroll or one name on the screen runs without it. A name that FreeDive does not find
// goes to the AI after all.
const severalThings = /[,，;；]|\b(?:and|or)\b|[并和或]/i
export function plainPlan(text, cfg) {
  if (cfg.modelSlot !== 'own' || !cfg.desktop || cfg.mode !== 'vision' || cfg.quick === false || cfg.guide) return null
  try {
    const plan = planLocal(text, undefined, { voice: true })
    const [{ name, label }] = plan
    const clear = name === 'locate' ? label.split(/\s+/).length < 5 && !severalThings.test(label) : name !== 'type'
    return plan.length === 2 && clear ? plan : null
  } catch {
    return null
  }
}

export function quickPlan(text, cfg, previous, now = performance.now()) {
  if (!cfg.desktop || !['vision', 'local'].includes(cfg.mode)) return null
  const s = text.trim().replace(/[。.!！]$/, '')
  const done = { name: 'done', text: '已完成' }
  const one = (a) => [action(a), done]
  if (more.test(s)) {
    if (cfg.quick !== false && previous && now >= previous.time && now - previous.time < 15000)
      return one({ name: 'scroll', dy: previous.direction * 200 })
    // The offline grammar would otherwise interpret "scroll a little more" as down.
    if (cfg.mode === 'local') throw Error('请指定向上或向下滚动')
    return null
  }
  if (cfg.quick === false) return null
  const find = cfg.mode === 'vision' && findQuery.exec(text.trim())
  if (find) {
    const query = find[1] ?? find[2]
    if (!query.trim() || query.length > 120) throw Error('请提供 1 到 120 个字符的查找内容')
    return [action({ name: 'key', key: 'primary+f' }), action({ name: 'type', text: query }), done]
  }
  const quick = shortcut(s)
  if (quick) return one(quick)
  const dest = point.exec(s)
  if (dest) {
    const name = /^(click|点击)$/i.test(dest[1]) ? 'click' : /^(move|移动)$/i.test(dest[1]) ? 'move' : 'mark'
    return one({ name, x: Number(dest[2]), y: Number(dest[3]) })
  }
  // Only explicit quoted labels on a configured OCR route can avoid the model.
  // An ambiguous label stops locally instead of falling back to coordinates.
  const target = cfg.localOcr && quotedLabel.exec(s)
  if (target) {
    // Strip one layer only. Quotes or separators inside the label are literal.
    const label = target[2].slice(1, -1).trim()
    if (!label || label.length > 90) throw Error('请提供简短的控件文字')
    const gesture = /^(click |点击)$/i.test(target[1]) ? 'click' : 'mark'
    return [{ name: 'locate', gesture, label }, done]
  }
  return null
}
