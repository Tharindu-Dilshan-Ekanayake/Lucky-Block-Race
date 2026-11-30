import {
  ARMOR,
  armorPoints,
  ATTACK_COOLDOWN_MS,
  BATTLE,
  BOT_LEVEL_IDS,
  BOT_LEVELS,
  BOT_NAMES,
  BUILD,
  FUN,
  breakSeconds,
  MAX_MOBS,
  MOB_FROM_BLOCK,
  MOB_KINDS,
  MOBS,
  EFFECTS,
  fullSet,
  QUICK_CHAT,
  QUICK_CHAT_MS,
  BAG_SIZE,
  HOTBAR,
  ITEMS,
  LAVA,
  lavaHeight,
  LOBBY_SWORD,
  LUCKY_BONUS_BLOCKS,
  MELEE_REACH,
  MODE_IDS,
  MODES,
  noArmor,
  PROJECTILES,
  TEAMS,
  REACH,
  ROUND,
  rollLucky,
  LOBBY_POP,
  RACE,
  raceMedal,
  STARS,
  stageTiming,
  TNT,
  zoneRadiusAt,
} from './balance.js'
import { createBrain, thinkBot } from './bots.js'
import { ARENA, ARENA_OUTER, generateLobby, generateMatch, ISLAND_TOP, LANE_END, LANE_W, laneAt, laneMidX, laneX0, MAP_IDS, MATCH_SIZE, PLAZA_Z0, sameLane, SPAWN_Z, TRACK_Y } from './maps.js'
import { checkMove, createMoveState, resetMoveState } from './movecheck.js'
import { boxBlocked, cellOverlapsBody, createBody, freeSpot, PLAYER, stepBody } from './physics.js'
import { B, BLOCKS, blockKey, isLucky, isSolidBlock, raycastVoxels, rayBox } from './voxel.js'

/**
 * The game's authority for one room: the lobby, the vote, and each round from the cages
 * to the winner. A round's `fight` phase runs in stages (`match.stage`): the race down
 * the lanes, the arena cages, then the battle. Runs inside the Colyseus room on the server, and inside the offline
 * stand-in in the browser, so the game plays the same either way.
 *
 * Players report where they are (movement is theirs, checked for speed); everything
 * else - breaking and placing blocks, what lucky blocks give, hits, health, the lava,
 * bots - is decided here and sent out as small messages:
 *
 * - `snap`   ~20 Hz: everyone's position in your zone
 * - `roster` who is here (names, sword skins, alive, kills)
 * - `phase`  round phase, time left, votes, lava
 * - `match`  the round's map and seed (+ edits so far), when you enter it
 * - `edits`  block changes `[x, y, z, id, ...]`
 * - `me`     your health, hotbar and effects
 * - one-off events: `hurt`, `kb`, `tp`, `loot`, `pop`, `feed`, `proj`, `projEnd`,
 *   `boom`, `tnt`, `bolt`, `swing`, `dead`, `win`, `toast`
 */

import { ANIMS, ITEM_IDS } from './protocol.js'
import { mulberry32 } from './rng.js'

export { ANIMS, ITEM_IDS }
const SIM_HZ = 20
/** Right after knockback or a teleport: a loose cap only (blocks/s, plus slack). */
const MAX_SPEED = 16
const MOVE_SLACK = 3
/** A rejected move: positions are ignored until the client takes the correction. */
const CORRECTION_MS = 1500
/** Allowance on reach checks for network lag. */
const REACH_SLACK = 1.6
const NATURAL_REGEN_MS = 2500
const REGEN_DELAY_MS = 6000

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback)

export class GameHost {
  /**
   * @param {object} o
   * @param {(cid: string, type: string, payload?: object) => void} o.send
   * @param {(cid: string, result: object) => void} [o.onReward] a player's round is over
   * @param {() => number} [o.now]
   * @param {() => number} [o.random]
   */
  constructor({ send, onReward = () => {}, onStar = () => {}, onAnalytics = () => {}, now = () => Date.now(), random = Math.random, log = (msg) => console.warn(msg) }) {
    this.sendTo = send
    /** Anonymous gameplay events (no names or ids): 'round', 'player_round', 'leave', 'tutorial'. */
    this.onAnalytics = onAnalytics
    this.log = log
    this.onReward = onReward
    /** `(cid, n, max)`: someone picked up a lucky star in the lobby, their `n`th of `max` this round. */
    this.onStar = onStar
    /** Lucky stars in the lobby by id: `{ id, x, y, z }` (feet level). */
    this.stars = new Map()
    this.starSeq = 1
    this.starAt = 0
    // Their own dice: where stars land never shifts the rounds' luck (`random` stays as it was).
    this.starRandom = mulberry32(0x5717a2)
    this.now = now
    this.random = random
    this.lobby = generateLobby()
    /** The lobby's lucky blocks popped right now: key -> { x, y, z, at (when it's back) }. */
    this.lobbyPops = new Map()
    /** cid -> { cid, eid, name, afk, vote } */
    this.members = new Map()
    /** eid -> entity (players and bots) */
    this.ents = new Map()
    this.nextEid = 1
    this.phase = 'waiting'
    this.phaseEnds = 0
    /** The lobby's step: the countdown ('wait'), then the 'mode' vote (and bots) - and then the round. */
    this.voteStage = 'mode'
    this.stageEnds = 0
    this.lockedMode = null
    this.lockedBots = null
    this.match = null
    this.lastMap = null
    this.rosterDirty = true
    this.phaseDirty = true
    this.phaseSentAt = 0
    this.snapAcc = 0
    /** Set when the server is shutting down (a deploy): no new round starts in this room. */
    this.draining = false
  }

  /** Is a round being played right now (in the cages, racing, fighting, or its result on screen)? */
  roundOn() {
    return this.phase === 'cages' || this.phase === 'fight' || this.phase === 'ended'
  }

  // --- Members ------------------------------------------------------------------------

  join(cid, name, look = {}) {
    const eid = this.nextEid++
    const member = { cid, eid, name, afk: false, vote: null, botVote: null, joinedAt: this.now(), rounds: 0, tutorial: 0 }
    this.members.set(cid, member)
    const ent = this.makeEnt(eid, name, { cid, sword: look.sword, level: look.level || 1, vip: Boolean(look.vip), title: look.title || null, trail: look.trail || null })
    this.toLobby(ent, false)
    this.ents.set(eid, ent)
    this.sendTo(cid, 'hello', { eid })
    this.sendLobbyPops(ent)
    this.sendStars(ent)
    if (this.match && (this.phase === 'cages' || this.phase === 'fight')) this.sendTo(cid, 'toast', { text: 'A round is on: press WATCH to see it, or wait for the next one', kind: 'info' })
    this.rosterDirty = true
    this.phaseDirty = true
    if (this.phase === 'waiting') this.maybeStartIntermission()
    return eid
  }

  leave(cid) {
    const member = this.members.get(cid)
    if (!member) return
    const ent = this.ents.get(member.eid)
    const zone = ent?.zone || 'lobby'
    const phase = this.phase
    if (ent?.zone === 'match' && ent.alive && this.match) {
      this.kill(ent, null, 'left')
    }
    // Where people quit, and after how long (the round they walked out of counts).
    this.track('leave', {
      zone,
      phase,
      sessionMs: this.now() - member.joinedAt,
      rounds: member.rounds,
      tutorial: member.tutorial,
    })
    this.ents.delete(member.eid)
    this.members.delete(cid)
    this.rosterDirty = true
    this.phaseDirty = true
  }

  /** Cosmetics changed (equipped a new sword skin). */
  setLook(cid, look) {
    const ent = this.entOf(cid)
    if (!ent) return
    if (look.sword) ent.sword = look.sword
    if (Number.isFinite(look.level)) ent.level = look.level
    if (typeof look.vip === 'boolean') ent.vip = look.vip
    // The title worn and the trail run with (the session only sends earned ones).
    if ('title' in look) ent.title = typeof look.title === 'string' ? look.title : null
    if ('trail' in look) ent.trail = typeof look.trail === 'string' ? look.trail : null
    this.rosterDirty = true
  }

  entOf(cid) {
    const m = this.members.get(cid)
    return m ? this.ents.get(m.eid) : null
  }

  makeEnt(eid, name, extra = {}) {
    return {
      eid,
      cid: null,
      bot: false,
      name,
      zone: 'lobby',
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      anim: 0,
      alive: false,
      hp: ROUND.hp,
      maxHp: ROUND.hp,
      inv: new Array(HOTBAR).fill(null),
      bag: new Array(BAG_SIZE).fill(null),
      armor: noArmor(),
      sel: 0,
      effects: {},
      kills: 0,
      lastHurtAt: 0,
      lastAttackAt: 0,
      lastUseAt: 0,
      lastLavaAt: 0,
      lastBurnAt: 0,
      lastRegenAt: 0,
      lastHitBy: null,
      dig: null,
      posAt: 0,
      tpGrace: 0,
      mv: createMoveState(),
      awaitTp: null,
      dirty: true,
      ...extra,
      sword: extra.sword || 'classic',
    }
  }

  // --- Messages from players ------------------------------------------------------------

  message(cid, type, p = {}) {
    const ent = this.entOf(cid)
    const member = this.members.get(cid)
    if (!ent || !member) return
    p = p && typeof p === 'object' ? p : {}
    switch (type) {
      case 'pos':
        return this.onPos(ent, p)
      case 'sel':
        ent.sel = clamp(Math.floor(num(p.slot)), 0, HOTBAR - 1)
        ent.dirty = true
        return
      case 'invMove':
        if (ent.zone === 'match' && ent.alive) this.invMove(ent, Math.floor(num(p.from, -1)), Math.floor(num(p.to, -1)))
        return
      case 'dig': {
        const x = Math.floor(num(p.x))
        const y = Math.floor(num(p.y))
        const z = Math.floor(num(p.z))
        ent.dig = { key: blockKey(x, y, z), at: this.now() }
        // Others see which block you're mining (chips fly off it while you swing).
        if (ent.zone === 'match') this.toWatchers(ent, 'act', { eid: ent.eid, kind: 'dig', x, y, z })
        return
      }
      case 'break':
        return this.onBreak(ent, Math.floor(num(p.x)), Math.floor(num(p.y)), Math.floor(num(p.z)))
      case 'place':
        return this.onPlace(ent, Math.floor(num(p.x)), Math.floor(num(p.y)), Math.floor(num(p.z)))
      case 'attack':
        if (p.mob !== undefined) return this.onAttackMob(ent, Math.floor(num(p.mob)))
        return this.onAttack(ent, Math.floor(num(p.eid)))
      case 'use':
        return this.onUse(ent, p)
      case 'swing':
        return this.toZone(ent.zone, 'swing', { eid: ent.eid }, ent.cid)
      case 'look':
        return this.onLook(ent, p)
      case 'joinRound':
        return this.joinRound(ent)
      case 'voteBots':
        if (BOT_LEVELS[p.level] && (this.phase === 'waiting' || this.phase === 'intermission')) {
          member.botVote = p.level
          this.phaseDirty = true
        }
        return
      case 'tut': {
        // How far through the tutorial people get (each step counted once per visit).
        const step = Math.floor(num(p.step, 0))
        if (step > member.tutorial && step <= 5) {
          member.tutorial = step
          this.track('tutorial', { step })
        }
        return
      }
      case 'qc': {
        // Quick chat: one of the fixed lines, rate limited, to everyone who can see you.
        const ent = this.entOf(cid)
        const i = Math.floor(num(p.i, -1))
        const now = this.now()
        if (!ent || i < 0 || i >= QUICK_CHAT.length || now - (ent.qcAt || 0) < QUICK_CHAT_MS) return
        ent.qcAt = now
        const msg = { eid: ent.eid, name: ent.name, i, team: ent.team ?? -1 }
        if (ent.zone === 'lobby') this.toZone('lobby', 'qc', msg)
        else this.toMatchViewers('qc', msg)
        return
      }
      case 'vote':
        if (MODES[p.mode] && (this.phase === 'waiting' || this.phase === 'intermission')) {
          member.vote = p.mode
          this.phaseDirty = true
        }
        return
      case 'afk':
        member.afk = Boolean(p.on)
        this.phaseDirty = true
        this.rosterDirty = true
        if (!member.afk) this.maybeStartIntermission()
        return
      case 'spectate':
        if (ent.zone === 'lobby' && this.match && (this.phase === 'cages' || this.phase === 'fight')) {
          ent.zone = 'spec'
          ent.alive = false
          this.sendMatch(ent)
          this.teleport(ent, this.match.middle.x, this.match.middle.y + 14, this.match.middle.z)
          this.rosterDirty = true
        }
        return
      case 'lobby':
        if (ent.zone === 'spec') {
          this.toLobby(ent)
          this.rosterDirty = true
        }
        return
      default:
    }
  }

  /**
   * What a player's Bloxity avatar wears, so everyone else can dress them the same.
   * Purely cosmetic, so trusted as sent - but kept to a small object of short strings
   * and plain numbers.
   */
  onLook(ent, msg) {
    const clean = (obj, keep) => {
      const out = {}
      if (!obj || typeof obj !== 'object') return out
      for (const [key, value] of Object.entries(obj).slice(0, 24)) {
        if (key.length > 24) continue
        if (keep(value)) out[key] = value
      }
      return out
    }
    const look = JSON.stringify({
      equipped: clean(msg.equipped, (v) => (typeof v === 'string' && v.length <= 40) || (Number.isFinite(v) && Math.abs(v) < 1e12)),
      // Boxity's ranges: legOffsetX -0.7 to 5, armLength from 0.05, the rest 0.3 to 2.6.
      proportions: clean(msg.proportions, (v) => Number.isFinite(v) && v >= -1 && v <= 6),
    })
    if (look.length <= 2048 && look !== ent.look) {
      ent.look = look
      this.rosterDirty = true
    }
  }

