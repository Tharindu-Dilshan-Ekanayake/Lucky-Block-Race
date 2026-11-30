import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ARMOR, armorPoints, BAG_SIZE, BATTLE, HOTBAR, BRUTE, casePool, MOB_KINDS, MOBS, fullSet, CASES, ITEMS, LAVA, lavaHeight, LUCKY_LOOT, MODES, RACE, ROUND, rollLucky } from '../../shared/balance.js'
import { GameHost, ITEM_IDS } from '../../shared/host.js'
import { applyRoundResult, claimDaily, createProfile, normalizeProfile, openCase } from '../../shared/logic.js'
import { ARENA, ARENA_R, COURSE_W, COURSE_X0, generateLobby, generateMatch, HUB_Z0, HUB_Z1, ISLAND_TOP, LANE_END, LANE_PITCH, LANE_START, laneAt, LANES, laneX0, MAP_IDS, PLAZA_Z0, sameLane, SECTIONS, TRACK_Y, wildsHeights } from '../../shared/maps.js'
import { boxBlocked, createBody, stepBody } from '../../shared/physics.js'
import { mulberry32 } from '../../shared/rng.js'
import { B, isLucky, raycastVoxels, VoxelWorld } from '../../shared/voxel.js'

/** A host on a fake clock, with one or more fake players recording what they're sent. */
function makeHost(seed = 1) {
  let t = 1_000_000
  const sent = new Map()
  const rewards = []
  const host = new GameHost({
    send: (cid, type, payload) => {
      if (!sent.has(cid)) sent.set(cid, [])
      sent.get(cid).push({ type, payload })
    },
    onReward: (cid, result) => rewards.push({ cid, ...result }),
    now: () => t,
    random: mulberry32(seed),
  })
  const advance = (ms, step = 50) => {
    for (let i = 0; i < ms; i += step) {
      t += step
      host.tick(step / 1000)
    }
  }
  /** Ticks until `pred()` holds (at most `ms`). */
  const until = (pred, ms = 120_000) => {
    for (let i = 0; i < ms && !pred(); i += 50) {
      t += 50
      host.tick(0.05)
    }
    return pred()
  }
  return { host, sent, rewards, advance, until, now: () => t }
}

const last = (list, type) => [...list].reverse().find((m) => m.type === type)?.payload

test('every map generates the race course: lanes, cages, lucky blocks, plaza and arena', () => {
  for (const map of MAP_IDS) {
    for (const mode of Object.keys(MODES)) {
      const g = generateMatch(map, 42, mode)
      assert.equal(g.spawns.length, LANES)
      g.spawns.forEach((s, i) => {
        assert.equal(laneAt(s.x, s.z), i, `${map}: spawn ${i} in its own lane`)
        assert.ok(g.world.isSolid(s.x, ISLAND_TOP, s.z), `${map}: lane floor under the cage`)
        assert.equal(g.world.get(s.x + 1, s.y, s.z), B.CAGE, `${map}: cage round the spawn`)
      })
      // Every lane gets the same number of lucky blocks, all inside it.
      const perLane = SECTIONS * Math.min(5, MODES[mode].luckyPerIsland + 1) + 1
      assert.equal(g.lucky.length, LANES * perLane, `${map}/${mode}: lucky blocks`)
      for (const l of g.lucky) {
        assert.ok(isLucky(g.world.get(l.x, l.y, l.z)))
        assert.equal(laneAt(l.x + 0.5, l.z + 0.5), l.lane)
      }
      if (mode === 'maxluck') assert.ok(g.lucky.every((l) => l.rare))
    }
  }
  // Same seed, same world: clients rebuild it from just these two numbers.
  assert.deepEqual(generateMatch('candy', 7).world.data, generateMatch('candy', 7).world.data)

  // A way on foot from each lane, through its portal, across the plaza, through the gate
  // into the arena - with nothing but rails and the invisible wall between the lanes.
  const g = generateMatch('meadow', 3)
  const w = g.world
  for (let i = 0; i < LANES; i += 1) {
    const x = Math.floor(g.spawns[i].x)
    // The floor runs all the way, but for gaps you can jump (two blocks at most).
    let hole = 0
    for (let z = LANE_START; z <= LANE_END + 2; z += 1) {
      hole = w.isSolid(x, ISLAND_TOP, z) ? 0 : hole + 1
      assert.ok(hole <= 2, `lane ${i}: a gap ${hole} long at z ${z}`)
    }
    assert.equal(w.get(x, ISLAND_TOP + 1, LANE_END), B.PORTAL)
    assert.ok(!w.isSolid(x, ISLAND_TOP + 1, LANE_END), 'portals can be walked through')
    assert.equal(w.get(laneX0(i), ISLAND_TOP + 3, LANE_START + 5), B.BARRIER)
  }
  for (let z = PLAZA_Z0; z < ARENA.z - 4; z += 1) {
    assert.ok(w.isSolid(ARENA.x, ISLAND_TOP, z), `floor to the arena at z ${z}`)
    assert.ok(!w.isSolid(ARENA.x, ISLAND_TOP + 1, z) && !w.isSolid(ARENA.x, ISLAND_TOP + 2, z), `the gate is open at z ${z}`)
  }
  // The stage in the middle is one step up, with room to stand on it.
  assert.ok(w.isSolid(ARENA.x, ISLAND_TOP + 1, ARENA.z) && !w.isSolid(ARENA.x, ISLAND_TOP + 2, ARENA.z) && !w.isSolid(ARENA.x, ISLAND_TOP + 3, ARENA.z))
  for (const s of g.arenaSpawns) assert.ok(w.isSolid(s.x, ISLAND_TOP, s.z) && !w.isSolid(s.x, s.y, s.z), 'arena spawn on the floor')
})

