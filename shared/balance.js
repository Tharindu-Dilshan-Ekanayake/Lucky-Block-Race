import { B } from './voxel.js'

/**
 * Every number that shapes the game: round timings, items, what lucky blocks give,
 * rewards, cases and their cosmetics, and the Gems products. Shared by the server and
 * the client so both always agree.
 */

// --- The round ------------------------------------------------------------------------

export const ROUND = {
  /**
   * Lobby time before a round, in two steps: a countdown (`waitMs`), then the mode vote
   * (`modeVoteMs`), which ends early once everyone has voted. The arena's theme (the
   * "map") is picked at random, never the last one played.
   */
  waitMs: 30_000,
  modeVoteMs: 15_000,
  intermissionMs: 45_000,
  /** The same after a round, when everyone comes back to the lobby. */
  intermissionAfterMs: 45_000,
  /** In the glass cages at the start of your lane before they open. */
  cagesMs: 5_000,
  /** Winner on screen before everyone goes back to the lobby. */
  endMs: 7_000,
  /** Players racing in a round at most (one lane each). */
  maxFighters: 8,
  /**
   * The battle has at least this many fighters: when fewer real players are left, bots
   * fill the rest as the battle starts (bots never race). With this many people or more,
   * no bots at all.
   */
  fightSize: 4,
  /** Health in half-hearts (20 = ten hearts). */
  hp: 20,
}

/**
 * The sea under the race course (the island game's rising lava, kept under its old
 * name). It stays far below the track all round: fall in and you're out.
 */
export const LAVA = {
  startY: 8,
}

/** Sea level `ms` into the fight: the same all round. */
export function lavaHeight() {
  return LAVA.startY
}

// --- Race, battle -----------------------------------------------------------------------
//
// A round after the cages: the RACE down your lane (break lucky blocks for loot, beat
// the mobs that come out of the unlucky ones), then - when the race clock runs out - the
// BATTLE in the arena (last one standing). Nobody can hurt anybody before the battle,
// and dying before it only sends you back.

export const RACE = {
  /** The race clock. */
  ms: 180_000,
  /** Once the first player finishes, everyone else has this long left (if less is left, less). */
  finishWindowMs: 45_000,
}

export const BATTLE = {
  /** In the glass cages in the arena before the fight. */
  cagesMs: 5_000,
  /** Extra health for everyone as the battle starts (half-hearts): longer fights. */
  bonusHp: 10,
  /** The battle clock: the healthiest player left when it runs out wins. */
  ms: 210_000,
  /** The zone: a circle round the arena's middle that starts closing after a while. */
  zoneDelayMs: 20_000,
  zoneMs: 150_000,
  zoneStartR: 27,
  zoneEndR: 4,
  /** Damage every `zoneTickMs` while you're outside it. */
  zoneDamage: 2,
  zoneTickMs: 1000,
}

/** A stage timing for a mode: its own if it has one, else the default (see MODES.rush). */
export function stageTiming(mode, key) {
  const own = MODES[mode]?.[key]
  if (own !== undefined) return own
  return { raceMs: RACE.ms, finishWindowMs: RACE.finishWindowMs, zoneDelayMs: BATTLE.zoneDelayMs, zoneMs: BATTLE.zoneMs }[key]
}

/** The zone's radius `ms` after it starts closing (negative: not yet), for a mode. */
export function zoneRadius(ms, mode = 'classic') {
  const t = Math.min(1, Math.max(0, ms / stageTiming(mode, 'zoneMs')))
  return BATTLE.zoneStartR + (BATTLE.zoneEndR - BATTLE.zoneStartR) * t
}