  onPos(ent, p) {
    const x = num(p.x, NaN)
    const y = num(p.y, NaN)
    const z = num(p.z, NaN)
    if (![x, y, z].every(Number.isFinite)) return
    const now = this.now()
    ent.yaw = num(p.yaw)
    ent.pitch = clamp(num(p.pitch), -1.6, 1.6)
    ent.anim = clamp(Math.floor(num(p.a)), 0, ANIMS.length - 1)
    if (ent.zone === 'match' && ent.alive) {
      // Waiting for the client to take a correction: its stale reports don't count.
      if (ent.awaitTp) {
        const t = ent.awaitTp
        if (Math.hypot(x - t.x, y - t.y, z - t.z) > 2 && now < t.until) return
        ent.awaitTp = null
        resetMoveState(ent.mv, ent.y, now)
        ent.posAt = now
      }
      const dt = Math.max(0.02, (now - ent.posAt) / 1000)
      let bad = null
      if (now <= ent.tpGrace) {
        // Knockback or a teleport in flight: only a loose cap, and start over from here.
        if (Math.hypot(x - ent.x, z - ent.z) > MAX_SPEED * dt + MOVE_SLACK) bad = 'speed'
        else resetMoveState(ent.mv, y, now)
      } else {
        const fx = ent.effects
        bad = checkMove(this.match.world, ent.mv, ent, { x, y, z }, dt, now, {
          speedMul: fx.speed > now ? EFFECTS.speed.speedMul : 1,
          jumpMul: fx.jump > now ? EFFECTS.jump.jumpMul : 1,
        })
      }
      if (bad) {
        this.correct(ent, bad)
        return
      }
    }
    ent.x = x
    ent.y = y
    ent.z = z
    ent.posAt = now
  }

  // --- Phases ---------------------------------------------------------------------------

  eligibleMembers() {
    return [...this.members.values()].filter((m) => !m.afk && this.ents.get(m.eid)?.zone === 'lobby')
  }

  maybeStartIntermission(ms = ROUND.intermissionMs) {
    // Shutting down (a deploy): the round on now is the last one here.
    if (this.phase !== 'waiting' || this.draining) return
    if (!this.eligibleMembers().length) return
    // The countdown first (shorter if `ms` asks for less), then the mode vote.
    const wait = Math.max(0, ms - ROUND.modeVoteMs)
    this.setPhase('intermission', wait)
    this.voteStage = wait > 0 ? 'wait' : 'mode'
    this.stageEnds = wait > 0 ? this.phaseEnds : this.now() + ROUND.modeVoteMs
    this.phaseEnds = this.stageEnds
    this.lockedMode = null
    this.lockedBots = null
  }

  /** The countdown is over: the mode (and bots) vote opens. */
  openModeVote() {
    this.voteStage = 'mode'
    this.stageEnds = this.now() + ROUND.modeVoteMs
    this.phaseEnds = this.stageEnds
    this.phaseDirty = true
  }

  /** The vote is over: the mode (and bots) are decided, and the round starts. */
  lockMode() {
    this.lockedMode = this.pickMode()
    this.lockedBots = this.pickBotLevel()
    this.startMatch()
  }

  setPhase(phase, ms) {
    this.phase = phase
    this.phaseEnds = this.now() + ms
    this.phaseDirty = true
  }

  tick(dt) {
    const now = this.now()
    if (this.phase === 'intermission') {
      const voters = this.eligibleMembers()
      if (!voters.length) this.setPhase('waiting', 0)
      else {
        // The countdown always runs out; the vote ends when its time is up - or as soon as
        // everyone has voted - and the round starts.
        if (this.voteStage === 'wait' && now >= this.stageEnds) this.openModeVote()
        else if (this.voteStage === 'mode' && (now >= this.stageEnds || voters.every((m) => m.vote))) this.lockMode()
      }
    } else if (this.phase === 'cages') {
      if (now >= this.phaseEnds) this.openCages()
    } else if (this.phase === 'fight') {
      this.tickFight(dt, now)
      if (this.phase === 'fight' && now >= this.phaseEnds) this.stageOver()
    } else if (this.phase === 'ended') {
      if (now >= this.phaseEnds) this.backToLobby()
    } else if (this.phase === 'waiting') {
      this.maybeStartIntermission()
    }
    if (this.lobbyPops.size) this.tickLobbyPops(now)
    this.tickStars(now)

    this.flush(dt, now)
  }

  /** The arena's theme for the round: any of them but the last one played. */
  pickMap() {
    const pool = MAP_IDS.filter((id) => id !== this.lastMap)
    return pool[Math.floor(this.random() * pool.length)]
  }

  pickMode() {
    const counts = {}
    for (const m of this.members.values()) if (m.vote) counts[m.vote] = (counts[m.vote] || 0) + 1
    const best = Math.max(0, ...Object.values(counts))
    if (!best) return 'classic'
    const top = MODE_IDS.filter((id) => counts[id] === best)
    return top[Math.floor(this.random() * top.length)]
  }

  voteCounts() {
    const counts = Object.fromEntries(MODE_IDS.map((id) => [id, 0]))
    for (const m of this.members.values()) if (m.vote && counts[m.vote] !== undefined) counts[m.vote] += 1
    return counts
  }

  startMatch() {
    const humans = this.eligibleMembers()
    if (!humans.length) {
      this.setPhase('waiting', 0)
      return
    }
    const mode = this.lockedMode || this.pickMode()
    const mapId = this.pickMap()
    let botLevel = this.lockedBots || this.pickBotLevel()
    this.lockedMode = null
    this.lockedBots = null
    this.voteStage = 'mode'
    // A no-bots round needs two people; alone, (Easy) bots join in.
    if (botLevel === 'off' && humans.length < 2) {
      botLevel = 'easy'
      // Only worth saying if someone actually asked for no bots.
      if ([...this.members.values()].some((m) => m.botVote === 'off')) this.toZone('lobby', 'toast', { text: 'No-bots rounds need 2 players - bots join in!' })
    }
    this.lastMap = mapId
    const seed = Math.floor(this.random() * 2 ** 31)
    const gen = generateMatch(mapId, seed, mode)
    let teamCount = MODES[mode].teams || 0
    this.match = {
      mapId,
      seed,
      mode,
      world: gen.world,
      spawns: gen.spawns,
      lucky: gen.lucky,
      middle: gen.middle,
      arenaSpawns: gen.arenaSpawns,
      checkpoints: gen.checkpoints,
      stage: 'race',
      stageStart: 0,
      stageMs: 0,
      finishCount: 0,
      finishing: false,
      zoneStart: 0,
      mobs: [],
      nextMob: 1,
      edits: new Map(),
      pending: [],
      tnts: [],
      projs: [],
      nextProj: 1,
      fightStart: 0,
      fighters: 0,
      lavaY: LAVA.startY,
      humans: humans.length,
      stats: { deaths: {}, byPlayer: 0, firstKillMs: 0, lucky: 0, placed: 0 },
    }
    this.match.botLevel = botLevel
    for (const m of this.members.values()) m.vote = null

    // Only the people race (one lane each); bots join for the battle, filling it up to
    // ROUND.fightSize (none if there are that many people).
    const fighters = []
    for (const m of humans.slice(0, ROUND.maxFighters)) fighters.push(this.ents.get(m.eid))
    const fightSize = botLevel === 'off' ? fighters.length : Math.max(ROUND.fightSize, fighters.length)
    const hpBonus = MODES[mode].hpBonus
    // Fewer fighters than teams (a small no-bots round): fewer teams; one team is solo.
    teamCount = Math.min(teamCount, fightSize)
    if (teamCount < 2) teamCount = 0
    const seats = this.seatFighters(fighters, teamCount)
    this.match.teamSize = teamCount ? Math.ceil(fightSize / teamCount) : 1
    this.match.teams = teamCount
    for (const { ent, island, team, bonus } of seats.list) {
      // In solo everyone is their own team, so "same team" never matches.
      ent.team = team
      ent.rewarded = null
      ent.pendingReward = false
      ent.playedRound = this.match
      const s = gen.spawns[island]
      ent.zone = 'match'
      ent.alive = true
      // (Team sizes are evened out with hearts once the bots are in, as the battle starts.)
      ent.maxHp = ROUND.hp + hpBonus + (botLevel === 'off' ? bonus : 0)
      ent.hp = ent.maxHp
      ent.inv = new Array(HOTBAR).fill(null)
      ent.bag = new Array(BAG_SIZE).fill(null)
      ent.inv[0] = { id: 'pickaxe', n: 1 }
      ent.sel = 0
      ent.effects = {}
      ent.kills = 0
      ent.mobs = 0
      ent.lucky = 0
      ent.placed = 0
      ent.diedHow = null
      ent.diedAt = 0
      ent.lastHitBy = null
      ent.lastHurtAt = 0
      ent.dirty = true
      ent.island = island
      this.resetRacer(ent)
      ent.yaw = s.yaw ?? Math.atan2(-(gen.middle.x - s.x), -(gen.middle.z - s.z))
      if (ent.bot) {
        ent.body = createBody(s.x, s.y, s.z)
        ent.brain = createBrain(this.random, this.match.botLevel)
        ent.x = s.x
        ent.y = s.y
        ent.z = s.z
      } else {
        this.sendMatch(ent)
        this.teleport(ent, s.x, s.y, s.z, ent.yaw)
      }
    }
    this.match.fighters = fighters.length
    this.setPhase('cages', ROUND.cagesMs)
    this.rosterDirty = true
  }

  /**
   * Can `ent` (in the lobby, or watching) still join the round in progress? Not if they
   * already played in it, nor late in a fight; there must be a bot to take over or a free
   * island. Returns a reason when not.
   */
  joinBlocked(ent) {
    const m = this.match
    if (!m || (this.phase !== 'cages' && this.phase !== 'fight')) return 'No round to join'
    if (ent.zone === 'match' || ent.playedRound === m) return 'You already played this round'
    // Any time the race still has a little way to go - even once someone has finished.
    if (this.phase === 'fight' && (m.stage !== 'race' || this.phaseEnds - this.now() < RACE.lateJoinMs)) return 'Too late to join this round'
    const bot = [...this.ents.values()].some((e) => e.bot && e.alive && e.zone === 'match')
    if (!bot && this.freeIslands().length === 0) return 'This round is full'
    return null
  }

  /** Islands nobody has fought from this round. */
  freeIslands() {
    const used = new Set()
    for (const e of this.ents.values()) if (e.playedRound === this.match && e.island !== undefined) used.add(e.island)
    return [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => !used.has(i))
  }

  /**
   * Joins a round in progress: takes over a bot (their island, health and hotbar, on the
   * team with the fewest people) or, with no bots, starts on a free island.
   */
  joinRound(ent) {
    const why = this.joinBlocked(ent)
    if (why) {
      if (ent.cid) this.sendTo(ent.cid, 'toast', { text: why, kind: 'error' })
      return
    }
    const m = this.match
    const peopleOn = (team) => [...this.ents.values()].filter((e) => !e.bot && e.alive && e.zone === 'match' && e.team === team).length
    const bots = [...this.ents.values()].filter((e) => e.bot && e.alive && e.zone === 'match').sort((a, b) => peopleOn(a.team) - peopleOn(b.team))
    const bot = bots[0]
    if (ent.zone === 'spec') ent.zone = 'lobby'
    ent.alive = true
    ent.zone = 'match'
    ent.playedRound = m
    ent.rewarded = null
    ent.pendingReward = false
    ent.kills = 0
    ent.mobs = 0
    ent.lucky = 0
    ent.placed = 0
    ent.diedHow = null
    ent.diedAt = 0
    ent.effects = {}
    ent.lastHitBy = null
    ent.lastHurtAt = 0
    ent.dirty = true
    let x
    let y
    let z
    if (bot) {
      Object.assign(ent, { team: bot.team, island: bot.island, hp: bot.hp, maxHp: bot.maxHp, inv: bot.inv.map((s) => (s ? { ...s } : null)), bag: (bot.bag || []).map((s) => (s ? { ...s } : null)), sel: bot.sel, yaw: bot.yaw })
      Object.assign(ent, { cp: bot.cp, finished: bot.finished, lastZoneAt: 0, armor: { ...bot.armor } })
      x = bot.x
      y = bot.y
      z = bot.z
      this.ents.delete(bot.eid)
      this.toMatchViewers('toast', { text: `${ent.name} joined the round (took over ${bot.name})` })
    } else {
      const island = this.freeIslands()[0]
      const teams = m.teams || 0
      if (teams) {
        const alive = Array.from({ length: teams }, (_, t) => this.aliveFighters().filter((e) => e.team === t).length)
        ent.team = alive.indexOf(Math.min(...alive))
      } else {
        ent.team = Math.max(-1, ...[...this.ents.values()].map((e) => (e.playedRound === m ? e.team : -1))) + 1
      }
      ent.island = island
      this.resetRacer(ent)
      // A late runner's medal counts from their own start.
      ent.raceStartAt = this.phase === 'fight' && m.stage === 'race' ? this.now() : 0
      ent.maxHp = ROUND.hp + (MODES[m.mode].hpBonus || 0)
      ent.hp = ent.maxHp
      ent.inv = new Array(HOTBAR).fill(null)
      ent.bag = new Array(BAG_SIZE).fill(null)
      ent.inv[0] = { id: 'pickaxe', n: 1 }
      ent.sel = 0
      const s = m.spawns[island]
      x = s.x
      z = s.z
      // In a fight the cages are gone: straight onto the island.
      y = this.phase === 'fight' ? ISLAND_TOP + 1 : s.y
      m.fighters += 1
      this.toMatchViewers('toast', { text: `${ent.name} joined the round!` })
    }
    this.sendMatch(ent)
    this.teleport(ent, x, y, z, ent.yaw)
    this.rosterDirty = true
    this.phaseDirty = true
  }