test('lobby has the sword case station and a floor to stand on', () => {
  const lobby = generateLobby()
  assert.deepEqual(lobby.stations.map((s) => s.id), ['case:sword'])
  assert.ok(lobby.world.isSolid(lobby.spawn.x, lobby.spawn.y - 1, lobby.spawn.z))
})

test('lobby: walking and jumping from the spawn never leaves the island, and the case stall is in reach', () => {
  const lobby = generateLobby()
  const w = lobby.world
  // A body needs two free blocks; it can step (jump) up one block, and drops down any ledge.
  const free = (x, y, z) => !w.isSolid(x, y, z) && !w.isSolid(x, y + 1, z)
  const start = [Math.floor(lobby.spawn.x), Math.floor(lobby.spawn.y), Math.floor(lobby.spawn.z)]
  const seen = new Set([start.join()])
  const queue = [start]
  const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity }
  let fell = null
  let inReach = false
  const stall = lobby.stations[0]
  while (queue.length && !fell) {
    const [x, y, z] = queue.pop()
    box.x0 = Math.min(box.x0, x)
    box.x1 = Math.max(box.x1, x)
    box.z0 = Math.min(box.z0, z)
    box.z1 = Math.max(box.z1, z)
    if (Math.hypot(x + 0.5 - stall.x, z + 0.5 - stall.z) <= stall.r) inReach = true
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx
      const nz = z + dz
      let ny = null
      if (w.isSolid(nx, y, nz) && free(nx, y + 1, nz) && !w.isSolid(x, y + 2, z)) ny = y + 1
      else if (free(nx, y, nz)) {
        ny = y
        while (ny > 0 && !w.isSolid(nx, ny - 1, nz)) ny -= 1
        if (ny === 0) fell = [nx, y, nz]
      }
      if (ny === null || fell || seen.has([nx, ny, nz].join())) continue
      seen.add([nx, ny, nz].join())
      queue.push([nx, ny, nz])
    }
  }
  assert.equal(fell, null, `walked off the island at ${fell}`)
  assert.ok(inReach, 'the case stall can be reached')
  assert.ok(box.x0 >= COURSE_X0 - 2 && box.x1 <= COURSE_X0 + COURSE_W + 1 && box.z0 >= HUB_Z0 && box.z1 <= HUB_Z1, `stayed in the lobby: ${JSON.stringify(box)}`)
})

test('physics: falls, lands, walks, jumps one block, sneaking stops at the edge', () => {
  const w = new VoxelWorld(16, 16, 16)
  for (let x = 0; x < 8; x += 1) for (let z = 0; z < 16; z += 1) w.set(x, 4, z, B.STONE)
  w.set(4, 5, 8, B.STONE)
  const body = createBody(2.5, 9, 8.5)
  for (let i = 0; i < 60; i += 1) stepBody(w, body, {}, 1 / 60)
  assert.ok(body.onGround)
  assert.ok(Math.abs(body.y - 5) < 1e-6)
  // Walk +x into the step with auto-jump: ends up on top of it.
  for (let i = 0; i < 60; i += 1) stepBody(w, body, { moveX: 1, autoJump: true }, 1 / 60)
  assert.ok(body.x > 4)
  // Sneak toward the edge at x = 8: never falls.
  const s = createBody(6.5, 5, 3.5)
  for (let i = 0; i < 180; i += 1) stepBody(w, s, { moveX: 1, sneak: true }, 1 / 60)
  assert.ok(s.y >= 5 - 1e-6 && s.x < 8.35, `stayed on the edge (x=${s.x}, y=${s.y})`)
  // Without sneaking you walk off.
  const f = createBody(6.5, 5, 3.5)
  for (let i = 0; i < 120; i += 1) stepBody(w, f, { moveX: 1 }, 1 / 60)
  assert.ok(f.y < 4)
})

test('voxel raycast finds the first block and its face', () => {
  const w = new VoxelWorld(8, 8, 8)
  w.set(5, 2, 2, B.DIRT)
  const hit = raycastVoxels(w, 0.5, 2.5, 2.5, 1, 0, 0, 10)
  assert.equal(hit.x, 5)
  assert.equal(hit.nx, -1)
})

test('loot tables and cases are well formed', () => {
  for (const e of LUCKY_LOOT) {
    if (e.give) for (const [id] of e.give) assert.ok(ITEMS[id], `item ${id}`)
  }
  const rng = mulberry32(3)
  for (let i = 0; i < 200; i += 1) assert.ok(rollLucky(rng, i % 2 === 0).text)
  for (const id of Object.keys(CASES)) {
    const pool = casePool(id)
    const total = pool.reduce((s, e) => s + e.chance, 0)
    assert.ok(Math.abs(total - 1) < 1e-9)
  }
  // The sea stays far under the course all round.
  assert.ok(lavaHeight(RACE.ms) < ISLAND_TOP - 10)
})

