import { MELEE_REACH, MOBS } from '@shared/balance'
import { sameLane } from '@shared/maps'
import { PLAYER } from '@shared/physics'
import { rayBox, raycastVoxels, stopsAim } from '@shared/voxel'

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
  if (!runtime.input.attack || !aimHelpOn()) return
  const p = runtime.player
  const cp = Math.cos(p.pitch)
  const t = findAimTarget(world, ex, ey, ez, -Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp, CONE, RANGE)
  if (!t) return
  const vx = t.x - ex
  const vz = t.z - ez
  let dYaw = Math.atan2(-vx, -vz) - p.yaw
  while (dYaw > Math.PI) dYaw -= Math.PI * 2
  while (dYaw < -Math.PI) dYaw += Math.PI * 2
  const dPitch = Math.atan2(t.y - ey, Math.hypot(vx, vz)) - p.pitch
  const k = ((1 - t.angle / CONE) * TURN * dt) / (1 + looked * 40)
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
