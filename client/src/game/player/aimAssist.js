import { MELEE_REACH, MOBS, REACH } from '@shared/balance'
import { sameLane } from '@shared/maps'
import { PLAYER } from '@shared/physics'
import { isLucky, rayBox, raycastVoxels, stopsAim } from '@shared/voxel'

import { getGame } from '../../store/game'
import { runtime } from '../runtime'

/**
 * Aim help for touch players (a thumb can't aim like a mouse), switched off in Settings:
 *
 * - While HIT is held, the view turns gently towards the enemy nearest the crosshair -
 *   within RANGE blocks and CONE either side, in sight, never through a wall. Strongest
 *   near the crosshair, nothing at the edge of the cone, and it eases off while you steer
 *   yourself.
 * - For a touch player's swing, enemies in reach are a little fatter (HIT_PAD blocks each
 *   side): a swing just off one still lands (aim.js) - if nothing is in the way.
 *
 * Enemies are other fighters during the battle (never teammates) and mobs in your lane.
 * The host checks every hit as for anyone else (reach, lane, team): this only helps you
 * point. Nothing is allocated per frame.
 */

/** Starts helping a little before you're in reach. */
const RANGE = 6
/** Radians either side of the crosshair (30 degrees). */
const CONE = 0.52
/** The fastest it turns you, radians a second. */
const TURN = 2.4
/** How much fatter enemies are for a touch player's swing (blocks, each side). */
export const HIT_PAD = 0.45

/** The best target found (reused). */
const found = { kind: null, eid: 0, mobId: 0, x: 0, y: 0, z: 0, angle: 0, dist: 0 }

export function aimHelpOn() {
  return runtime.input.touch && runtime.zone === 'match' && getGame().settings.aimHelp !== false
}

// --- Lucky blocks ---------------------------------------------------------------------
//
// The same help for what a touch player mostly hits in the race - lucky blocks (and the
// lobby's practice ones): while HIT is held the view leans towards the one nearest the
// crosshair and a hit just off it still breaks it; and walking into one breaks it with no
// button at all (luckyAhead). Only blocks the host would let you break: your lane, in
// reach, in sight.

/** Lucky blocks count within this of your eye (the host allows REACH and some slack). */
const LUCKY_RANGE = REACH
/** Radians either side of the crosshair (about 23 degrees). */
const LUCKY_CONE = 0.4

/** The lucky block found (reused): its cell, centre, and how far off the crosshair. */
const lucky = { x: 0, y: 0, z: 0, id: 0, cx: 0, cy: 0, cz: 0, angle: 0, dist: 0 }

/** Touch player with aim help on (Settings), in a round or the lobby. */
export function luckyHelpOn() {
  return runtime.input.touch && runtime.zone !== 'spec' && getGame().settings.aimHelp !== false
}

/**
 * The lucky block nearest the crosshair (looking along dx, dy, dz from the eye) within
 * LUCKY_CONE and reach, in your lane and in sight - or null. Reused: copy what you need.
 */
export function findLuckyTarget(world, ex, ey, ez, dx, dy, dz) {
  let best = Infinity
  const r = Math.ceil(LUCKY_RANGE)
  const bx = Math.floor(ex)
  const by = Math.floor(ey)
  const bz = Math.floor(ez)
  for (let x = bx - r; x <= bx + r; x += 1) {
    for (let y = by - r; y <= by + r; y += 1) {
      for (let z = bz - r; z <= bz + r; z += 1) {
        const id = world.get(x, y, z)
        if (!isLucky(id)) continue
        const vx = x + 0.5 - ex
        const vy = y + 0.5 - ey
        const vz = z + 0.5 - ez
        const dist = Math.hypot(vx, vy, vz)
        if (dist > LUCKY_RANGE || dist < 0.2 || !sameLane(ex, ez, x + 0.5, z + 0.5)) continue
        const cos = (vx * dx + vy * dy + vz * dz) / dist
        const angle = Math.acos(cos > 1 ? 1 : cos < -1 ? -1 : cos)
        const score = angle + dist * 0.02
        if (angle > LUCKY_CONE || score >= best) continue
        // In sight: the first thing the line from your eye meets is this block.
        const hit = raycastVoxels(world, ex, ey, ez, vx / dist, vy / dist, vz / dist, dist + 0.5, stopsAim)
        if (!hit || hit.x !== x || hit.y !== y || hit.z !== z) continue
        best = score
        lucky.x = x
        lucky.y = y
        lucky.z = z
        lucky.id = id
        lucky.cx = x + 0.5
        lucky.cy = y + 0.5
        lucky.cz = z + 0.5
        lucky.angle = angle
        lucky.dist = hit.dist
      }
    }
  }
  return best < Infinity ? lucky : null
}