/** Game modes the lobby votes on. */
export const MODES = {
  classic: {
    name: 'Solo',
    blurb: 'Free for all: every player for themselves. Last one standing wins!',
    color: '#f6b52d',
    teams: 0,
    luckyPerIsland: 3,
    rareChance: 0.05,
    hpBonus: 0,
    rolls: 1,
  },
  teams2: {
    name: '2 Teams',
    blurb: '4v4: race side by side, then push together as one!',
    color: '#2bb37a',
    teams: 2,
    luckyPerIsland: 3,
    rareChance: 0.1,
    hpBonus: 4,
    rolls: 1,
  },
  maxluck: {
    name: 'Max Luck',
    blurb: 'Every lucky block is a Mega Lucky Block, and they give double!',
    color: '#b34cf0',
    teams: 0,
    luckyPerIsland: 4,
    rareChance: 1,
    hpBonus: 10,
    rolls: 2,
  },
  rush: {
    name: 'Speed Run',
    blurb: 'A short race and a zone that closes fast. Go go go!',
    color: '#ef4b2b',
    teams: 0,
    luckyPerIsland: 3,
    rareChance: 0.15,
    hpBonus: 0,
    rolls: 1,
    // Stage timings (any of RACE.ms, RACE.finishWindowMs, BATTLE.zoneDelayMs, BATTLE.zoneMs
    // can be set per mode; the rest use the defaults).
    raceMs: 100_000,
    finishWindowMs: 20_000,
    zoneDelayMs: 5_000,
    zoneMs: 90_000,
  },
}

/** How hard bots play: how well they aim and time hits, and how hard they hit. */
export const BOT_LEVELS = {
  off: { name: 'No bots', skill: [0.5, 0.85], damage: 0.8, reaction: 1, color: '#8b84a8' },
  easy: { name: 'Easy', skill: [0.3, 0.5], damage: 0.6, reaction: 1.6, color: '#5ee26a' },
  normal: { name: 'Medium', skill: [0.5, 0.85], damage: 0.8, reaction: 1, color: '#f6b52d' },
  hard: { name: 'Hard', skill: [0.8, 0.98], damage: 1, reaction: 0.6, color: '#ff5a4a' },
}
export const BOT_LEVEL_IDS = Object.keys(BOT_LEVELS)

/** Team colours, by team index (team modes only). */
export const TEAMS = [
  { name: 'Blue', color: '#3fa2ff' },
  { name: 'Red', color: '#ff5a4a' },
  { name: 'Green', color: '#5ee26a' },
  { name: 'Yellow', color: '#ffd23b' },
]
export const MODE_IDS = Object.keys(MODES)

// --- Items ------------------------------------------------------------------------------

/**
 * Everything that can sit in the hotbar. `kind`:
 * - sword / tool: melee, `dmg` per hit (tool also breaks blocks `mine` times faster)
 * - bow: shoots arrows; the stack count is its arrows
 * - throw: thrown projectile (snowball knocks back, pearl teleports you)
 * - tnt: placed like a block, lights itself and explodes
 * - food / potion / heart: used up with right click
 * - block: builds; `block` is the block it places
 */
