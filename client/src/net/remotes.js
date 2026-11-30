import { MOB_KINDS } from '@shared/balance'
import { ANIMS, ITEM_IDS } from '@shared/protocol'

import { pushFx, runtime } from '../game/runtime'

/**
 * Other players and bots, as the host last described them. Snapshots arrive ~10-20 Hz,
 * but a player's own position reports only 15 Hz, so some snapshots repeat the last
 * position: those aren't kept (they'd make movement stop-start). Everyone is drawn a
 * little in the past - about two gaps between real updates, as measured, plus a margin
 * for the network's jitter - blending between the two samples around that moment, so
 * movement looks smooth at any frame rate. A late update doesn't freeze anyone: they
 * carry on as they were going for a moment.
 */

const MAX_SNAPS = 20
/** How far in the past remotes are drawn: between these, by the measured update gaps. */
const INTERP_MIN_MS = 110
const INTERP_MAX_MS = 260
/** Late data: carry on along the last movement for at most this long. */
const EXTRAPOLATE_MS = 100
/** ...and never further than this (blocks). */
const MAX_GUESS = 1.5
/** A repeated position within this long of the last real one is a resend, not a stop. */
const REPEAT_MS = 150
/** Typical gap between real updates (ms), smoothed over everyone. */
let gapMs = 67
export let INTERP_MS = INTERP_MIN_MS

function makeRemote(eid) {
  return {
    eid,
    name: '',
    bot: false,
    sword: 'classic',
    snaps: [],
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    anim: 0,
    held: 'fist',
    walkPhase: 0,
    speed: 0,
    swingAt: 0,
    hurtAt: 0,
    /** Seen in the latest snapshot of our zone. */
    seenAt: 0,
    firstSeen: 0,
  }
}

/** A `snap` message: `{ z: zone, e: [eid, x, y, z, yaw, pitch, anim, held, ...] }` (x100). */
export function applySnapshot(zone, e) {
  const viewing = runtime.zone === 'lobby' ? 'lobby' : 'match'
  if (zone !== viewing) return
  const now = performance.now()
  for (let i = 0; i + 7 < e.length; i += 8) {
    const eid = e[i]
    if (eid === runtime.eid) continue
    let r = runtime.remotes.get(eid)
    if (!r) {
      r = makeRemote(eid)
      r.firstSeen = now
      runtime.remotes.set(eid, r)
      const entry = rosterCache.get(eid)
      if (entry) dress(r, entry)
      r.x = e[i + 1] / 100
      r.y = e[i + 2] / 100
      r.z = e[i + 3] / 100
    }
    r.seenAt = now
    r.anim = e[i + 6]
    r.held = ITEM_IDS[e[i + 7]] || 'fist'
    const x = e[i + 1] / 100
    const y = e[i + 2] / 100
    const z = e[i + 3] / 100
    const yaw = e[i + 4] / 100
    const pitch = e[i + 5] / 100
    const prev = r.snaps[r.snaps.length - 1]
    // The same as last time, soon after it: a resend, no news (see above).
    if (prev && now - prev.t < REPEAT_MS && prev.x === x && prev.y === y && prev.z === z && prev.yaw === yaw && prev.pitch === pitch) continue
    if (prev) {
      const gap = now - prev.t
      if (gap > 20 && gap < 400) gapMs += (gap - gapMs) * 0.05
    }
    // Snapshot entries are recycled: no garbage at 20 Hz x 8 players.
    const snap = r.snaps.length >= MAX_SNAPS ? r.snaps.shift() : freeSnaps.pop() || {}
    snap.t = now
    snap.x = x
    snap.y = y
    snap.z = z
    snap.yaw = yaw
    snap.pitch = pitch
    r.snaps.push(snap)
  }
  INTERP_MS = Math.min(INTERP_MAX_MS, Math.max(INTERP_MIN_MS, gapMs * 2 + 40))
  // Anyone missing from the snapshot left our zone (or died).
  for (const [eid, r] of runtime.remotes) {
    if (r.seenAt === now) continue
    releaseSnaps(r)
    runtime.remotes.delete(eid)
    // Gone from the round (eliminated, fell, left): a puff of smoke where they stood.
    if (viewing === 'match' && now - r.firstSeen > 500) pushFx({ type: 'poof', x: r.x, y: r.y + 0.9, z: r.z })
  }
}

const freeSnaps = []
function releaseSnaps(r) {
  for (const s of r.snaps) if (freeSnaps.length < 400) freeSnaps.push(s)
  r.snaps.length = 0
}


/** The last roster, by eid: remotes created later pick their names up from here. */
const rosterCache = new Map()

function dress(r, entry) {
  r.name = entry.name
  r.bot = entry.bot
  r.sword = entry.sword
  /** Their Bloxity avatar as JSON `{ equipped, proportions }` ('' = base body). */
  r.lookKey = entry.look || ''
  r.team = entry.team ?? -1
  r.level = entry.level || 0
  r.vip = Boolean(entry.vip)
  /** The title they wear (TITLES id) and the trail they run with (TRAILS id), or null. */
  r.title = entry.title || null
  r.trail = entry.trail || null
  /** What they wear: slot -> armor item id (null in the lobby). */
  r.armor = entry.armor || null
}

