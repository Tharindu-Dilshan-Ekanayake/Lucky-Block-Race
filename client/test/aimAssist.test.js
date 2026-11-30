import { beforeEach, describe, expect, it } from 'vitest'

import { PLAYER } from '@shared/physics'
import { B, VoxelWorld } from '@shared/voxel'

import { aim } from '../src/game/player/aim'
import { assistLook } from '../src/game/player/aimAssist'
import { runtime } from '../src/game/runtime'
import { getGame } from '../src/store/game'

/**
 * Aim help for touch players (game/player/aimAssist.js): the gentle pull while HIT is
 * held, and a swing just off an enemy in reach landing on them. Off the lanes here (both
 * ends z < the start line), so lanes never separate anyone.
 */

const world = new VoxelWorld(32, 32, 32)
for (let x = 0; x < 32; x += 1) for (let z = 0; z < 32; z += 1) world.set(x, 10, z, B.STONE)

const EX = 10.5
const EZ = 20.5
const EY = 11 + PLAYER.eye
const WALL_Z = 18

/** Run the pull for `frames` frames at 60 FPS. */
function pull(frames = 30) {
  for (let i = 0; i < frames; i += 1) assistLook(world, 1 / 60, EX, EY, EZ, 0)
}

describe('aim help', () => {
  beforeEach(() => {
    runtime.zone = 'match'
    runtime.input.touch = true
    runtime.input.attack = true
    runtime.teamSize = 1
    runtime.myTeam = 0
    runtime.remotes.clear()
    runtime.mobs.clear()
    runtime.player.yaw = 0.26 // 15 degrees off: the enemy is straight ahead (-z)
    runtime.player.pitch = 0
    getGame().setPhase({ phase: 'fight', stage: 'battle' })
    getGame().setSetting('aimHelp', true)
    // An enemy four blocks ahead.
    runtime.remotes.set(2, { eid: 2, x: EX, y: 11, z: EZ - 4, team: 1 })
    for (let x = 8; x <= 13; x += 1) for (let y = 11; y <= 13; y += 1) world.set(x, y, WALL_Z, B.AIR)
  })

  it('turns a touch player gently towards an enemy near the crosshair while HIT is held', () => {
    pull(1)
    const afterOne = runtime.player.yaw
    expect(afterOne).toBeLessThan(0.26)
    expect(0.26 - afterOne).toBeLessThan(0.04) // gentle: a little each frame, never a snap
    pull(40)
    expect(Math.abs(runtime.player.yaw)).toBeLessThan(0.02)
  })

  it('does nothing without a touch screen, without HIT held, or with it switched off', () => {
    runtime.input.touch = false
    pull()
    expect(runtime.player.yaw).toBe(0.26)
    runtime.input.touch = true
    runtime.input.attack = false
    pull()
    expect(runtime.player.yaw).toBe(0.26)
    runtime.input.attack = true
    getGame().setSetting('aimHelp', false)
    pull()
    expect(runtime.player.yaw).toBe(0.26)
  })

  it('never helps towards a teammate, through a wall, or outside its cone', () => {
    runtime.teamSize = 2
    runtime.remotes.get(2).team = 0
    pull()
    expect(runtime.player.yaw).toBe(0.26)
    runtime.remotes.get(2).team = 1
    for (let x = 8; x <= 13; x += 1) for (let y = 11; y <= 13; y += 1) world.set(x, y, WALL_Z, B.STONE)
    pull()
    expect(runtime.player.yaw).toBe(0.26)
    for (let x = 8; x <= 13; x += 1) for (let y = 11; y <= 13; y += 1) world.set(x, y, WALL_Z, B.AIR)
    runtime.player.yaw = 0.8 // 46 degrees off
    pull()
    expect(runtime.player.yaw).toBe(0.8)
  })

  it('before the battle only mobs count (fighters can\'t hurt each other yet)', () => {
    getGame().setPhase({ phase: 'fight', stage: 'race' })
    pull()
    expect(runtime.player.yaw).toBe(0.26)
    runtime.mobs.set(5, { id: 5, kind: 'brute', x: EX, y: 11, z: EZ - 4 })
    pull(40)
    expect(Math.abs(runtime.player.yaw)).toBeLessThan(0.03)
  })

  it('for a touch swing an enemy in reach is a little fatter - only while attacking, in reach, in sight', () => {
    runtime.remotes.get(2).z = EZ - 3 // three blocks: in reach
    const look = (yaw) => {
      const target = {}
      aim(world, EX, EY, EZ, -Math.sin(yaw), 0, -Math.cos(yaw), target)
      return target
    }
    // 11 degrees off: the swing passes 0.6 blocks to their side - a miss with a mouse,
    // a hit with aim help.
    expect(look(0.2)).toMatchObject({ kind: 'ent', eid: 2 })
    runtime.input.attack = false
    expect(look(0.2).kind).not.toBe('ent')
    runtime.input.attack = true
    runtime.input.touch = false
    expect(look(0.2).kind).not.toBe('ent')
    runtime.input.touch = true
    expect(look(0.35).kind).not.toBe('ent') // 20 degrees: too far off (the pull helps there)
    for (let x = 8; x <= 13; x += 1) for (let y = 11; y <= 13; y += 1) world.set(x, y, WALL_Z, B.STONE)
    expect(look(0.2).kind).not.toBe('ent') // not through a wall
    for (let x = 8; x <= 13; x += 1) for (let y = 11; y <= 13; y += 1) world.set(x, y, WALL_Z, B.AIR)
    runtime.remotes.get(2).z = EZ - 5 // out of reach
    expect(look(0.05).kind).not.toBe('ent')
  })
})