export const ITEMS = {
  fist: { name: 'Fist', kind: 'none', dmg: 1, icon: 'fist' },
  wood_sword: { name: 'Wooden Sword', kind: 'sword', dmg: 4, icon: 'sword', tier: 'wood', stack: 1 },
  stone_sword: { name: 'Stone Sword', kind: 'sword', dmg: 5, icon: 'sword', tier: 'stone', stack: 1 },
  iron_sword: { name: 'Iron Sword', kind: 'sword', dmg: 6, icon: 'sword', tier: 'iron', stack: 1 },
  diamond_sword: { name: 'Diamond Sword', kind: 'sword', dmg: 7, icon: 'sword', tier: 'diamond', stack: 1 },
  blaze_sword: { name: 'Blaze Sword', kind: 'sword', dmg: 8, burn: 3, icon: 'sword', tier: 'blaze', stack: 1 },
  pickaxe: { name: 'Lucky Pickaxe', kind: 'tool', dmg: 3, mine: 3, icon: 'pickaxe', stack: 1 },
  bow: { name: 'Bow', kind: 'bow', dmg: 6, icon: 'bow', stack: 32 },
  snowball: { name: 'Snowball', kind: 'throw', dmg: 1, knock: 9, icon: 'snowball', stack: 16 },
  pearl: { name: 'Warp Pearl', kind: 'throw', dmg: 0, icon: 'pearl', stack: 8 },
  tnt: { name: 'TNT', kind: 'tnt', icon: 'tnt', stack: 8 },
  bread: { name: 'Bread', kind: 'food', heal: 5, icon: 'bread', stack: 16 },
  gapple: { name: 'Golden Apple', kind: 'food', heal: 10, regen: 6, icon: 'gapple', stack: 8 },
  potion_speed: { name: 'Speed Potion', kind: 'potion', effect: 'speed', dur: 25, icon: 'potion', color: '#5fd3ff', stack: 4 },
  potion_jump: { name: 'Jump Potion', kind: 'potion', effect: 'jump', dur: 25, icon: 'potion', color: '#7cff6b', stack: 4 },
  potion_strength: { name: 'Strength Potion', kind: 'potion', effect: 'strength', dur: 20, icon: 'potion', color: '#ff5050', stack: 4 },
  potion_heal: { name: 'Healing Potion', kind: 'potion', heal: 8, icon: 'potion', color: '#ff7bd5', stack: 4 },
  heart: { name: 'Heart Crystal', kind: 'heart', maxHp: 4, icon: 'heart', stack: 4 },
  wool: { name: 'Wool', kind: 'block', block: B.WOOL_WHITE, icon: 'block', stack: 64 },
  planks: { name: 'Planks', kind: 'block', block: B.PLANKS, icon: 'block', stack: 64 },
  stone_bricks: { name: 'Stone Bricks', kind: 'block', block: B.STONE_BRICKS, icon: 'block', stack: 64 },
  dirt: { name: 'Dirt', kind: 'block', block: B.DIRT, icon: 'block', stack: 64 },
  sandstone: { name: 'Sandstone', kind: 'block', block: B.SANDSTONE, icon: 'block', stack: 64 },
  snow: { name: 'Snow', kind: 'block', block: B.SNOW, icon: 'block', stack: 64 },
  candy: { name: 'Candy', kind: 'block', block: B.CANDY_PINK, icon: 'block', stack: 64 },
  // Armor: worn in four slots (not carried in the hotbar). `armor` points per piece; a set
  // puts on all four at once.
  iron_helmet: { name: 'Iron Helmet', kind: 'armor', slot: 'head', armor: 2, tier: 'iron', icon: 'armor', stack: 1 },
  iron_chest: { name: 'Iron Chestplate', kind: 'armor', slot: 'chest', armor: 5, tier: 'iron', icon: 'armor', stack: 1 },
  iron_legs: { name: 'Iron Leggings', kind: 'armor', slot: 'legs', armor: 4, tier: 'iron', icon: 'armor', stack: 1 },
  iron_boots: { name: 'Iron Boots', kind: 'armor', slot: 'feet', armor: 2, tier: 'iron', icon: 'armor', stack: 1 },
  diamond_helmet: { name: 'Diamond Helmet', kind: 'armor', slot: 'head', armor: 3, tier: 'diamond', icon: 'armor', stack: 1 },
  diamond_chest: { name: 'Diamond Chestplate', kind: 'armor', slot: 'chest', armor: 7, tier: 'diamond', icon: 'armor', stack: 1 },
  diamond_legs: { name: 'Diamond Leggings', kind: 'armor', slot: 'legs', armor: 5, tier: 'diamond', icon: 'armor', stack: 1 },
  diamond_boots: { name: 'Diamond Boots', kind: 'armor', slot: 'feet', armor: 3, tier: 'diamond', icon: 'armor', stack: 1 },
  lucky_helmet: { name: 'Lucky Helmet', kind: 'armor', slot: 'head', armor: 3, tier: 'lucky', icon: 'armor', stack: 1 },
  lucky_chest: { name: 'Lucky Chestplate', kind: 'armor', slot: 'chest', armor: 8, tier: 'lucky', icon: 'armor', stack: 1 },
  lucky_legs: { name: 'Lucky Leggings', kind: 'armor', slot: 'legs', armor: 6, tier: 'lucky', icon: 'armor', stack: 1 },
  lucky_boots: { name: 'Lucky Boots', kind: 'armor', slot: 'feet', armor: 3, tier: 'lucky', icon: 'armor', stack: 1 },
  iron_set: { name: 'Iron Armor Set', kind: 'armor', slot: 'all', tier: 'iron', icon: 'armor', stack: 1, set: ['iron_helmet', 'iron_chest', 'iron_legs', 'iron_boots'] },
  diamond_set: { name: 'Diamond Armor Set', kind: 'armor', slot: 'all', tier: 'diamond', icon: 'armor', stack: 1, set: ['diamond_helmet', 'diamond_chest', 'diamond_legs', 'diamond_boots'] },
  lucky_set: { name: 'Lucky Armor Set', kind: 'armor', slot: 'all', tier: 'lucky', icon: 'armor', stack: 1, set: ['lucky_helmet', 'lucky_chest', 'lucky_legs', 'lucky_boots'] },
}

