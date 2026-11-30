import { Vector3 } from 'three'

import { FUN } from '@shared/balance'
import { ARENA, ARENA_OUTER, HUB_Z0, LANE_START, TRACK_Y } from '@shared/maps'
import { PLAYER } from '@shared/physics'
import { BLOCKS, raycastVoxels } from '@shared/voxel'

import { runtime } from '../runtime'
import { flyCamera } from './freecam'
import { worldState } from '../world'

/** The camera: first or third person, spectating, shake and hurt tilt, landing dip, sprint and bow FOV. */

export const BOW_FULL_MS = 900

const camTarget = new Vector3()

const camPos = new Vector3()

const lookDir = new Vector3()

export function placeCamera(camera, game, b, eyeY, dt, now) {
  const p = runtime.player
  const cam = runtime.camera
  const world = worldState.world
  cam.shake = Math.max(0, cam.shake - dt * 2.2)
  cam.hurtTilt = Math.max(0, cam.hurtTilt - dt * 4)
  const shakeX = cam.shake ? (Math.random() - 0.5) * cam.shake * 0.3 : 0
  const shakeY = cam.shake ? (Math.random() - 0.5) * cam.shake * 0.3 : 0

  // `?debug` tooling: a fixed camera (`runtime.debugCam = { pos: [x,y,z], target: [x,y,z] }`).
  if (runtime.debugCam) {
    camera.position.set(...runtime.debugCam.pos)
    camera.lookAt(...runtime.debugCam.target)
    return
  }

  const want = game.settings.fov + cam.fovKick * 8 + (runtime.bowPullAt ? -Math.min(1, (now - runtime.bowPullAt) / BOW_FULL_MS) * 10 : 0)
  cam.fovSmooth = cam.fovSmooth ? cam.fovSmooth + (want - cam.fovSmooth) * Math.min(1, dt * 10) : want
  // Landing a hit: a quick zoom punch straight on top (it should snap, not ease).
  cam.punch = Math.max(0, cam.punch - dt * 7)
  const fov = cam.fovSmooth - cam.punch * 4.5
  if (Math.abs(camera.fov - fov) > 0.05) {
    camera.fov = fov
    camera.updateProjectionMatrix()
  }

  if (runtime.zone === 'spec') {
    if (runtime.spectate.free) {
      flyCamera(camera, dt)
      runtime.snap = false
      return
    }
    // Follow someone still in the round.
    let t = runtime.remotes.get(runtime.spectate.eid)
    if (!t) {
      t = runtime.remotes.values().next().value
      runtime.spectate.eid = t?.eid || 0
    }
    if (t) {
      camTarget.set(t.x, t.y + 1.5, t.z)
      lookDir.set(Math.sin(p.yaw) * Math.cos(p.pitch), -Math.sin(p.pitch), Math.cos(p.yaw) * Math.cos(p.pitch))
      camPos.copy(camTarget).addScaledVector(lookDir, 5.5)
      const hit = raycastVoxels(world, camTarget.x, camTarget.y, camTarget.z, lookDir.x, lookDir.y, lookDir.z, 5.5, (id) => BLOCKS[id]?.render === 'solid')
      if (hit) camPos.copy(camTarget).addScaledVector(lookDir, Math.max(0.6, hit.dist - 0.3))
      if (runtime.snap) camera.position.copy(camPos)
      else camera.position.lerp(camPos, Math.min(1, dt * 10))
      camera.lookAt(camTarget)
    } else {
      // Nobody to follow yet: look over the course from above the lobby, or over the
      // arena once the battle is on.
      const battle = game.phase.stage === 'battle' || game.phase.stage === 'arena'
      if (battle) {
        camera.position.set(ARENA.x, TRACK_Y + 26, ARENA.z - ARENA_OUTER - 6)
        camera.lookAt(ARENA.x, TRACK_Y, ARENA.z)
      } else {
        camera.position.set(ARENA.x, TRACK_Y + 18, HUB_Z0 + 4)
        camera.lookAt(ARENA.x, TRACK_Y, LANE_START + 30)
      }
    }
    runtime.snap = false
    return
  }

  const landT = (now - cam.landAt) / 260
  const dip = landT >= 0 && landT < 1 ? Math.sin(landT * Math.PI) * (1 - landT) * cam.landAmp * 0.32 : 0
  const bob = (p.grounded && cam.mode === 'first' ? Math.sin(p.walkPhase * 2) * Math.min(1, p.speed / 5) * 0.045 : 0) - dip
  if (cam.mode === 'first' && runtime.zone !== 'lobby') {
    camera.position.set(b.x + shakeX, eyeY + bob + shakeY, b.z)
    camera.rotation.set(p.pitch, p.yaw, Math.sin(cam.hurtTilt * Math.PI) * 0.08)
  } else {
    // Third person: behind and a little above, pulled in when a wall is in the way. A
    // giant (lucky surprise) is seen from further back and higher, easing with its size.
    cam.big = (cam.big || 1) + ((runtime.giantUntil > now ? FUN.giantScale : 1) - (cam.big || 1)) * Math.min(1, dt * 6)
    camTarget.set(b.x, eyeY + 0.1 + (cam.big - 1) * PLAYER.eye, b.z)
    lookDir.set(Math.sin(p.yaw) * Math.cos(p.pitch), -Math.sin(p.pitch), Math.cos(p.yaw) * Math.cos(p.pitch))
    const want = (runtime.zone === 'lobby' ? 6 : 4.2) * cam.big
    const hit = raycastVoxels(world, camTarget.x, camTarget.y, camTarget.z, lookDir.x, lookDir.y, lookDir.z, want, (id) => BLOCKS[id]?.render === 'solid')
    const d = hit ? Math.max(0.5, hit.dist - 0.25) : want
    camPos.copy(camTarget).addScaledVector(lookDir, d)
    camera.position.set(camPos.x + shakeX, camPos.y + shakeY - dip * 0.5, camPos.z)
    camera.rotation.set(p.pitch, p.yaw, 0)
  }
  runtime.snap = false
}
