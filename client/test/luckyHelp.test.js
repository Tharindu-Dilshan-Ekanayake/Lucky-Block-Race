import { beforeEach, describe, expect, it } from 'vitest'

import { PLAYER } from '@shared/physics'
import { B, VoxelWorld } from '@shared/voxel'

import { aim } from '../src/game/player/aim'
import { assistLook, luckyAhead } from '../src/game/player/aimAssist'
import { runtime } from '../src/game/runtime'
import { getGame } from '../src/store/game'

/**
 * Touch help for lucky blocks (game/player/aimAssist.js): the view leans towards the one
 * near the crosshair while HIT is held, a hit just off it lands on it, and walking into
 * one targets it with no button. Off the lanes here (z < the start line).
 */

const world = new VoxelWorld(32, 32, 32)
for (let x = 0; x < 32; x += 1) for (let z = 0; z < 32; z += 1) world.set(x, 10, z, B.STONE)

const EX = 10.5
const EZ = 20.5
const EY = 11 + PLAYER.eye
const target = () => runtime.target

describe('lucky block help', () => {
  beforeEach(() => {
    for (let x = 0; x < 32; x += 1) for (let y = 11; y < 20; y += 1) for (let z = 0; z < 32; z += 1) world.set(x, y, z, B.AIR)
    runtime.zone = 'match'
    runtime.input.touch = true
    runtime.input.attack = true
    runtime.remotes.clear()
    runtime.mobs.clear()
    runtime.player.yaw = 0.3 // about 17 degrees off the block straight ahead (-z)
    runtime.player.pitch = -0.3
    getGame().setPhase({ phase: 'fight', stage: 'race' })
    getGame().setSetting('aimHelp', true)
    // A lucky block three blocks ahead, on the floor.
    world.set(10, 11, 17, B.LUCKY)
  })

  const dir = () => {
    const p = runtime.player
    const cp = Math.cos(p.pitch)
    return [-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp]
  }

  it('turns the view gently towards a lucky block near the crosshair while HIT is held', () => {
    assistLook(world, 1 / 60, EX, EY, EZ, 0)
    expect(runtime.player.yaw).toBeLessThan(0.3)
    expect(0.3 - runtime.player.yaw).toBeLessThan(0.04)
    for (let i = 0; i < 60; i += 1) assistLook(world, 1 / 60, EX, EY, EZ, 0)
    expect(Math.abs(runtime.player.yaw)).toBeLessThan(0.05)
  })

  it('a hit just off a lucky block lands on it (touch, HIT held, help on)', () => {
    target().kind = null
    aim(world, EX, EY, EZ, ...dir(), target())
    expect(target().kind).toBe('block')
    expect([target().x, target().y, target().z]).toEqual([10, 11, 17])
  })

  it('no help with a mouse, without HIT, switched off, or through a wall', () => {
    for (const setup of [
      () => (runtime.input.touch = false),
      () => (runtime.input.attack = false),
      () => getGame().setSetting('aimHelp', false),
      () => {
        for (let x = 8; x <= 13; x += 1) for (let y = 11; y <= 14; y += 1) world.set(x, y, 19, B.STONE)
      },
    ]) {
      setup()
      runtime.player.yaw = 0.3
      target().kind = null
      assistLook(world, 1 / 60, EX, EY, EZ, 0)
      aim(world, EX, EY, EZ, ...dir(), target())
      expect(runtime.player.yaw).toBe(0.3)
      expect(target().kind === 'block' && target().x === 10 && target().z === 17).toBe(false)
      runtime.input.touch = true
      runtime.input.attack = true
      getGame().setSetting('aimHelp', true)
      for (let x = 8; x <= 13; x += 1) for (let y = 11; y <= 14; y += 1) world.set(x, y, 19, B.AIR)
    }
  })

  it('walking into a lucky block finds it - at your feet or head, only the way you push', () => {
    const body = { x: 10.5, y: 11, z: 17.5 + 0.9 }
    expect(luckyAhead(world, body, 0, -1)).toMatchObject({ x: 10, y: 11, z: 17 })
    expect(luckyAhead(world, body, 0, 1)).toBe(null) // walking away
    expect(luckyAhead(world, body, 0, 0)).toBe(null) // standing still
    world.set(10, 11, 17, B.AIR)
    world.set(10, 12, 17, B.LUCKY_RARE)
    expect(luckyAhead(world, body, 0, -1)).toMatchObject({ x: 10, y: 12, z: 17 })
    world.set(10, 12, 17, B.STONE)
    expect(luckyAhead(world, body, 0, -1)).toBe(null) // plain blocks aren't auto-hit
  })
})