  /**
   * Who sits where. Solo: islands at random, everyone their own team. Teams: the ring is
   * cut into `teamCount` runs of neighbouring islands (as even as 8 allows: 4+4,
   * 3+3+2, 2+2+2+2); the real players are dealt round the teams first so no team is all
   * bots while another is all people, then bots fill the empty seats. A team short of a
   * member gets extra hearts each. Returns `{ list: [{ ent, island, team, bonus }], sizes }`.
   */
  seatFighters(fighters, teamCount) {
    const n = fighters.length
    if (!teamCount) {
      const islands = [0, 1, 2, 3, 4, 5, 6, 7].sort(() => this.random() - 0.5)
      return { list: fighters.map((ent, i) => ({ ent, island: islands[i % 8], team: i, bonus: 0 })), sizes: [1] }
    }
    const sizes = Array.from({ length: teamCount }, (_, t) => Math.floor(n / teamCount) + (t < n % teamCount ? 1 : 0))
    const biggest = Math.max(...sizes)
    // Each team's islands: a run round the ring from a random start.
    const start = Math.floor(this.random() * 8)
    const runs = []
    let at = 0
    for (const size of sizes) {
      runs.push(Array.from({ length: size }, (_, k) => (start + at + k) % 8))
      at += size
    }
    const teams = sizes.map(() => [])
    const order = sizes.map((_, t) => t).sort(() => this.random() - 0.5)
    const humans = fighters.filter((e) => !e.bot).sort(() => this.random() - 0.5)
    const bots = fighters.filter((e) => e.bot)
    let k = 0
    for (const ent of humans) {
      // The next team in turn that still has a seat.
      for (let tries = 0; tries < teamCount; tries += 1) {
        const t = order[k % teamCount]
        k += 1
        if (teams[t].length < sizes[t]) {
          teams[t].push(ent)
          break
        }
      }
    }
    for (const ent of bots) {
      const t = teams.findIndex((list, i) => list.length < sizes[i])
      teams[t].push(ent)
    }
    const list = []
    teams.forEach((members, t) => {
      members.forEach((ent, i) => list.push({ ent, island: runs[t][i], team: t, bonus: (biggest - sizes[t]) * 4 }))
    })
    return { list, sizes }
  }

  /**
   * The bots the room voted for (they fill the battle up to ROUND.fightSize); with no
   * votes, Easy. Alone in the room there are always bots: the level voted for, else Easy.
   */
  pickBotLevel() {
    if (this.eligibleMembers().length < 2) {
      const mine = [...this.members.values()].map((m) => m.botVote).find((v) => v && v !== 'off')
      return mine || 'easy'
    }
    const counts = this.botVoteCounts()
    const best = Math.max(0, ...Object.values(counts))
    if (!best) return 'easy'
    const top = BOT_LEVEL_IDS.filter((id) => counts[id] === best)
    return top[Math.floor(this.random() * top.length)]
  }

  botVoteCounts() {
    const counts = Object.fromEntries(BOT_LEVEL_IDS.map((id) => [id, 0]))
    for (const m of this.members.values()) if (m.botVote && counts[m.botVote] !== undefined) counts[m.botVote] += 1
    return counts
  }

  /** Tells a player about the round's world (and every change to it so far). */
  sendMatch(ent) {
    const m = this.match
    if (!m || !ent.cid) return
    const edits = []
    for (const [key, id] of m.edits) edits.push(key, id)
    this.sendTo(ent.cid, 'match', { map: m.mapId, seed: m.seed, mode: m.mode, edits })
  }