/**
 * Mobs from a snapshot, `[id, kind, x, y, z, yaw, anim, hp %, ...]` (positions x100): each
 * glides toward its latest spot (interpolateMobs); any missing from the list is gone.
 */
export function applyMobs(list) {
  const now = performance.now()
  for (let i = 0; i + 7 < list.length; i += 8) {
    const id = list[i]
    let mob = runtime.mobs.get(id)
    const x = list[i + 2] / 100
    const y = list[i + 3] / 100
    const z = list[i + 4] / 100
    if (!mob) {
      mob = { id, kind: MOB_KINDS[list[i + 1]] || 'brute', x, y, z, yaw: list[i + 5] / 100, tx: x, ty: y, tz: z, tyaw: 0, anim: 0, hp: 1, hurtAt: 0, swingAt: 0, seenAt: 0, walkPhase: 0 }
      runtime.mobs.set(id, mob)
    }
    mob.tx = x
    mob.ty = y
    mob.tz = z
    mob.tyaw = list[i + 5] / 100
    mob.anim = list[i + 6]
    mob.hp = list[i + 7] / 100
    mob.seenAt = now
  }
  for (const [id, mob] of runtime.mobs) if (mob.seenAt !== now) runtime.mobs.delete(id)
}

/** Moves every mob toward its latest spot (call once per frame). */
export function interpolateMobs(dt) {
  const k = 1 - Math.exp(-dt * 12)
  for (const mob of runtime.mobs.values()) {
    const dx = mob.tx - mob.x
    const dz = mob.tz - mob.z
    mob.x += dx * k
    mob.y += (mob.ty - mob.y) * k
    mob.z += dz * k
    mob.yaw = lerpAngle(mob.yaw, mob.tyaw, k)
    mob.walkPhase += Math.min(6, Math.hypot(dx, dz) * 60) * dt
  }
}

/** Names and skins from the roster. */
export function applyRoster(list) {
  rosterCache.clear()
  for (const entry of list) {
    rosterCache.set(entry.eid, entry)
    const r = runtime.remotes.get(entry.eid)
    if (r) dress(r, entry)
  }
}

export const rosterEntry = (eid) => rosterCache.get(eid)

const lerpAngle = (a, b, t) => {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}

/** Moves every remote to where it was INTERP_MS ago. Call once per frame. */
export function interpolateRemotes(dt) {
  const t = performance.now() - INTERP_MS
  for (const r of runtime.remotes.values()) {
    const s = r.snaps
    if (!s.length) continue
    const px = r.x
    const pz = r.z
    let a = s[0]
    let b = s[0]
    for (let i = s.length - 1; i >= 0; i -= 1) {
      if (s[i].t <= t) {
        a = s[i]
        b = s[i + 1] || s[i]
        break
      }
    }
    const last = s[s.length - 1]
    if (a === last && s.length > 1 && t > last.t) {
      // Past the newest sample (it's late): on along the last movement for a moment - its
      // average over the last few samples (one uneven gap would overshoot), a block and a
      // half at most.
      const before = s[Math.max(0, s.length - 4)]
      const span = last.t - before.t
      const ahead = Math.min(t - last.t, EXTRAPOLATE_MS)
      let k = span > 0 && span < 600 ? ahead / span : 0
      const step = Math.hypot(last.x - before.x, last.z - before.z) * k
      if (step > MAX_GUESS) k *= MAX_GUESS / step
      r.x = last.x + (last.x - before.x) * k
      r.y = last.y + (last.y - before.y) * k
      r.z = last.z + (last.z - before.z) * k
      r.yaw = last.yaw
      r.pitch = last.pitch
    } else {
      const span = b.t - a.t
      const k = span > 0 ? Math.min(1, Math.max(0, (t - a.t) / span)) : 1
      r.x = a.x + (b.x - a.x) * k
      r.y = a.y + (b.y - a.y) * k
      r.z = a.z + (b.z - a.z) * k
      r.yaw = lerpAngle(a.yaw, b.yaw, k)
      r.pitch = a.pitch + (b.pitch - a.pitch) * k
    }
    const moved = Math.hypot(r.x - px, r.z - pz)
    // Smoothed: one uneven frame doesn't flick the walk cycle to standing and back.
    const speed = dt > 0 ? moved / dt : 0
    r.speed += (Math.min(speed, 20) - r.speed) * Math.min(1, dt * 10)
    r.walkPhase += moved * 2.6
  }
}

export function clearRemotes() {
  for (const r of runtime.remotes.values()) releaseSnaps(r)
  runtime.remotes.clear()
}

export const animName = (code) => ANIMS[code] || 'idle'