test('profile: cases cost cash, duplicates refund, rewards add up, daily streak', () => {
  const p = createProfile('a', 'A')
  p.cash = 10_000
  const r = openCase(p, 'sword', mulberry32(5))
  assert.ok(r.ok && p.swords.includes(r.id))
  assert.equal(p.cash, 10_000 - CASES.sword.price + r.refund)
  assert.equal(openCase({ ...createProfile('b', 'B'), cash: 0 }, 'sword').ok, false)
  assert.equal(openCase(p, 'cape').ok, false, 'no cape case any more')
  const reward = applyRoundResult(p, { kills: 2, placement: 1, win: true })
  assert.ok(reward.cash > 0 && p.wins === 1 && p.kills === 2)
  assert.ok(claimDaily(p, 0).ok)
  assert.equal(claimDaily(p, 1000).ok, false)
  const restored = normalizeProfile(JSON.parse(JSON.stringify(p)), 'a', 'A')
  assert.deepEqual(restored.swords, p.swords)
  // An old save with capes loses them.
  const old = normalizeProfile({ ...JSON.parse(JSON.stringify(p)), capes: ['none', 'flame'], cape: 'flame' }, 'a', 'A')
  assert.equal(old.capes, undefined)
  assert.equal(old.cape, undefined)
})

test('a full round: only people race, bots join for the battle, a winner, everyone back in the lobby', () => {
  const { host, sent, rewards, advance, until } = makeHost(11)
  host.join('p1', 'Tester')
  host.message('p1', 'vote', { mode: 'rush' })
  assert.equal(host.phase, 'intermission')
  assert.ok(until(() => host.phase === 'cages'), 'the round starts after the votes')
  assert.equal(host.match.mode, 'rush')
  assert.equal(host.aliveFighters().length, 1, 'only the people race')
  assert.ok(last(sent.get('p1'), 'match'))
  advance(ROUND.cagesMs + 100)
  assert.equal(host.phase, 'fight')
  // The cages are gone.
  for (const s of host.match.spawns) assert.notEqual(host.match.world.get(s.x, s.y - 1, s.z), B.CAGE)

  // The player stands still in their lane; the race clock runs out, bots fill the battle.
  const me = host.entOf('p1')
  const stages = new Set()
  let botsInBattle = 0
  for (let i = 0; i < (RACE.ms + BATTLE.cagesMs + BATTLE.ms + 10_000) / 1000 && host.phase === 'fight'; i += 1) {
    stages.add(host.match.stage)
    if (host.match.stage !== 'race') botsInBattle = Math.max(botsInBattle, host.aliveFighters().filter((e) => e.bot).length)
    advance(1000)
    if (me.alive) host.message('p1', 'pos', { x: me.x, y: me.y, z: me.z, yaw: 0, pitch: 0, a: 0 })
  }
  assert.equal(host.phase, 'ended')
  assert.deepEqual([...stages], ['race', 'arena', 'battle'])
  assert.equal(botsInBattle, ROUND.fightSize - 1, 'bots make it a fight of four')
  assert.ok(last(sent.get('p1'), 'win'))
  assert.ok(rewards.some((r) => r.cid === 'p1'), 'player rewarded')
  advance(ROUND.endMs + 100)
  assert.equal(me.zone, 'lobby')
  assert.ok(![...host.ents.values()].some((e) => e.bot), 'bots gone')
  assert.equal(host.phase, 'intermission')
})

test('players break blocks (after digging), get drops, place blocks and open lucky blocks', () => {
  const { host, sent, advance } = makeHost(2)
  host.join('p1', 'Builder')
  advance(ROUND.intermissionMs + ROUND.cagesMs + 300)
  assert.equal(host.phase, 'fight')
  const me = host.entOf('p1')
  // Put the player on their lane.
  const s = host.match.spawns[me.island]
  me.x = s.x
  me.y = ISLAND_TOP + 1
  me.z = s.z
  const w = host.match.world
  // Walk up to the first lucky block in our lane and dig it.
  const lucky = host.match.lucky.filter((l) => l.lane === me.island).sort((a, b) => a.z - b.z)[0]
  me.x = lucky.x + 0.5
  me.z = lucky.z - 1.5
  host.message('p1', 'break', { x: lucky.x, y: lucky.y, z: lucky.z })
  assert.ok(isLucky(w.get(lucky.x, lucky.y, lucky.z)), 'instant break refused')
  host.message('p1', 'dig', { x: lucky.x, y: lucky.y, z: lucky.z })
  advance(1200)
  host.message('p1', 'break', { x: lucky.x, y: lucky.y, z: lucky.z })
  assert.equal(w.get(lucky.x, lucky.y, lucky.z), B.AIR)
  assert.ok(last(sent.get('p1'), 'loot'))
  assert.ok(me.inv.some((slot) => slot?.id === 'wool'))
  // Place a block where the lucky block was, with the wool (any mob it let out would be
  // standing there, and nothing is built into a mob: shoo them).
  host.match.mobs.length = 0
  me.sel = me.inv.findIndex((slot) => slot?.id === 'wool')
  const count = me.inv[me.sel].n
  host.message('p1', 'place', { x: lucky.x, y: lucky.y, z: lucky.z })
  assert.equal(w.get(lucky.x, lucky.y, lucky.z), B.WOOL_WHITE)
  assert.equal(me.inv[me.sel]?.n ?? 0, count - 1)
  // Too far away: refused and corrected.
  host.message('p1', 'place', { x: lucky.x, y: lucky.y + 20, z: lucky.z })
  assert.equal(w.get(lucky.x, lucky.y + 20, lucky.z), B.AIR)
})

