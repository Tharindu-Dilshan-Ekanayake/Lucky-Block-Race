import { ITEMS, LAVA, lootRarity, MODES, REWARDS, TITLES } from '@shared/balance'
import { MAPS } from '@shared/maps'
import { B } from '@shared/voxel'

import { sfx } from '../audio/sfx'
import { itemModel } from '../game/art/items'
import { finishGhost } from '../game/ghost'
import { selectSlot } from '../game/input'
import { setFreeCam } from '../game/player/freecam'
import { pushFx, runtime } from '../game/runtime'
import { applyEdits, enterLobby, enterMatch, lobbyLayout, setBlock, worldState } from '../game/world'
import { getGame } from '../store/game'
import { flyLoot, showHit } from '../ui/juice'
import { showQuickChat } from './quickChat'
import { applyMobs, applyRoster, applySnapshot, clearRemotes } from './remotes'
import { t } from '../ui/i18n'

/**
 * Everything the authority (online room or offline host) tells this client, turned
 * into world changes, effects, sounds and store updates.
 */

const dist = (x, y, z) => {
  const b = runtime.player.body
  return Math.hypot(x - b.x, y - b.y, z - b.z)
}
/** 1 close by, fading to 0 at 40 blocks: loudness of something happening at (x, y, z). */
const near = (x, y, z) => Math.max(0, 1 - dist(x, y, z) / 40)
/**
 * Which side (x, z) is on from where you're looking: -1 left .. 1 right (never fully in
 * one ear), so a fight off to the left is heard on the left.
 */
const panOf = (x, z) => {
  const cam = runtime.cam3
  const b = runtime.player.body
  const dx = x - b.x
  const dz = z - b.z
  const d = Math.hypot(dx, dz)
  if (!cam || d < 0.5) return 0
  // The camera's right-hand direction is the first column of its world matrix.
  const m = cam.matrixWorld.elements
  return ((dx * m[0] + dz * m[2]) / (d * (Math.hypot(m[0], m[2]) || 1))) * 0.8
}
/** What's in your hand right now. */
const heldNow = () => runtime.me.inv?.[runtime.me.sel]?.id || 'fist'

let lastPhase = 'waiting'
let lastFinalDuel = false
let lobbyPops = 0
let streak = 0
let lastKillAt = 0

/** Builds the sword models for a skin now, so none is made in the middle of a frame. */
const SWORDS = Object.keys(ITEMS).filter((id) => ITEMS[id].kind === 'sword')
function warmSwords(skin) {
  if (skin && skin !== 'classic') for (const id of SWORDS) itemModel(id, skin)
}

function setZone(zone) {
  if (runtime.zone === zone) return
  const wasLobby = runtime.zone === 'lobby'
  runtime.zone = zone
  if (zone !== 'spec') setFreeCam(false)
  getGame().setZone(zone)
  if ((zone === 'lobby') !== wasLobby) clearRemotes()
}

function teleport({ x, y, z, yaw, zone }) {
  if (zone) {
    setZone(zone)
    if (zone === 'lobby' && (worldState.kind !== 'lobby' || !worldState.world)) enterLobby()
  }
  const b = runtime.player.body
  b.x = x
  b.y = y
  b.z = z
  b.vx = b.vy = b.vz = 0
  b.pushX = b.pushZ = 0
  if (typeof yaw === 'number') runtime.player.yaw = yaw
  runtime.snap = true
}

let levelUpTimer = 0

