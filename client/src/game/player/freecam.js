import { MATCH_SIZE, TRACK_Y } from '@shared/maps'

import { getGame } from '../../store/game'
import { runtime } from '../runtime'

/**
 * The free camera for watching a round: instead of following a fighter, fly anywhere -
 * WASD (or the stick) along the way you look, Space up, C down, Shift fast; the mouse
 * (or a drag) looks. V or the FREE CAM button switches it on and off.
 *
 * It only moves the view: a spectator has no body in the round, nothing is sent to the
 * server, and it can't be used in a round you're playing. It flies through blocks (it's
 * a camera), but stays round the course and the arena. Nothing is allocated per frame.
 */

/** Blocks per second, normally and with Shift. */
const SPEED = 11
const FAST = 26
/** How quickly it reaches that speed, and slows to a stop. */
const RESPONSE = 7
/** Where it may go: round the whole course, a little beyond, not far below or above. */
const BOUNDS = {
  x0: -40,
  x1: MATCH_SIZE.x + 40,
  y0: TRACK_Y - 20,
  y1: TRACK_Y + 60,
  z0: -40,
  z1: MATCH_SIZE.z + 40,
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)

/** Switches the free camera on or off (from a key or a button, never a frame loop). */
export function setFreeCam(on) {
  const s = runtime.spectate
  if (s.free !== on) {
    s.free = on
    // On: it starts where the view is now (the first frame picks that up). Off: the
    // follow camera snaps back to whoever it follows.
    s.init = on
    s.vx = 0
    s.vy = 0
    s.vz = 0
    if (!on) runtime.snap = true
  }
  getGame().setSpectateFree(on)
}

export function toggleFreeCam() {
  setFreeCam(!runtime.spectate.free)
}

/** One frame of flying (camera.js, while spectating with the free camera on). */
export function flyCamera(camera, dt) {
  const s = runtime.spectate
  const p = runtime.player
  const input = runtime.input
  if (s.init) {
    s.x = camera.position.x
    s.y = camera.position.y
    s.z = camera.position.z
    s.init = false
  }
  const frozen = Boolean(getGame().panel)
  const fwd = frozen ? 0 : (input.forward ? 1 : 0) - (input.back ? 1 : 0) + input.joyY
  const strafe = frozen ? 0 : (input.right ? 1 : 0) - (input.left ? 1 : 0) + input.joyX
  const rise = frozen ? 0 : (input.jump ? 1 : 0) - (input.sneak || input.sneakToggle ? 1 : 0)
  // Level with the ground (looking down doesn't dive): Space and C go up and down.
  let mx = -Math.sin(p.yaw) * fwd + Math.cos(p.yaw) * strafe
  let mz = -Math.cos(p.yaw) * fwd - Math.sin(p.yaw) * strafe
  const len = Math.hypot(mx, mz)
  if (len > 1) {
    mx /= len
    mz /= len
  }
  const speed = input.sprint ? FAST : SPEED
  const k = Math.min(1, dt * RESPONSE)
  s.vx += (mx * speed - s.vx) * k
  s.vy += (rise * speed - s.vy) * k
  s.vz += (mz * speed - s.vz) * k
  s.x = clamp(s.x + s.vx * dt, BOUNDS.x0, BOUNDS.x1)
  s.y = clamp(s.y + s.vy * dt, BOUNDS.y0, BOUNDS.y1)
  s.z = clamp(s.z + s.vz * dt, BOUNDS.z0, BOUNDS.z1)
  camera.position.set(s.x, s.y, s.z)
  camera.rotation.set(p.pitch, p.yaw, 0)
}