/** What everyone holds in the lobby (shown with their sword skin; it does no damage). */
export const LOBBY_SWORD = 'diamond_sword'

/**
 * Armor: each point worn takes `perPoint` off every hit from a sword, an arrow, a
 * snowball, TNT or lightning (20 points, a full Lucky set, takes 60% off; at least 1
 * always gets through). The zone, fire and falls ignore it. Wearing the whole Lucky set
 * also heals you steadily.
 */
export const ARMOR = {
  perPoint: 0.03,
  slots: ['head', 'chest', 'legs', 'feet'],
  blocks: ['melee', 'arrow', 'snowball', 'tnt', 'lightning', 'brute', 'spider'],
  luckySetRegenMs: 1500,
}

/**
 * Mobs out of unlucky blocks in the race. They chase whoever opened the block down their
 * lane (or anyone else in that lane), hitting when close; beat them, or outrun them - they leave after a while, and when the race ends. MAX_MOBS at most.
 *
 * - The Brute: a hulking stone giant. Slow, tough, hits hard.
 * - Spiders (two at a time): quick and weak, nipping at your heels.
 */
export const MOBS = {
  brute: { name: 'Brute', hp: 30, damage: 4, attackMs: 1200, firstSwingMs: 900, reach: 2.4, knock: 5.5, speed: 0.72, sight: 18, lifeMs: 45_000, halfW: 0.5, height: 2.5 },
  spider: { name: 'Spider', hp: 10, damage: 2, attackMs: 800, firstSwingMs: 700, reach: 1.9, knock: 3, speed: 1.15, sight: 16, lifeMs: 35_000, halfW: 0.6, height: 0.9 },
}
export const MOB_KINDS = Object.keys(MOBS)
/**
 * Mobs come out of lucky blocks as often as good loot does: any (non-Mega) block opened
 * in the race may also let out a pair of spiders or a Brute, on top of what it gives.
 */
export const MOB_FROM_BLOCK = { chance: 0.2, spiders: 0.6 }
export const MAX_MOBS = 10
export const BRUTE = MOBS.brute

/** Nothing worn yet. */
export const noArmor = () => ({ head: null, chest: null, legs: null, feet: null })

/** Armor points of what's worn (`worn`: slot -> item id). */
export const armorPoints = (worn) => (worn ? ARMOR.slots.reduce((sum, slot) => sum + (ITEMS[worn[slot]]?.armor || 0), 0) : 0)

/** The tier every slot is wearing, if it's one full set ('iron', 'diamond', 'lucky'), else null. */
export function fullSet(worn) {
  if (!worn) return null
  const tiers = ARMOR.slots.map((slot) => ITEMS[worn[slot]]?.tier || null)
  return tiers[0] && tiers.every((t) => t === tiers[0]) ? tiers[0] : null
}