export function handleServerEvent(type, p = {}) {
  const game = getGame()
  switch (type) {
    case 'hello':
      runtime.eid = p.eid
      return
    case 'profile':
      game.setProfile(p.profile, p.session)
      warmSwords(p.profile.sword)
      return
    case 'snap':
      applySnapshot(p.z, p.e)
      if (p.m) applyMobs(p.m)
      return
    case 'mobSpawn':
      pushFx({ type: 'poof', x: p.x, y: p.y + 1, z: p.z })
      sfx.mobRoar(p.kind, near(p.x, p.y, p.z), panOf(p.x, p.z))
      return
    case 'mobSwing': {
      const mob = runtime.mobs.get(p.id)
      if (!mob) return
      mob.swingAt = performance.now()
      sfx.mobAttack(mob.kind, near(mob.x, mob.y, mob.z), panOf(mob.x, mob.z))
      return
    }
    case 'mobHurt': {
      const mob = runtime.mobs.get(p.id)
      if (mob) {
        mob.hurtAt = performance.now()
        sfx.mobHurt(mob.kind, near(mob.x, mob.y, mob.z), panOf(mob.x, mob.z))
      }
      if (p.by === runtime.eid) {
        runtime.camera.punch = 1
        sfx.hit(1, { mine: true, item: heldNow() })
      }
      return
    }
    case 'mobGone': {
      const kind = runtime.mobs.get(p.id)?.kind || 'brute'
      runtime.mobs.delete(p.id)
      pushFx({ type: 'poof', x: p.x, y: p.y + 1.2, z: p.z })
      if (p.killed) sfx.mobDie(kind, near(p.x, p.y, p.z), panOf(p.x, p.z))
      return
    }
    case 'roster': {
      applyRoster(p.list)
      for (const e of p.list) warmSwords(e.sword)
      const roster = {}
      for (const e of p.list) roster[e.eid] = e
      runtime.myTeam = roster[runtime.eid]?.team ?? -1
      game.setRoster(roster)
      return
    }
    case 'phase': {
      const at = performance.now()
      const phase = { ...p, endsAt: at + p.left, stageEndsAt: at + (p.stageLeft || 0), stageStartAt: at - (p.stageAge || 0), zoneStartAt: at + (p.zoneIn || 0) }
      const lastStage = game.phase.stage
      game.setPhase(phase)
      if (p.stage === 'battle' && lastStage === 'arena' && runtime.zone === 'match') {
        sfx.go()
        sfx.battleStart()
      }
      runtime.lava.active = p.phase === 'fight'
      runtime.teamSize = p.teamSize || 1
      runtime.lava.mode = p.mode || 'classic'
      if (p.phase === 'fight') runtime.lava.fightStart = performance.now() - p.elapsed
      if (p.finalDuel && !lastFinalDuel && runtime.zone !== 'lobby') sfx.battleStart()
      lastFinalDuel = Boolean(p.finalDuel)
      if (p.phase !== lastPhase) {
        if (p.phase === 'fight' && lastPhase === 'cages' && runtime.zone === 'match') {
          sfx.cagesOpen()
          game.showToast(t('GO! Break your lucky blocks!'), 'success')
        }
        if (p.phase === 'cages' && runtime.zone === 'match') {
          game.setResult(null)
          game.setRoundReward(null)
          game.showToast(t('{mode} on {map}!', { mode: t(MODES[p.mode]?.name || 'Solo'), map: t(MAPS[p.map]?.name || 'the arena') }), 'info')
        }
        if (p.phase === 'intermission' && lastPhase !== 'intermission') sfx.tick()
        // A new round: a new 10 lucky stars to find while waiting (the host counts them).
        if (p.phase === 'cages' && lastPhase !== 'cages') game.setStars({ n: 0, max: 0 })
        lastPhase = p.phase
      }
      return
    }
    case 'match':
      runtime.mobs.clear()
      runtime.stars.clear()
      enterMatch(p)
      runtime.runStartAt = game.phase.phase === 'fight' ? performance.now() : 0
      runtime.lava.y = LAVA.startY
      // Into a round: whatever lobby screen was up goes away.
      game.closePanel()
      game.setCaseOpen(null)
      return
    case 'lobby':
      setZone('lobby')
      enterLobby()
      game.setResult(null)
      game.setSpectating(null)
      return
    case 'tp':
      teleport(p)
      return
    case 'edits': {
      const changed = applyEdits(p.e)
      // Blocks others broke near you: a crumble and a few chips.
      let pops = 0
      for (const c of changed) {
        if (c.id === 0 && c.before && near(c.x, c.y, c.z) > 0) pushFx({ type: 'break', x: c.x, y: c.y, z: c.z, id: c.before, quiet: true })
        else if (c.id && !c.before && pops < 4 && near(c.x, c.y, c.z) > 0.3) {
          pops += 1
          pushFx({ type: 'place', x: c.x, y: c.y, z: c.z, id: c.id })
        }
      }
      return
    }
    case 'me': {
      const prev = runtime.me
      runtime.me = { ...p, effectsAt: performance.now() }
      game.setMe(p)
      if (p.zone && p.zone !== runtime.zone && p.zone !== 'lobby') setZone(p.zone)
      // Tutorial: holding blocks after the first lucky block.
      if (game.tutorial === 1 && p.inv[p.sel] && ITEMS[p.inv[p.sel].id]?.kind === 'block') game.setTutorial(2)
      if (prev.hp > p.hp && p.alive) runtime.camera.hurtTilt = 1
      // Building and the stack ran out: carry on with the next stack of blocks.
      const was = prev.inv?.[prev.sel]
      if (p.alive && was && ITEMS[was.id]?.kind === 'block' && prev.sel === p.sel && !p.inv[p.sel]) {
        const next = p.inv.findIndex((s) => s && ITEMS[s.id]?.kind === 'block')
        if (next >= 0) selectSlot(next)
      }
      return
    }
    case 'hurt': {
      if (p.eid === runtime.eid) {
        runtime.hurtAt = performance.now()
        sfx.hurt()
        runtime.camera.hurtTilt = 1
        runtime.camera.shake = Math.max(runtime.camera.shake, 0.25)
        pushFx({ type: 'hurtFlash' })
      } else {
        const r = runtime.remotes.get(p.eid)
        if (r) {
          r.hurtAt = performance.now()
          pushFx({ type: 'hit', x: r.x, y: r.y + 1.2, z: r.z })
          if (p.by === runtime.eid) {
            // Your hit landed: they freeze for a blink (hit-stop) and the view punches in.
            r.hitStopUntil = r.hurtAt + 70
            runtime.camera.punch = 1
            runtime.camera.shake = Math.max(runtime.camera.shake, 0.12)
            sfx.hit(1, { mine: true, item: heldNow(), dmg: p.dmg })
            showHit(p.dmg)
            if (game.tutorial === 3) game.setTutorial(4)
          } else sfx.hit(near(r.x, r.y, r.z) * 0.6, { pan: panOf(r.x, r.z) })
        }
      }
      return
    }
    case 'kb': {
      const b = runtime.player.body
      b.pushX += p.x
      b.pushZ += p.z
      b.vy = Math.max(b.vy, p.y)
      b.onGround = false
      return
    }
    case 'swing': {
      const r = runtime.remotes.get(p.eid)
      if (r) r.swingAt = performance.now()
      return
    }
    case 'act': {
      // Another player mining, eating, drinking or throwing.
      const r = runtime.remotes.get(p.eid)
      if (!r) return
      const now = performance.now()
      if (p.kind === 'dig') {
        r.digAt = { x: p.x, y: p.y, z: p.z, t: now }
        return
      }
      r.swingAt = now
      if (p.kind === 'food' || p.kind === 'potion' || p.kind === 'heart') {
        pushFx({ type: 'use', kind: p.kind, x: r.x, y: r.y + 1.5, z: r.z })
        if (near(r.x, r.y, r.z) > 0.2) (p.kind === 'potion' ? sfx.drink : sfx.eat)(near(r.x, r.y, r.z), panOf(r.x, r.z))
      }
      return
    }
    case 'finished':
      sfx.win()
      game.showToast(t('You finished {place}!', { place: ['1st', '2nd', '3rd'][p.place - 1] || `${p.place}th` }), 'success')
      // The medal popup (against your best so far), and a faster run becomes your ghost.
      if (p.ms > 0) {
        game.setRaceResult({ medal: p.medal || null, ms: p.ms, best: game.profile.stats?.bestRaceMs || 0, place: p.place })
        finishGhost(p.ms)
      }
      return
    case 'lobbyPop': {
      // A lucky block in the lobby popped (or came back).
      if (runtime.zone !== 'lobby') return
      setBlock(p.x, p.y, p.z, p.on ? B.LUCKY : B.AIR)
      if (p.on) return
      pushFx({ type: 'pop', x: p.x, y: p.y, z: p.z, rare: p.fun === 'confetti', bad: false })
      if (p.by === runtime.eid) {
        sfx.lucky(p.fun === 'confetti')
        runtime.camera.punch = 0.6
        lobbyPops += 1
        if (p.fun === 'giant') game.showToast(t('GIANT MODE!'), 'success')
        else if (lobbyPops % 5 === 0) game.showToast(t('{n} lucky blocks popped while you wait!', { n: lobbyPops }), 'success')
      } else if (near(p.x, p.y, p.z) > 0.3) sfx.pop(near(p.x, p.y, p.z), panOf(p.x, p.z))
      return
    }
    case 'lobbyPops':
      // Arriving in the lobby: which of its lucky blocks are popped right now.
      if (runtime.zone !== 'lobby') return
      for (const s of lobbyLayout().practice || []) setBlock(s.x, s.y, s.z, B.LUCKY)
      for (const [x, y, z] of p.off || []) setBlock(x, y, z, B.AIR)
      return
    case 'stars':
      // Arriving in the lobby: the lucky stars lying about (already there: no pop-in).
      runtime.stars.clear()
      for (const [id, x, y, z] of p.list || []) runtime.stars.set(id, { id, x, y, z, at: 0 })
      return
    case 'star':
      runtime.stars.set(p.id, { id: p.id, x: p.x, y: p.y, z: p.z, at: performance.now() })
      return
    case 'starGot': {
      const star = runtime.stars.get(p.id)
      runtime.stars.delete(p.id)
      if (!star || runtime.zone !== 'lobby') return
      pushFx({ type: 'star', x: star.x, y: star.y, z: star.z })
      if (p.by !== runtime.eid && near(star.x, star.y, star.z) > 0.3) sfx.pop(near(star.x, star.y, star.z) * 0.6, panOf(star.x, star.z))
      return
    }
    case 'starReward':
      // One of yours: the counter by your cash goes up (a toast only for the last one).
      sfx.starPickup(p.n)
      game.setStars({ n: p.n, max: p.max })
      if (p.n >= p.max) game.showToast(t('All {n} lucky stars for this round!', { n: p.max }), 'success')
      return
    case 'titleUnlocked': {
      const title = TITLES[p.id]
      if (!title) return
      sfx.levelUp()
      game.showToast(t('NEW TITLE: {name}!', { name: t(title.name) }), 'success')
      return
    }
    case 'loot': {
      const rarity = lootRarity(p.items)
      game.setLoot({ ...p, rarity })
      if (p.items?.some(([id]) => ITEMS[id]?.kind === 'armor')) sfx.armorOn()
      if (p.bad) sfx.unlucky()
      else if (p.fun) sfx.fun(p.fun)
      else sfx.loot(rarity)
      // What you got flies out of the block into your hotbar.
      flyLoot(p.items, p.x + 0.5, p.y + 0.5, p.z + 0.5, rarity)
      if (game.tutorial === 0) game.setTutorial(1)
      return
    }
    case 'giant': {
      // A lucky surprise: someone (maybe you) is a giant for a few seconds.
      const until = performance.now() + p.ms
      if (p.eid === runtime.eid) runtime.giantUntil = until
      else {
        const r = runtime.remotes.get(p.eid)
        if (r) r.giantUntil = until
      }
      return
    }
    case 'pop':
      pushFx({ type: 'pop', x: p.x, y: p.y, z: p.z, rare: p.rare, bad: p.bad })
      if (near(p.x, p.y, p.z) > 0.3 && dist(p.x, p.y, p.z) > 4) sfx.pop(near(p.x, p.y, p.z), panOf(p.x, p.z))
      return
    case 'tnt':
      pushFx({ type: 'tnt', x: p.x, y: p.y, z: p.z, fuse: p.fuse })
      if (near(p.x, p.y, p.z) > 0) sfx.fuse(near(p.x, p.y, p.z), panOf(p.x, p.z))
      return
    case 'boom': {
      pushFx({ type: 'boom', x: p.x, y: p.y, z: p.z, r: p.r })
      const k = near(p.x, p.y, p.z)
      sfx.boom(Math.max(0.15, k), panOf(p.x, p.z))
      runtime.camera.shake = Math.max(runtime.camera.shake, k * 0.9)
      return
    }
    case 'bolt':
      pushFx({ type: 'bolt', x: p.x, y: p.y, z: p.z })
      sfx.zap(Math.max(0.3, near(p.x, p.y, p.z)))
      return
    case 'proj':
      pushFx({ type: 'proj', ...p })
      if (p.owner !== runtime.eid && near(p.x, p.y, p.z) > 0.4) sfx.throw(near(p.x, p.y, p.z) * 0.7, panOf(p.x, p.z))
      return
    case 'projEnd':
      pushFx({ type: 'projEnd', ...p })
      return
    case 'used': {
      const item = ITEMS[p.item]
      if (!item) return
      runtime.useAnimUntil = performance.now() + 350
      if (item.kind === 'food') sfx.eat()
      else if (item.kind === 'potion' || item.kind === 'heart') sfx.drink()
      else if (item.kind === 'bow') sfx.bow()
      else if (item.kind === 'build') sfx.build()
      else sfx.throw(1)
      return
    }
    case 'feed':
      game.addFeed(p)
      return
    case 'killed': {
      // Streaks: kills within a few seconds of each other (each one rings higher).
      const now = performance.now()
      streak = now - lastKillAt < 6000 ? streak + 1 : 1
      lastKillAt = now
      sfx.kill(streak)
      const names = { 2: 'DOUBLE KILL!', 3: 'TRIPLE KILL!' }
      game.setKillBanner({ name: p.name, streak: streak >= 4 ? 'UNSTOPPABLE!' : names[streak] || null, cash: REWARDS.kill })
      return
    }
    case 'dead':
      sfx.death()
      setZone('spec')
      game.setResult({ kind: 'dead', by: p.by, how: p.how, placement: p.placement })
      return
    case 'win': {
      const me = p.eid === runtime.eid || (p.team >= 0 && p.team === runtime.myTeam)
      if (me) sfx.win()
      if (runtime.zone === 'match' || runtime.zone === 'spec') {
        const prev = game.result
        game.setResult({ kind: me ? 'win' : 'over', winner: p.name, placement: prev?.placement })
      }
      return
    }
    case 'qc': {
      const text = showQuickChat(p.eid, p.i)
      if (text) {
        sfx.hover()
        game.addFeed({ chat: true, k: p.eid === runtime.eid ? 'You' : p.name, v: text, team: p.team })
      }
      return
    }
    case 'roundReward':
      game.setRoundReward(p)
      return
    case 'levelUp':
      sfx.levelUp()
      game.setLevelUp(p)
      clearTimeout(levelUpTimer)
      levelUpTimer = setTimeout(() => getGame().setLevelUp(null), 4200)
      return
    case 'caseResult':
      game.setCaseOpen(p)
      return
    case 'reward':
      sfx.reward()
      game.showToast(p.label, 'success')
      return
    case 'toast':
      if (p.kind === 'error') sfx.error()
      game.showToast(t(p.text), p.kind || 'info')
      return
    case 'leaderboards':
      game.setLeaderboards(p)
      return
    default:
  }
}