test('the race and the battle: checkpoints, finishing, straight into the arena cages, the zone', () => {
  const { host, sent, advance, until } = makeHost(5)
  host.join('p1', 'Racer')
  host.join('p2', 'Rival')
  advance(ROUND.intermissionMs + ROUND.cagesMs + 300)
  assert.equal(host.phase, 'fight')
  assert.equal(host.match.stage, 'race')
  const me = host.entOf('p1')
  const rival = host.entOf('p2')
  const m = host.match

  // Before the battle nobody can hurt anybody, and a fall only sends you back.
  const rivalHp = rival.hp
  host.damage(rival, 5, me.eid, 'melee')
  assert.equal(rival.hp, rivalHp, 'no fighting in the race')
  me.y = LAVA.startY - 2
  advance(100)
  assert.ok(me.alive && me.y === TRACK_Y + 1 && me.z < LANE_START, 'back to the start')

  // Down the lane: a checkpoint at a time, then through the portal.
  for (const z of m.checkpoints) {
    me.z = z + 1
    advance(100)
  }
  assert.equal(me.cp, m.checkpoints.length)
  // Knocked into the next lane: back to the last checkpoint.
  me.x += LANE_PITCH
  advance(100)
  assert.equal(laneAt(me.x, me.z), me.island)
  me.z = LANE_END + 2
  advance(100)
  assert.equal(me.finished, 1)
  assert.ok(last(sent.get('p1'), 'finished'))
  assert.ok(host.phaseEnds - host.now() <= RACE.finishWindowMs, 'the first finisher starts the clock')
  // No going back up the lanes.
  me.z = LANE_END - 6
  advance(100)
  assert.ok(me.z > LANE_END)

  // The race clock runs out: everyone - finished or not - straight into an arena cage.
  assert.ok(until(() => m.stage === 'arena', RACE.finishWindowMs + 1000))
  assert.ok(host.aliveFighters().every((e) => e.z > LANE_END), 'everyone off the lanes')
  const spot = m.arenaSpawns[me.island]
  assert.ok(me.x === spot.x && me.z === spot.z, 'caged in the arena')
  assert.equal(m.world.get(Math.floor(spot.x) + 1, TRACK_Y + 1, Math.floor(spot.z)), B.CAGE)

  // The battle: the cages open, the zone closes and hurts whoever is outside it.
  advance(BATTLE.cagesMs + 100)
  assert.equal(m.stage, 'battle')
  assert.equal(m.world.get(Math.floor(spot.x) + 1, TRACK_Y + 1, Math.floor(spot.z)), B.AIR)
  m.zoneStart = host.now() - BATTLE.zoneMs
  Object.assign(me, { x: ARENA.x + 12, y: TRACK_Y + 1, z: ARENA.z, hp: me.maxHp })
  advance(1100)
  assert.ok(sent.get('p1').some((s) => s.type === 'hurt' && s.payload.eid === me.eid && s.payload.how === 'zone'), 'the zone hurts')
})

test('armor: worn not carried, only upgrades, takes its share off hits, the Lucky set heals', () => {
  const { host, advance } = makeHost(6)
  host.join('a', 'A')
  host.join('b', 'B')
  advance(ROUND.intermissionMs + ROUND.cagesMs + 300)
  host.startBattle()
  const a = host.entOf('a')
  const b = host.entOf('b')
  // Inside the arena (outside it the zone hurts).
  Object.assign(b, { x: ARENA.x + 3, y: TRACK_Y + 1, z: ARENA.z })
  const slots = b.inv.filter(Boolean).length
  assert.equal(host.give(b, 'iron_chest', 1), 0)
  assert.equal(b.armor.chest, 'iron_chest')
  assert.equal(b.inv.filter(Boolean).length, slots, 'armor is worn, not carried')
  // A worse piece is left behind; a set fills every slot it beats.
  host.give(b, 'diamond_chest', 1)
  assert.equal(host.give(b, 'iron_chest', 1), 1)
  assert.equal(b.armor.chest, 'diamond_chest')
  host.give(b, 'iron_set', 1)
  assert.deepEqual(b.armor, { head: 'iron_helmet', chest: 'diamond_chest', legs: 'iron_legs', feet: 'iron_boots' })
  assert.equal(armorPoints(b.armor), 2 + 7 + 4 + 2)
  // Hits are softened; the zone isn't.
  b.hp = b.maxHp
  host.damage(b, 10, a.eid, 'melee')
  assert.equal(b.hp, b.maxHp - Math.round(10 * (1 - 15 * ARMOR.perPoint)))
  b.hp = b.maxHp
  host.damage(b, 2, null, 'zone')
  assert.equal(b.hp, b.maxHp - 2)
  // The full Lucky set heals even right after a hit.
  host.give(b, 'lucky_set', 1)
  assert.equal(fullSet(b.armor), 'lucky')
  b.hp = 10
  b.lastHurtAt = host.now()
  advance(ARMOR.luckySetRegenMs * 2 + 100)
  assert.ok(b.hp > 10)
})

