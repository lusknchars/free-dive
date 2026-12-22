// The page a message comes from must be FreeDive's own. Windows does not care about
// upper and lower case in a path, so the same page can arrive in another spelling.
export function sameWindowUrl(actual, expected, platform = process.platform) {
  if (typeof actual !== 'string' || typeof expected !== 'string') return false
  if (actual === expected) return true
  if (platform !== 'win32') return false
  try {
    const a = new URL(actual),
      b = new URL(expected)
    return (
      a.protocol === 'file:' &&
      b.protocol === 'file:' &&
      a.host === b.host &&
      a.search === b.search &&
      a.hash === b.hash &&
      a.pathname.toLowerCase() === b.pathname.toLowerCase()
    )
  } catch {
    return false
  }
}
