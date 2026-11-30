import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MOBS, ROUND, STARS, TITLE_IDS, TRAILS } from '../../shared/balance.js'
import { GameHost } from '../../shared/host.js'
import { applyRoundResult, applyStar, createProfile, equip, normalizeProfile, unlockTitles } from '../../shared/logic.js'
import { laneAt, TRACK_Y } from '../../shared/maps.js'
import { mulberry32 } from '../../shared/rng.js'
import { PlayerSession } from '../../shared/session.js'

/** A host on a fake clock that records what each player is sent and every star picked up. */
function makeHost(seed = 1) {
  let t = 1_000_000
  const sent = new Map()
  const stars = []
  const host = new GameHost({
    send: (cid, type, payload) => {
      if (!sent.has(cid)) sent.set(cid, [])
      sent.get(cid).push({ type, payload })
    },
    onStar: (cid, n, max) => stars.push({ cid, n, max }),
    now: () => t,
    random: mulberry32(seed),
  })
  const advance = (ms, step = 50) => {
    for (let i = 0; i < ms; i += step) {
      t += step
      host.tick(step / 1000)
    }
  }
  return { host, sent, stars, advance }
}

test('arrows hit mobs in your lane, and beating one counts towards your round', () => {
  const { host, sent, advance } = makeHost(8)
  host.join('p1', 'Archer')
  advance(ROUND.intermissionMs + ROUND.cagesMs + 300)
  const m = host.match
  const me = host.entOf('p1')
  me.y = TRACK_Y + 1
  me.z += 4
  host.unlucky(me, 'spiders', Math.floor(me.x), TRACK_Y + 1, Math.floor(me.z) + 4)
  const spider = m.mobs.find((mb) => mb.kind === 'spider' && laneAt(mb.x, mb.z) === me.island)
  assert.ok(spider, 'a spider in my lane')
  const hp = spider.hp
  // Straight at its middle, from the eyes.
  const eye = host.eye(me)
  const aim = () => [spider.x - eye.x, spider.y + MOBS.spider.height / 2 - eye.y, spider.z - eye.z]
  host.shoot(me, 'arrow', aim(), 34, 6, 1)
  advance(400)
  assert.ok(spider.hp < hp || !m.mobs.includes(spider), 'the arrow hurt it')
  assert.ok(sent.get('p1').some((x) => x.type === 'mobHurt' && x.payload.id === spider.id && x.payload.by === me.eid))
  // A second arrow finishes it (spiders have 10 hp): it counts as beaten by me.
  if (m.mobs.includes(spider)) {
    host.shoot(me, 'arrow', aim(), 34, 6, 1)
    advance(400)
  }
  assert.ok(!m.mobs.includes(spider), 'beaten')
  assert.equal(me.mobs, 1)
})

test('lucky stars appear in the lobby while someone waits, pay when run into, at most 10 a round', () => {
  const { host, sent, stars, advance } = makeHost(3)
  host.join('p1', 'Waiter')
  const me = host.entOf('p1')
  advance(STARS.everyMs * 3 + 200)
  assert.ok(host.stars.size >= 2, 'stars came')
  assert.ok(sent.get('p1').some((x) => x.type === 'star'))
  // Every star is on a walkable spot of the village.
  for (const s of host.stars.values()) assert.ok(host.lobby.starSpots.some((p) => p.x === s.x && p.z === s.z))
  // Run into one: it's gone, and it pays.
  const star = [...host.stars.values()][0]
  Object.assign(me, { x: star.x + 0.4, y: star.y, z: star.z })
  advance(50)
  assert.ok(!host.stars.has(star.id))
  assert.deepEqual(stars.at(-1), { cid: 'p1', n: 1, max: STARS.perRound })
  assert.ok(sent.get('p1').some((x) => x.type === 'starGot' && x.payload.id === star.id && x.payload.by === me.eid))
  // With this round's 10, you run straight through them (left for others).
  me.stars = STARS.perRound
  advance(STARS.everyMs + 100)
  const next = [...host.stars.values()][0]
  Object.assign(me, { x: next.x, y: next.y, z: next.z })
  advance(50)
  assert.ok(host.stars.has(next.id), 'not picked up past the limit')
  assert.equal(stars.length, 1)
  // Nobody left in the lobby: no stars kept.
  host.leave('p1')
  advance(100)
  assert.equal(host.stars.size, 0)
})