test('mobs: a Brute or spiders climb out of unlucky blocks, chase and hit in their lane, can be beaten, leave with the race', () => {
  const { host, sent, advance } = makeHost(8)
  host.join('p1', 'Runner')
  advance(ROUND.intermissionMs + ROUND.cagesMs + 300)
  const m = host.match
  const me = host.entOf('p1')
  // Dropped from the cage into the lane, a few steps on; an unlucky block opens ahead.
  me.y = TRACK_Y + 1
  me.z += 4
  // (Bots racing their own lanes can let mobs out too: only ours count here.)
  const mine = () => m.mobs.filter((mb) => sameLane(mb.x, mb.z, me.x, me.z) && laneAt(mb.x, mb.z) === me.island)
  host.unlucky(me, 'brute', Math.floor(me.x), TRACK_Y + 1, Math.floor(me.z) + 3)
  assert.equal(mine().length, 1)
  const brute = mine()[0]
  assert.equal(brute.target, me.eid)
  const hp = me.hp
  advance(BRUTE.firstSwingMs + 1500)
  assert.ok(me.hp < hp || sent.get('p1').some((x) => x.type === 'hurt' && x.payload.how === 'brute'), 'it hits')
  // Snapshots carry it.
  assert.ok(last(sent.get('p1'), 'snap').m.includes(brute.id))
  // Beat it.
  me.inv[0] = { id: 'diamond_sword', n: 1 }
  me.sel = 0
  for (let i = 0; i < 10 && m.mobs.includes(brute); i += 1) {
    Object.assign(me, { x: brute.x, y: brute.y, z: brute.z + 1.5, hp: me.maxHp })
    host.message('p1', 'attack', { mob: brute.id })
    advance(500)
  }
  assert.ok(!m.mobs.includes(brute), 'beaten')
  assert.ok(sent.get('p1').some((x) => x.type === 'mobGone' && x.payload.killed))
  // Spiders come in pairs, quick and weak.
  host.unlucky(me, 'spiders', Math.floor(me.x), TRACK_Y + 1, Math.floor(me.z) + 3)
  assert.deepEqual(mine().map((mb) => mb.kind), ['spider', 'spider'])
  assert.ok(MOBS.spider.speed > MOBS.brute.speed && MOBS.spider.hp < MOBS.brute.hp)
  const snap = last(sent.get('p1'), 'snap')
  advance(100)
  assert.ok(last(sent.get('p1'), 'snap').m.includes(MOB_KINDS.indexOf('spider')))
  void snap
  // They all go when the race ends.
  host.unlucky(me, 'brute', Math.floor(me.x), TRACK_Y + 1, Math.floor(me.z) + 3)
  assert.equal(mine().length, 3)
  host.stageOver()
  advance(200)
  assert.equal(m.mobs.length, 0)
})

test('mobs are their own size: never half inside a wall, never melted into one, nothing built into them', () => {
  const { host, advance } = makeHost(8)
  host.join('p1', 'Runner')
  advance(ROUND.intermissionMs + ROUND.cagesMs + 300)
  const m = host.match
  const me = host.entOf('p1')
  me.y = TRACK_Y + 1
  me.z += 4
  // An unlucky block right against the lane's wall (laneX0 is the wall; the lane starts
  // next to it): spiders climb out where they fit.
  const wallSide = laneX0(me.island) + 1
  assert.ok(m.world.isSolid(wallSide - 1, TRACK_Y + 1, Math.floor(me.z) + 3), 'a wall there')
  host.unlucky(me, 'spiders', wallSide, TRACK_Y + 1, Math.floor(me.z) + 3)
  const spiders = m.mobs.filter((mb) => mb.kind === 'spider' && laneAt(mb.x, mb.z) === me.island)
  assert.equal(spiders.length, 2)
  for (const mb of spiders) assert.equal(mb.body.hw, MOBS.spider.halfW)
  const inWall = () => spiders.filter((mb) => m.mobs.includes(mb) && boxBlocked(m.world, mb.body.x, mb.body.y, mb.body.z, mb.body.hw, mb.body.h))
  assert.deepEqual(inWall(), [])
  // You stand against the wall; they come for you, squeezing along it - never into it.
  Object.assign(me, { x: wallSide + 0.35, z: me.z - 1, hp: 1000, maxHp: 1000 })
  for (let t = 0; t < 3000; t += 50) {
    advance(50)
    me.hp = 1000
    assert.deepEqual(inWall(), [], `at ${t} ms`)
  }
  // Side by side by now, not one on top of the other.
  const [a, b] = spiders
  assert.ok(Math.hypot(a.body.x - b.body.x, a.body.z - b.body.z) > MOBS.spider.halfW, 'apart')
  // A block can't be built into one (and the cell is free again once it's gone).
  const cell = [Math.floor(a.body.x), Math.floor(a.body.y), Math.floor(a.body.z)]
  assert.equal(host.canPlaceAt(...cell), false)
})

test('melee hits hurt, knock back, and can eliminate', () => {
  const { host, sent, advance } = makeHost(4)
  host.join('a', 'A')
  host.join('b', 'B')
  advance(ROUND.intermissionMs + ROUND.cagesMs + 300)
  host.startBattle()
  const a = host.entOf('a')
  const b = host.entOf('b')
  // Put both somewhere quiet, next to each other, in the arena.
  const mid = host.match.middle
  Object.assign(a, { x: mid.x + 8, y: mid.y, z: mid.z })
  Object.assign(b, { x: mid.x + 9.5, y: mid.y, z: mid.z })
  const hp = b.hp
  host.message('a', 'attack', { eid: b.eid })
  assert.ok(b.hp < hp)
  assert.ok(last(sent.get('b'), 'kb'))
  // Too soon for another hit.
  const after = b.hp
  host.message('a', 'attack', { eid: b.eid })
  assert.equal(b.hp, after)
  b.hp = 1
  advance(500)
  Object.assign(a, { x: mid.x + 8, y: mid.y, z: mid.z })
  Object.assign(b, { x: mid.x + 9.5, y: mid.y, z: mid.z })
  host.message('a', 'attack', { eid: b.eid })
  assert.equal(b.alive, false)
  assert.equal(b.zone, 'spec')
  assert.equal(a.kills, 1)
  assert.ok(last(sent.get('b'), 'dead'))
})

test('a player\'s Bloxity avatar look is cleaned and shared in the roster', () => {
  const { host, sent, advance } = makeHost(9)
  host.join('a', 'A')
  host.join('b', 'B')
  host.message('a', 'look', { equipped: { hatId: '12', skinId: 3, bad: { x: 1 } }, proportions: { height: 1.2, armLength: 99 } })
  advance(100)
  const roster = last(sent.get('b'), 'roster')
  const me = roster.list.find((e) => e.name === 'A')
  assert.deepEqual(JSON.parse(me.look), { equipped: { hatId: '12', skinId: 3 }, proportions: { height: 1.2 } })
})

