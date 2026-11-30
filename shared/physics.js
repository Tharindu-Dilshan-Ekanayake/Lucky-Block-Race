/**
 * Player movement against the voxel grid, shared by the client (your own character)
 * and the server (bots), so a bot walks, jumps and falls exactly the way you do.
 *
 * A body is an axis-aligned box `PLAYER.halfW` either side of (x, z), from y (feet) up
 * `PLAYER.height`. Movement is resolved one axis at a time in small steps, so even a
 * fast knockback can't tunnel through a wall.
 */

import { BLOCKS } from './voxel.js'

/**
 * Course blocks that move you (voxel.js): a jump pad launches you at `padV` (about four
 * blocks up: over a three-high wall); bounce gel sends a hard landing (falling faster than
 * `gelMin`) back up at `gelKeep` of the speed, at most `gelMax`; a speed strip multiplies
 * your speed while you're on it. Never high enough to clear the lane walls.
 */
export const BOUNCE = { padV: 15.2, gelKeep: 0.72, gelMin: 5, gelMax: 15 }

/** The block under the middle of a body's feet. */
const groundBlock = (world, b) => BLOCKS[world.get(Math.floor(b.x), Math.floor(b.y - 0.05), Math.floor(b.z))]

export const PLAYER = {
  halfW: 0.3,
  height: 1.8,
  eye: 1.62,
  walk: 4.3,
  sprint: 5.9,
  sneak: 1.5,
  jumpV: 8.6,
  gravity: 27,
  maxFall: 42,
  /** How fast you reach your walking speed on the ground / in the air (1/s). */
  groundAccel: 14,
  airAccel: 3.2,
  /** Knockback and other pushes fade at this rate on the ground (1/s). */
  groundFriction: 9,
}

/** Is the box with feet at (x, y, z) inside any solid block? */
export function boxBlocked(world, x, y, z, hw = PLAYER.halfW, h = PLAYER.height) {
  const x0 = Math.floor(x - hw + 1e-4)
  const x1 = Math.floor(x + hw - 1e-4)
  const y0 = Math.floor(y + 1e-4)
  const y1 = Math.floor(y + h - 1e-4)
  const z0 = Math.floor(z - hw + 1e-4)
  const z1 = Math.floor(z + hw - 1e-4)
  for (let by = y0; by <= y1; by += 1) {
    for (let bz = z0; bz <= z1; bz += 1) {
      for (let bx = x0; bx <= x1; bx += 1) if (world.isSolid(bx, by, bz)) return true
    }
  }
  return false
}

/** Is there a solid block right under the box (what you'd stand on)? */
export function hasSupport(world, x, y, z, hw = PLAYER.halfW) {
  const by = Math.floor(y - 0.05)
  const x0 = Math.floor(x - hw + 1e-4)
  const x1 = Math.floor(x + hw - 1e-4)
  const z0 = Math.floor(z - hw + 1e-4)
  const z1 = Math.floor(z + hw - 1e-4)
  for (let bz = z0; bz <= z1; bz += 1) {
    for (let bx = x0; bx <= x1; bx += 1) if (world.isSolid(bx, by, bz)) return true
  }
  return false
}

/** Does block cell (bx, by, bz) overlap the body at feet (x, y, z)? */
export function cellOverlapsBody(bx, by, bz, x, y, z, hw = PLAYER.halfW, h = PLAYER.height) {
  return bx + 1 > x - hw && bx < x + hw && by + 1 > y && by < y + h && bz + 1 > z - hw && bz < z + hw
}

/** A body `hw` either side and `h` tall: a player's size unless given (a mob is its own size). */
export function createBody(x = 0, y = 0, z = 0, hw = PLAYER.halfW, h = PLAYER.height) {
  return { x, y, z, hw, h, vx: 0, vy: 0, vz: 0, onGround: false, pushX: 0, pushZ: 0, hitWall: false }
}

// Nudges to try for freeSpot, nearest first: up to a block and a half away, in quarter blocks.
const NUDGES = []
for (let dz = -1.5; dz <= 1.5; dz += 0.25) {
  for (let dx = -1.5; dx <= 1.5; dx += 0.25) if (Math.hypot(dx, dz) <= 1.5) NUDGES.push([dx, dz])
}
NUDGES.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]))

/**
 * The nearest spot to (x, y, z) - at the same height or one block up, at most a block and a
 * half away, on this side of any wall and over solid ground - where a body `hw` either side
 * and `h` tall isn't inside any block; null if none.
 */
export function freeSpot(world, x, y, z, hw = PLAYER.halfW, h = PLAYER.height) {
  for (const dy of [0, 1]) {
    for (const [dx, dz] of NUDGES) {
      const nx = x + dx
      const ny = y + dy
      const nz = z + dz
      if (!boxBlocked(world, nx, ny, nz, hw, h) && clearPath(world, x, y + 0.5, z, nx, nz) && groundUnder(world, nx, ny, nz)) return { x: nx, y: ny, z: nz }
    }
  }
  return null
}

