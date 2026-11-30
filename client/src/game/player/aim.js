import { ITEMS, MELEE_REACH, MOBS, REACH } from '@shared/balance'
import { sameLane } from '@shared/maps'
import { cellOverlapsBody, PLAYER } from '@shared/physics'
import { B, BLOCKS, isLucky, raycastVoxels, rayBox, stopsAim } from '@shared/voxel'

import { runtime } from '../runtime'
import { findLuckyTarget, hitHelpTarget, luckyHelpOn } from './aimAssist'

/** What the crosshair is on, and where a held block would go (the ghost box), bridging included. */

/** The id of what you're holding ('fist' for an empty hand). */
export function heldId() {
  const slot = runtime.me.inv?.[runtime.me.sel]
  return slot ? slot.id : 'fist'
}

export function aim(world, ex, ey, ez, dx, dy, dz, target) {
  const hit = raycastVoxels(world, ex, ey, ez, dx, dy, dz, REACH, stopsAim)
  let best = hit ? hit.dist : Infinity
  // The invisible wall between lanes stops your reach without being a target itself.
  if (hit && hit.id !== B.BARRIER) {
    target.kind = 'block'
    target.x = hit.x
    target.y = hit.y
    target.z = hit.z
    target.nx = hit.nx
    target.ny = hit.ny
    target.nz = hit.nz
    target.id = hit.id
    target.dist = hit.dist
  }
  for (const r of runtime.remotes.values()) {
    // Teammates aren't targets: your swing goes through to the block behind them.
    if (runtime.teamSize > 1 && r.team === runtime.myTeam) continue
    if (!sameLane(ex, ez, r.x, r.z)) continue
    const t = rayBox(ex, ey, ez, dx, dy, dz, r.x - 0.35, r.y, r.z - 0.35, r.x + 0.35, r.y + PLAYER.height, r.z + 0.35)
    if (t >= 0 && t <= MELEE_REACH + 0.2 && t < best) {
      best = t
      target.kind = 'ent'
      target.eid = r.eid
      target.dist = t
    }
  }
  // Mobs in your lane can be hit too.
  for (const mob of runtime.mobs.values()) {
    if (!sameLane(ex, ez, mob.x, mob.z)) continue
    const { halfW, height } = MOBS[mob.kind] || MOBS.brute
    const t = rayBox(ex, ey, ez, dx, dy, dz, mob.x - halfW, mob.y, mob.z - halfW, mob.x + halfW, mob.y + height, mob.z + halfW)
    if (t >= 0 && t <= MELEE_REACH + 0.2 && t < best) {
      best = t
      target.kind = 'mob'
      target.mobId = mob.id
      target.dist = t
    }
  }
  // Touch aim help: a swing just off an enemy in reach (in sight) still lands on them.
  if (target.kind !== 'ent' && target.kind !== 'mob') {
    const help = hitHelpTarget(world, ex, ey, ez, dx, dy, dz)
    if (help) {
      target.kind = help.kind
      if (help.kind === 'ent') target.eid = help.eid
      else target.mobId = help.mobId
      target.dist = help.dist
    }
  }
  // ...and a hit just off a lucky block breaks that lucky block.
  if (target.kind !== 'ent' && target.kind !== 'mob') luckyHelp(world, ex, ey, ez, dx, dy, dz, target)
}

/**
 * Touch aim help for lucky blocks (aimAssist.js): while HIT is held and the crosshair
 * isn't on one, the lucky block nearest it (in reach, in sight) becomes the target.
 */
export function luckyHelp(world, ex, ey, ez, dx, dy, dz, target) {
  if (!runtime.input.attack || !luckyHelpOn()) return false
  if (target.kind === 'block' && isLucky(target.id)) return false
  const l = findLuckyTarget(world, ex, ey, ez, dx, dy, dz)
  if (!l) return false
  aimAt(target, l)
  return true
}

