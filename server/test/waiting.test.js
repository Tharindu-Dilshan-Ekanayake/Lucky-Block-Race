import assert from 'node:assert/strict'
import { test } from 'node:test'

import { BATTLE, LOBBY_POP, RACE, raceMedal, REWARDS, ROUND, XP, zoneRadiusAt } from '../../shared/balance.js'
import { GameHost } from '../../shared/host.js'
import { applyRoundResult, createProfile } from '../../shared/logic.js'
import { ARENA, LANE_END, TRACK_Y } from '../../shared/maps.js'
import { mulberry32 } from '../../shared/rng.js'
import { B } from '../../shared/voxel.js'

/**
 * Less waiting, more playing: joining a race late, medals when you race alone, the final
 * duel that ends a battle quickly once it's down to two, lucky blocks to pop in the lobby.
 */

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

test('late arrivals can join the race even after someone has finished, until it is nearly over', () => {
  const { host, sent, until, advance, now } = makeHost(31)
  host.join('a', 'A')
  host.join('b', 'B')
  assert.ok(until(() => host.phase === 'fight'))
  const a = host.entOf('a')
  advance(5_000)
  // A is through; B is still running, so the race goes on (the finish window).
  a.z = LANE_END + 2
  advance(100)
  assert.equal(a.finished, 1, 'A is through')
  assert.equal(host.match.stage, 'race')

  host.join('late', 'Late')
  advance(100)
  assert.equal(last(sent.get('late'), 'phase').canJoin, true, 'still time to run')
  host.message('late', 'joinRound')
  const late = host.entOf('late')
  assert.equal(late.zone, 'match')
  assert.ok(late.raceStartAt > 0, 'their run is timed from their own start')

  // With less than RACE.lateJoinMs to go it's too late.
  host.join('later', 'Later')
  host.phaseEnds = now() + RACE.lateJoinMs - 1000
  advance(50)
  assert.equal(last(sent.get('later'), 'phase').canJoin, false)
})

test('race medals by time, paid in cash and XP, and your best run is kept', () => {
  assert.equal(raceMedal(RACE.medals.gold - 1), 'gold')
  assert.equal(raceMedal(RACE.medals.silver), 'silver')
  assert.equal(raceMedal(RACE.medals.bronze - 1), 'bronze')
  assert.equal(raceMedal(RACE.medals.bronze + 1), null)

  const { host, sent, rewards, until, advance } = makeHost(32)
  host.join('a', 'A')
  assert.ok(until(() => host.phase === 'fight'))
  const a = host.entOf('a')
  advance(30_000)
  a.z = LANE_END + 2
  advance(100)
  const fin = last(sent.get('a'), 'finished')
  assert.equal(fin.medal, 'gold')
  assert.ok(Math.abs(fin.ms - 30_100) <= 100, `timed (${fin.ms} ms)`)
  host.reward(a, 2)
  const r = rewards.find((x) => x.cid === 'a')
  assert.equal(r.medal, 'gold')
  assert.equal(r.raceMs, fin.ms)

  const p = createProfile('a', 'A')
  const res = applyRoundResult(p, { placement: 2, medal: 'gold', raceMs: 30_100 })
  assert.equal(res.cash, REWARDS.play + REWARDS.placement[1] + REWARDS.medal.gold)
  assert.ok(res.xp >= XP.play + XP.placement[1] + XP.medal.gold)
  assert.ok(res.newBest)
  assert.equal(p.stats.bestRaceMs, 30_100)
  const slower = applyRoundResult(p, { placement: 3, medal: 'silver', raceMs: 60_000 })
  assert.equal(slower.newBest, false)
  assert.equal(p.stats.bestRaceMs, 30_100, 'the best run stays')
})

test('the final duel: down to two in the battle, the zone closes fast and a minute at most is left', () => {
  const { host, advance, now } = makeHost(33)
  host.join('a', 'A')
  host.join('b', 'B')
  host.join('c', 'C')
  advance(ROUND.intermissionMs + ROUND.cagesMs + 300)
  host.startBattle()
  const m = host.match
  assert.equal(m.startTeams, 3)
  for (const e of host.aliveFighters()) Object.assign(e, { x: ARENA.x, y: TRACK_Y + 1, z: ARENA.z })
  assert.ok(host.phaseEnds - now() > BATTLE.finalMs, 'a long battle ahead')
  host.kill(host.entOf('c'), null, 'void')
  assert.ok(m.finalDuel)
  assert.ok(host.phaseEnds - now() <= BATTLE.finalMs, 'a minute at most')
  assert.ok(m.zoneMs <= BATTLE.finalZoneMs && m.zoneStart <= now(), 'the zone closes now, fast')
  assert.equal(host.phasePayload().finalDuel, true, 'everyone hears about it')
  advance(BATTLE.finalZoneMs + 100)
  assert.ok(Math.abs(zoneRadiusAt(m, now()) - BATTLE.zoneEndR) < 1e-6, 'fully closed')
  assert.equal(m.stage, 'battle', 'the two still fight it out')
})

test('lucky blocks in the lobby pop for anyone in reach, give no loot, and come back', () => {
  const { host, sent, advance } = makeHost(34)
  host.join('a', 'A')
  host.message('a', 'afk', { on: true })
  const a = host.entOf('a')
  const p = host.lobby.practice[0]
  assert.ok(host.lobby.practice.length >= 2)
  assert.equal(host.lobby.world.get(p.x, p.y, p.z), B.LUCKY)
  assert.ok(last(sent.get('a'), 'lobbyPops'), 'told which are popped on arrival')

  Object.assign(a, { x: p.x + 20.5, y: p.y, z: p.z + 0.5 })
  host.message('a', 'break', { x: p.x, y: p.y, z: p.z })
  assert.equal(host.lobby.world.get(p.x, p.y, p.z), B.LUCKY, 'out of reach')

  Object.assign(a, { x: p.x + 2.5, y: p.y, z: p.z + 0.5 })
  const slots = a.inv.filter(Boolean).length
  host.message('a', 'break', { x: p.x, y: p.y, z: p.z })
  assert.equal(host.lobby.world.get(p.x, p.y, p.z), B.AIR, 'popped')
  assert.equal(last(sent.get('a'), 'lobbyPop').on, false)
  assert.equal(a.inv.filter(Boolean).length, slots, 'no loot in the lobby')

  // Nothing else in the lobby can be broken.
  const s = host.lobby.spawn
  const below = [Math.floor(s.x), Math.floor(s.y) - 1, Math.floor(s.z)]
  const id = host.lobby.world.get(...below)
  Object.assign(a, { x: s.x, y: s.y, z: s.z })
  host.message('a', 'break', { x: below[0], y: below[1], z: below[2] })
  assert.equal(host.lobby.world.get(...below), id)

  // Someone arriving now hears it's popped; a few seconds later it's back for everyone.
  host.join('b', 'B')
  assert.deepEqual(last(sent.get('b'), 'lobbyPops').off, [[p.x, p.y, p.z]])
  advance(LOBBY_POP.respawnMs + 200)
  assert.equal(host.lobby.world.get(p.x, p.y, p.z), B.LUCKY)
  assert.equal(last(sent.get('a'), 'lobbyPop').on, true)
})