test('a lucky star pays its cash and XP and counts towards the Star Collector title', () => {
  const p = createProfile('a', 'A')
  const cash = p.cash
  const r = applyStar(p)
  assert.equal(p.cash, cash + STARS.cash)
  assert.equal(r.xp, STARS.xp)
  assert.equal(p.stats.stars, 1)
  p.stats.stars = 49
  assert.ok(applyStar(p).newTitles.includes('stargazer'))
  // Through the session: the client hears how many of the round's stars it has.
  const events = []
  const s = new PlayerSession(createProfile('b', 'B'), { now: Date.now(), emit: (type, payload) => events.push({ type, payload }) })
  s.awardStar(3, STARS.perRound)
  assert.deepEqual(events.find((e) => e.type === 'starReward').payload, { cash: STARS.cash, xp: STARS.xp, n: 3, max: STARS.perRound })
})

test('titles are earned by playing, the first is worn at once, and only earned ones can be worn', () => {
  const p = createProfile('a', 'A')
  const r = applyRoundResult(p, { kills: 1, placement: 1, win: true, lucky: 3, medal: 'gold', raceMs: 48_000, mobs: 2 })
  assert.ok(r.newTitles.includes('rookie') && r.newTitles.includes('champion') && r.newTitles.includes('speedster'))
  assert.equal(p.title, r.newTitles[0])
  assert.equal(p.stats.lucky, 3)
  assert.equal(p.stats.mobs, 2)
  assert.equal(p.stats.golds, 1)
  // Nothing new the second time round for the same feats.
  assert.ok(!unlockTitles(p).length)
  assert.equal(equip(p, 'title', 'champion'), true)
  assert.equal(p.title, 'champion')
  assert.equal(equip(p, 'title', 'legend'), false, 'not earned')
  assert.equal(equip(p, 'title', null), true)
  assert.equal(p.title, null)
  assert.equal(TITLE_IDS.length, 15)
})

test('trails unlock by level; a saved profile keeps only what it may wear', () => {
  const p = createProfile('a', 'A')
  assert.equal(equip(p, 'trail', 'sparkle'), false, 'level 1')
  p.level = TRAILS.sparkle.level
  assert.equal(equip(p, 'trail', 'sparkle'), true)
  assert.equal(equip(p, 'trail', 'rainbow'), false)
  assert.equal(equip(p, 'trail', null), true)
  const loaded = normalizeProfile({ ...createProfile('a', 'A'), level: 3, trail: 'flames', titles: ['champion', 'nonsense'], title: 'nonsense' }, 'a', 'A')
  assert.equal(loaded.trail, null, 'flames need level 10')
  assert.deepEqual(loaded.titles, ['champion'])
  assert.equal(loaded.title, null)
})

test('everyone sees the title you wear and the trail you run with', () => {
  const { host, sent, advance } = makeHost(5)
  host.join('p1', 'Shiny', { sword: 'classic', level: 4, title: 'champion', trail: 'hearts' })
  host.join('p2', 'Friend')
  advance(100)
  const roster = [...sent.get('p2')].reverse().find((x) => x.type === 'roster').payload.list
  const shiny = roster.find((e) => e.name === 'Shiny')
  assert.equal(shiny.title, 'champion')
  assert.equal(shiny.trail, 'hearts')
  // Taking them off shows too.
  host.setLook('p1', { title: null, trail: null })
  advance(100)
  const after = [...sent.get('p2')].reverse().find((x) => x.type === 'roster').payload.list.find((e) => e.name === 'Shiny')
  assert.equal(after.title, null)
  assert.equal(after.trail, null)
})

test('two hits on a mob in the same moment beat only that mob, never another one', () => {
  const { host, advance } = makeHost(8)
  host.join('p1', 'Archer')
  advance(ROUND.intermissionMs + ROUND.cagesMs + 300)
  const m = host.match
  const me = host.entOf('p1')
  me.y = TRACK_Y + 1
  me.z += 4
  host.unlucky(me, 'spiders', Math.floor(me.x), TRACK_Y + 1, Math.floor(me.z) + 4)
  assert.ok(m.mobs.length >= 2, 'a few spiders')
  const [target, ...others] = m.mobs
  // The killing hit, then a second one landing on the already-beaten mob (two arrows).
  host.hurtMob(target, 99, me, 0, 1, 1)
  host.hurtMob(target, 99, me, 0, 1, 1)
  assert.ok(!m.mobs.includes(target), 'beaten')
  for (const other of others) assert.ok(m.mobs.includes(other), 'the others are untouched')
  assert.equal(me.mobs, 1)
})