test('the lobby votes on the mode, the arena changes every round, and everyone holds a sword there', () => {
  const { host, sent, advance } = makeHost(13)
  host.join('a', 'A')
  host.join('b', 'B')
  advance(100)
  const snap = last(sent.get('a'), 'snap')
  assert.equal(snap.e[7], ITEM_IDS.indexOf('diamond_sword'))
  // First a countdown: votes made now count, but the vote only closes once it's over.
  assert.equal(last(sent.get('a'), 'phase').voteStage, 'wait')
  host.message('a', 'vote', { mode: 'teams2' })
  host.message('b', 'vote', { mode: 'teams2' })
  host.message('b', 'vote', { mode: 'nope' })
  assert.equal(host.members.get('b').vote, 'teams2', 'only real modes')
  advance(1000)
  assert.equal(last(sent.get('a'), 'phase').voteStage, 'wait', 'the countdown always runs out')
  // Everyone had voted: the round starts as soon as the vote opens.
  advance(ROUND.waitMs)
  assert.equal(host.phase, 'cages')
  assert.equal(host.match.mode, 'teams2')
  assert.ok(MAP_IDS.includes(host.match.mapId))
  const first = host.match.mapId
  host.message('a', 'vote', { mode: 'classic' })
  assert.equal(host.members.get('a').vote, null, 'no votes during a round')
  // The next round's arena is never the same one twice running.
  host.endMatch(null)
  advance(ROUND.endMs + 100)
  advance(ROUND.intermissionAfterMs + 200)
  assert.equal(host.phase, 'cages')
  assert.notEqual(host.match.mapId, first)
})

test('a no-bots round is just the people (and alone, bots join the battle anyway)', () => {
  const { host, until } = makeHost(17)
  host.join('a', 'A')
  host.join('b', 'B')
  host.message('a', 'voteBots', { level: 'off' })
  host.message('b', 'voteBots', { level: 'off' })
  assert.ok(until(() => host.phase === 'fight'))
  host.stageOver()
  assert.equal(host.match.stage, 'arena')
  assert.equal(host.aliveFighters().length, 2)
  assert.ok(host.aliveFighters().every((e) => !e.bot))

  const solo = makeHost(18)
  solo.host.join('a', 'A')
  solo.host.message('a', 'voteBots', { level: 'off' })
  assert.ok(solo.until(() => solo.host.phase === 'fight'))
  assert.equal(solo.host.aliveFighters().length, 1)
  solo.host.stageOver()
  assert.equal(solo.host.aliveFighters().length, ROUND.fightSize)
})

test('four or more people: nobody needs bots', () => {
  const { host, until } = makeHost(27)
  for (const id of ['a', 'b', 'c', 'd', 'e']) host.join(id, id.toUpperCase())
  assert.ok(until(() => host.phase === 'fight'))
  assert.equal(host.aliveFighters().length, 5)
  host.stageOver()
  assert.equal(host.aliveFighters().length, 5)
  assert.ok(host.aliveFighters().every((e) => !e.bot), 'no bots with four or more people')
  // Three people: one bot makes four.
  const three = makeHost(28)
  for (const id of ['a', 'b', 'c']) three.host.join(id, id.toUpperCase())
  assert.ok(three.until(() => three.host.phase === 'fight'))
  three.host.stageOver()
  assert.equal(three.host.aliveFighters().filter((e) => e.bot).length, 1)
})

test('someone arriving mid-round can watch it, or join it on a free lane while the race is young', () => {
  const { host, sent, until, advance } = makeHost(19)
  host.join('a', 'A')
  assert.ok(until(() => host.phase === 'fight'))
  advance(1000)
  host.join('late', 'Late')
  advance(100)
  assert.ok(sent.get('late').some((m) => m.type === 'toast' && /WATCH/.test(m.payload.text)), 'told how to watch')
  assert.equal(last(sent.get('late'), 'phase').canJoin, true)
  host.message('late', 'joinRound')
  const late = host.entOf('late')
  assert.equal(late.zone, 'match')
  assert.ok(late.alive)
  assert.notEqual(late.island, host.entOf('a').island, 'a lane of their own')
  assert.ok(host.aliveFighters().every((e) => !e.bot), 'no bots in the race')
  assert.ok(last(sent.get('late'), 'match'), 'got the world')
  // Can't join twice.
  advance(100)
  assert.equal(last(sent.get('late'), 'phase').canJoin, false)
  // Someone else can just watch.
  host.join('fan', 'Fan')
  host.message('fan', 'spectate')
  assert.equal(host.entOf('fan').zone, 'spec')
  assert.ok(last(sent.get('fan'), 'match'), 'the watcher gets the world too')
})