/** The hotbar has this many slots. */
export const HOTBAR = 9
/** The bag (E): more slots for what you collect, behind the hotbar. */
export const BAG_SIZE = 27
/** How far you reach to break, place and hit (blocks). */
export const REACH = 5
export const MELEE_REACH = 3.6
/** Fastest you can swing (ms between hits that count). */
export const ATTACK_COOLDOWN_MS = 420
/** Seconds to break a block by hand, before tools. */
export const breakSeconds = (hard, item) => (ITEMS[item]?.mine ? hard / ITEMS[item].mine : hard)

/** Potion effects: what they multiply. */
export const EFFECTS = {
  speed: { speedMul: 1.35 },
  jump: { jumpMul: 1.3 },
  strength: { dmgAdd: 3 },
  regen: {},
  burn: {},
}

/** Projectiles: launch speed (blocks/s), gravity, and lifetime. */
export const PROJECTILES = {
  arrow: { speed: 34, gravity: 18, life: 3, size: 0.25 },
  snowball: { speed: 26, gravity: 16, life: 2.5, size: 0.3 },
  pearl: { speed: 24, gravity: 16, life: 3, size: 0.3 },
}

export const TNT = { fuseMs: 2600, radius: 3.4, damage: 14, knock: 13 }

// --- Lucky blocks -----------------------------------------------------------------------

/**
 * What a lucky block gives: `give` = items, `bad` = an unlucky surprise. `w` is the
 * weight for a regular block, `rw` for a Mega one. Every lucky block also gives a few
 * blocks on top (LUCKY_BONUS_BLOCKS), so nobody is ever stuck on their island.
 */
export const LUCKY_LOOT = [
  { w: 12, rw: 4, give: [['wool', 16]], text: 'Wool!' },
  { w: 9, rw: 4, give: [['planks', 24]], text: 'Planks!' },
  { w: 9, rw: 1, give: [['stone_sword', 1]], text: 'Stone Sword!' },
  { w: 6, rw: 5, give: [['iron_sword', 1]], text: 'Iron Sword!' },
  { w: 2.4, rw: 7, give: [['diamond_sword', 1]], text: 'Diamond Sword!' },
  { w: 0.8, rw: 4, give: [['blaze_sword', 1]], text: 'BLAZE SWORD!' },
  { w: 5, rw: 6, give: [['bow', 10]], text: 'Bow & arrows!' },
  { w: 6, rw: 3, give: [['bread', 3]], text: 'Bread!' },
  { w: 2.5, rw: 5, give: [['gapple', 1]], text: 'Golden Apple!' },
  { w: 6, rw: 3, give: [['snowball', 8]], text: 'Snowballs!' },
  { w: 3, rw: 4, give: [['pearl', 2]], text: 'Warp Pearls!' },
  { w: 3, rw: 4, give: [['tnt', 2]], text: 'TNT!' },
  { w: 3.5, rw: 3, give: [['potion_speed', 1]], text: 'Speed Potion!' },
  { w: 3.5, rw: 3, give: [['potion_jump', 1]], text: 'Jump Potion!' },
  { w: 2.5, rw: 4, give: [['potion_strength', 1]], text: 'Strength Potion!' },
  { w: 3, rw: 3, give: [['potion_heal', 1]], text: 'Healing Potion!' },
  { w: 2, rw: 4, give: [['heart', 1]], text: '+2 Max Hearts!' },
  { w: 3.5, rw: 2, give: [['pickaxe', 1]], text: 'Lucky Pickaxe!' },
  { w: 3, rw: 2, give: [['wool', 32], ['stone_bricks', 16]], text: 'Building spree!' },
  { w: 3, rw: 0.5, bad: 'tnt', text: 'UNLUCKY! TNT!' },
  { w: 2, rw: 0.4, bad: 'lightning', text: 'UNLUCKY! Lightning!' },
  { w: 1.6, rw: 0.4, bad: 'launch', text: 'UNLUCKY! Yeet!' },
  { w: 1.2, rw: 1, give: [['iron_helmet', 1]], text: 'Iron Helmet!' },
  { w: 1.2, rw: 1, give: [['iron_chest', 1]], text: 'Iron Chestplate!' },
  { w: 1.2, rw: 1, give: [['iron_legs', 1]], text: 'Iron Leggings!' },
  { w: 1.2, rw: 1, give: [['iron_boots', 1]], text: 'Iron Boots!' },
  { w: 0.3, rw: 1.5, give: [['diamond_helmet', 1]], text: 'Diamond Helmet!' },
  { w: 0.3, rw: 1.5, give: [['diamond_chest', 1]], text: 'Diamond Chestplate!' },
  { w: 0.3, rw: 1.5, give: [['diamond_legs', 1]], text: 'Diamond Leggings!' },
  { w: 0.3, rw: 1.5, give: [['diamond_boots', 1]], text: 'Diamond Boots!' },
  { w: 0.25, rw: 1.2, give: [['diamond_set', 1]], text: 'DIAMOND ARMOR SET!' },
  { w: 0.1, rw: 0.8, give: [['lucky_set', 1]], text: 'LUCKY ARMOR SET!' },
]
/** Wool from every lucky block on top of what it gives (there are 25 a lane). */
export const LUCKY_BONUS_BLOCKS = 2