  openCages() {
    const m = this.match
    for (const s of m.spawns) {
      for (let y = Math.floor(s.y) - 1; y <= Math.floor(s.y) + 3; y += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          for (let dz = -1; dz <= 1; dz += 1) {
            const x = Math.floor(s.x) + dx
            const z = Math.floor(s.z) + dz
            if (m.world.get(x, y, z) === B.CAGE) this.setBlock(x, y, z, B.AIR)
          }
        }
      }
    }
    m.fightStart = this.now()
    this.startStage('race', stageTiming(m.mode, 'raceMs'))
  }

  // --- Stages: race, arena cages, battle -------------------------------------------------

  /** A fighter's race state, fresh: no armor, no checkpoint yet, not finished. */
  resetRacer(ent) {
    ent.armor = noArmor()
    ent.cp = 0
    ent.finished = 0
    ent.lastZoneAt = 0
    ent.raceStartAt = 0
    ent.raceMs = 0
    ent.medal = null
  }

  startStage(stage, ms) {
    const m = this.match
    m.stage = stage
    m.stageStart = this.now()
    m.stageMs = ms
    this.setPhase('fight', ms)
  }

  /** The clock ran out on a stage: on to the next. */
  stageOver() {
    const stage = this.match.stage
    if (stage === 'race') this.startArena()
    else if (stage === 'arena') this.startBattle()
    else this.timeUp()
  }

  /** Where a fighter stands on their lane: the last checkpoint passed (or the start). */
  checkpointSpot(ent) {
    const cps = this.match.checkpoints
    const z = ent.cp > 0 ? cps[ent.cp - 1] + 1.5 : SPAWN_Z + 0.5
    return { x: laneMidX(ent.island), y: TRACK_Y + 1, z }
  }

  /** In front of your own portal, on the plaza. */
  plazaSpot(ent) {
    return { x: laneMidX(ent.island), y: TRACK_Y + 1, z: PLAZA_Z0 + 3.5 }
  }

  arenaSpot(ent) {
    const spots = this.match.arenaSpawns
    return spots[ent.island % spots.length]
  }

  /** Somewhere safe for this stage, for a fighter who fell before the battle. */
  safeSpot(ent) {
    const stage = this.match.stage
    if (stage === 'race' && !ent.finished) return this.checkpointSpot(ent)
    if (stage === 'arena') return this.arenaSpot(ent)
    return this.plazaSpot(ent)
  }

  /** Before the battle nobody is out: a fall (or a trap) just sends you back. */
  respawn(ent) {
    const m = this.match
    ent.hp = ent.maxHp
    ent.effects = {}
    ent.lastHitBy = null
    ent.dirty = true
    const s = this.safeSpot(ent)
    const yaw = m.stage === 'arena' ? Math.atan2(-(ARENA.x - s.x), -(ARENA.z - s.z)) : Math.PI
    this.teleport(ent, s.x, s.y, s.z, yaw)
    if (ent.brain) {
      ent.brain.goal = 'idle'
      ent.brain.target = null
      ent.brain.thinkAt = 0
    }
    if (ent.cid) {
      const text = m.stage === 'race' && !ent.finished ? (ent.cp ? `Back to checkpoint ${ent.cp}!` : 'Back to the start!') : 'Saved! No one is out before the battle'
      this.sendTo(ent.cid, 'toast', { text, kind: 'error' })
    }
  }

  /**
   * The race: checkpoints and the finish, nobody leaving their lane
   * (a launch or a pearl over the wall sends you back), finished players staying on the
   * plaza. Ends early once everyone still in it has finished.
   */
  tickRace(now) {
    const m = this.match
    const cps = m.checkpoints
    let running = 0
    for (const e of this.aliveFighters()) {
      if (e.finished) {
        // No going back up the lanes once you're through.
        if (e.z <= LANE_END + 0.2) {
          const s = this.plazaSpot(e)
          this.teleport(e, s.x, s.y, s.z, Math.PI)
        }
        continue
      }
      running += 1
      const lane = laneAt(e.x, e.z)
      if (lane >= 0 && lane !== e.island) {
        this.respawn(e)
        continue
      }
      while (e.cp < cps.length && e.z > cps[e.cp] + 0.5) {
        e.cp += 1
        e.dirty = true
        if (e.cid) this.sendTo(e.cid, 'toast', { text: `Checkpoint ${e.cp}/${cps.length}`, kind: 'success' })
      }
      if (e.z > LANE_END + 0.5) {
        this.finishRace(e, now)
        running -= 1
      }
    }
    if (running === 0) this.phaseEnds = now
  }

  finishRace(ent, now) {
    const m = this.match
    m.finishCount += 1
    ent.finished = m.finishCount
    ent.dirty = true
    // The run's time (from your own start, if you joined late) and its medal.
    ent.raceMs = now - (ent.raceStartAt || m.stageStart)
    ent.medal = raceMedal(ent.raceMs)
    const nth = ['1st', '2nd', '3rd'][m.finishCount - 1] || `${m.finishCount}th`
    this.toMatchViewers('toast', { text: `${ent.name} has completed the run! (${nth})`, kind: m.finishCount === 1 ? 'success' : 'info' })
    if (ent.cid) this.sendTo(ent.cid, 'finished', { place: m.finishCount, ms: ent.raceMs, medal: ent.medal })
    // The first one through starts the clock on everyone else.
    if (!m.finishing) {
      m.finishing = true
      this.phaseEnds = Math.min(this.phaseEnds, now + stageTiming(m.mode, 'finishWindowMs'))
      m.stageMs = this.phaseEnds - m.stageStart
    }
    this.phaseDirty = true
  }

  /** The race is over: everyone into a glass cage round the arena, a few seconds to get ready. */
  startArena() {
    const m = this.match
    this.fillWithBots()
    for (const e of this.aliveFighters()) {
      const s = this.arenaSpot(e)
      const x = Math.floor(s.x)
      const z = Math.floor(s.z)
      for (let y = TRACK_Y + 1; y <= TRACK_Y + 3; y += 1) {
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (m.world.get(x + dx, y, z + dz) === B.AIR) this.setBlock(x + dx, y, z + dz, B.CAGE)
      }
      if (m.world.get(x, TRACK_Y + 4, z) === B.AIR) this.setBlock(x, TRACK_Y + 4, z, B.CAGE)
      e.maxHp += BATTLE.bonusHp
      e.hp = e.maxHp
      e.dirty = true
      this.teleport(e, s.x, s.y, s.z, Math.atan2(-(ARENA.x - s.x), -(ARENA.z - s.z)))
    }
    this.startStage('arena', BATTLE.cagesMs)
    this.toMatchViewers('toast', { text: 'Race over! Last one standing wins!', kind: 'info' })
  }

  /**
   * Bots for the battle: enough to make ROUND.fightSize fighters with the people still in
   * the round (none if the room voted no bots). Each gets a free arena spot, a team (the
   * smallest) and a fighting kit by difficulty - they didn't race for loot. Smaller teams
   * then get extra hearts.
   */
  fillWithBots() {
    const m = this.match
    const people = this.aliveFighters()
    const need = m.botLevel === 'off' ? 0 : Math.max(0, ROUND.fightSize - people.length)
    const used = new Set(people.map((e) => e.island))
    const free = [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => !used.has(i))
    const names = BOT_NAMES.filter((n) => !people.some((e) => e.name === n)).sort(() => this.random() - 0.5)
    const kits = {
      easy: { swords: ['stone_sword', 'stone_sword', 'iron_sword'], armor: [null, null, 'iron_chest'] },
      normal: { swords: ['stone_sword', 'iron_sword', 'iron_sword', 'diamond_sword'], armor: ['iron_chest', 'iron_helmet', 'iron_set', null] },
      hard: { swords: ['iron_sword', 'diamond_sword', 'diamond_sword', 'blaze_sword'], armor: ['iron_set', 'diamond_chest', 'iron_set', 'diamond_set'] },
    }
    const kit = kits[m.botLevel] || kits.normal
    const pick = (list) => list[Math.floor(this.random() * list.length)]
    const hpBonus = MODES[m.mode].hpBonus
    for (let k = 0; k < need && k < free.length; k += 1) {
      const eid = this.nextEid++
      const bot = this.makeEnt(eid, names[k % names.length], {
        bot: true,
        // A believable level for the nameplate (from the eid, so the rng sequence is untouched).
        level: 2 + ((eid * 7) % 19),
      })
      this.resetRacer(bot)
      bot.island = free[k]
      if (m.teams) {
        const sizes = Array.from({ length: m.teams }, (_, t) => this.aliveFighters().filter((e) => e.team === t).length)
        bot.team = sizes.indexOf(Math.min(...sizes))
      } else {
        bot.team = Math.max(-1, ...[...this.ents.values()].map((e) => (e.playedRound === m ? e.team : -1))) + 1
      }
      Object.assign(bot, { zone: 'match', alive: true, maxHp: ROUND.hp + hpBonus, hp: ROUND.hp + hpBonus, rewarded: null, pendingReward: false, playedRound: m, effects: {}, kills: 0, lucky: 0, placed: 0 })
      bot.inv = new Array(HOTBAR).fill(null)
      bot.bag = new Array(BAG_SIZE).fill(null)
      bot.inv[0] = { id: pick(kit.swords), n: 1 }
      bot.inv[1] = { id: 'bread', n: 3 }
      bot.inv[2] = { id: 'wool', n: 16 }
      const armor = pick(kit.armor)
      if (armor) this.equip(bot, armor)
      bot.body = createBody(0, TRACK_Y + 1, 0)
      bot.brain = createBrain(this.random, m.botLevel)
      this.ents.set(eid, bot)
      m.fighters += 1
    }
    // Teams of unequal size: the smaller ones get hearts to make up for it.
    if (m.teams) {
      const alive = this.aliveFighters()
      const sizes = Array.from({ length: m.teams }, (_, t) => alive.filter((e) => e.team === t).length)
      const biggest = Math.max(...sizes)
      m.teamSize = biggest
      for (const e of alive) {
        e.maxHp = ROUND.hp + hpBonus + (biggest - sizes[e.team]) * 4
        e.hp = e.maxHp
      }
    }
    this.rosterDirty = true
  }

  /** The cages open: fight! The zone starts closing in a moment. */
  startBattle() {
    const m = this.match
    for (const s of m.arenaSpawns) {
      for (let y = TRACK_Y + 1; y <= TRACK_Y + 4; y += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          for (let dz = -1; dz <= 1; dz += 1) {
            const x = Math.floor(s.x) + dx
            const z = Math.floor(s.z) + dz
            if (m.world.get(x, y, z) === B.CAGE) this.setBlock(x, y, z, B.AIR)
          }
        }
      }
    }
    m.zoneStart = this.now() + stageTiming(m.mode, 'zoneDelayMs')
    m.zoneMs = stageTiming(m.mode, 'zoneMs')
    m.zoneFrom = BATTLE.zoneStartR
    m.finalDuel = false
    m.startTeams = this.aliveTeams().size
    this.startStage('battle', BATTLE.ms)
    this.checkWin()
  }

  /**
   * Down to the last two sides in the battle (from more): the final duel. The zone closes
   * fast from where it is and the clock has a minute at most, so whoever is already out
   * doesn't wait long for the end.
   */
  maybeFinalDuel() {
    const m = this.match
    if (!m || this.phase !== 'fight' || m.stage !== 'battle' || m.finalDuel || (m.startTeams || 0) <= 2 || this.aliveTeams().size !== 2) return
    const now = this.now()
    m.finalDuel = true
    const closing = now >= m.zoneStart
    const r = closing ? zoneRadiusAt(m, now) : (m.zoneFrom ?? BATTLE.zoneStartR)
    const left = closing ? m.zoneStart + m.zoneMs - now : Infinity
    m.zoneFrom = r
    m.zoneStart = now
    m.zoneMs = Math.max(1000, Math.min(BATTLE.finalZoneMs, left))
    if (this.phaseEnds - now > BATTLE.finalMs) {
      this.phaseEnds = now + BATTLE.finalMs
      m.stageMs = this.phaseEnds - m.stageStart
    }
    this.toMatchViewers('toast', { text: 'FINAL DUEL! The zone is closing fast!', kind: 'info' })
    this.phaseDirty = true
  }

  /** Once the zone is closing, outside it you take damage every second. */
  tickZone(now) {
    const m = this.match
    if (now < m.zoneStart) return
    const r = zoneRadiusAt(m, now)
    for (const e of this.aliveFighters()) {
      if (Math.hypot(e.x - ARENA.x, e.z - ARENA.z) <= r || now - e.lastZoneAt < BATTLE.zoneTickMs) continue
      e.lastZoneAt = now
      this.damage(e, BATTLE.zoneDamage, null, 'zone')
    }
  }

  // --- Mobs: the Brute ---------------------------------------------------------------------

  /**
   * `count` mobs of `kind` climb out of an unlucky block, after whoever opened it
   * (lightning instead if too many are out already).
   */
  spawnMobs(kind, count, ent, x, y, z) {
    const m = this.match
    const now = this.now()
    const stats = MOBS[kind]
    if (m.stage !== 'race' || m.mobs.length + count > MAX_MOBS) {
      this.unlucky(ent, 'lightning', x, y, z)
      return
    }
    let spawned = 0
    for (let k = 0; k < count; k += 1) {
      // Its own size, somewhere it fits: never born half inside a wall.
      const spot = freeSpot(m.world, x + 0.5 + (count > 1 ? (k - (count - 1) / 2) * 1.2 : 0), y, z + 0.5, stats.halfW, stats.height)
      if (!spot) continue
      const mob = { id: m.nextMob++, kind, hp: stats.hp, maxHp: stats.hp, body: createBody(spot.x, spot.y, spot.z, stats.halfW, stats.height), x: spot.x, y: spot.y, z: spot.z, yaw: ent.yaw + Math.PI, anim: 0, target: ent.eid, lastAttackAt: now - stats.attackMs + stats.firstSwingMs, bornAt: now }
      m.mobs.push(mob)
      this.toMatchViewers('mobSpawn', { id: mob.id, kind, x: spot.x, y: spot.y, z: spot.z })
      spawned += 1
    }
    // Nowhere big enough for one (a low tunnel): lightning instead.
    if (!spawned) this.unlucky(ent, 'lightning', x, y, z)
  }

  /** Mobs chase someone racing in their lane and hit when close; they leave after a while. */
  tickMobs(dt, now) {
    const m = this.match
    for (let i = m.mobs.length - 1; i >= 0; i -= 1) {
      const mob = m.mobs[i]
      const stats = MOBS[mob.kind]
      const b = mob.body
      const chaseable = (e) => e && e.alive && e.zone === 'match' && !e.finished && sameLane(b.x, b.z, e.x, e.z) && Math.hypot(e.x - b.x, e.z - b.z) < stats.sight
      let t = this.ents.get(mob.target)
      if (!chaseable(t)) {
        t = null
        let best = Infinity
        for (const e of this.aliveFighters()) {
          const d = Math.hypot(e.x - b.x, e.z - b.z)
          if (d < best && chaseable(e)) {
            best = d
            t = e
          }
        }
        mob.target = t ? t.eid : null
      }
      const input = { moveX: 0, moveZ: 0, jump: false, sprint: false, sneak: false, guard: false, autoJump: true }
      if (t) {
        const dx = t.x - b.x
        const dz = t.z - b.z
        const d = Math.hypot(dx, dz) || 1
        mob.yaw = Math.atan2(-dx, -dz)
        if (d > stats.reach * 0.6) {
          input.moveX = dx / d
          input.moveZ = dz / d
        }
        if (d < stats.reach && Math.abs(t.y - b.y) < 2 && now - mob.lastAttackAt >= stats.attackMs) {
          mob.lastAttackAt = now
          this.toMatchViewers('mobSwing', { id: mob.id })
          this.damage(t, stats.damage, null, mob.kind, (dx / d) * stats.knock, (dz / d) * stats.knock, 5)
        }
      }
      // Side by side, not melted into one: mobs step away from each other where they overlap.
      let awayX = 0
      let awayZ = 0
      for (const other of m.mobs) {
        if (other === mob) continue
        const ox = b.x - other.body.x
        const oz = b.z - other.body.z
        const min = b.hw + other.body.hw
        const od = Math.hypot(ox, oz)
        if (od >= min || Math.abs(b.y - other.body.y) > 1.5) continue
        const k = (min - od) / min
        awayX += od > 1e-3 ? (ox / od) * k : mob.id > other.id ? k : -k
        awayZ += od > 1e-3 ? (oz / od) * k : 0
      }
      if (awayX || awayZ) {
        input.moveX += awayX * 1.5
        input.moveZ += awayZ * 1.5
        const len = Math.hypot(input.moveX, input.moveZ)
        if (len > 1) {
          input.moveX /= len
          input.moveZ /= len
        }
      }
      // A block built into it (or anything else): out to the nearest spot it fits.
      if (boxBlocked(m.world, b.x, b.y, b.z, b.hw, b.h)) {
        const spot = freeSpot(m.world, b.x, b.y, b.z, b.hw, b.h)
        if (spot) {
          b.x = spot.x
          b.y = spot.y
          b.z = spot.z
        }
      }
      stepBody(m.world, b, input, dt, stats.speed, 1)
      mob.x = b.x
      mob.y = b.y
      mob.z = b.z
      mob.anim = input.moveX || input.moveZ ? 1 : 0
      if (m.stage !== 'race' || b.y < m.lavaY || now - mob.bornAt > stats.lifeMs) this.removeMob(i, null)
    }
  }

  /** A mob goes: beaten by `killer`, or just leaving. */
  removeMob(index, killer) {
    const m = this.match
    const mob = m.mobs.splice(index, 1)[0]
    if (killer) killer.mobs = (killer.mobs || 0) + 1
    this.toMatchViewers('mobGone', { id: mob.id, x: mob.x, y: mob.y, z: mob.z, killed: Boolean(killer) })
    if (killer?.cid) this.sendTo(killer.cid, 'toast', { text: `${MOBS[mob.kind].name} defeated!`, kind: 'success' })
  }

  /** A player's hit on a mob (checked like a hit on a player: cooldown, reach, same lane). */
  onAttackMob(ent, id) {
    if (!this.canAct(ent)) return
    const mob = this.match.mobs.find((mb) => mb.id === id)
    if (!mob || this.now() - ent.lastAttackAt < ATTACK_COOLDOWN_MS * 0.8 || !sameLane(ent.x, ent.z, mob.x, mob.z)) return
    const e = this.eye(ent)
    const { halfW, height } = MOBS[mob.kind]
    const nx = clamp(e.x, mob.x - halfW, mob.x + halfW)
    const ny = clamp(e.y, mob.y, mob.y + height)
    const nz = clamp(e.z, mob.z - halfW, mob.z + halfW)
    if (Math.hypot(nx - e.x, ny - e.y, nz - e.z) > MELEE_REACH + REACH_SLACK) return
    this.hitMob(ent, mob)
  }

  /** Hits a mob with what `ent` holds: it reels back a little; at 0 it's beaten. */
  hitMob(ent, mob) {
    const now = this.now()
    ent.lastAttackAt = now
    const item = ITEMS[this.heldItem(ent)] || ITEMS.fist
    let dmg = item.kind === 'sword' || item.kind === 'tool' ? item.dmg : 1
    if (ent.effects.strength > now) dmg += EFFECTS.strength.dmgAdd
    this.toZone('match', 'swing', { eid: ent.eid }, ent.cid)
    this.hurtMob(mob, dmg, ent, mob.x - ent.x, mob.z - ent.z, 3)
  }

  /** `dmg` to a mob from `ent` (a sword, an arrow), pushed along (dirX, dirZ); at 0 it's beaten. */
  hurtMob(mob, dmg, ent, dirX, dirZ, push) {
    const len = Math.hypot(dirX, dirZ) || 1
    mob.body.pushX += (dirX / len) * push
    mob.body.pushZ += (dirZ / len) * push
    mob.hp -= dmg
    this.toMatchViewers('mobHurt', { id: mob.id, by: ent?.eid ?? null, dmg })
    // Two hits in one moment (two arrows): the second finds it already gone - and must
    // not take another mob with it.
    const index = this.match.mobs.indexOf(mob)
    if (mob.hp <= 0 && index >= 0) this.removeMob(index, ent)
  }

  /** Where blocks can be broken or placed: your lane in the race, the arena in the battle. */
  canEdit(x, z) {
    const stage = this.match.stage
    if (stage === 'race') return laneAt(x + 0.5, z + 0.5) >= 0
    if (stage === 'battle') return Math.hypot(x + 0.5 - ARENA.x, z + 0.5 - ARENA.z) < ARENA_OUTER
    return false
  }

  timeUp() {
    this.match.timeUp = true
    const alive = this.aliveFighters()
    alive.sort((a, b) => b.hp - a.hp || b.kills - a.kills)
    this.endMatch(alive[0] || null)
  }

  /** Teams with someone still standing. */
  aliveTeams() {
    const teams = new Set()
    for (const e of this.ents.values()) if (e.zone === 'match' && e.alive) teams.add(e.team)
    return teams
  }

  aliveFighters() {
    return [...this.ents.values()].filter((e) => e.zone === 'match' && e.alive)
  }

  checkWin(lastDead = null) {
    if (this.phase !== 'fight' && this.phase !== 'cages') return
    const alive = this.aliveFighters()
    const battle = this.phase === 'fight' && this.match.stage === 'battle'
    if (!alive.some((e) => !e.bot)) {
      // Every real player is out (or gone): the bots don't play on by themselves. The
      // healthiest bot takes the round and everyone heads back for the next one.
      alive.sort((a, b) => b.hp - a.hp || b.kills - a.kills)
      this.endMatch(alive[0] || lastDead)
    } else if (battle && this.aliveTeams().size <= 1) {
      // One team (or one player) left in the battle. (Racing alone is fine.)
      this.endMatch(alive[0] || lastDead)
    }
  }

  endMatch(winner) {
    if (this.phase === 'ended') return
    const m = this.match
    if (m.fightStart) {
      this.track('round', {
        mode: m.mode,
        map: m.mapId,
        botLevel: m.botLevel,
        fighters: m.fighters,
        humans: m.humans,
        durationMs: this.now() - m.fightStart,
        reason: m.timeUp ? 'time' : 'last-standing',
        winnerBot: winner ? Boolean(winner.bot) : null,
        deaths: m.stats.deaths,
        byPlayer: m.stats.byPlayer,
        firstKillMs: m.stats.firstKillMs,
        lucky: m.stats.lucky,
        placed: m.stats.placed,
        lavaY: Math.round(m.lavaY * 10) / 10,
      })
    }
    this.setPhase('ended', ROUND.endMs)
    const teamSize = this.match.teamSize || 1
    const winTeam = winner ? winner.team : null
    // The whole winning team wins, fallen teammates included.
    for (const e of this.ents.values()) {
      if (winner && (e === winner || (teamSize > 1 && e.team === winTeam && (e.zone === 'match' || e.zone === 'spec')))) this.reward(e, 1)
    }
    // Anyone else still standing when time ran out: placed by health.
    const rest = this.aliveFighters()
      .filter((e) => e.team !== winTeam)
      .sort((a, b) => b.hp - a.hp)
    rest.forEach((e, i) => this.reward(e, i + 2))
    const label = teamSize > 1 && winner ? `${TEAMS[winTeam % TEAMS.length].name} Team` : winner?.name || 'Nobody'
    const msg = { eid: winner?.eid ?? 0, name: label, team: teamSize > 1 ? winTeam : -1 }
    this.toZone('match', 'win', msg)
    this.toZone('spec', 'win', msg)
    // Players in the lobby hear about it too.
    this.toZone('lobby', 'toast', { text: `${label} won the round!` })
  }

  backToLobby() {
    for (const ent of [...this.ents.values()]) {
      if (ent.bot) {
        this.ents.delete(ent.eid)
        continue
      }
      if (ent.zone === 'match' || ent.zone === 'spec') this.toLobby(ent)
    }
    this.match = null
    this.rosterDirty = true
    this.phase = 'waiting'
    this.maybeStartIntermission(ROUND.intermissionAfterMs)
    this.phaseDirty = true
  }

  /**
   * Calls the round off: the server's game loop kept failing on it (GameRoom.tick). No
   * results; everyone heads back to the lobby, where the next round starts as usual.
   */
  abortRound() {
    if (!this.match) return
    this.log('round called off: the game loop kept failing on it')
    for (const member of this.members.values()) this.sendTo(member.cid, 'toast', { text: 'Something went wrong with that round - back to the lobby!', kind: 'error' })
    this.backToLobby()
  }

  toLobby(ent, announce = true) {
    ent.zone = 'lobby'
    ent.alive = false
    ent.hp = ROUND.hp
    ent.maxHp = ROUND.hp
    ent.inv = new Array(HOTBAR).fill(null)
    ent.bag = new Array(BAG_SIZE).fill(null)
    ent.armor = noArmor()
    ent.effects = {}
    ent.dirty = true
    const s = this.lobby.spawn
    const a = this.random() * Math.PI * 2
    const r = this.random() * 3
    // Facing the lanes and the whole race ahead.
    this.teleport(ent, s.x + Math.cos(a) * r, s.y, s.z + Math.sin(a) * r, s.yaw ?? 0)
    if (announce && ent.cid) {
      this.sendTo(ent.cid, 'lobby', {})
      this.sendLobbyPops(ent)
      this.sendStars(ent)
    }
  }

  // --- Lucky stars in the lobby -------------------------------------------------------------

  /** The lobby's lucky stars, for someone arriving there. */
  sendStars(ent) {
    if (ent.cid) this.sendTo(ent.cid, 'stars', { list: [...this.stars.values()].map((s) => [s.id, s.x, s.y, s.z]) })
  }

  /**
   * While anyone waits in the lobby, gold stars sit about the village paths (STARS): a new
   * one every few seconds up to the most at once, picked up by running into it - up to
   * `perRound` a round each (past that you run straight through them, leaving them for
   * others). Nobody in the lobby: no stars.
   */
  tickStars(now) {
    const spots = this.lobby.starSpots
    if (!spots?.length) return
    let anyone = false
    for (const e of this.ents.values()) {
      if (e.zone !== 'lobby' || !e.cid) continue
      anyone = true
      if (!this.stars.size) break
      if (e.starRound !== this.match) {
        e.starRound = this.match
        e.stars = 0
      }
      if (e.stars >= STARS.perRound) continue
      for (const star of this.stars.values()) {
        if (Math.abs(e.y - star.y) > 1.6 || Math.hypot(e.x - star.x, e.z - star.z) > STARS.reach) continue
        this.stars.delete(star.id)
        e.stars += 1
        this.toZone('lobby', 'starGot', { id: star.id, by: e.eid })
        this.onStar(e.cid, e.stars, STARS.perRound)
        break
      }
    }
    if (!anyone) {
      this.stars.clear()
      return
    }
    if (this.stars.size >= STARS.max || now < this.starAt) return
    this.starAt = now + STARS.everyMs
    // Somewhere free: not on top of another star or of someone.
    for (let tries = 0; tries < 12; tries += 1) {
      const s = spots[Math.floor(this.starRandom() * spots.length)]
      let clear = true
      for (const o of this.stars.values()) if (Math.hypot(o.x - s.x, o.z - s.z) < 3) clear = false
      for (const e of this.ents.values()) if (e.zone === 'lobby' && Math.hypot(e.x - s.x, e.z - s.z) < 2.5) clear = false
      if (!clear) continue
      const star = { id: this.starSeq++, x: s.x, y: s.y, z: s.z }
      this.stars.set(star.id, star)
      this.toZone('lobby', 'star', { id: star.id, x: star.x, y: star.y, z: star.z })
      return
    }
  }

  // --- Lucky blocks in the lobby ----------------------------------------------------------

  /** Which of the lobby's lucky blocks are popped right now, for someone arriving there. */
  sendLobbyPops(ent) {
    if (ent.cid) this.sendTo(ent.cid, 'lobbyPops', { off: [...this.lobbyPops.values()].map((p) => [p.x, p.y, p.z]) })
  }

  /**
   * A lucky block in the lobby, popped while waiting for a round: no loot (there's nothing
   * to carry in the lobby), just the burst and sometimes a harmless surprise - and it's back
   * a few seconds later. Anything else in the lobby stays as it is.
   */
  popLobbyLucky(ent, x, y, z) {
    const now = this.now()
    const key = blockKey(x, y, z)
    if (this.lobbyPops.has(key) || !this.lobby.practice?.some((p) => p.x === x && p.y === y && p.z === z)) return
    if (now - (ent.popAt || 0) < LOBBY_POP.cooldownMs || !this.inReach(ent, x, y, z)) return
    ent.popAt = now
    this.lobby.world.set(x, y, z, B.AIR)
    this.lobbyPops.set(key, { x, y, z, at: now + LOBBY_POP.respawnMs })
    const roll = this.random()
    const fun = roll < 0.25 ? 'giant' : roll < 0.6 ? 'confetti' : null
    this.toZone('lobby', 'lobbyPop', { x, y, z, on: false, by: ent.eid, fun })
    if (fun === 'giant') this.toZone('lobby', 'giant', { eid: ent.eid, ms: LOBBY_POP.giantMs })
  }

  /** Popped lobby blocks come back - once nobody is standing where they go. */
  tickLobbyPops(now) {
    for (const [key, p] of this.lobbyPops) {
      if (now < p.at) continue
      const inTheWay = [...this.ents.values()].some((e) => e.zone === 'lobby' && Math.abs(e.x - (p.x + 0.5)) < 0.9 && Math.abs(e.z - (p.z + 0.5)) < 0.9 && e.y < p.y + 1 && e.y + 1.8 > p.y)
      if (inTheWay) {
        p.at = now + 1000
        continue
      }
      this.lobby.world.set(p.x, p.y, p.z, B.LUCKY)
      this.lobbyPops.delete(key)
      this.toZone('lobby', 'lobbyPop', { x: p.x, y: p.y, z: p.z, on: true })
    }
  }

  /** An analytics event; never lets a failing sink break the game. */
  track(type, data) {
    try {
      this.onAnalytics(type, data)
    } catch {
      // Analytics are best effort.
    }
  }

  /** A player's round is over: their cash, kills and (maybe) the win. */
  reward(ent, placement) {
    if (!ent.cid || ent.rewarded === this.match) return
    ent.rewarded = this.match
    const member = this.members.get(ent.cid)
    if (member) member.rounds += 1
    const m = this.match
    this.track('player_round', {
      mode: m.mode,
      map: m.mapId,
      placement,
      win: placement === 1,
      died: ent.diedHow || null,
      byPlayer: Boolean(ent.diedByPlayer),
      survivedMs: m.fightStart ? (ent.diedAt || this.now()) - m.fightStart : 0,
      kills: ent.kills,
      lucky: ent.lucky || 0,
      placed: ent.placed || 0,
      level: ent.level || 1,
    })
    this.onReward(ent.cid, {
      kills: ent.kills,
      lucky: ent.lucky || 0,
      placed: ent.placed || 0,
      placement,
      fighters: this.match.fighters,
      win: placement === 1,
      mode: this.match.mode,
      medal: ent.medal || null,
      raceMs: ent.raceMs || 0,
      mobs: ent.mobs || 0,
    })
  }

  // --- The fight ------------------------------------------------------------------------

  tickFight(dt, now) {
    const m = this.match
    m.lavaY = lavaHeight(now - m.fightStart, m.mode)
    // Real players can also leave a round without dying (back to the lobby, closing the
    // page): once none are left in it, it's over.
    if (!this.aliveFighters().some((e) => !e.bot)) {
      this.checkWin()
      if (this.phase !== 'fight') return
    }
    for (const ent of this.ents.values()) {
      if (ent.zone !== 'match' || !ent.alive) continue
      if (ent.bot) thinkBot(this, ent, dt, now)
      this.tickStatus(ent, now)
    }
    if (this.phase !== 'fight') return
    if (m.mobs.length) this.tickMobs(dt, now)
    if (m.stage === 'race') this.tickRace(now)
    else if (m.stage === 'battle') this.tickZone(now)
    this.tickProjectiles(dt, now)
    for (let i = m.tnts.length - 1; i >= 0; i -= 1) {
      if (now >= m.tnts[i].at) {
        const t = m.tnts.splice(i, 1)[0]
        this.explode(t.x, t.y, t.z, t.owner)
      }
    }
  }

  tickStatus(ent, now) {
    const m = this.match
    if (!ent.alive) return
    // Off the edge of the world.
    if (ent.y < -12 || ent.x < -8 || ent.z < -8 || ent.x > MATCH_SIZE.x + 8 || ent.z > MATCH_SIZE.z + 8) {
      this.damage(ent, 999, ent.lastHitBy && now - ent.lastHitBy.at < 10000 ? ent.lastHitBy.eid : null, 'void')
      return
    }
    // The sea, far under the course: fall in and you're out (a knock off counts as a kill).
    if (ent.y < m.lavaY - 0.1) {
      this.damage(ent, 999, ent.lastHitBy && now - ent.lastHitBy.at < 10000 ? ent.lastHitBy.eid : null, 'lava')
      return
    }
    const fx = ent.effects
    if (fx.burn > now && now - ent.lastBurnAt >= 1000) {
      ent.lastBurnAt = now
      this.damage(ent, 1, fx.burnBy || null, 'burn')
      if (!ent.alive) return
    }
    // Healing: a regen effect, the full Lucky armor set, or slowly on your own once
    // you've been out of a fight.
    const regen = fx.regen > now
    const lucky = fullSet(ent.armor) === 'lucky'
    const interval = regen ? 600 : lucky ? ARMOR.luckySetRegenMs : NATURAL_REGEN_MS
    if (ent.hp < ent.maxHp && (regen || lucky || now - ent.lastHurtAt > REGEN_DELAY_MS) && now - ent.lastRegenAt >= interval) {
      ent.lastRegenAt = now
      ent.hp = Math.min(ent.maxHp, ent.hp + 1)
      ent.dirty = true
    }
    for (const k of Object.keys(fx)) {
      if (k !== 'burnBy' && fx[k] && fx[k] <= now) {
        delete fx[k]
        ent.dirty = true
      }
    }
  }

  eye(ent) {
    return { x: ent.x, y: ent.y + PLAYER.eye, z: ent.z }
  }

  heldItem(ent) {
    return ent.inv[ent.sel]?.id || 'fist'
  }

  inReach(ent, x, y, z, reach = REACH + REACH_SLACK) {
    const e = this.eye(ent)
    // Nothing in another lane is in reach: the wall between lanes goes all the way up.
    if (!sameLane(ent.x, ent.z, x + 0.5, z + 0.5)) return false
    return Math.hypot(x + 0.5 - e.x, y + 0.5 - e.y, z + 0.5 - e.z) <= reach + 0.9
  }

  canAct(ent) {
    return this.match && ent.zone === 'match' && ent.alive && this.phase === 'fight'
  }

  onBreak(ent, x, y, z) {
    if (ent.zone === 'lobby') return this.popLobbyLucky(ent, x, y, z)
    const m = this.match
    if (!this.canAct(ent)) return this.reject(ent, x, y, z)
    const id = m.world.get(x, y, z)
    const def = BLOCKS[id]
    if (!def || id === B.AIR || !Number.isFinite(def.hard) || !this.canEdit(x, z) || !this.inReach(ent, x, y, z)) return this.reject(ent, x, y, z)
    const need = breakSeconds(def.hard, this.heldItem(ent)) * 1000
    const dig = ent.dig
    if (need > 60 && (!dig || dig.key !== blockKey(x, y, z) || this.now() - dig.at < need * 0.7 - 150)) return this.reject(ent, x, y, z)
    ent.dig = null
    this.breakBlock(ent, x, y, z)
  }

  /** Breaks a block for `ent` (already checked) and hands out what it gives. */
  breakBlock(ent, x, y, z) {
    const m = this.match
    const id = m.world.get(x, y, z)
    const def = BLOCKS[id]
    this.setBlock(x, y, z, B.AIR)
    // A flower on top goes with it.
    if (BLOCKS[m.world.get(x, y + 1, z)]?.render === 'cross') this.setBlock(x, y + 1, z, B.AIR)
    if (isLucky(id)) {
      this.openLucky(ent, x, y, z, def.lucky === 2)
      return
    }
    if (id === B.TNT) {
      this.primeTnt(x, y, z, ent.eid, 600)
      return
    }
    if (def.drop) {
      this.give(ent, def.drop, 1)
      ent.dirty = true
    }
  }

  openLucky(ent, x, y, z, rare) {
    const mode = MODES[this.match.mode]
    ent.lucky = (ent.lucky || 0) + 1
    this.match.stats.lucky += 1
    const got = []
    let text = ''
    let bad = null
    let fun = null
    for (let r = 0; r < mode.rolls; r += 1) {
      const entry = rollLucky(this.random, rare)
      if (!text) text = entry.text
      if (entry.bad) {
        bad = entry.bad
        this.unlucky(ent, entry.bad, x, y, z)
      } else if (entry.fun) {
        fun = entry.fun
        this.funSurprise(ent, entry.fun)
      } else {
        for (const [item, n] of entry.give) {
          this.give(ent, item, n)
          got.push([item, n])
        }
      }
    }
    this.give(ent, 'wool', LUCKY_BONUS_BLOCKS)
    got.push(['wool', LUCKY_BONUS_BLOCKS])
    // ...and maybe mobs climb out after you (in the race, from the ordinary blocks).
    if (this.match.stage === 'race' && !rare && !bad && this.random() < MOB_FROM_BLOCK.chance) {
      const spiders = this.random() < MOB_FROM_BLOCK.spiders
      this.spawnMobs(spiders ? 'spider' : 'brute', spiders ? 2 : 1, ent, x, y, z)
      if (ent.cid) this.sendTo(ent.cid, 'toast', { text: spiders ? 'Spiders! Fight them off!' : 'Uh oh... a Brute!', kind: 'error' })
    }
    ent.dirty = true
    if (ent.cid) this.sendTo(ent.cid, 'loot', { x, y, z, text, items: got, rare, bad, fun })
    this.toMatchViewers('pop', { x, y, z, rare, bad: Boolean(bad) })
  }

  /**
   * A fun surprise (FUN): 'rocket' - a big push on down your lane; 'giant' - a few seconds
   * twice as big (everyone sees it); 'gel' - the floor ahead of you in your lane turns to
   * bounce gel.
   */
  funSurprise(ent, kind) {
    const now = this.now()
    if (kind === 'rocket') {
      // Down the lane towards the finish (in the arena: the way you face).
      const race = laneAt(ent.x, ent.z) >= 0
      const fx = race ? 0 : -Math.sin(ent.yaw)
      const fz = race ? 1 : -Math.cos(ent.yaw)
      this.knock(ent, fx * FUN.rocketForward, FUN.rocketUp, fz * FUN.rocketForward)
      ent.tpGrace = Math.max(ent.tpGrace, now + FUN.rocketGraceMs)
    } else if (kind === 'giant') {
      ent.effects.giant = now + FUN.giantMs
      ent.dirty = true
      this.toMatchViewers('giant', { eid: ent.eid, ms: FUN.giantMs })
    } else if (kind === 'gel') {
      const lane = laneAt(ent.x, ent.z)
      if (lane < 0) return
      const x0 = laneX0(lane) + 1
      const z0 = Math.floor(ent.z)
      const w = this.match.world
      for (let z = z0; z < z0 + FUN.gelRows; z += 1) {
        for (let x = x0; x < x0 + LANE_W; x += 1) {
          const id = w.get(x, TRACK_Y, z)
          // Only plain lane floor (not the checkpoint strips, pads or gaps).
          if (BLOCKS[id]?.name?.endsWith(' Lane')) this.setBlock(x, TRACK_Y, z, B.GEL)
        }
      }
    }
  }

  unlucky(ent, kind, x, y, z) {
    if (kind === 'tnt') {
      this.toMatchViewers('tnt', { x, y, z, fuse: 1700 })
      this.match.tnts.push({ x: x + 0.5, y: y + 0.5, z: z + 0.5, at: this.now() + 1700, owner: null })
    } else if (kind === 'lightning') {
      this.toMatchViewers('bolt', { x: ent.x, y: ent.y, z: ent.z })
      this.damage(ent, 5, null, 'lightning')
      if (ent.alive) {
        ent.effects.burn = this.now() + 2000
      }
    } else if (kind === 'brute') {
      this.spawnMobs('brute', 1, ent, x, y, z)
    } else if (kind === 'spiders') {
      this.spawnMobs('spider', 2, ent, x, y, z)
    } else if (kind === 'launch') {
      const a = this.random() * Math.PI * 2
      this.knock(ent, Math.cos(a) * 3, 15, Math.sin(a) * 3)
    }
  }

  onPlace(ent, x, y, z) {
    if (!this.canAct(ent)) return this.reject(ent, x, y, z)
    const slot = ent.inv[ent.sel]
    const item = slot && ITEMS[slot.id]
    if (!item || (item.kind !== 'block' && item.kind !== 'tnt') || !this.canEdit(x, z) || !this.inReach(ent, x, y, z)) return this.reject(ent, x, y, z)
    if (!this.placeBlock(ent, x, y, z)) this.reject(ent, x, y, z)
  }

  /** Can a block go in cell (x, y, z)? */
  canPlaceAt(x, y, z) {
    const w = this.match.world
    if (x < 0 || z < 0 || y < 1 || x >= w.sx || z >= w.sz || y >= w.sy - 1) return false
    const here = w.get(x, y, z)
    if (here !== B.AIR && BLOCKS[here].render !== 'cross') return false
    const touching =
      w.isSolid(x + 1, y, z) || w.isSolid(x - 1, y, z) || w.isSolid(x, y + 1, z) || w.isSolid(x, y - 1, z) || w.isSolid(x, y, z + 1) || w.isSolid(x, y, z - 1)
    if (!touching) return false
    for (const e of this.ents.values()) {
      if (e.zone === 'match' && e.alive && cellOverlapsBody(x, y, z, e.x, e.y, e.z, PLAYER.halfW - 0.05, PLAYER.height - 0.05)) return false
    }
    return !this.cellHasMob(x, y, z)
  }

  /** Is a mob standing in block cell (x, y, z)? (Nothing is built into one.) */
  cellHasMob(x, y, z) {
    for (const mob of this.match.mobs || []) {
      if (cellOverlapsBody(x, y, z, mob.body.x, mob.body.y, mob.body.z, mob.body.hw - 0.05, mob.body.h - 0.05)) return true
    }
    return false
  }

  placeBlock(ent, x, y, z) {
    const slot = ent.inv[ent.sel]
    const item = slot && ITEMS[slot.id]
    if (!item || !this.canPlaceAt(x, y, z)) return false
    this.take(ent, ent.sel, 1)
    if (item.kind === 'tnt') {
      this.setBlock(x, y, z, B.TNT)
      this.primeTnt(x, y, z, ent.eid, TNT.fuseMs)
    } else {
      this.setBlock(x, y, z, item.block)
    }
    ent.placed = (ent.placed || 0) + 1
    this.match.stats.placed += 1
    // Others see your arm swing as you build.
    this.toWatchers(ent, 'swing', { eid: ent.eid })
    return true
  }

  primeTnt(x, y, z, owner, fuse) {
    const m = this.match
    if (m.tnts.some((t) => Math.floor(t.x) === x && Math.floor(t.y) === y && Math.floor(t.z) === z)) return
    m.tnts.push({ x: x + 0.5, y: y + 0.5, z: z + 0.5, at: this.now() + fuse, owner })
    this.toMatchViewers('tnt', { x, y, z, fuse })
  }

  explode(cx, cy, cz, owner) {
    const m = this.match
    const r = TNT.radius
    const R = Math.ceil(r)
    for (let x = Math.floor(cx) - R; x <= Math.floor(cx) + R; x += 1) {
      for (let y = Math.floor(cy) - R; y <= Math.floor(cy) + R; y += 1) {
        for (let z = Math.floor(cz) - R; z <= Math.floor(cz) + R; z += 1) {
          const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy, z + 0.5 - cz)
          if (d > r + (this.random() - 0.5) * 0.8) continue
          const id = m.world.get(x, y, z)
          if (id === B.AIR) continue
          const def = BLOCKS[id]
          if (!Number.isFinite(def.hard) || def.hard >= 2.4) continue
          // Only what could be broken by hand right now, and in the race only in the TNT's lane.
          if (!this.canEdit(x, z) || !sameLane(cx, cz, x + 0.5, z + 0.5)) continue
          if (id === B.TNT && !(Math.floor(cx) === x && Math.floor(cy) === y && Math.floor(cz) === z)) {
            this.primeTnt(x, y, z, owner, 350 + this.random() * 300)
            continue
          }
          this.setBlock(x, y, z, B.AIR)
        }
      }
    }
    this.toMatchViewers('boom', { x: cx, y: cy, z: cz, r })
    for (const e of this.ents.values()) {
      if (e.zone !== 'match' || !e.alive || !sameLane(cx, cz, e.x, e.z)) continue
      const dx = e.x - cx
      const dy = e.y + 0.9 - cy
      const dz = e.z - cz
      const d = Math.hypot(dx, dy, dz)
      if (d > r + 1.5) continue
      const f = 1 - d / (r + 1.5)
      const len = Math.hypot(dx, dz) || 1
      this.damage(e, Math.max(1, Math.round(TNT.damage * f)), owner, 'tnt', (dx / len) * TNT.knock * f, (dz / len) * TNT.knock * f, 6 + 6 * f)
    }
  }

  onAttack(ent, targetEid) {
    if (!this.canAct(ent) || this.match.stage !== 'battle') return
    const target = this.ents.get(targetEid)
    if (!target || target === ent || target.zone !== 'match' || !target.alive || target.team === ent.team) return
    if (!sameLane(ent.x, ent.z, target.x, target.z)) return
    const now = this.now()
    if (now - ent.lastAttackAt < ATTACK_COOLDOWN_MS * 0.8) return
    const e = this.eye(ent)
    // Distance from your eye to the nearest point of their box.
    const nx = clamp(e.x, target.x - PLAYER.halfW, target.x + PLAYER.halfW)
    const ny = clamp(e.y, target.y, target.y + PLAYER.height)
    const nz = clamp(e.z, target.z - PLAYER.halfW, target.z + PLAYER.halfW)
    if (Math.hypot(nx - e.x, ny - e.y, nz - e.z) > MELEE_REACH + REACH_SLACK) return
    this.melee(ent, target)
  }

  melee(ent, target) {
    const now = this.now()
    ent.lastAttackAt = now
    const item = ITEMS[this.heldItem(ent)] || ITEMS.fist
    let dmg = item.kind === 'sword' || item.kind === 'tool' ? item.dmg : 1
    if (ent.effects.strength > now) dmg += EFFECTS.strength.dmgAdd
    if (ent.bot) dmg = Math.max(1, Math.round(dmg * (BOT_LEVELS[this.match.botLevel]?.damage ?? 0.8)))
    const dx = target.x - ent.x
    const dz = target.z - ent.z
    const len = Math.hypot(dx, dz) || 1
    const sprintBonus = ent.anim === 2 ? 1.4 : 1
    if (item.burn) {
      target.effects.burn = now + item.burn * 1000
      target.effects.burnBy = ent.eid
    }
    this.toZone('match', 'swing', { eid: ent.eid }, ent.cid)
    this.damage(target, dmg, ent.eid, 'melee', (dx / len) * 7.3 * sprintBonus, (dz / len) * 7.3 * sprintBonus, 6.6)
  }

  onUse(ent, p) {
    if (!this.canAct(ent)) return
    const slot = ent.inv[ent.sel]
    if (!slot) return
    const dir = Array.isArray(p.dir) ? p.dir.map((v) => num(v)) : [-Math.sin(ent.yaw), 0, -Math.cos(ent.yaw)]
    this.useItem(ent, ent.sel, dir, clamp(num(p.charge, 1), 0, 1))
  }

  /** Uses the item in `slot`: eat, drink, shoot, throw. Returns true if something happened. */
  useItem(ent, slotIndex, dir, charge = 1) {
    const now = this.now()
    const slot = ent.inv[slotIndex]
    const item = slot && ITEMS[slot.id]
    if (!item) return false
    const gap = item.kind === 'bow' ? 320 : 220
    if (now - ent.lastUseAt < gap) return false
    ent.lastUseAt = now
    switch (item.kind) {
      case 'food':
        ent.hp = Math.min(ent.maxHp, ent.hp + item.heal)
        if (item.regen) ent.effects.regen = now + item.regen * 1000
        break
      case 'potion':
        if (item.heal) ent.hp = Math.min(ent.maxHp, ent.hp + item.heal)
        if (item.effect) ent.effects[item.effect] = now + item.dur * 1000
        break
      case 'heart':
        ent.maxHp = Math.min(40, ent.maxHp + item.maxHp)
        ent.hp = Math.min(ent.maxHp, ent.hp + item.maxHp)
        break
      case 'bow': {
        const c = Math.max(0.25, charge)
        this.shoot(ent, 'arrow', dir, PROJECTILES.arrow.speed * (0.45 + 0.55 * c), Math.round(2 + (item.dmg - 2) * c), 4 * c)
        break
      }
      case 'throw':
        if (item.bridge) {
          const p = this.shoot(ent, 'bridge', dir, PROJECTILES.bridge.speed, 0, 0)
          if (!p) return false
          // The bridge goes at the level you stand on, three wide, along the throw.
          const h = Math.hypot(p.vx, p.vz) || 1
          p.bridgeY = Math.floor(ent.y - 0.01)
          p.bridgeBlock = item.block
          p.sideX = -p.vz / h
          p.sideZ = p.vx / h
          p.built = 0
          p.lastCell = -1
        } else {
          this.shoot(ent, slot.id === 'pearl' ? 'pearl' : 'snowball', dir, PROJECTILES[slot.id === 'pearl' ? 'pearl' : 'snowball'].speed, item.dmg, item.knock || 0)
        }
        break
      case 'build':
        if (!this.buildItem(ent, item)) return false
        break
      default:
        return false
    }
    this.take(ent, slotIndex, 1)
    ent.dirty = true
    if (ent.cid) this.sendTo(ent.cid, 'used', { item: slot.id })
    // Others see you eat, drink or throw.
    this.toWatchers(ent, 'act', { eid: ent.eid, kind: item.kind, item: slot.id })
    return true
  }

  /** Sends to everyone who can see `ent` in the round (players and spectators), but not `ent`. */
  toWatchers(ent, type, payload) {
    this.toZone('match', type, payload, ent.cid)
    this.toZone('spec', type, payload, ent.cid)
  }

  // --- Projectiles ----------------------------------------------------------------------

  shoot(ent, kind, dir, speed, dmg, knock) {
    const m = this.match
    if (m.projs.length > 64) return null
    const len = Math.hypot(dir[0], dir[1], dir[2]) || 1
    const e = this.eye(ent)
    const p = {
      id: m.nextProj++,
      kind,
      owner: ent.eid,
      x: e.x + (dir[0] / len) * 0.4,
      y: e.y - 0.1 + (dir[1] / len) * 0.4,
      z: e.z + (dir[2] / len) * 0.4,
      vx: (dir[0] / len) * speed,
      vy: (dir[1] / len) * speed,
      vz: (dir[2] / len) * speed,
      age: 0,
      dmg,
      knock,
    }
    m.projs.push(p)
    this.toMatchViewers('proj', { id: p.id, kind, owner: p.owner, x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz })
    return p
  }

  /**
   * The Bridge Orb's bridge: under each stretch of its flight, the cell at the thrower's
   * level and one either side - in their lane (or the arena), never inside anyone.
   */
  bridgeUnder(p, sx, sz) {
    const owner = this.ents.get(p.owner)
    const steps = Math.max(1, Math.ceil(Math.hypot(sx, sz) / 0.5))
    for (let k = 0; k <= steps && p.built < BUILD.bridgeMax; k += 1) {
      const cx = Math.floor(p.x + (sx * k) / steps)
      const cz = Math.floor(p.z + (sz * k) / steps)
      const cell = cx * 4096 + cz
      if (cell === p.lastCell) continue
      p.lastCell = cell
      p.built += 1
      for (const side of [0, -1, 1]) {
        const x = Math.floor(cx + 0.5 + p.sideX * side)
        const z = Math.floor(cz + 0.5 + p.sideZ * side)
        if (owner && !sameLane(owner.x, owner.z, x + 0.5, z + 0.5)) continue
        this.buildCell(x, p.bridgeY, z, p.bridgeBlock)
      }
    }
  }

  /** Puts `id` in an empty cell someone may build in (no neighbour needed), not inside anyone. */
  buildCell(x, y, z, id) {
    const w = this.match.world
    if (!this.canEdit(x, z) || !w.inBounds(x, y, z) || y < 1 || y >= w.sy - 1) return false
    const here = w.get(x, y, z)
    if (here !== B.AIR && BLOCKS[here].render !== 'cross') return false
    for (const e of this.ents.values()) {
      if (e.zone === 'match' && e.alive && cellOverlapsBody(x, y, z, e.x, e.y, e.z, PLAYER.halfW - 0.05, PLAYER.height - 0.05)) return false
    }
    if (this.cellHasMob(x, y, z)) return false
    this.setBlock(x, y, z, id)
    this.match.stats.placed += 1
    return true
  }

  /**
   * One-tap building (`item.build`): 'wall' - a wall three wide and three high a couple
   * of blocks in front of you, square to the way you face; 'tower' - lifts you on a
   * column with a small platform and a low rim on top. Returns whether anything was built
   * (only then is the item used up).
   */
  buildItem(ent, item) {
    const id = item.block
    const feet = Math.floor(ent.y + 0.01)
    let built = 0
    if (item.build === 'wall') {
      const fx = -Math.sin(ent.yaw)
      const fz = -Math.cos(ent.yaw)
      const ax = Math.abs(fx) > Math.abs(fz) ? Math.sign(fx) : 0
      const az = ax ? 0 : Math.sign(fz) || -1
      const cx = Math.floor(ent.x + ax * BUILD.wallAhead)
      const cz = Math.floor(ent.z + az * BUILD.wallAhead)
      const half = Math.floor(BUILD.wallWide / 2)
      for (let h = 0; h < BUILD.wallHigh; h += 1) {
        for (let k = -half; k <= half; k += 1) {
          const x = cx + (ax ? 0 : k)
          const z = cz + (ax ? k : 0)
          if (!sameLane(ent.x, ent.z, x + 0.5, z + 0.5)) continue
          if (this.buildCell(x, feet + h, z, id)) built += 1
        }
      }
    } else if (item.build === 'tower') {
      const x = Math.floor(ent.x)
      const z = Math.floor(ent.z)
      const w = this.match.world
      if (!this.canEdit(x, z)) return false
      // As tall as the space above allows (room for you on top), at least two.
      let high = 0
      while (high < BUILD.towerHigh && !w.isSolid(x, feet + high + 2, z) && !w.isSolid(x, feet + high + 1, z)) high += 1
      if (high < 2) return false
      this.teleport(ent, x + 0.5, feet + high, z + 0.5)
      for (let h = 0; h < high; h += 1) if (this.buildCell(x, feet + h, z, id)) built += 1
      for (let dx = -1; dx <= 1; dx += 1) {
        for (let dz = -1; dz <= 1; dz += 1) {
          if (!dx && !dz) continue
          if (!sameLane(ent.x, ent.z, x + dx + 0.5, z + dz + 0.5)) continue
          if (this.buildCell(x + dx, feet + high - 1, z + dz, id)) built += 1
          if (this.buildCell(x + dx, feet + high, z + dz, id)) built += 1
        }
      }
    }
    if (built) this.toWatchers(ent, 'swing', { eid: ent.eid })
    return built > 0
  }

  tickProjectiles(dt) {
    const m = this.match
    for (let i = m.projs.length - 1; i >= 0; i -= 1) {
      const p = m.projs[i]
      const spec = PROJECTILES[p.kind]
      p.age += dt
      p.vy -= spec.gravity * dt
      const sx = p.vx * dt
      const sy = p.vy * dt
      const sz = p.vz * dt
      const segLen = Math.hypot(sx, sy, sz)
      if (p.kind === 'bridge') this.bridgeUnder(p, sx, sz)
      let best = null
      const hit = raycastVoxels(m.world, p.x, p.y, p.z, sx, sy, sz, segLen, isSolidBlock)
      if (hit) best = { t: hit.dist, block: hit }
      const s = spec.size / 2
      for (const e of this.ents.values()) {
        if (p.kind === 'bridge' || e.zone !== 'match' || !e.alive || e.eid === p.owner) continue
        const t = rayBox(
          p.x, p.y, p.z, sx / segLen, sy / segLen, sz / segLen,
          e.x - PLAYER.halfW - s, e.y - s, e.z - PLAYER.halfW - s,
          e.x + PLAYER.halfW + s, e.y + PLAYER.height + s, e.z + PLAYER.halfW + s,
        )
        if (t >= 0 && t <= segLen && (!best || t < best.t)) best = { t, ent: e }
      }
      // Mobs too (an arrow in the race), at their own size - in the shooter's lane, as for a sword.
      const shooter = p.dmg > 0 && p.kind !== 'bridge' && p.kind !== 'pearl' ? this.ents.get(p.owner) : null
      if (shooter) {
        for (const mob of m.mobs) {
          if (!sameLane(shooter.x, shooter.z, mob.x, mob.z)) continue
          const { halfW, height } = MOBS[mob.kind]
          const t = rayBox(
            p.x, p.y, p.z, sx / segLen, sy / segLen, sz / segLen,
            mob.x - halfW - s, mob.y - s, mob.z - halfW - s,
            mob.x + halfW + s, mob.y + height + s, mob.z + halfW + s,
          )
          if (t >= 0 && t <= segLen && (!best || t < best.t)) best = { t, mob }
        }
      }
      if (best || p.age > spec.life || p.y < -10) {
        const t = best ? best.t : segLen
        const hx = p.x + (sx / (segLen || 1)) * t
        const hy = p.y + (sy / (segLen || 1)) * t
        const hz = p.z + (sz / (segLen || 1)) * t
        m.projs.splice(i, 1)
        this.toMatchViewers('projEnd', { id: p.id, x: hx, y: hy, z: hz })
        const owner = this.ents.get(p.owner)
        if (best?.ent) {
          const len = Math.hypot(p.vx, p.vz) || 1
          const k = p.knock + 2.5
          this.damage(best.ent, p.dmg, p.owner, p.kind, (p.vx / len) * k, (p.vz / len) * k, p.knock ? 5.5 : 3)
        }
        if (best?.mob && m.mobs.includes(best.mob)) this.hurtMob(best.mob, p.dmg, owner, p.vx, p.vz, 2 + p.knock)
        if (p.kind === 'pearl' && owner?.alive && owner.zone === 'match' && (best || p.age > spec.life)) {
          let tx = hx
          let ty = hy
          let tz = hz
          if (best?.block) {
            const b = best.block
            tx = b.x + 0.5 + b.nx * 0.8
            tz = b.z + 0.5 + b.nz * 0.8
            ty = b.ny === 1 ? b.y + 1 : b.ny === -1 ? b.y - 2 : b.y
          }
          if (best || ty > -5) {
            this.teleport(owner, clamp(tx, 0.5, MATCH_SIZE.x - 0.5), ty, clamp(tz, 0.5, MATCH_SIZE.z - 0.5))
            this.damage(owner, 2, null, 'pearl')
          }
        }
        continue
      }
      p.x += sx
      p.y += sy
      p.z += sz
    }
  }

  // --- Health ---------------------------------------------------------------------------

  damage(target, amount, byEid, how, kx = 0, kz = 0, ky = 0) {
    if (!target.alive || this.phase !== 'fight') return
    const battle = this.match.stage === 'battle'
    // Before the battle nobody can hurt anybody else (a fall is still a fall).
    if (!battle && byEid && byEid !== target.eid) {
      if (how !== 'void' && how !== 'lava') return
      byEid = null
    }
    // No friendly fire: teammates' swords, arrows and TNT don't hurt (or push) you.
    const attacker = byEid ? this.ents.get(byEid) : null
    if (attacker && attacker !== target && attacker.zone === 'match' && attacker.team === target.team) return
    const now = this.now()
    // Armor takes its share off hits (never all of one).
    if (ARMOR.blocks.includes(how)) amount = Math.max(1, Math.round(amount * (1 - armorPoints(target.armor) * ARMOR.perPoint)))
    target.hp -= amount
    target.lastHurtAt = now
    target.dirty = true
    if (byEid && byEid !== target.eid) target.lastHitBy = { eid: byEid, at: now }
    this.toZone('match', 'hurt', { eid: target.eid, by: byEid || 0, how, dmg: amount })
    this.toZone('spec', 'hurt', { eid: target.eid, by: byEid || 0, how, dmg: amount })
    if (kx || kz || ky) this.knock(target, kx, ky, kz)
    if (target.hp <= 0) {
      if (!battle) return this.respawn(target)
      const killer = byEid || (target.lastHitBy && now - target.lastHitBy.at < 10000 ? target.lastHitBy.eid : null)
      this.kill(target, killer, how)
    }
  }

  knock(target, x, y, z) {
    if (target.bot && target.body) {
      target.body.pushX += x
      target.body.pushZ += z
      target.body.vy = Math.max(target.body.vy, y)
      target.body.onGround = false
    } else if (target.cid) {
      this.sendTo(target.cid, 'kb', { x, y, z })
      target.tpGrace = Math.max(target.tpGrace, this.now() + 700)
    }
  }

  kill(target, killerEid, how) {
    if (!target.alive) return
    target.alive = false
    target.hp = 0
    target.dirty = true
    const placement = this.aliveFighters().length + 1
    const killer = killerEid && killerEid !== target.eid ? this.ents.get(killerEid) : null
    const st = this.match?.stats
    if (st && how !== 'left') {
      // Falling into the lava sea isn't the lava catching you: told apart for balance.
      const cause = how === 'lava' && this.match.lavaY < ISLAND_TOP - 2 ? 'fell' : how
      st.deaths[cause] = (st.deaths[cause] || 0) + 1
      if (killer) {
        st.byPlayer += 1
        if (!st.firstKillMs && this.match.fightStart) st.firstKillMs = this.now() - this.match.fightStart
      }
    }
    target.diedHow = how === 'lava' && this.match && this.match.lavaY < ISLAND_TOP - 2 ? 'fell' : how
    target.diedByPlayer = Boolean(killer)
    target.diedAt = this.now()
    if (killer && killer.zone === 'match') {
      killer.kills += 1
      killer.dirty = true
      if (killer.cid) this.sendTo(killer.cid, 'killed', { name: target.name })
    }
    this.toZone('match', 'feed', { k: killer?.name || '', v: target.name, how })
    this.toZone('spec', 'feed', { k: killer?.name || '', v: target.name, how })
    this.rosterDirty = true
    this.phaseDirty = true
    // Teams: you place when your whole team is out (and win if they win).
    const teamSize = this.match?.teamSize || 1
    const teamAlive = teamSize > 1 && this.aliveFighters().some((e) => e.team === target.team)
    const teamPlace = this.aliveTeams().size + 1
    if (target.cid) {
      if (how !== 'left') {
        target.zone = 'spec'
        this.sendTo(target.cid, 'dead', { by: killer?.name || '', how, placement: teamSize > 1 ? (teamAlive ? 0 : teamPlace) : placement })
      }
      if (teamAlive) target.pendingReward = true
      else this.reward(target, teamSize > 1 ? teamPlace : placement)
    } else if (target.bot) {
      target.zone = 'match'
    }
    if (teamSize > 1 && !teamAlive) {
      for (const e of this.ents.values()) {
        if (e.pendingReward && e.team === target.team) {
          e.pendingReward = false
          this.reward(e, teamPlace)
        }
      }
    }
    this.maybeFinalDuel()
    this.checkWin(target)
  }

  // --- Inventory --------------------------------------------------------------------------

  /**
   * Puts on armor - a piece, or every piece of a set - in each slot where it beats what's
   * worn (anything worse is left behind). Returns how many pieces went on.
   */
  equip(ent, id) {
    const item = ITEMS[id]
    let on = 0
    for (const pid of item.set || [id]) {
      const piece = ITEMS[pid]
      const worn = ITEMS[ent.armor[piece.slot]]
      if (worn && worn.armor >= piece.armor) continue
      ent.armor[piece.slot] = pid
      on += 1
    }
    if (on) {
      ent.dirty = true
      this.rosterDirty = true
    }
    return on
  }

  /** Adds `n` of `id` to the hotbar (stacking first; armor is worn instead). Returns how many didn't fit. */
  give(ent, id, n) {
    const item = ITEMS[id]
    if (!item) return n
    if (item.kind === 'armor') return this.equip(ent, id) ? 0 : n
    const max = item.stack || 1
    if (!ent.bag) ent.bag = new Array(BAG_SIZE).fill(null)
    // Onto stacks of it first (hotbar, then bag), then into empty slots, hotbar first.
    for (const list of [ent.inv, ent.bag]) {
      for (const slot of list) {
        if (n <= 0) break
        if (slot && slot.id === id && slot.n < max) {
          const add = Math.min(max - slot.n, n)
          slot.n += add
          n -= add
        }
      }
    }
    for (const list of [ent.inv, ent.bag]) {
      for (let i = 0; i < list.length && n > 0; i += 1) {
        if (!list[i]) {
          const add = Math.min(max, n)
          list[i] = { id, n: add }
          n -= add
        }
      }
    }
    // Swap a worse sword for a better one when the hotbar is full.
    if (n > 0 && item.kind === 'sword') {
      const worst = ent.inv.findIndex((s) => s && ITEMS[s.id].kind === 'sword' && ITEMS[s.id].dmg < item.dmg)
      if (worst >= 0) {
        ent.inv[worst] = { id, n: 1 }
        n = 0
      }
    }
    ent.dirty = true
    return n
  }

  /**
   * Moves what's in slot `from` to slot `to` (0-8 the hotbar, 9-35 the bag): onto a stack
   * of the same thing as far as it fits, else the two swap.
   */
  invMove(ent, from, to) {
    const total = HOTBAR + BAG_SIZE
    if (from === to || from < 0 || to < 0 || from >= total || to >= total) return false
    if (!ent.bag) ent.bag = new Array(BAG_SIZE).fill(null)
    const list = (i) => (i < HOTBAR ? ent.inv : ent.bag)
    const at = (i) => (i < HOTBAR ? i : i - HOTBAR)
    const a = list(from)[at(from)]
    const b = list(to)[at(to)]
    if (!a) return false
    const max = ITEMS[a.id]?.stack || 1
    if (b && b.id === a.id && b.n < max) {
      const add = Math.min(max - b.n, a.n)
      b.n += add
      a.n -= add
      if (a.n <= 0) list(from)[at(from)] = null
    } else {
      list(to)[at(to)] = a
      list(from)[at(from)] = b
    }
    ent.dirty = true
    return true
  }

  take(ent, slotIndex, n) {
    const slot = ent.inv[slotIndex]
    if (!slot) return
    slot.n -= n
    if (slot.n <= 0) ent.inv[slotIndex] = null
    ent.dirty = true
  }

  // --- World ------------------------------------------------------------------------------

  setBlock(x, y, z, id) {
    const m = this.match
    if (!m.world.set(x, y, z, id)) return
    m.edits.set(blockKey(x, y, z), id)
    m.pending.push(x, y, z, id)
  }

  /** The client guessed wrong: put its copy of the block back. */
  reject(ent, x, y, z) {
    if (!ent.cid || !this.match) return
    const w = this.match.world
    if (!w.inBounds(x, y, z)) return
    this.sendTo(ent.cid, 'edits', { e: [x, y, z, w.get(x, y, z)] })
    ent.dirty = true
  }

  /** A move that couldn't have happened: put them back where they last were. */
  correct(ent, why) {
    const now = this.now()
    const mv = ent.mv
    mv.strikes = now - mv.strikeAt < 60_000 ? mv.strikes + 1 : 1
    mv.strikeAt = now
    if (mv.strikes === 20) this.log(`movement: ${ent.name} corrected 20 times in a minute (${why})`)
    ent.posAt = now
    ent.awaitTp = { x: ent.x, y: ent.y, z: ent.z, until: now + CORRECTION_MS }
    resetMoveState(mv, ent.y, now)
    if (ent.cid) this.sendTo(ent.cid, 'tp', { x: ent.x, y: ent.y, z: ent.z, yaw: null, zone: ent.zone })
  }

  teleport(ent, x, y, z, yaw) {
    ent.x = x
    ent.y = y
    ent.z = z
    if (yaw !== undefined) ent.yaw = yaw
    ent.posAt = this.now()
    ent.tpGrace = this.now() + 1200
    ent.awaitTp = null
    if (ent.mv) resetMoveState(ent.mv, y, this.now())
    if (ent.body) {
      ent.body.x = x
      ent.body.y = y
      ent.body.z = z
      ent.body.vx = ent.body.vy = ent.body.vz = 0
      ent.body.pushX = ent.body.pushZ = 0
    }
    if (ent.cid) this.sendTo(ent.cid, 'tp', { x, y, z, yaw: yaw ?? null, zone: ent.zone })
  }

  // --- Sending ----------------------------------------------------------------------------

  toZone(zone, type, payload, exceptCid = null) {
    for (const ent of this.ents.values()) {
      if (ent.cid && ent.zone === zone && ent.cid !== exceptCid) this.sendTo(ent.cid, type, payload)
    }
  }

  toMatchViewers(type, payload) {
    this.toZone('match', type, payload)
    this.toZone('spec', type, payload)
  }

  phasePayload() {
    const now = this.now()
    const m = this.match
    return {
      phase: this.phase,
      left: Math.max(0, this.phaseEnds - now),
      mode: m?.mode || null,
      map: m?.mapId || null,
      alive: m ? this.aliveFighters().length : 0,
      teamsLeft: m ? this.aliveTeams().size : 0,
      teamSize: m?.teamSize || 1,
      fighters: m?.fighters || 0,
      votes: this.voteCounts(),
      voteStage: this.phase === 'intermission' ? this.voteStage : 'mode',
      stageLeft: this.phase === 'intermission' ? Math.max(0, this.stageEnds - now) : 0,
      chosenMode: this.lockedMode,
      chosenBots: this.lockedBots,
      botVotes: this.botVoteCounts(),
      botLevel: m?.botLevel || null,
      elapsed: m && m.fightStart ? now - m.fightStart : 0,
      waitingFor: this.eligibleMembers().length,
      // The round's stage, how long it is and how far in; the finish clock; the zone.
      stage: m && this.phase === 'fight' ? m.stage : null,
      stageMs: m?.stageMs || 0,
      stageAge: m && m.stageStart ? now - m.stageStart : 0,
      finishing: Boolean(m?.finishing),
      finishers: m?.finishCount || 0,
      zoneIn: m && m.zoneStart ? m.zoneStart - now : 0,
      // The zone's schedule (see zoneRadiusAt): a final duel restarts it smaller and faster.
      zoneMs: m?.zoneMs || 0,
      zoneFrom: m?.zoneFrom ?? null,
      finalDuel: Boolean(m?.finalDuel),
    }
  }

  flush(dt, now) {
    const m = this.match
    if (m && m.pending.length) {
      this.toMatchViewers('edits', { e: m.pending })
      m.pending = []
    }
    if (this.phaseDirty || now - this.phaseSentAt > 2000) {
      this.phaseDirty = false
      this.phaseSentAt = now
      const payload = this.phasePayload()
      for (const member of this.members.values()) {
        const ent = this.ents.get(member.eid)
        const canJoin = Boolean(ent && ent.zone !== 'match' && this.match && !this.joinBlocked(ent))
        this.sendTo(member.cid, 'phase', { ...payload, myVote: member.vote, myBotVote: member.botVote, afk: member.afk, canJoin })
      }
    }
    if (this.rosterDirty) {
      this.rosterDirty = false
      const list = [...this.ents.values()].map((e) => ({
        eid: e.eid,
        name: e.name,
        bot: e.bot,
        sword: e.sword,
        level: e.level || 1,
        vip: Boolean(e.vip),
        title: e.title || null,
        trail: e.trail || null,
        look: e.look || '',
        team: e.zone === 'lobby' ? -1 : e.team ?? -1,
        zone: e.zone,
        alive: e.alive,
        kills: e.kills,
        armor: e.zone === 'lobby' ? null : e.armor,
      }))
      for (const member of this.members.values()) this.sendTo(member.cid, 'roster', { list })
    }
    for (const ent of this.ents.values()) {
      if (!ent.dirty || !ent.cid) continue
      ent.dirty = false
      const effects = {}
      for (const [k, v] of Object.entries(ent.effects)) if (k !== 'burnBy' && v > now) effects[k] = v - now
      this.sendTo(ent.cid, 'me', {
        hp: ent.hp,
        maxHp: ent.maxHp,
        inv: ent.inv,
        bag: ent.bag || [],
        sel: ent.sel,
        effects,
        alive: ent.alive,
        zone: ent.zone,
        kills: ent.kills,
        armor: ent.armor,
        cp: ent.cp || 0,
        finished: ent.finished || 0,
        lane: ent.zone === 'match' ? (ent.island ?? -1) : -1,
      })
    }
    // Positions, every other tick (~10 Hz is plenty with interpolation; 20 Hz in a fight).
    this.snapAcc += 1
    if (this.phase !== 'fight' && this.snapAcc % 2) return
    const lists = { lobby: [], match: [] }
    // Mobs in the round: [id, kind, x, y, z, yaw (x100), anim, hp %], for everyone watching it.
    const mobs = []
    if (m) for (const mob of m.mobs) mobs.push(mob.id, MOB_KINDS.indexOf(mob.kind), Math.round(mob.x * 100), Math.round(mob.y * 100), Math.round(mob.z * 100), Math.round(mob.yaw * 100), mob.anim, Math.round((mob.hp / mob.maxHp) * 100))
    for (const e of this.ents.values()) {
      const list = e.zone === 'lobby' ? lists.lobby : e.zone === 'match' && e.alive ? lists.match : null
      if (!list) continue
      // In the lobby everyone carries a sword, to show off their sword skin.
      const held = ITEM_IDS.indexOf(e.zone === 'lobby' ? LOBBY_SWORD : e.inv[e.sel]?.id || 'fist')
      list.push(e.eid, Math.round(e.x * 100), Math.round(e.y * 100), Math.round(e.z * 100), Math.round(e.yaw * 100), Math.round(e.pitch * 100), e.anim, held)
    }
    for (const e of this.ents.values()) {
      if (!e.cid) continue
      const zone = e.zone === 'lobby' ? 'lobby' : 'match'
      this.sendTo(e.cid, 'snap', zone === 'match' ? { z: zone, e: lists[zone], m: mobs } : { z: zone, e: lists[zone] })
    }
  }

  static get SIM_HZ() {
    return SIM_HZ
  }
}