/**
 * A lucky block right in front of you where you're walking (`wishX`, `wishZ`: the way the
 * stick pushes you, in the world), at your feet or head - the one you're walking into - or
 * null. Reused: copy what you need.
 */
export function luckyAhead(world, b, wishX, wishZ) {
  const len = Math.hypot(wishX, wishZ)
  if (len < 0.3) return null
  const reach = PLAYER.halfW + 0.45
  const x = Math.floor(b.x + (wishX / len) * reach)
  const z = Math.floor(b.z + (wishZ / len) * reach)
  for (const y of [Math.floor(b.y + 0.1), Math.floor(b.y + 1.1)]) {
    const id = world.get(x, y, z)
    if (!isLucky(id) || !sameLane(b.x, b.z, x + 0.5, z + 0.5)) continue
    lucky.x = x
    lucky.y = y
    lucky.z = z
    lucky.id = id
    lucky.dist = Math.hypot(x + 0.5 - b.x, z + 0.5 - b.z)
    return lucky
  }
  return null
}

function consider(world, ex, ey, ez, dx, dy, dz, cone, range, kind, id, tx, ty, tz) {
  const vx = tx - ex
  const vy = ty - ey
  const vz = tz - ez
  const dist = Math.hypot(vx, vy, vz)
  if (dist > range || dist < 0.3) return
  const cos = (vx * dx + vy * dy + vz * dz) / dist
  const angle = Math.acos(cos > 1 ? 1 : cos < -1 ? -1 : cos)
  if (angle > cone) return
  // Closest to the crosshair wins (a nearer one a little sooner).
  const score = angle + dist * 0.02
  if (found.kind && score >= found.angle + found.dist * 0.02) return
  // In sight: nothing solid between your eye and them.
  const hit = raycastVoxels(world, ex, ey, ez, vx / dist, vy / dist, vz / dist, dist, stopsAim)
  if (hit && hit.dist < dist - 0.45) return
  found.kind = kind
  found.eid = kind === 'ent' ? id : 0
  found.mobId = kind === 'mob' ? id : 0
  found.x = tx
  found.y = ty
  found.z = tz
  found.angle = angle
  found.dist = dist
}

/**
 * The enemy nearest the crosshair (looking along dx, dy, dz from the eye) within `cone`
 * radians and `range` blocks, in sight - or null. The result is reused: copy what you need.
 */