/** One draw from the loot table (`rare` = a Mega Lucky Block). */
export function rollLucky(rng, rare = false) {
  const weight = (e) => (rare ? e.rw : e.w)
  const total = LUCKY_LOOT.reduce((s, e) => s + weight(e), 0)
  let r = rng() * total
  for (const entry of LUCKY_LOOT) {
    r -= weight(entry)
    if (r <= 0) return entry
  }
  return LUCKY_LOOT[0]
}

// --- Rewards ----------------------------------------------------------------------------

export const REWARDS = {
  play: 20,
  kill: 40,
  win: 150,
  /** Extra for 2nd and 3rd place. */
  placement: [0, 60, 30],
}

// --- Progression: XP, levels, daily quests ----------------------------------------------

/** XP for a round. Lucky blocks count up to `maxLucky` a round. */
export const XP = { play: 25, kill: 20, lucky: 4, maxLucky: 15, win: 80, placement: [0, 40, 20] }
/** XP from `level` to the next one: 120, 160, 200, ... */
export const levelXp = (level) => 80 + level * 40
/** Cash on reaching a level; every fifth level also gives a free case. */
export const levelCash = (level) => 50 + level * 10
export const LEVEL_CASE_EVERY = 5

/** Three of these each day. `stat` is what a round adds to (see logic.questStats). */
export const QUESTS = {
  kills5: { name: 'Get 5 kills', stat: 'kills', goal: 5, cash: 150, xp: 60 },
  kills12: { name: 'Get 12 kills', stat: 'kills', goal: 12, cash: 300, xp: 120 },
  win1: { name: 'Win a round', stat: 'wins', goal: 1, cash: 200, xp: 80 },
  lucky15: { name: 'Break 15 lucky blocks', stat: 'lucky', goal: 15, cash: 120, xp: 50 },
  lucky40: { name: 'Break 40 lucky blocks', stat: 'lucky', goal: 40, cash: 250, xp: 100 },
  play3: { name: 'Play 3 rounds', stat: 'games', goal: 3, cash: 100, xp: 40 },
  play8: { name: 'Play 8 rounds', stat: 'games', goal: 8, cash: 250, xp: 100 },
  place100: { name: 'Place 100 blocks', stat: 'placed', goal: 100, cash: 120, xp: 50 },
  top3x2: { name: 'Finish top 3 twice', stat: 'top3', goal: 2, cash: 150, xp: 60 },
}
export const QUEST_IDS = Object.keys(QUESTS)
export const QUESTS_PER_DAY = 3

// --- Cosmetics and cases ----------------------------------------------------------------

export const RARITIES = {
  common: { name: 'Common', color: '#b9c2cf', weight: 55 },
  uncommon: { name: 'Uncommon', color: '#5ee26a', weight: 27 },
  rare: { name: 'Rare', color: '#3fa2ff', weight: 12 },
  epic: { name: 'Epic', color: '#c25cff', weight: 4.6 },
  legendary: { name: 'Legendary', color: '#ffb52e', weight: 1.2 },
  mythic: { name: 'Mythic', color: '#ff4f6d', weight: 0.2 },
}
export const RARITY_ORDER = Object.keys(RARITIES)

