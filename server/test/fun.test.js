import assert from 'node:assert/strict'
import { test } from 'node:test'

import { FUN, ITEMS, lootRarity, LUCKY_LOOT, ROUND } from '../../shared/balance.js'
import { GameHost } from '../../shared/host.js'
import { generateMatch, LANE_START, LANES, LANE_W, laneX0, SECTION_LEN, SECTIONS, TRACK_Y } from '../../shared/maps.js'
import { checkMove, createMoveState } from '../../shared/movecheck.js'
import { BOUNCE, createBody, PLAYER, stepBody } from '../../shared/physics.js'
import { ITEM_IDS } from '../../shared/protocol.js'
import { mulberry32 } from '../../shared/rng.js'
import { B, VoxelWorld } from '../../shared/voxel.js'

/** A host on a fake clock, recording what each player is sent. */
function makeHost(seed = 1) {
  let t = 1_000_000
  const sent = new Map()
  const host = new GameHost({
    send: (cid, type, payload) => {
      if (!sent.has(cid)) sent.set(cid, [])
      sent.get(cid).push({ type, payload })
    },
    onReward: () => {},
    now: () => t,
    random: mulberry32(seed),
  })
  const advance = (ms, step = 50) => {
    for (let i = 0; i < ms; i += step) {
      t += step
      host.tick(step / 1000)
    }
  }
  const until = (pred, ms = 400_000) => {
    for (let i = 0; i < ms && !pred(); i += 50) {
      t += 50
      host.tick(0.05)
    }
    return pred()
  }
  return { host, sent, advance, until, now: () => t }
}

/** A small flat world: stone at y=4 (feet at y=5). */
function flatWorld() {
  const w = new VoxelWorld(24, 24, 24)
  for (let x = 0; x < 24; x += 1) for (let z = 0; z < 24; z += 1) w.set(x, 4, z, B.STONE)
  return w
}

/** Steps a body for `seconds` with `input`; returns the highest feet y reached. */
function run(world, body, input, seconds, onStep) {
  let top = body.y
  for (let t = 0; t < seconds; t += 1 / 60) {
    stepBody(world, body, input, 1 / 60)
    top = Math.max(top, body.y)
    onStep?.(t)
  }
  return top
}

test('course blocks: a jump pad throws you about four blocks up, gel bounces a hard landing, strips speed you up', () => {
  const w = flatWorld()
  w.set(5, 4, 5, B.JUMP_PAD)
  const pad = createBody(5.5, 5, 5.5)
  pad.onGround = true
  const top = run(w, pad, {}, 1.5)
  assert.ok(top - 5 > 3.6 && top - 5 < 4.6, `pad rise ${(top - 5).toFixed(2)}`)
  // Never as high as the lane walls (barrier up to y+6 above the floor): feet stay under it.
  assert.ok(top - 5 < 5, 'below the lane walls')

  for (let x = 8; x <= 10; x += 1) for (let z = 8; z <= 10; z += 1) w.set(x, 4, z, B.GEL)
  const drop = createBody(9.5, 12, 9.5)
  let landedAt = -1
  let bounced = 0
  run(w, drop, {}, 3, (t) => {
    if (landedAt < 0 && drop.y < 5.2) landedAt = t
    if (landedAt >= 0 && drop.vy > 0) bounced = Math.max(bounced, drop.vy)
  })
  assert.ok(bounced > 5, `bounced back up (${bounced.toFixed(1)})`)
  assert.ok(bounced <= BOUNCE.gelMax + 1e-9)
  // Walking onto gel (no fall) doesn't bounce.
  const walker = createBody(9.5, 5, 9.5)
  walker.onGround = true
  assert.ok(run(w, walker, {}, 1) < 5.05)

  const plain = createBody(2.5, 5, 14.5)
  plain.onGround = true
  run(w, plain, { moveX: 1 }, 1)
  for (let x = 0; x < 24; x += 1) w.set(x, 4, 18, B.SPEED_STRIP)
  const fast = createBody(2.5, 5, 18.5)
  fast.onGround = true
  run(w, fast, { moveX: 1 }, 1)
  const ratio = (fast.x - 2.5) / (plain.x - 2.5)
  assert.ok(ratio > 1.45 && ratio < 1.75, `strip speed x${ratio.toFixed(2)}`)
})