test('team mode: two teams (bots fill to four), teammates can\'t hurt each other, and win together', () => {
  const { host, sent, rewards, until } = makeHost(21)
  host.join('a', 'A')
  host.join('b', 'B')
  host.message('a', 'vote', { mode: 'teams2' })
  host.message('a', 'voteBots', { level: 'normal' })
  assert.ok(until(() => host.phase === 'fight'))
  host.stageOver()
  host.startBattle()
  const fighters = host.aliveFighters()
  assert.equal(fighters.length, ROUND.fightSize)
  assert.equal(new Set(fighters.map((e) => e.team)).size, 2, 'two teams')
  assert.equal(host.match.teamSize, 2)
  // The two people are dealt onto different teams (balanced), bots fill the rest.
  assert.notEqual(host.entOf('a').team, host.entOf('b').team, 'players spread across teams')
  // A teammate's hit does nothing; an enemy's hit hurts.
  const a = host.entOf('a')
  const mate = fighters.find((e) => e !== a && e.team === a.team)
  const enemy = fighters.find((e) => e.team !== a.team)
  Object.assign(mate, { x: a.x + 1.5, y: a.y, z: a.z })
  const mateHp = mate.hp
  host.message('a', 'attack', { eid: mate.eid })
  assert.equal(mate.hp, mateHp, 'no friendly fire')
  host.tick(0.6)
  a.lastAttackAt = 0
  Object.assign(enemy, { x: a.x + 1.5, y: a.y, z: a.z })
  const enemyHp = enemy.hp
  host.message('a', 'attack', { eid: enemy.eid })
  assert.ok(enemy.hp < enemyHp, 'enemies take damage')
  // Everyone not on A's team falls: A's team wins, together.
  for (const e of fighters) if (e.team !== a.team) host.kill(e, a.eid, 'melee')
  assert.equal(host.phase, 'ended')
  assert.ok(last(sent.get('a'), 'win').team === a.team)
  assert.equal(rewards.find((r) => r.cid === 'a').win, true)
})

test('bots play (and come kitted out) at the difficulty the lobby votes for', () => {
  const { host, until } = makeHost(31)
  host.join('a', 'A')
  host.message('a', 'voteBots', { level: 'hard' })
  assert.ok(until(() => host.phase === 'fight'))
  assert.equal(host.match.botLevel, 'hard')
  host.stageOver()
  const bots = host.aliveFighters().filter((e) => e.bot)
  assert.equal(bots.length, ROUND.fightSize - 1)
  assert.ok(bots.every((b) => b.brain.skill >= 0.8))
  assert.ok(bots.every((b) => ITEMS[b.inv[0]?.id]?.kind === 'sword'), 'every bot has a sword')
})

test('once every real player is out, the bots stop and the round ends', () => {
  const { host, until } = makeHost(23)
  host.join('a', 'A')
  host.join('b', 'B')
  host.message('a', 'voteBots', { level: 'normal' })
  assert.ok(until(() => host.phase === 'fight'))
  host.stageOver()
  host.startBattle()
  assert.ok(host.aliveFighters().some((e) => e.bot), 'bots in the battle')
  // One is knocked out and watches; the other closes the game.
  host.kill(host.entOf('a'), null, 'void')
  assert.equal(host.phase, 'fight', 'someone real is still in')
  host.message('a', 'lobby')
  host.leave('b')
  host.tick(0.05)
  assert.equal(host.phase, 'ended', 'only bots left: over')
})

test('alone in the room you race alone, then bots join you for the battle', () => {
  const { host, sent, until } = makeHost(29)
  host.join('a', 'A')
  assert.ok(until(() => host.phase === 'cages'))
  // Easy bots unless someone votes otherwise.
  assert.equal(host.match.botLevel, 'easy')
  assert.equal(last(sent.get('a'), 'phase').botLevel, 'easy')
  assert.equal(host.aliveFighters().length, 1)
  assert.ok(until(() => host.phase === 'fight'))
  // Finishing the race alone ends it at once: straight to the arena.
  const me = host.entOf('a')
  Object.assign(me, { y: TRACK_Y + 1, z: LANE_END + 2 })
  host.tick(0.05)
  host.tick(0.05)
  assert.equal(host.match.stage, 'arena')
  assert.equal(host.aliveFighters().length, ROUND.fightSize)
})

test('the bag: what doesn\'t fit the hotbar goes in the bag, and stacks move, merge and swap', () => {
  const { host, sent, advance } = makeHost(3)
  host.join('p1', 'Packer')
  advance(ROUND.intermissionMs + ROUND.cagesMs + 300)
  const me = host.entOf('p1')
  me.inv = new Array(HOTBAR).fill(null)
  me.bag = new Array(BAG_SIZE).fill(null)
  // Fill the hotbar with swords (they don't stack), then one more: it lands in the bag.
  for (let i = 0; i < HOTBAR; i += 1) assert.equal(host.give(me, 'wood_sword', 1), 0)
  assert.equal(host.give(me, 'stone_sword', 1), 0)
  assert.equal(me.bag[0]?.id, 'stone_sword')
  // Blocks go onto the bag's stack of them before a fresh slot.
  const max = ITEMS.wool.stack
  host.give(me, 'wool', max - 4)
  assert.equal(me.bag[1]?.id, 'wool')
  host.give(me, 'wool', 6)
  assert.equal(me.bag[1].n, max)
  assert.equal(me.bag[2]?.n, 2)
  // Move the sword from the bag into hotbar slot 0: they swap.
  host.message('p1', 'invMove', { from: HOTBAR, to: 0 })
  assert.equal(me.inv[0].id, 'stone_sword')
  assert.equal(me.bag[0].id, 'wood_sword')
  // The two wool stacks merge as far as they fit.
  me.bag[1].n = max - 1
  host.message('p1', 'invMove', { from: HOTBAR + 2, to: HOTBAR + 1 })
  assert.equal(me.bag[1].n, max)
  assert.equal(me.bag[2].n, 1)
  // Nonsense is ignored; the client hears its new bag.
  host.message('p1', 'invMove', { from: -1, to: 400 })
  host.message('p1', 'invMove', { from: HOTBAR + 20, to: 1 })
  assert.equal(me.inv[1].id, 'wood_sword')
  advance(200)
  assert.equal(last(sent.get('p1'), 'me').bag[2].id, 'wool')
})