/** Sword skins recolour every sword you hold: blade, edge, guard, handle. */
export const SWORD_SKINS = {
  classic: { name: 'Classic', rarity: 'common', colors: null, owned: true },
  copper: { name: 'Copper', rarity: 'common', colors: ['#e0874a', '#ffc49a', '#7a3b17', '#4a2a14'] },
  leafy: { name: 'Leafy', rarity: 'common', colors: ['#52c447', '#b5ff9e', '#2d6b1e', '#5a3a1a'] },
  frost: { name: 'Frost', rarity: 'uncommon', colors: ['#9fe8ff', '#ffffff', '#3d7fb3', '#2a3d66'] },
  toxic: { name: 'Toxic', rarity: 'uncommon', colors: ['#6bff3b', '#d6ff9e', '#1d5c12', '#222222'] },
  ruby: { name: 'Ruby', rarity: 'rare', colors: ['#ff2f55', '#ffb3c1', '#6b0a1d', '#2a1a1a'] },
  golden: { name: 'Golden', rarity: 'rare', colors: ['#ffd23b', '#fff6c2', '#b37a10', '#5a3a1a'] },
  shadow: { name: 'Shadow', rarity: 'epic', colors: ['#3a2a55', '#9d7bff', '#110a1d', '#000000'] },
  inferno: { name: 'Inferno', rarity: 'epic', colors: ['#ff6a1a', '#ffe14d', '#8a1405', '#3a0a05'] },
  prism: { name: 'Prism', rarity: 'legendary', colors: ['#ff63e6', '#7af7ff', '#7a3bff', '#ffffff'] },
  voidblade: { name: 'Voidblade', rarity: 'mythic', colors: ['#0d0014', '#e15cff', '#5b1aa6', '#e15cff'] },
  // Gem exclusives: never in a cash case.
  dragon: { name: 'Dragonfang', rarity: 'legendary', colors: ['#2bd96b', '#d9ffe6', '#0d5c2e', '#3a2a1a'], gemOnly: true },
  obsidian: { name: 'Magma Obsidian', rarity: 'legendary', colors: ['#1c1626', '#ff5a2a', '#0a0612', '#ff5a2a'], gemOnly: true },
  celestial: { name: 'Celestial', rarity: 'mythic', colors: ['#ffffff', '#ffe8a3', '#7ab8ff', '#ffd23b'], gemOnly: true },
}

/** Cases, bought with cash in the lobby. */
export const CASES = {
  sword: { name: 'Sword Case', price: 600, kind: 'sword', color: '#3fa2ff' },
  // Bought with Gems (GEM_PRODUCTS): Epic or better, guaranteed.
  mythic_sword: { name: 'Mythic Sword Case', price: 0, kind: 'sword', color: '#ff4f6d', gems: true, minRarity: 'epic' },
}
/** A duplicate gives this share of the case price back. */
export const DUPLICATE_REFUND = 0.4

/** The cosmetics a case can give: `[{ id, rarity, chance }]`, chances summing to 1. */
export function casePool(caseId) {
  const c = CASES[caseId]
  if (!c) return []
  const table = SWORD_SKINS
  const min = c.minRarity ? RARITY_ORDER.indexOf(c.minRarity) : 0
  const entries = Object.entries(table).filter(([, v]) => !v.owned && !v.gemOnly && RARITY_ORDER.indexOf(v.rarity) >= min)
  const byRarity = {}
  for (const [id, v] of entries) (byRarity[v.rarity] ||= []).push(id)
  const present = RARITY_ORDER.filter((r) => byRarity[r])
  const total = present.reduce((s, r) => s + RARITIES[r].weight, 0)
  const out = []
  for (const r of present) {
    for (const id of byRarity[r]) out.push({ id, rarity: r, chance: RARITIES[r].weight / total / byRarity[r].length })
  }
  return out
}