test('the server move check allows pads, gel and strips - and still stops real flying', () => {
  // Reports every 50 ms, as a client sends them, simulated with the shared physics.
  const report = (world, body, input, seconds) => {
    const mv = createMoveState(body.y, 0)
    let now = 0
    let from = { x: body.x, y: body.y, z: body.z }
    let bad = null
    let acc = 0
    for (let t = 0; t < seconds && !bad; t += 1 / 60) {
      stepBody(world, body, input, 1 / 60)
      acc += 1 / 60
      if (acc >= 0.05) {
        now += acc * 1000
        const to = { x: body.x, y: body.y, z: body.z }
        bad = checkMove(world, mv, from, to, acc, now)
        from = to
        acc = 0
      }
    }
    return bad
  }
  const w = flatWorld()
  // Run across a pad row and over a wall.
  for (let x = 0; x < 24; x += 1) {
    w.set(x, 4, 8, B.JUMP_PAD)
    for (let y = 5; y <= 7; y += 1) w.set(x, y, 10, B.STONE_BRICKS)
  }
  const runner = createBody(4.5, 5, 3.5)
  runner.onGround = true
  assert.equal(report(w, runner, { moveZ: 1, sprint: true }, 3), null, 'pad launch is fine')
  assert.ok(runner.z > 11, `cleared the wall (z ${runner.z.toFixed(1)})`)

  // Bouncing on gel for a while.
  for (let x = 14; x <= 20; x += 1) for (let z = 14; z <= 20; z += 1) w.set(x, 4, z, B.GEL)
  const bouncer = createBody(17.5, 11, 17.5)
  assert.equal(report(w, bouncer, {}, 8), null, 'gel bouncing is fine')

  // Racing down a speed strip.
  for (let z = 0; z < 24; z += 1) for (let x = 0; x < 3; x += 1) w.set(x, 4, z, B.SPEED_STRIP)
  const sprinter = createBody(1.5, 5, 0.5)
  sprinter.onGround = true
  assert.equal(report(w, sprinter, { moveZ: 1, sprint: true }, 2.5), null, 'speed strip is fine')

  // Far from any of them, rising four blocks is still flying.
  const mv = createMoveState(5, 0)
  assert.equal(checkMove(w, mv, { x: 12.5, y: 5, z: 3.5 }, { x: 12.5, y: 5, z: 3.5 }, 0.05, 50), null)
  assert.equal(checkMove(w, mv, { x: 12.5, y: 5, z: 3.5 }, { x: 12.5, y: 9.2, z: 3.5 }, 0.05, 100), 'fly')
})

test('the course: every obstacle shows up across rounds, the same in every lane, and each is passable', () => {
  const seen = new Set()
  for (let seed = 1; seed <= 12; seed += 1) {
    const g = generateMatch('meadow', seed)
    const w = g.world
    for (let s = 1; s < SECTIONS; s += 1) {
      const z0 = LANE_START + s * SECTION_LEN
      const lane0 = laneX0(0) + 1
      const kind = w.get(lane0, TRACK_Y, z0 + 8) === B.JUMP_PAD ? 'pad' : w.get(lane0, TRACK_Y, z0 + 10) === B.AIR ? 'gap' : w.get(lane0, TRACK_Y, z0 + 6) === B.SPEED_STRIP ? 'speed' : 'other'
      seen.add(kind)
      for (let i = 0; i < LANES; i += 1) {
        const x0 = laneX0(i) + 1
        for (let x = x0; x < x0 + LANE_W; x += 1) {
          if (kind === 'pad') {
            assert.equal(w.get(x, TRACK_Y, z0 + 8), B.JUMP_PAD, `seed ${seed} lane ${i}: pad`)
            assert.equal(w.get(x, TRACK_Y + 3, z0 + 10), B.STONE_BRICKS, 'the wall after it')
            assert.ok(!w.isSolid(x, TRACK_Y + 4, z0 + 10), 'no higher than three')
          } else if (kind === 'gap') {
            assert.equal(w.get(x, TRACK_Y, z0 + 10), B.AIR, `seed ${seed} lane ${i}: gap`)
            assert.equal(w.get(x, TRACK_Y, z0 + 11), B.AIR)
            assert.ok(w.isSolid(x, TRACK_Y, z0 + 9) && w.isSolid(x, TRACK_Y, z0 + 12), 'floor both sides')
          } else if (kind === 'speed') {
            assert.equal(w.get(x, TRACK_Y, z0 + 6), B.SPEED_STRIP, `seed ${seed} lane ${i}: strip`)
          }
        }
      }
    }
  }
  for (const kind of ['pad', 'gap', 'speed']) assert.ok(seen.has(kind), `${kind} appears`)
})

