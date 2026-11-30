import { laneMidX } from '@shared/maps'

/**
 * Your best race, replayed as a see-through ghost running beside you in your lane - someone
 * to race when nobody else is. Each run is recorded a few points a second; when it beats
 * the saved one it becomes the ghost. Kept on this device (it's only for you).
 */

const KEY = 'pp.ghost.v1'
/** A point every STEP_MS; at most MAX_POINTS (four minutes). */
const STEP_MS = 200
const MAX_POINTS = 1200
const FIELDS = 5 // t, x, y, z, yaw

let best = load()
let rec = null

function load() {
  try {
    const g = JSON.parse(localStorage.getItem(KEY) || 'null')
    return g && g.ms > 0 && Array.isArray(g.pts) && g.pts.length >= FIELDS * 2 ? g : null
  } catch {
    return null
  }
}

/** The saved best run (`{ ms, lane, pts }`), or null. */
export function ghostBest() {
  return best
}

/** Called every frame while you run: keeps a point every STEP_MS. A new start begins a new recording. */
export function recordGhost(now, startAt, lane, x, y, z, yaw) {
  if (!rec || rec.startAt !== startAt) rec = { startAt, lane, pts: [], lastAt: -Infinity }
  if (now - rec.lastAt < STEP_MS || rec.pts.length >= MAX_POINTS * FIELDS) return
  rec.lastAt = now
  rec.pts.push(Math.round(now - startAt), Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round(z * 100) / 100, Math.round(yaw * 100) / 100)
}

/** You crossed the finish line in `ms`: if that beats the saved run, this run is the new ghost. */
export function finishGhost(ms) {
  const run = rec
  rec = null
  if (!run || run.pts.length < FIELDS * 2 || !(ms > 0) || (best && ms >= best.ms)) return false
  best = { ms, lane: run.lane, pts: run.pts }
  try {
    localStorage.setItem(KEY, JSON.stringify(best))
  } catch {
    // Not saved (private mode, storage full): still the ghost for this visit.
  }
  return true
}

/**
 * Where the ghost is `t` ms into its run, moved over into `lane`, written into `out`
 * ({ x, y, z, yaw }). False before it starts, once it has finished, or with no ghost.
 */
export function ghostAt(t, lane, out) {
  const g = best
  if (!g || t < 0) return false
  const p = g.pts
  const n = p.length / FIELDS
  if (t > p[(n - 1) * FIELDS]) return false
  // The two points either side of t (a binary search over the times).
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (p[mid * FIELDS] <= t) lo = mid
    else hi = mid
  }
  const a = lo * FIELDS
  const b = hi * FIELDS
  const span = p[b] - p[a]
  const k = span > 0 ? Math.min(1, Math.max(0, (t - p[a]) / span)) : 0
  const shift = laneMidX(lane) - laneMidX(g.lane)
  out.x = p[a + 1] + (p[b + 1] - p[a + 1]) * k + shift
  out.y = p[a + 2] + (p[b + 2] - p[a + 2]) * k
  out.z = p[a + 3] + (p[b + 3] - p[a + 3]) * k
  // The shorter way round between the two headings.
  let dy = p[b + 4] - p[a + 4]
  if (dy > Math.PI) dy -= Math.PI * 2
  else if (dy < -Math.PI) dy += Math.PI * 2
  out.yaw = p[a + 4] + dy * k
  return true
}