/** One draw from a case: the cosmetic id. */
export function rollCase(caseId, rng) {
  const pool = casePool(caseId)
  let r = rng()
  for (const e of pool) {
    r -= e.chance
    if (r <= 0) return e.id
  }
  return pool[pool.length - 1]?.id
}

// --- Daily rewards, Gems, ads -----------------------------------------------------------

export const DAY_MS = 24 * 60 * 60 * 1000
/** Cash for each day of a login streak (day 7 repeats). */
export const DAILY_REWARDS = [100, 150, 200, 250, 300, 400, 600]

/**
 * Gems products (Boxity). Boxity owns prices; the server applies `grant` once Boxity
 * confirms a purchase (see server/src/gems.js).
 */
export const GEM_PRODUCTS = {
  // Exclusives: only with Gems.
  sword_celestial: { group: 'exclusive', name: 'Celestial Sword', blurb: 'Mythic skin for every sword. Only with Gems.', icon: 'sword', grant: { sword: 'celestial' } },
  sword_dragon: { group: 'exclusive', name: 'Dragonfang Sword', blurb: 'Legendary skin. Only with Gems.', icon: 'sword', grant: { sword: 'dragon' } },
  sword_obsidian: { group: 'exclusive', name: 'Magma Obsidian Sword', blurb: 'Legendary skin. Only with Gems.', icon: 'sword', grant: { sword: 'obsidian' } },
  // Cases and boosts.
  mythic_sword_case: { group: 'cases', name: 'Mythic Sword Case', blurb: 'Epic, Legendary or Mythic sword skin - guaranteed', icon: 'case', grant: { case: 'mythic_sword' } },
  vip: { group: 'boosts', name: 'VIP', blurb: 'x2 cash from every round and a crown on your name, forever', icon: 'crown', grant: { pass: 'vip' } },
  xp_pass: { group: 'boosts', name: 'XP Pass', blurb: '+50% XP from every round, forever', icon: 'star', grant: { pass: 'xp' } },
  xp_boost: { group: 'boosts', name: 'XP Boost', blurb: 'Double XP for 1 hour', icon: 'star', grant: { xpBoostMs: 60 * 60 * 1000 } },
  quest_refresh: { group: 'boosts', name: 'New Quests', blurb: "Swap today's quests for three new ones", icon: 'star', grant: { questRefresh: true } },
  starter: { group: 'cash', name: 'Starter Pack', blurb: 'Inferno sword skin + 1,500 cash', icon: 'gift', grant: { cash: 1500, sword: 'inferno' } },
  cash_small: { group: 'cash', name: 'Bag of Cash', blurb: '+1,500 cash', icon: 'cash', grant: { cash: 1500 } },
  cash_big: { group: 'cash', name: 'Vault of Cash', blurb: '+8,000 cash', icon: 'cash', grant: { cash: 8000 } },
}
export const GEM_GROUPS = [
  ['exclusive', 'GEM EXCLUSIVES'],
  ['cases', 'MYTHIC CASES'],
  ['boosts', 'BOOSTS'],
  ['cash', 'CASH'],
]

/** Rewarded ads: watch one, get this. */
export const AD_REWARDS = {
  'free-cash': { label: '+150 Cash', icon: 'cash', grant: { cash: 150 }, cooldownMs: 3 * 60 * 1000 },
}

/** Quick chat: what a player can say with one key (works offline and for guests too). */
export const QUICK_CHAT = ['GG!', 'Nice one!', 'Help!', 'Team up?', 'Run!', 'Oops!', "Let's go!", '😂', '🔥', '👋']
/** At most one quick chat line per this many ms. */
export const QUICK_CHAT_MS = 1500

/** Names for bots that fill empty islands. */
export const BOT_NAMES = [
  'BlockyBen', 'PixelPia', 'LuckyLuca', 'CraftyCam', 'SkySam', 'NoobNoah', 'MinerMia', 'TNTtom',
  'BridgeBob', 'DiamondDee', 'CubeKai', 'LavaLeo', 'ZippyZoe', 'StackSteve', 'AppleAva', 'PearlPip',
]
