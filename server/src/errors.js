/**
 * Server errors, each logged on one line with where it happened: Boxity's Game Health
 * lists an error by its first line, so the place has to be in it. The same error from the
 * same place is logged at most once every 10 s; repeats in between are counted and
 * reported with its next line.
 */
const REPEAT_MS = 10_000
const lastLogged = new Map()

export function reportError(err, where, roomId = '') {
  const e = err instanceof Error ? err : new Error(String(err))
  const at = frames(e)
  const key = `${e.message}|${at[0] || ''}|${where}`
  const now = Date.now()
  const seen = lastLogged.get(key)
  if (seen && now - seen.at < REPEAT_MS) {
    seen.repeats += 1
    return
  }
  if (lastLogged.size > 500) lastLogged.clear()
  lastLogged.set(key, { at: now, repeats: 0 })
  const more = seen?.repeats ? ` (+${seen.repeats} more since)` : ''
  console.error(`${e.name}: ${e.message} [${where}${roomId ? `, room ${roomId}` : ''}] at ${at.join(' < ') || '?'}${more}`)
}

/** Our own top stack frames (not Colyseus' or Node's), with paths from the repo root. */
function frames(e) {
  return String(e.stack || '')
    .split('\n')
    .slice(1)
    .map((line) => line.trim().replace(/^at /, ''))
    .filter((line) => !line.includes('node_modules') && !line.includes('node:'))
    .slice(0, 4)
    .map((line) => line.replace(/(file:\/\/)?[^\s(]*?\/(shared|src)\//, '$2/'))
}