test('one-tap building: a Pop Wall in front of you, a Sky Tower under you, a Bridge Orb\'s bridge', () => {
  const { host, advance } = makeHost(4)
  host.join('p1', 'Builder')
  advance(ROUND.intermissionMs + ROUND.cagesMs + 300)
  assert.equal(host.match.stage, 'race')
  const me = host.entOf('p1')
  const w = host.match.world
  const lane = me.island
  const x0 = laneX0(lane) + 1
  // On a clear stretch of your lane (cleared here), facing the finish (+z: yaw PI).
  const z = LANE_START + 2
  for (let x = x0; x < x0 + LANE_W; x += 1) for (let zz = z; zz < z + 12; zz += 1) for (let y = TRACK_Y + 1; y <= TRACK_Y + 8; y += 1) w.set(x, y, zz, B.AIR)
  const place = (px, pz) => {
    me.x = px
    me.y = TRACK_Y + 1
    me.z = pz
    me.yaw = Math.PI
    me.lastUseAt = 0
  }
  const give = (id, n) => {
    me.inv = new Array(9).fill(null)
    me.inv[0] = { id, n }
    me.sel = 0
  }

  place(x0 + 2.5, z + 0.5)
  give('pop_wall', 2)
  host.message('p1', 'use', {})
  let wall = 0
  for (let x = x0; x < x0 + LANE_W; x += 1) for (let y = TRACK_Y + 1; y <= TRACK_Y + 3; y += 1) if (w.get(x, y, z + 2) === ITEMS.pop_wall.block) wall += 1
  assert.equal(wall, 9, 'a 3x3 wall two blocks ahead')
  assert.equal(me.inv[0].n, 1, 'one used')

  place(x0 + 2.5, z + 6.5)
  give('sky_tower', 1)
  host.message('p1', 'use', {})
  assert.ok(me.y >= TRACK_Y + 5, `lifted up (feet at ${me.y})`)
  for (let y = TRACK_Y + 1; y < me.y; y += 1) assert.equal(w.get(Math.floor(me.x), y, Math.floor(me.z)), ITEMS.sky_tower.block, `column at y ${y}`)
  assert.equal(me.inv[0], null, 'used up')

  // The Bridge Orb over a hole in the floor (made here): a bridge appears at your level.
  for (let x = x0; x < x0 + LANE_W; x += 1) for (let zz = z + 9; zz < z + 12; zz += 1) w.set(x, TRACK_Y, zz, B.AIR)
  place(x0 + 2.5, z + 8.5)
  give('bridge_orb', 1)
  host.message('p1', 'use', { dir: [0, 0, 1] })
  advance(1500)
  for (let zz = z + 9; zz < z + 12; zz += 1) assert.equal(w.get(x0 + 2, TRACK_Y, zz), ITEMS.bridge_orb.block, `bridge at z ${zz}`)
  assert.equal(w.get(x0 + 1, TRACK_Y, z + 10), ITEMS.bridge_orb.block, 'three wide')
  // Never into the next lane.
  if (lane + 1 < LANES) assert.notEqual(w.get(laneX0(lane + 1) + 1, TRACK_Y + 1, z + 2), ITEMS.pop_wall.block)

  // In the cages before the battle nothing can be built (and nothing is used up).
  host.match.stage = 'arena'
  place(x0 + 2.5, z + 3.5)
  give('pop_wall', 1)
  host.message('p1', 'use', {})
  assert.equal(me.inv[0].n, 1, 'not used in the cages')
})

test('fun surprises: a rocket push down the lane, giant mode for everyone to see, a bouncy floor ahead', () => {
  const { host, sent, advance } = makeHost(6)
  host.join('p1', 'Lucky')
  advance(ROUND.intermissionMs + ROUND.cagesMs + 300)
  const me = host.entOf('p1')
  const lane = me.island
  const x0 = laneX0(lane) + 1
  me.x = x0 + 2.5
  me.y = TRACK_Y + 1
  me.z = LANE_START + 22.5
  host.funSurprise(me, 'rocket')
  const kb = [...sent.get('p1')].reverse().find((m) => m.type === 'kb')?.payload
  assert.ok(kb && kb.z > 5 && kb.y > 5, 'pushed on and up')
  host.funSurprise(me, 'giant')
  assert.ok(me.effects.giant > 0)
  assert.ok(sent.get('p1').some((m) => m.type === 'giant' && m.payload.eid === me.eid && m.payload.ms === FUN.giantMs))
  host.funSurprise(me, 'gel')
  const w = host.match.world
  let gel = 0
  for (let z = Math.floor(me.z); z < Math.floor(me.z) + FUN.gelRows; z += 1) for (let x = x0; x < x0 + LANE_W; x += 1) if (w.get(x, TRACK_Y, z) === B.GEL) gel += 1
  assert.ok(gel >= LANE_W * 4, `the floor ahead is gel (${gel})`)
  // The table: every surprise and every new item is a real entry; rarity picks the best.
  for (const e of LUCKY_LOOT) for (const [id] of e.give || []) assert.ok(ITEMS[id], id)
  for (const id of ['pop_wall', 'sky_tower', 'bridge_orb']) assert.ok(ITEM_IDS.includes(id), `${id} can be held (snapshots)`)
  assert.equal(lootRarity([['wool', 2], ['diamond_sword', 1]]), 'rare')
  assert.equal(lootRarity([['lucky_set', 1]]), 'legendary')
  assert.equal(PLAYER.jumpV < BOUNCE.padV, true)
})