/** Points `target` at lucky block `l` (from findLuckyTarget / luckyAhead). */
export function aimAt(target, l) {
  target.kind = 'block'
  target.x = l.x
  target.y = l.y
  target.z = l.z
  target.nx = 0
  target.ny = 0
  target.nz = 0
  target.id = l.id
  target.dist = l.dist
}

/** Can a block go in cell (x, y, z) right now (free, touching a block, not in anyone)? */
function placeable(world, b, x, y, z) {
  if (!world.inBounds(x, y, z) || y < 1 || y >= world.sy - 1) return false
  const here = world.get(x, y, z)
  if (here !== B.AIR && BLOCKS[here].render !== 'cross') return false
  const touching =
    world.isSolid(x + 1, y, z) || world.isSolid(x - 1, y, z) || world.isSolid(x, y + 1, z) || world.isSolid(x, y - 1, z) || world.isSolid(x, y, z + 1) || world.isSolid(x, y, z - 1)
  if (!touching || !sameLane(b.x, b.z, x + 0.5, z + 0.5)) return false
  if (cellOverlapsBody(x, y, z, b.x, b.y, b.z, PLAYER.halfW - 0.02, PLAYER.height - 0.02)) return false
  for (const r of runtime.remotes.values()) if (cellOverlapsBody(x, y, z, r.x, r.y, r.z, 0.28, 1.75)) return false
  return true
}

/**
 * Where a block would go if you placed one now (`runtime.place`, also drawn as the
 * white preview box): against the face you're aiming at, as usual - or, when you aim
 * past an edge at nothing (over the sea), the free cell in the row under your feet
 * that is closest to where you're looking. That second rule is what makes bridging
 * easy: look ahead and down past the edge, click, walk on, click.
 */
export function findPlacement(world, b, eyeY, dx, dy, dz) {
  const pl = runtime.place
  pl.ok = false
  const kind = ITEMS[heldId()]?.kind
  if (kind !== 'block' && kind !== 'tnt') return
  const t = runtime.target
  const fy = Math.floor(b.y - 0.01) - 1
  if (t.kind === 'ent' || t.kind === 'mob') return
  if (t.kind === 'block') {
    const x = t.x + t.nx
    const y = t.y + t.ny
    const z = t.z + t.nz
    const ok = placeable(world, b, x, y, z)
    // Aiming at a wall or a block above the floor: the face rule, as always.
    if (t.ny !== 1 || t.y > fy) {
      if (ok) {
        pl.x = x
        pl.y = y
        pl.z = z
        pl.ok = true
      }
      return
    }
    // Aiming down at the floor near an edge: extending the bridge beats stacking a
    // block on the floor in front of you - but stack if there's no edge to extend.
    bridgeRow(world, b, eyeY, dx, dy, dz, fy)
    if (!pl.ok && ok) {
      pl.x = x
      pl.y = y
      pl.z = z
      pl.ok = true
    }
    return
  }
  bridgeRow(world, b, eyeY, dx, dy, dz, fy)
}

/** The free, buildable cell in the row under your feet closest to your aim (see above). */
function bridgeRow(world, b, eyeY, dx, dy, dz, fy) {
  const pl = runtime.place
  const bx = Math.floor(b.x)
  const bz = Math.floor(b.z)
  let best = 0.82
  for (let ox = -3; ox <= 3; ox += 1) {
    for (let oz = -3; oz <= 3; oz += 1) {
      for (const y of [fy, fy + 1]) {
        const x = bx + ox
        const z = bz + oz
        const cx = x + 0.5 - b.x
        const cy = y + 0.5 - eyeY
        const cz = z + 0.5 - b.z
        const d = Math.hypot(cx, cy, cz)
        if (d > REACH + 0.5 || d < 0.01) continue
        const cos = (cx * dx + cy * dy + cz * dz) / d
        // The raised row only counts when it's what you're looking straight at.
        if (cos <= best || (y > fy && cos < 0.95)) continue
        if (!placeable(world, b, x, y, z)) continue
        best = cos
        pl.x = x
        pl.y = y
        pl.z = z
        pl.ok = true
      }
    }
  }
}