/** No block in the way going straight from (x, y, z) to (tx, y, tz) (its own cell aside). */
function clearPath(world, x, y, z, tx, tz) {
  const cx = Math.floor(x)
  const cz = Math.floor(z)
  const by = Math.floor(y)
  const n = Math.ceil(Math.hypot(tx - x, tz - z) / 0.2)
  for (let i = 1; i <= n; i += 1) {
    const bx = Math.floor(x + ((tx - x) * i) / n)
    const bz = Math.floor(z + ((tz - z) * i) / n)
    if ((bx !== cx || bz !== cz) && world.isSolid(bx, by, bz)) return false
  }
  return true
}

/** Solid ground within three blocks under (x, y, z) (not a drop into the void). */
function groundUnder(world, x, y, z) {
  const bx = Math.floor(x)
  const bz = Math.floor(z)
  for (let k = 1; k <= 3; k += 1) if (world.isSolid(bx, Math.floor(y + 0.01) - k, bz)) return true
  return false
}

/**
 * Advances `body` by `dt` seconds.
 *
 * `input`: `{ moveX, moveZ }` the wished direction in world space (length 0..1),
 * `jump`, `sprint`, `sneak` (slow, and never walks off an edge), `guard` (never walks
 * off an edge, at full speed), `autoJump` (hops a
 * one-block step on its own - touch controls and bots), `speedMul` (potions).
 */
export function stepBody(world, body, input, dt, speedMul = 1, jumpMul = 1) {
  const p = PLAYER
  const hw = body.hw ?? p.halfW
  const h = body.h ?? p.height
  const strip = body.onGround ? groundBlock(world, body)?.speed || 1 : 1
  const speed = (input.sneak ? p.sneak : input.sprint ? p.sprint : p.walk) * speedMul * strip
  const wantX = (input.moveX || 0) * speed
  const wantZ = (input.moveZ || 0) * speed
  const accel = body.onGround ? p.groundAccel : p.airAccel
  const k = Math.min(1, accel * dt)
  // Walking velocity eases toward the wish; pushes (knockback) ride on top and fade.
  body.vx += (wantX - body.vx) * k
  body.vz += (wantZ - body.vz) * k
  if (body.onGround) {
    const f = Math.max(0, 1 - p.groundFriction * dt)
    body.pushX *= f
    body.pushZ *= f
  } else {
    const f = Math.max(0, 1 - 0.6 * dt)
    body.pushX *= f
    body.pushZ *= f
  }

  if (input.jump && body.onGround) {
    body.vy = p.jumpV * jumpMul
    body.onGround = false
  }
  body.vy = Math.max(-p.maxFall, body.vy - p.gravity * dt)
  const fallV = body.vy

  const dx = (body.vx + body.pushX) * dt
  const dy = body.vy * dt
  const dz = (body.vz + body.pushZ) * dt
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.35))
  const sx = dx / steps
  const sy = dy / steps
  const sz = dz / steps
  const guardEdge = (input.sneak || input.guard) && body.onGround
  let landed = false
  body.hitWall = false

  for (let i = 0; i < steps; i += 1) {
    // Vertical first: landing and bumping your head.
    if (sy !== 0) {
      const ny = body.y + sy
      if (boxBlocked(world, body.x, ny, body.z, hw, h)) {
        if (sy < 0) {
          body.y = Math.floor(ny) + 1
          landed = true
        } else {
          body.y = Math.floor(ny + h) - h - 1e-3
        }
        body.vy = 0
      } else {
        body.y = ny
      }
    }
    if (sx !== 0) {
      const nx = body.x + sx
      if (boxBlocked(world, nx, body.y, body.z, hw, h) || (guardEdge && !hasSupport(world, nx, body.y, body.z, hw))) {
        body.hitWall = true
        body.vx = 0
        body.pushX = 0
      } else {
        body.x = nx
      }
    }
    if (sz !== 0) {
      const nz = body.z + sz
      if (boxBlocked(world, body.x, body.y, nz, hw, h) || (guardEdge && !hasSupport(world, body.x, body.y, nz, hw))) {
        body.hitWall = true
        body.vz = 0
        body.pushZ = 0
      } else {
        body.z = nz
      }
    }
  }

  body.onGround = landed || (body.vy <= 0 && hasSupport(world, body.x, body.y, body.z, hw) && Math.abs(body.y - Math.round(body.y)) < 0.02)
  if (body.onGround && body.vy < 0) body.vy = 0

  // Jump pads launch you; bounce gel throws a hard landing back up.
  if (body.onGround) {
    const under = groundBlock(world, body)
    if (under?.pad) {
      body.vy = BOUNCE.padV
      body.onGround = false
    } else if (under?.gel && landed && fallV < -BOUNCE.gelMin) {
      body.vy = Math.min(-fallV * BOUNCE.gelKeep, BOUNCE.gelMax)
      body.onGround = false
    }
  }

  // Auto-jump: walking into a single block with room above it.
  if (input.autoJump && body.onGround && body.hitWall && (wantX || wantZ)) {
    const len = Math.hypot(wantX, wantZ) || 1
    const ax = body.x + (wantX / len) * (hw + 0.15)
    const az = body.z + (wantZ / len) * (hw + 0.15)
    if (boxBlocked(world, ax, body.y, az, hw, h) && !boxBlocked(world, ax, body.y + 1.05, az, hw, h) && !boxBlocked(world, body.x, body.y + 1.05, body.z, hw, h)) {
      body.vy = p.jumpV * Math.max(1, jumpMul)
      body.onGround = false
    }
  }
  return body
}