export function findAimTarget(world, ex, ey, ez, dx, dy, dz, cone, range) {
  found.kind = null
  if (getGame().phase.stage === 'battle') {
    for (const r of runtime.remotes.values()) {
      if (runtime.teamSize > 1 && r.team === runtime.myTeam) continue
      if (!sameLane(ex, ez, r.x, r.z)) continue
      consider(world, ex, ey, ez, dx, dy, dz, cone, range, 'ent', r.eid, r.x, r.y + PLAYER.height * 0.6, r.z)
    }
  }
  for (const mob of runtime.mobs.values()) {
    if (!sameLane(ex, ez, mob.x, mob.z)) continue
    const height = (MOBS[mob.kind] || MOBS.brute).height
    consider(world, ex, ey, ez, dx, dy, dz, cone, range, 'mob', mob.id, mob.x, mob.y + height * 0.5, mob.z)
  }
  return found.kind ? found : null
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

/**
 * One frame of the gentle pull (Player.jsx, after your own look is applied). `looked` is
 * how far you turned the view yourself this frame (radians): the more you steer, the less
 * it helps.
 */
export function assistLook(world, dt, ex, ey, ez, looked = 0) {
  if (!runtime.input.attack) return
  const p = runtime.player
  const cp = Math.cos(p.pitch)
  const dx = -Math.sin(p.yaw) * cp
  const dy = Math.sin(p.pitch)
  const dz = -Math.cos(p.yaw) * cp
  // An enemy first (they hit back); else a lucky block.
  let tx
  let ty
  let tz
  let off
  const t = aimHelpOn() ? findAimTarget(world, ex, ey, ez, dx, dy, dz, CONE, RANGE) : null
  if (t) {
    tx = t.x
    ty = t.y
    tz = t.z
    off = t.angle / CONE
  } else {
    const l = luckyHelpOn() ? findLuckyTarget(world, ex, ey, ez, dx, dy, dz) : null
    if (!l || l.angle < 0.04) return
    tx = l.cx
    ty = l.cy
    tz = l.cz
    off = l.angle / LUCKY_CONE
  }
  const vx = tx - ex
  const vz = tz - ez
  let dYaw = Math.atan2(-vx, -vz) - p.yaw
  while (dYaw > Math.PI) dYaw -= Math.PI * 2
  while (dYaw < -Math.PI) dYaw += Math.PI * 2
  const dPitch = Math.atan2(ty - ey, Math.hypot(vx, vz)) - p.pitch
  const k = ((1 - off) * TURN * dt) / (1 + looked * 40)
  p.yaw += clamp(dYaw, -k, k)
  p.pitch = clamp(p.pitch + clamp(dPitch, -k * 0.5, k * 0.5), -1.55, 1.55)
}

/** Nearest padded box the swing ray meets so far (hitHelpTarget). */
let hitBest = 0

function tryBox(world, ex, ey, ez, dx, dy, dz, kind, id, minX, minY, minZ, maxX, maxY, maxZ) {
  const t = rayBox(ex, ey, ez, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ)
  if (t < 0 || t >= hitBest) return
  // Not through a wall: the swing reaches that far.
  const wall = raycastVoxels(world, ex, ey, ez, dx, dy, dz, t, stopsAim)
  if (wall && wall.dist < t - 0.05) return
  hitBest = t
  found.kind = kind
  found.eid = kind === 'ent' ? id : 0
  found.mobId = kind === 'mob' ? id : 0
  found.dist = t
}

/**
 * Hit help (aim.js): while a touch player attacks, the enemy whose box - grown by
 * HIT_PAD each side - the swing meets within reach, in sight; else null.
 */
export function hitHelpTarget(world, ex, ey, ez, dx, dy, dz) {
  if (!runtime.input.attack || !aimHelpOn()) return null
  found.kind = null
  hitBest = MELEE_REACH + 0.2
  const pad = HIT_PAD
  if (getGame().phase.stage === 'battle') {
    for (const r of runtime.remotes.values()) {
      if (runtime.teamSize > 1 && r.team === runtime.myTeam) continue
      if (!sameLane(ex, ez, r.x, r.z)) continue
      const w = PLAYER.halfW + pad
      tryBox(world, ex, ey, ez, dx, dy, dz, 'ent', r.eid, r.x - w, r.y - 0.2, r.z - w, r.x + w, r.y + PLAYER.height + 0.3, r.z + w)
    }
  }
  for (const mob of runtime.mobs.values()) {
    if (!sameLane(ex, ez, mob.x, mob.z)) continue
    const m = MOBS[mob.kind] || MOBS.brute
    const w = m.halfW + pad
    tryBox(world, ex, ey, ez, dx, dy, dz, 'mob', mob.id, mob.x - w, mob.y - 0.2, mob.z - w, mob.x + w, mob.y + m.height + 0.3, mob.z + w)
  }
  return found.kind ? found : null
}