test('Wild Hills: natural ground with no step over one block, flat by the wall, the stage, the spawns and the way in', () => {
  assert.ok(MAP_IDS.includes('wilds'), 'in the arena rotation')
  let dipsSeen = 0
  // Where the other arenas have cover pillars, the Wilds has trees and boulders.
  const coverSpots = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => ({ x: ARENA.x + Math.cos((k / 8) * Math.PI * 2 + Math.PI / 8) * 15, z: ARENA.z + Math.sin((k / 8) * Math.PI * 2 + Math.PI / 8) * 15 }))
  for (const seed of [1, 7, 42, 123456, 2147483000]) {
    const ground = wildsHeights(seed)
    const g = generateMatch('wilds', seed)
    const w = g.world
    let hills = 0
    for (let x = ground.x0; x < ground.x0 + ground.size; x += 1) {
      for (let z = ground.z0; z < ground.z0 + ground.size; z += 1) {
        if (!ground.inside(x, z)) continue
        const h = ground.at(x, z)
        const r = Math.hypot(x + 0.5 - ARENA.x, z + 0.5 - ARENA.z)
        assert.ok(h >= -1 && h <= 2, `seed ${seed}: height ${h} in range`)
        if (h > 0) hills += 1
        if (h < 0) dipsSeen += 1
        // Walkable: never more than one block up or down to a neighbour.
        for (const [dx, dz] of [[1, 0], [0, 1]]) {
          if (ground.inside(x + dx, z + dz)) assert.ok(Math.abs(h - ground.at(x + dx, z + dz)) <= 1, `seed ${seed}: step at ${x},${z}`)
        }
        // Flat: by the ring wall (nobody climbs out), round the stage, on the way in.
        if (r >= ARENA_R - 4 || r < 6.5) assert.equal(h, 0, `seed ${seed}: flat at r ${r.toFixed(1)}`)
        if (z + 0.5 < ARENA.z && Math.abs(x + 0.5 - ARENA.x) < 3) assert.equal(h, 0, `seed ${seed}: the way in is flat`)
        // The world has the ground the heights say (dips are sand a block down) - away
        // from the trees and boulders, which stand on ground of their own.
        if (coverSpots.some((c) => Math.hypot(x - c.x, z - c.z) < 4)) continue
        if (h < 0) {
          assert.equal(w.get(x, TRACK_Y, z), B.AIR, `seed ${seed}: dip at ${x},${z}`)
          assert.equal(w.get(x, TRACK_Y - 1, z), B.SAND)
        } else if (h > 0) {
          assert.ok(w.isSolid(x, TRACK_Y + h, z) && !w.isSolid(x, TRACK_Y + h + 1, z), `seed ${seed}: hill top at ${x},${z}`)
        }
      }
    }
    assert.ok(hills > 150, `seed ${seed}: has hills (${hills})`)
    // Every fighter's spot: on the floor, room to stand, and room for the glass cage round it.
    for (const s of g.arenaSpawns) {
      const x = Math.floor(s.x)
      const z = Math.floor(s.z)
      assert.ok(w.isSolid(x, TRACK_Y, z), `seed ${seed}: floor under the spawn`)
      for (let y = TRACK_Y + 1; y <= TRACK_Y + 4; y += 1) {
        assert.equal(w.get(x, y, z), B.AIR, `seed ${seed}: room at the spawn`)
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (y <= TRACK_Y + 3) assert.equal(w.get(x + dx, y, z + dz), B.AIR, `seed ${seed}: room for the cage`)
      }
    }
    // A walk from the plaza through the gate onto the stage.
    for (let z = PLAZA_Z0; z < ARENA.z - 4; z += 1) {
      assert.ok(w.isSolid(ARENA.x, TRACK_Y, z) && !w.isSolid(ARENA.x, TRACK_Y + 1, z) && !w.isSolid(ARENA.x, TRACK_Y + 2, z), `seed ${seed}: the way in at z ${z}`)
    }
  }
  assert.ok(dipsSeen > 0, 'some sandy dips')
  // The same seed builds the same arena (every client rebuilds it from the seed); another seed, another one.
  assert.deepEqual(generateMatch('wilds', 5).world.data, generateMatch('wilds', 5).world.data)
  assert.notDeepEqual(generateMatch('wilds', 5).world.data, generateMatch('wilds', 6).world.data)
})

test('Wild Hills: a whole round with bots - they get round the hills and someone wins', () => {
  const { host, advance, until } = makeHost(11)
  host.pickMap = () => 'wilds'
  host.join('p1', 'Hiker')
  advance(ROUND.intermissionMs + ROUND.cagesMs + 300)
  assert.equal(host.match.mapId, 'wilds')
  // Straight to the battle: the race ends, the cages open.
  assert.ok(until(() => host.match?.stage === 'battle', 400_000), 'reached the battle')
  const me = host.entOf('p1')
  const fighters = () => [...host.ents.values()].filter((e) => e.zone === 'match' && e.alive)
  assert.ok(fighters().length >= 4, 'bots joined the battle')
  // Bots move about the ground (not stuck at the spawn ring).
  const start = new Map(fighters().filter((e) => e.bot).map((e) => [e.eid, { x: e.x, z: e.z }]))
  advance(15_000)
  const moved = [...start].filter(([eid, p]) => {
    const e = host.ents.get(eid)
    return e && Math.hypot(e.x - p.x, e.z - p.z) > 3
  }).length
  assert.ok(moved >= 2, `bots move about (${moved} moved)`)
  // Let it play out (you stand still and fight back never: the bots settle it).
  assert.ok(until(() => host.phase !== 'fight', 400_000), 'the round ends')
  void me
})
