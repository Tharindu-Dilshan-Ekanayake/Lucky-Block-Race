import { MODES } from './balance.js'
import { makeNoise2D } from './noise.js'
import { mulberry32 } from './rng.js'
import { B, LANE_FLOORS, LANE_RAILS, VoxelWorld } from './voxel.js'

/**
 * The worlds, built from a seed so the server and every client build the very same
 * blocks: only the map id and seed (plus later edits) ever cross the network.
 *
 * A round's world - and the lobby's, built the same way - floats over the sea (x across,
 * z forward):
 *
 *   z ->  lobby | start pads | 8 rainbow lanes, 6 sections, lucky blocks | finish
 *         portals | shop plaza | colosseum (the arena)
 *
 * Each lane has a glass rail on both sides with an invisible wall above it, so nobody
 * leaves their lane; every lane gets the very same blocks, so the race is fair.
 */

/** Lanes on the course, one per fighter. */
export const LANES = 8
/** Floor width of a lane; with a rail each side a lane is `LANE_PITCH` wide. */
export const LANE_W = 5
export const LANE_PITCH = LANE_W + 2
/** West edge (x) of the first lane's left rail. */
export const COURSE_X0 = 12
export const COURSE_W = LANES * LANE_PITCH
/** Top surface of the course: lanes, plaza and the arena floor. */
export const TRACK_Y = 30
/** The old name, still used for "standing on the ground of the round". */
export const ISLAND_TOP = TRACK_Y
/** The lobby (the hub) sits right in front of the lanes, from HUB_Z0 to HUB_Z1. */
export const HUB_Z0 = 2
export const HUB_Z1 = 31
/** The start pads run from START_Z to the start line at LANE_START; a round's cages float CAGE_LIFT over them. */
export const START_Z = HUB_Z1 + 2
export const SPAWN_Z = START_Z + 3
export const LANE_START = START_Z + 6
export const CAGE_LIFT = 6
/** Each section starts at a checkpoint strip (the first at the start line). */
export const SECTIONS = 6
export const SECTION_LEN = 20
/** The finish: a checkered strip, then a portal at the end of every lane. */
export const LANE_END = LANE_START + SECTIONS * SECTION_LEN
export const PLAZA_Z0 = LANE_END + 1
export const PLAZA_Z1 = PLAZA_Z0 + 21
/** The colosseum: floor radius, and the outer wall's radius. */
export const ARENA_R = 26
export const ARENA_OUTER = 34
export const ARENA = { x: COURSE_X0 + COURSE_W / 2, z: PLAZA_Z1 + ARENA_OUTER }
/** The arena's middle: where everyone heads after the race. */
export const CENTER = ARENA
export const MATCH_SIZE = { x: COURSE_W + COURSE_X0 * 2, y: 64, z: ARENA.z + ARENA_OUTER + 3 }

/** Lane `i`'s left rail (x); its floor is the next `LANE_W` columns. */
export const laneX0 = (i) => COURSE_X0 + i * LANE_PITCH
/** The middle of lane `i`'s floor (x). */
export const laneMidX = (i) => laneX0(i) + 1 + LANE_W / 2
/** The lane a position is in (rails included), or -1 off the lanes (start pads count). */
export function laneAt(x, z) {
  if (z < START_Z || z > LANE_END) return -1
  const i = Math.floor((x - COURSE_X0) / LANE_PITCH)
  return i >= 0 && i < LANES ? i : -1
}
/** False only when both points are on the lanes, in different ones (out of reach). */
export function sameLane(ax, az, bx, bz) {
  const a = laneAt(ax, az)
  const b = laneAt(bx, bz)
  return a < 0 || b < 0 || a === b
}

export const MAPS = {
  meadow: {
    name: 'Sunny Meadow',
    top: B.GRASS,
    fill: B.DIRT,
    deep: B.STONE,
    speck: B.ORE,
    trunk: B.LOG,
    crown: B.LEAVES,
    deco: [B.FLOWER_RED, B.FLOWER_YELLOW, B.TALL_GRASS, B.TALL_GRASS],
    sky: ['#64c8ff', '#c9f0ff'],
  },
  frost: {
    name: 'Frosty Peaks',
    top: B.SNOW_GRASS,
    fill: B.SNOW,
    deep: B.STONE,
    speck: B.ICE,
    trunk: B.LOG,
    crown: B.SNOW,
    deco: [B.TALL_GRASS],
    sky: ['#8fb8e8', '#eaf4ff'],
  },
  candy: {
    name: 'Candy Clouds',
    top: B.FROSTING,
    fill: B.CANDY_PINK,
    deep: B.BRICK,
    speck: B.CANDY_STRIPE,
    trunk: B.CANDY_STRIPE,
    crown: B.WOOL_RED,
    deco: [B.FLOWER_YELLOW, B.FLOWER_RED],
    sky: ['#ff9fd8', '#ffe3f4'],
  },
  desert: {
    name: 'Dune Isles',
    top: B.SAND,
    fill: B.SAND,
    deep: B.SANDSTONE,
    speck: B.GOLD,
    trunk: B.CACTUS,
    crown: null,
    deco: [B.TALL_GRASS],
    sky: ['#ffbf73', '#fff1d6'],
  },
  castle: {
    name: 'Sky Castle',
    top: B.GRASS,
    fill: B.DIRT,
    deep: B.STONE_BRICKS,
    speck: B.DARKSTONE,
    trunk: B.LOG,
    crown: B.LEAVES,
    deco: [B.FLOWER_YELLOW, B.TALL_GRASS, B.TALL_GRASS],
    sky: ['#7a6bd8', '#ffc9a8'],
  },
  ember: {
    name: 'Ember Isles',
    top: B.DARKSTONE,
    fill: B.STONE,
    deep: B.STONE,
    speck: B.GOLD,
    trunk: B.LOG,
    crown: null,
    deco: [B.LAMP],
    sky: ['#5a1c2e', '#ff8a4a'],
    /** Ember's dead trees: bare trunks; its "flowers" are glowing lamps, rarely. */
    decoChance: 0.03,
  },
  autumn: {
    name: 'Autumn Woods',
    top: B.GRASS,
    fill: B.DIRT,
    deep: B.STONE,
    speck: B.ORE,
    trunk: B.LOG,
    crown: B.WOOL_YELLOW,
    /** Each tree turns its own colour. */
    crowns: [B.WOOL_RED, B.WOOL_YELLOW, B.WOOL_YELLOW, B.LEAVES],
    deco: [B.FLOWER_RED, B.FLOWER_YELLOW, B.TALL_GRASS],
    sky: ['#e08a3c', '#ffe2b8'],
  },
  marble: {
    name: 'Marble Temple',
    top: B.QUARTZ,
    fill: B.QUARTZ,
    deep: B.STONE_BRICKS,
    speck: B.GOLD,
    /** No trees: marble columns with gold caps. */
    trunk: B.QUARTZ,
    crown: null,
    pillars: true,
    deco: [B.LAMP],
    decoChance: 0.02,
    sky: ['#9fb6ff', '#f3eaff'],
  },
  jungle: {
    name: 'Jungle Ruins',
    top: B.GRASS,
    fill: B.DIRT,
    deep: B.STONE_BRICKS,
    speck: B.DARKSTONE,
    trunk: B.LOG,
    crown: B.LEAVES,
    deco: [B.TALL_GRASS, B.TALL_GRASS, B.FLOWER_RED],
    decoChance: 0.28,
    sky: ['#3fae8a', '#d8ffe9'],
  },
  mushroom: {
    name: 'Mushroom Grove',
    top: B.GRASS,
    fill: B.DIRT,
    deep: B.STONE,
    speck: B.ORE,
    trunk: B.QUARTZ,
    crown: B.WOOL_RED,
    /** Its trees are giant mushrooms: a pale stem under a spotted red cap. */
    mushrooms: true,
    deco: [B.FLOWER_RED, B.TALL_GRASS],
    sky: ['#8a5cc7', '#ffd1ee'],
  },
  tropical: {
    name: 'Tropical Bay',
    top: B.SAND,
    fill: B.SAND,
    deep: B.SANDSTONE,
    speck: B.GOLD,
    trunk: B.LOG,
    crown: B.LEAVES,
    /** Palm trees: a tall trunk with fronds spread flat. */
    palms: true,
    deco: [B.TALL_GRASS],
    decoChance: 0.06,
    sky: ['#2ab3e8', '#d9f7ff'],
  },
  wilds: {
    name: 'Wild Hills',
    top: B.GRASS,
    fill: B.DIRT,
    deep: B.STONE,
    speck: B.ORE,
    trunk: B.LOG,
    crown: B.LEAVES,
    deco: [B.FLOWER_RED, B.FLOWER_YELLOW, B.TALL_GRASS, B.TALL_GRASS],
    sky: ['#58b4ff', '#d8f2ff'],
    /** Its arena floor is natural ground: hills, dips, rocks and trees (wildsHeights). */
    terrain: true,
  },
  bricktown: {
    name: 'Brick Town',
    top: B.PATH,
    fill: B.DIRT,
    deep: B.BRICK,
    speck: B.STONE_BRICKS,
    trunk: B.LOG,
    crown: B.LEAVES,
    deco: [B.LAMP, B.FLOWER_YELLOW],
    decoChance: 0.05,
    sky: ['#5f9ad8', '#f0e6d8'],
  },
}
export const MAP_IDS = Object.keys(MAPS)

/**
 * Each map is an arena theme for the round (the sky comes from the map too): the floor
 * and the ring set into it, the ring wall, the seats, the outer wall with its band and
 * crenellation trim, and the cover pillars (`cover` with a `cap`, and slim `column`s).
 */
const THEME = (floor, inlay, wall, seats, outer, band, trim, cover, cap, column) => ({ floor, inlay, wall, seats, outer, band, trim, cover, cap, column })
export const ARENA_THEMES = {
  meadow: THEME(B.GRASS, B.PATH, B.STONE_BRICKS, B.PLANKS, B.STONE_BRICKS, B.LOG, B.GOLD, B.LEAVES, B.LOG, B.LOG),
  frost: THEME(B.SNOW, B.ICE, B.STONE_BRICKS, B.SNOW, B.ICE, B.STONE_BRICKS, B.WOOL_BLUE, B.ICE, B.SNOW, B.STONE_BRICKS),
  candy: THEME(B.FROSTING, B.CANDY_STRIPE, B.CANDY_PINK, B.CANDY_PINK, B.BRICK, B.CANDY_STRIPE, B.WOOL_WHITE, B.CANDY_PINK, B.FROSTING, B.CANDY_STRIPE),
  desert: THEME(B.SAND, B.STONE_BRICKS, B.STONE_BRICKS, B.SANDSTONE, B.SANDSTONE, B.STONE_BRICKS, B.GOLD, B.QUARTZ, B.STONE_BRICKS, B.STONE_BRICKS),
  castle: THEME(B.GRASS, B.STONE_BRICKS, B.DARKSTONE, B.STONE_BRICKS, B.STONE_BRICKS, B.DARKSTONE, B.WOOL_BLUE, B.STONE_BRICKS, B.DARKSTONE, B.DARKSTONE),
  ember: THEME(B.DARKSTONE, B.GOLD, B.STONE, B.DARKSTONE, B.STONE, B.DARKSTONE, B.LAMP, B.STONE, B.GOLD, B.DARKSTONE),
  autumn: THEME(B.GRASS, B.PATH, B.BRICK, B.PLANKS, B.LOG, B.BRICK, B.WOOL_RED, B.WOOL_YELLOW, B.LOG, B.LOG),
  marble: THEME(B.QUARTZ, B.GOLD, B.QUARTZ, B.QUARTZ, B.QUARTZ, B.STONE_BRICKS, B.GOLD, B.QUARTZ, B.GOLD, B.QUARTZ),
  jungle: THEME(B.GRASS, B.DARKSTONE, B.STONE_BRICKS, B.STONE_BRICKS, B.STONE_BRICKS, B.LEAVES, B.LEAVES, B.LEAVES, B.STONE_BRICKS, B.LOG),
  mushroom: THEME(B.GRASS, B.WOOL_WHITE, B.QUARTZ, B.WOOL_RED, B.QUARTZ, B.WOOL_RED, B.WOOL_WHITE, B.WOOL_RED, B.WOOL_WHITE, B.QUARTZ),
  tropical: THEME(B.SAND, B.PLANKS, B.SANDSTONE, B.PLANKS, B.SANDSTONE, B.WOOL_RED, B.WOOL_WHITE, B.LEAVES, B.LOG, B.LOG),
  bricktown: THEME(B.PATH, B.STONE_BRICKS, B.BRICK, B.STONE_BRICKS, B.BRICK, B.STONE_BRICKS, B.LAMP, B.BRICK, B.STONE_BRICKS, B.BRICK),
  /** Natural ground instead of a laid floor: no inlays, trees and boulders for cover. */
  wilds: { ...THEME(B.GRASS, B.PATH, B.STONE_BRICKS, B.PLANKS, B.STONE_BRICKS, B.LOG, B.GOLD, B.LEAVES, B.LOG, B.LOG), terrain: true },
}

function tree(world, map, x, y, z, rng) {
  if (map.mushrooms) {
    const h = 3 + Math.floor(rng() * 2)
    for (let i = 0; i < h; i += 1) world.set(x, y + i, z, B.QUARTZ)
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dz = -2; dz <= 2; dz += 1) {
        if (Math.abs(dx) === 2 && Math.abs(dz) === 2) continue
        const spot = (dx + dz * 3 + h) % 4 === 0
        if (world.get(x + dx, y + h, z + dz) === B.AIR) world.set(x + dx, y + h, z + dz, spot ? B.WOOL_WHITE : B.WOOL_RED)
      }
    }
    world.set(x, y + h + 1, z, B.WOOL_RED)
    return
  }
  if (map.palms) {
    const h = 5 + Math.floor(rng() * 2)
    for (let i = 0; i < h; i += 1) world.set(x, y + i, z, B.LOG)
    const top = y + h
    world.set(x, top, z, B.LEAVES)
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let r = 1; r <= 2; r += 1) if (world.get(x + dx * r, top, z + dz * r) === B.AIR) world.set(x + dx * r, top, z + dz * r, B.LEAVES)
      if (world.get(x + dx * 3, top - 1, z + dz * 3) === B.AIR) world.set(x + dx * 3, top - 1, z + dz * 3, B.LEAVES)
    }
    return
  }
  if (map.pillars) {
    // A marble column with a gold cap.
    const h = 3 + Math.floor(rng() * 2)
    for (let i = 0; i < h; i += 1) world.set(x, y + i, z, B.QUARTZ)
    world.set(x, y + h, z, B.GOLD)
    return
  }
  if (!map.crown && map.trunk === B.LOG) {
    // A dead tree: a crooked trunk with a stub of a branch.
    const h = 3 + Math.floor(rng() * 2)
    for (let i = 0; i < h; i += 1) world.set(x, y + i, z, B.LOG)
    const [dx, dz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(rng() * 4)]
    world.set(x + dx, y + h - 1, z + dz, B.LOG)
    return
  }
  if (map.trunk === B.CACTUS) {
    const h = 2 + Math.floor(rng() * 2)
    for (let i = 0; i < h; i += 1) world.set(x, y + i, z, B.CACTUS)
    return
  }
  const h = 4 + Math.floor(rng() * 2)
  for (let i = 0; i < h; i += 1) world.set(x, y + i, z, map.trunk)
  if (!map.crown) return
  const crown = map.crowns ? map.crowns[Math.floor(rng() * map.crowns.length)] : map.crown
  const cy = y + h - 1
  for (let dy = -1; dy <= 2; dy += 1) {
    const r = dy >= 1 ? 1 : 2
    for (let dx = -r; dx <= r; dx += 1) {
      for (let dz = -r; dz <= r; dz += 1) {
        if (Math.abs(dx) === r && Math.abs(dz) === r && (dy === 2 || rng() < 0.5)) continue
        if (dx === 0 && dz === 0 && dy < 1) continue
        if (world.get(x + dx, cy + dy, z + dz) === B.AIR) world.set(x + dx, cy + dy, z + dz, crown)
      }
    }
  }
}

// --- The race course ------------------------------------------------------------------

/** Fills the box between two corners (inclusive) with `id`. */
function fillBox(world, x0, y0, z0, x1, y1, z1, id) {
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) for (let z = z0; z <= z1; z += 1) world.set(x, y, z, id)
}

/**
 * One section's layout, shared by every lane: lucky blocks (floor column 0..4, z
 * offset, rare?) and the obstacle across the lane. Sections alternate a hurdle row
 * (jump it) and stone pillars at the edges (go round them, or break them).
 */
/** What can stand across a section of every lane (all lanes get the same). */
const OBSTACLES = ['hurdle', 'pillars', 'gap', 'pad', 'speed']

/**
 * The whole course's plan: each section's lucky blocks, and an obstacle that's never the
 * same as the one before (the first section has none).
 */
function coursePlans(rng, mode) {
  const plans = []
  let prev = null
  for (let s = 0; s < SECTIONS; s += 1) {
    const plan = sectionPlan(rng, s, mode)
    if (s > 0) {
      const choices = OBSTACLES.filter((o) => o !== prev)
      plan.obstacle = choices[Math.floor(rng() * choices.length)]
      prev = plan.obstacle
    }
    plans.push(plan)
  }
  return plans
}

function sectionPlan(rng, s, mode) {
  const slots = [3, 7, 13, 17, 15].slice(0, Math.min(5, mode.luckyPerIsland + 1))
  const lucky = slots.map((dz) => ({ col: Math.floor(rng() * LANE_W), dz, rare: rng() < mode.rareChance }))
  const obstacle = s === 0 ? null : s % 2 ? 'hurdle' : 'pillars'
  return { lucky, obstacle }
}

/**
 * The plaza between the finish portals and the arena gate: quartz with a gold edge and a
 * low rail, a garden bed with a little tree on either side, lamp posts along the rail and
 * an arch over the way into the arena. The middle stays clear from every portal to the gate.
 */
function buildPlaza(world) {
  const y = TRACK_Y
  const x0 = COURSE_X0 - 2
  const x1 = COURSE_X0 + COURSE_W + 1
  const rng = mulberry32(99)
  for (let x = x0; x <= x1; x += 1) {
    for (let z = PLAZA_Z0; z <= PLAZA_Z1; z += 1) {
      const edge = x === x0 || x === x1 || z === PLAZA_Z1
      // A gold path from the portals to the gate.
      const path = Math.abs(x + 0.5 - ARENA.x) < 3 && z > PLAZA_Z0 + 1
      world.set(x, y, z, edge || path ? B.GOLD : B.QUARTZ)
      world.set(x, y - 1, z, B.QUARTZ)
    }
  }
  // A low quartz rail round the open sides, broken at the arena gate.
  for (let z = PLAZA_Z0; z <= PLAZA_Z1; z += 1) {
    world.set(x0, y + 1, z, B.QUARTZ)
    world.set(x1, y + 1, z, B.QUARTZ)
  }
  for (let x = x0; x <= x1; x += 1) if (Math.abs(x + 0.5 - ARENA.x) > 4) world.set(x, y + 1, PLAZA_Z1, B.QUARTZ)

  // Garden beds in the corners by the arena: grass, flowers and a little tree each.
  for (const side of [-1, 1]) {
    const gx = Math.round(ARENA.x + side * 22)
    const gz = PLAZA_Z1 - 7
    for (let dx = -4; dx <= 4; dx += 1) {
      for (let dz = -4; dz <= 4; dz += 1) {
        if (Math.abs(dx) + Math.abs(dz) > 6) continue
        const rim = Math.abs(dx) + Math.abs(dz) === 6 || Math.abs(dx) === 4 || Math.abs(dz) === 4
        world.set(gx + dx, y, gz + dz, rim ? B.STONE_BRICKS : B.GRASS)
        if (!rim && (dx || dz) && rng() < 0.45) world.set(gx + dx, y + 1, gz + dz, [B.FLOWER_RED, B.FLOWER_YELLOW, B.TALL_GRASS, B.TALL_GRASS][Math.floor(rng() * 4)])
      }
    }
    tree(world, MAPS.meadow, gx, y + 1, gz, rng)
  }
  // Lamp posts along both rails.
  for (let z = PLAZA_Z0 + 3; z <= PLAZA_Z1 - 3; z += 6) {
    for (const x of [x0 + 1, x1 - 1]) {
      fillBox(world, x, y + 1, z, x, y + 2, z, B.LOG)
      world.set(x, y + 3, z, B.LAMP)
    }
  }
  // The arch over the gate: quartz posts, a gold-trimmed lintel, lamps on top.
  const ax = Math.floor(ARENA.x)
  const az = PLAZA_Z1 - 1
  for (const x of [ax - 4, ax + 3]) fillBox(world, x, y + 1, az, x, y + 6, az, B.QUARTZ)
  for (let x = ax - 4; x <= ax + 3; x += 1) {
    world.set(x, y + 7, az, x === ax - 4 || x === ax + 3 ? B.QUARTZ : B.GOLD)
    world.set(x, y + 8, az, (x - ax) % 2 ? B.QUARTZ : B.AIR)
  }
  world.set(ax - 4, y + 9, az, B.LAMP)
  world.set(ax + 3, y + 9, az, B.LAMP)
}

/**
 * The colosseum, in the round's theme (the desert one is sandstone on sand): a floor
 * with a ring set in it and cover pillars, a ring wall too high to jump, tiered seats
 * and a tall outer wall with windows and crenellations. The floor has rings and eight
 * spokes set into it and a low stage in the middle (the last fight ends up there); the
 * seats step up in two colours, lamps stand on the ring wall and banners hang inside the
 * outer wall. Its gate faces the plaza.
 */
const BANNERS = [B.WOOL_RED, B.WOOL_BLUE, B.WOOL_YELLOW, B.WOOL_WHITE]

/** Where fighters line up for the battle: a ring round the middle of the arena. */
function arenaSpawnSpots() {
  const spots = []
  for (let k = 0; k < LANES; k += 1) {
    const a = (k / LANES) * Math.PI * 2 + Math.PI / LANES
    spots.push({ x: Math.floor(ARENA.x + Math.cos(a) * 21) + 0.5, y: TRACK_Y + 1, z: Math.floor(ARENA.z + Math.sin(a) * 21) + 0.5 })
  }
  return spots
}

/** The cover spots round the middle (between the stage and the spawn ring). */
function coverSpots() {
  const spots = []
  for (let k = 0; k < 8; k += 1) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8
    spots.push({ x: Math.floor(ARENA.x + Math.cos(a) * 15), z: Math.floor(ARENA.z + Math.sin(a) * 15) })
  }
  return spots
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

/**
 * The Wilds arena's ground from the round's seed: for each column of the arena floor,
 * how many blocks it rises above the floor (1-2, a hill) or sinks below it (-1, a sandy
 * dip). Gentle hills from seeded noise, flattened near the ring wall (no climbing out),
 * round the stage, at the spawn spots and along the way in from the gate - and never a
 * step of more than one block between neighbours, so players and bots can walk it all.
 * Returns `{ x0, z0, size, inside(x, z), at(x, z) }` (`at` is 0 off the floor).
 */
export function wildsHeights(seed) {
  const { x: cx, z: cz } = ARENA
  const R = ARENA_R
  const x0 = Math.floor(cx - R)
  const z0 = Math.floor(cz - R)
  const size = Math.ceil(R * 2) + 2
  const h = new Int8Array(size * size)
  const floor = new Uint8Array(size * size)
  const hills = makeNoise2D(seed ^ 0x5eed)
  const spawns = arenaSpawnSpots()
  for (let i = 0; i < size; i += 1) {
    for (let k = 0; k < size; k += 1) {
      const px = x0 + i + 0.5
      const pz = z0 + k + 0.5
      const r = Math.hypot(px - cx, pz - cz)
      if (r >= R) continue
      floor[i * size + k] = 1
      // Room for hills: none within 4 of the wall (growing over the next 3), none on or
      // round the stage, none at the spawn spots or on the way in from the gate.
      let room = Math.min(clamp01((R - 4 - r) / 3), clamp01((r - 6.5) / 3))
      for (const s of spawns) room = Math.min(room, clamp01((Math.hypot(px - s.x, pz - s.z) - 2.5) / 2.5))
      if (pz < cz) room = Math.min(room, clamp01((Math.abs(px - cx) - 3) / 2.5))
      // Raised a little, so it's mostly gentle hills, with a sandy dip only where the
      // ground is clearly low.
      const n = hills(px / 12, pz / 12) * 0.7 + hills(px / 5 + 31.7, pz / 5 - 12.3) * 0.3
      const v = (n * 3.6 + 0.45) * room
      h[i * size + k] = v >= 0.5 ? Math.min(2, Math.round(v)) : v <= -0.9 ? -1 : 0
    }
  }
  // No step higher than one block: anything above its lowest neighbour + 1 comes down.
  const get = (i, k) => (i < 0 || k < 0 || i >= size || k >= size || !floor[i * size + k] ? 0 : h[i * size + k])
  for (let changed = true; changed; ) {
    changed = false
    for (let i = 0; i < size; i += 1) {
      for (let k = 0; k < size; k += 1) {
        if (!floor[i * size + k]) continue
        const low = Math.min(get(i - 1, k), get(i + 1, k), get(i, k - 1), get(i, k + 1))
        if (h[i * size + k] > low + 1) {
          h[i * size + k] = low + 1
          changed = true
        }
      }
    }
  }
  const index = (x, z) => {
    const i = x - x0
    const k = z - z0
    return i < 0 || k < 0 || i >= size || k >= size ? -1 : i * size + k
  }
  return {
    x0,
    z0,
    size,
    inside: (x, z) => {
      const j = index(x, z)
      return j >= 0 && floor[j] === 1
    },
    at: (x, z) => {
      const j = index(x, z)
      return j >= 0 && floor[j] ? h[j] : 0
    },
  }
}

/**
 * Shapes the Wilds arena's floor: hills of grass over dirt (some of them rocky, stone
 * with ore), sand in the dips, flowers and grass tufts here and there, and trees and
 * boulders at the cover spots - all from the round's seed.
 */
function sculptWilds(world, seed) {
  const y = TRACK_Y
  const ground = wildsHeights(seed)
  const rocks = makeNoise2D(seed ^ 0x0dd5)
  const rng = mulberry32((seed ^ 0x6b1d) >>> 0)
  const spawns = arenaSpawnSpots()
  const { x0, z0, size } = ground
  for (let x = x0; x < x0 + size; x += 1) {
    for (let z = z0; z < z0 + size; z += 1) {
      if (!ground.inside(x, z)) continue
      const h = ground.at(x, z)
      if (h < 0) {
        world.set(x, y, z, B.AIR)
        world.set(x, y - 1, z, B.SAND)
      } else if (h > 0) {
        const rocky = rocks((x + 0.5) / 6, (z + 0.5) / 6) > 0.35
        world.set(x, y, z, B.DIRT)
        for (let d = 1; d <= h; d += 1) world.set(x, y + d, z, rocky ? (rng() < 0.12 ? B.ORE : B.STONE) : d === h ? B.GRASS : B.DIRT)
      }
    }
  }
  // Trees and boulders where the other arenas have their cover pillars.
  coverSpots().forEach((c, k) => {
    if (k % 2 === 0) {
      const top = y + Math.max(0, ground.at(c.x, c.z))
      world.set(c.x, top, c.z, B.DIRT)
      tree(world, MAPS.wilds, c.x, top + 1, c.z, rng)
    } else {
      const base = y + 1 + Math.max(0, Math.min(ground.at(c.x, c.z), ground.at(c.x + 1, c.z), ground.at(c.x, c.z + 1), ground.at(c.x + 1, c.z + 1)))
      fillBox(world, c.x, base, c.z, c.x + 1, base + 1, c.z + 1, B.STONE)
      world.set(c.x + (k % 4 === 1 ? 1 : 0), base + 1, c.z, B.ORE)
    }
  })
  // Flowers and tufts on open grass - never by the spawn spots (the cages go there) or
  // on the stage.
  for (let x = x0; x < x0 + size; x += 1) {
    for (let z = z0; z < z0 + size; z += 1) {
      if (!ground.inside(x, z) || rng() >= 0.07) continue
      const top = y + Math.max(0, ground.at(x, z))
      if (world.get(x, top, z) !== B.GRASS || world.get(x, top + 1, z) !== B.AIR) continue
      if (Math.hypot(x + 0.5 - ARENA.x, z + 0.5 - ARENA.z) < 5) continue
      if (spawns.some((s) => Math.abs(x + 0.5 - s.x) < 2.5 && Math.abs(z + 0.5 - s.z) < 2.5)) continue
      world.set(x, top + 1, z, MAPS.wilds.deco[Math.floor(rng() * MAPS.wilds.deco.length)])
    }
  }
}

function buildArena(world, theme, seed = 0) {
  const y = TRACK_Y
  const { x: cx, z: cz } = ARENA
  const R = ARENA_R
  for (let x = Math.floor(cx - ARENA_OUTER); x <= cx + ARENA_OUTER; x += 1) {
    for (let z = Math.floor(cz - ARENA_OUTER); z <= cz + ARENA_OUTER; z += 1) {
      const r = Math.hypot(x + 0.5 - cx, z + 0.5 - cz)
      if (r >= ARENA_OUTER) continue
      world.set(x, y - 1, z, B.SANDSTONE)
      world.set(x, y - 2, z, B.SANDSTONE)
      const angle = Math.atan2(z + 0.5 - cz, x + 0.5 - cx)
      if (r < R) {
        // The floor: rings round the middle and by the wall, spokes between them (natural
        // ground has none: sculptWilds shapes it afterwards).
        const ring = (r >= 9 && r < 10) || (r >= R - 2 && r < R - 1)
        const spoke = r > 10 && r < R - 2 && Math.abs(Math.sin(angle * 4)) * r < 0.55
        world.set(x, y, z, !theme.terrain && (ring || spoke) ? theme.inlay : theme.floor)
        // The stage in the middle: a step up, its rim inlaid, the trim at its heart.
        if (r < 4) world.set(x, y + 1, z, r < 1.2 ? theme.trim : r >= 3 ? theme.inlay : theme.floor)
        continue
      }
      world.set(x, y, z, B.SANDSTONE)
      const outer = r >= ARENA_OUTER - 2
      // The ring wall (too high to jump), seats stepping up outward, the outer wall.
      const row = Math.floor(r - R - 1)
      const top = r < R + 1 ? y + 3 : outer ? y + 12 : y + 4 + row
      const id = r < R + 1 ? theme.wall : outer ? theme.outer : row % 2 ? theme.wall : theme.seats
      for (let yy = y + 1; yy <= top; yy += 1) world.set(x, yy, z, id)
      const seg = Math.floor(((angle + Math.PI) / (Math.PI * 2)) * 48)
      // Lamps along the top of the ring wall.
      if (r < R + 1 && seg % 4 === 2 && r >= R + 0.3) world.set(x, top + 1, z, B.LAMP)
      // Banners hanging inside the outer wall, between the windows, in four colours.
      if (r >= ARENA_OUTER - 3 && r < ARENA_OUTER - 2.2 && seg % 6 === 4) {
        const banner = BANNERS[Math.floor(seg / 6) % BANNERS.length]
        for (let yy = y + 9; yy <= y + 11; yy += 1) world.set(x, yy, z, banner)
      }
      if (outer) {
        // Windows high in the outer wall, crenellations on top (every fourth one gold),
        // a stone brick band round the foot of the outside.
        if (seg % 3 === 0) for (let yy = y + 8; yy <= y + 10; yy += 1) world.set(x, yy, z, B.AIR)
        if (seg % 2 === 0) world.set(x, top + 1, z, seg % 8 === 0 ? theme.trim : theme.outer)
        if (r >= ARENA_OUTER - 1) for (let yy = y + 1; yy <= y + 2; yy += 1) world.set(x, yy, z, theme.band)
      }
    }
  }
  // The gate: a tunnel through the walls from the plaza, quartz under foot.
  for (let x = Math.floor(cx - 2.5); x <= cx + 2; x += 1) {
    for (let z = PLAZA_Z1; z < cz; z += 1) {
      if (Math.hypot(x + 0.5 - cx, z + 0.5 - cz) < R) continue
      world.set(x, y, z, B.QUARTZ)
      world.set(x, y - 1, z, B.QUARTZ)
      for (let yy = y + 1; yy <= y + 4; yy += 1) world.set(x, yy, z, B.AIR)
    }
  }
  if (theme.terrain) {
    // Natural ground: hills, dips, rocks, trees and boulders for cover.
    sculptWilds(world, seed)
  } else {
    // Cover: quartz blocks with stone brick caps and slim stone brick columns, in turn,
    // round the middle (none right in front of the gate).
    coverSpots().forEach(({ x: px, z: pz }, k) => {
      if (k % 2 === 0) {
        fillBox(world, px, y + 1, pz, px + 1, y + 3, pz + 1, theme.cover)
        fillBox(world, px, y + 4, pz, px + 1, y + 4, pz + 1, theme.cap)
      } else {
        fillBox(world, px, y + 1, pz, px, y + 4, pz, theme.column)
      }
    })
  }
  return arenaSpawnSpots()
}

/**
 * The lanes: floor, rails and the invisible wall over them, the start pads (with the
 * glass cages floating over them when `cages`), the checkered strips, the sections'
 * obstacles and lucky blocks (the same in every lane), a Mega block before the finish
 * and the finish portals. Returns `{ spawns, lucky, checkpoints }`.
 */
function buildCourse(world, plans, cages) {
  const y = TRACK_Y
  const spawns = []
  const lucky = []
  const checkpoints = []
  for (let s = 1; s < SECTIONS; s += 1) checkpoints.push(LANE_START + s * SECTION_LEN)
  const stripes = [LANE_START, LANE_START + 1, ...checkpoints, LANE_END - 2, LANE_END - 1]

  for (let i = 0; i < LANES; i += 1) {
    const floor = LANE_FLOORS[i]
    const rail = LANE_RAILS[i]
    const x0 = laneX0(i)
    const xr = x0 + LANE_PITCH - 1
    const fx0 = x0 + 1
    const fx1 = x0 + LANE_W
    // The floor (under the rails too), the rails, the invisible wall above them.
    for (let z = START_Z - 1; z <= LANE_END; z += 1) {
      for (let x = x0; x <= xr; x += 1) world.set(x, y, z, floor)
      for (const x of [x0, xr]) {
        world.set(x, y + 1, z, rail)
        for (let yy = y + 2; yy <= y + 5; yy += 1) world.set(x, yy, z, B.BARRIER)
      }
    }
    // The back of the start pad (facing the lobby), walled the same way.
    for (let x = fx0; x <= fx1; x += 1) {
      world.set(x, y + 1, START_Z - 1, rail)
      for (let yy = y + 2; yy <= y + 5; yy += 1) world.set(x, yy, START_Z - 1, B.BARRIER)
    }
    // The cage floats over the start pad: a glass floor, walls and a lid. When it opens
    // you drop into your lane.
    const sx = Math.floor(laneMidX(i))
    const feet = y + 1 + CAGE_LIFT
    if (cages) {
      world.set(sx, feet - 1, SPAWN_Z, B.CAGE)
      for (let yy = feet; yy <= feet + 2; yy += 1) {
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) world.set(sx + dx, yy, SPAWN_Z + dz, B.CAGE)
      }
      world.set(sx, feet + 3, SPAWN_Z, B.CAGE)
    }
    spawns.push({ x: sx + 0.5, y: feet, z: SPAWN_Z + 0.5, yaw: Math.PI })

    // Checkered strips: the start line, each checkpoint, the finish line.
    for (let x = fx0; x <= fx1; x += 1) for (const z of stripes) world.set(x, y, z, B.CHECKER)

    plans.forEach((plan, s) => {
      const z0 = LANE_START + s * SECTION_LEN
      if (plan.obstacle === 'hurdle') {
        for (let x = fx0; x <= fx1; x += 1) world.set(x, y + 1, z0 + 10, B.STONE_BRICKS)
      } else if (plan.obstacle === 'pillars') {
        for (const x of [fx0, fx1]) fillBox(world, x, y + 1, z0 + 9, x, y + 2, z0 + 11, B.STONE)
      } else if (plan.obstacle === 'gap') {
        // A two-block gap across the lane: jump it (or bridge it). Fall in and you're
        // back at the checkpoint.
        for (let x = fx0; x <= fx1; x += 1) for (const dz of [10, 11]) world.set(x, y, z0 + dz, B.AIR)
      } else if (plan.obstacle === 'pad') {
        // A jump pad, then a wall too high to jump: the pad throws you over it (or dig through).
        for (let x = fx0; x <= fx1; x += 1) {
          world.set(x, y, z0 + 8, B.JUMP_PAD)
          fillBox(world, x, y + 1, z0 + 10, x, y + 3, z0 + 10, B.STONE_BRICKS)
        }
      } else if (plan.obstacle === 'speed') {
        // Speed strips down the lane.
        for (let x = fx0; x <= fx1; x += 1) for (let dz = 4; dz <= 12; dz += 1) world.set(x, y, z0 + dz, B.SPEED_STRIP)
      }
      for (const l of plan.lucky) {
        const lx = fx0 + l.col
        const lz = z0 + l.dz
        world.set(lx, y + 1, lz, l.rare ? B.LUCKY_RARE : B.LUCKY)
        lucky.push({ x: lx, y: y + 1, z: lz, rare: l.rare, lane: i })
      }
    })
    // A Mega Lucky Block just before the finish line.
    world.set(sx, y + 1, LANE_END - 4, B.LUCKY_RARE)
    lucky.push({ x: sx, y: y + 1, z: LANE_END - 4, rare: true, lane: i })

    // The finish portal: lane-coloured posts, a checkered lintel, a glowing pane.
    for (let yy = y + 1; yy <= y + 5; yy += 1) {
      world.set(x0, yy, LANE_END, rail)
      world.set(xr, yy, LANE_END, rail)
      for (let x = fx0; x <= fx1; x += 1) world.set(x, yy, LANE_END, B.PORTAL)
    }
    for (let x = x0; x <= xr; x += 1) world.set(x, y + 6, LANE_END, x % 2 ? B.CHECKER : rail)
  }
  return { spawns, lucky, checkpoints }
}

/**
 * The lobby (the "hub"): a little village square floating right in front of the lanes'
 * start, so the whole race lies ahead of you while you wait. A worn path runs from the
 * spawn to the start line, round a plaza with a fountain, between flower beds, lantern
 * posts and cherry-blossom trees. The toy shop (the sword case stall) and a cottage with a
 * pumpkin patch face each other across it; the leaderboard is a notice board with its own
 * little roof on the west side; a pond with giant toadstools sits on the east. A low hedge
 * runs round the edge with an invisible wall over it: the view stays open, nobody falls
 * off. It is in the round's world too (built the same way every time), so the lobby and
 * the round look like one place: when the round starts you're simply up in your cage over
 * your lane. Our own blocks and textures throughout.
 */
function buildHub(world) {
  const rng = mulberry32(1337)
  const y = TRACK_Y
  const X0 = COURSE_X0 - 2
  const X1 = COURSE_X0 + COURSE_W + 1
  // The middle line runs between columns cx - 1 and cx; `mirror` swaps the two sides.
  const cx = Math.floor(ARENA.x)
  const mirror = (x) => 2 * cx - 1 - x
  const set = (x, yy, z, id) => world.set(x, yy, z, id)
  const get = (x, yy, z) => world.get(x, yy, z)
  const fill = (x0, y0, z0, x1, y1, z1, id) => fillBox(world, x0, y0, z0, x1, y1, z1, id)
  // Rounded corners on the lobby's far (south) side; it meets the lanes square on.
  const inHub = (x, z) => x >= X0 && x <= X1 && z >= HUB_Z0 && z <= HUB_Z1 && !(Math.min(x - X0, X1 - x) + (z - HUB_Z0) < 6)
  const edgeDist = (x, z) => Math.min(x - X0, X1 - x, z - HUB_Z0)
  /** The rim, plus the corners beside the lanes (the lanes' own back wall closes the rest of the north side). */
  const isEdge = (x, z) => inHub(x, z) && (!inHub(x - 1, z) || !inHub(x + 1, z) || !inHub(x, z - 1) || (z === HUB_Z1 && (x < COURSE_X0 || x >= COURSE_X0 + COURSE_W)))
  const FLOWERS = [B.FLOWER_RED, B.FLOWER_YELLOW, B.FLOWER_PINK, B.FLOWER_BLUE, B.FLOWER_WHITE]
  const flower = () => FLOWERS[Math.floor(rng() * FLOWERS.length)]
  /** A plant, only on bare grass with nothing on it (never on a path, a floor or the edge). */
  const plant = (x, z, id) => {
    if (inHub(x, z) && !isEdge(x, z) && get(x, y, z) === B.GRASS && get(x, y + 1, z) === B.AIR) set(x, y + 1, z, id)
  }
  const lantern = (x, z) => {
    fill(x, y + 1, z, x, y + 2, z, B.LOG)
    set(x, y + 3, z, B.LAMP)
  }
  /** A peaked roof over a 7x7 house at (x, z): five layers, the ridge running east-west. */
  const roof = (x, z, id) => {
    for (let k = 0; k <= 4; k += 1) fill(x - 4, y + 5 + k, z - 4 + k, x + 4, y + 5 + k, z + 4 - k, id)
  }

  // The ground: grass, over a rocky underside that tapers away below.
  for (let x = X0; x <= X1; x += 1) {
    for (let z = HUB_Z0; z <= HUB_Z1; z += 1) {
      if (!inHub(x, z)) continue
      set(x, y, z, B.GRASS)
      const depth = Math.min(9, 2 + Math.floor(edgeDist(x, z) * 0.5 + rng() * 1.5))
      for (let d = 1; d <= depth; d += 1) set(x, y - d, z, d < 3 ? B.DIRT : rng() < 0.08 ? B.ORE : B.STONE)
    }
  }

  // The edge: a low hedge with an invisible wall over it (too high to jump, easy to see
  // over), lantern posts in step on both sides.
  const fromMiddle = (x) => (x < cx ? cx - 1 - x : x - cx)
  for (let x = X0; x <= X1; x += 1) {
    for (let z = HUB_Z0; z <= HUB_Z1; z += 1) {
      if (!isEdge(x, z)) continue
      const post = (z === HUB_Z0 && fromMiddle(x) % 8 === 4) || ((x === X0 || x === X1) && (HUB_Z1 - z) % 8 === 0)
      if (post) lantern(x, z)
      else set(x, y + 1, z, B.LEAVES)
      fill(x, post ? y + 4 : y + 2, z, x, y + 4, z, B.BARRIER)
    }
  }

  // A worn dirt path from the spawn to the start line, a checkered strip at its end, and
  // side paths to the shop and the cottage, which face each other across it at row SZ.
  for (let z = HUB_Z0 + 3; z < HUB_Z1; z += 1) {
    for (let x = cx - 2; x <= cx + 1; x += 1) set(x, y, z, B.PATH)
    for (const x of [cx - 3, cx + 2]) if (rng() < 0.35) set(x, y, z, B.PATH)
  }
  for (let x = X0 + 1; x < X1; x += 1) set(x, y, HUB_Z1, (x + HUB_Z1) % 2 ? B.CHECKER : B.QUARTZ)
  const SZ = HUB_Z0 + 11
  for (let x = mirror(cx + 10); x <= cx + 10; x += 1) for (let z = SZ - 1; z <= SZ + 1; z += 1) set(x, y, z, B.PATH)

  // The plaza: path tiles with a quartz rim round a fountain, a lantern on each diagonal.
  const PZ = HUB_Z0 + 18 // its middle, between rows PZ - 1 and PZ
  const plazaD = (x, z) => Math.hypot(x + 0.5 - cx, z + 0.5 - PZ)
  for (let x = cx - 7; x < cx + 7; x += 1) {
    for (let z = PZ - 7; z < PZ + 7; z += 1) {
      const d = plazaD(x, z)
      if (d <= 6.6) set(x, y, z, d > 5.6 ? B.QUARTZ : B.PATH)
    }
  }
  for (let x = cx - 3; x < cx + 3; x += 1) {
    for (let z = PZ - 3; z < PZ + 3; z += 1) {
      const d = plazaD(x, z)
      if (d > 3.05) continue
      set(x, y, z, B.QUARTZ)
      set(x, y + 1, z, d > 2.1 ? B.QUARTZ : B.WATER)
    }
  }
  fill(cx - 1, y + 1, PZ - 1, cx, y + 2, PZ, B.QUARTZ)
  fill(cx - 1, y + 3, PZ - 1, cx, y + 3, PZ, B.WATER)
  for (const x of [cx - 5, mirror(cx - 5)]) for (const z of [PZ - 5, PZ + 4]) lantern(x, z)

  // Flower pots round the plaza: the diamond shop's best items float over the gold in them.
  const pedestals = []
  for (const z of [PZ - 4, PZ + 4]) {
    for (const x of [cx - 8, mirror(cx - 8)]) {
      fill(x - 1, y + 1, z - 1, x + 1, y + 2, z + 1, B.BRICK)
      set(x, y + 3, z, B.GOLD)
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) set(x + dx, y + 3, z + dz, flower())
      pedestals.push({ x: x + 0.5, y: y + 4.6, z: z + 0.5 })
    }
  }

  // The toy shop: a wooden floor and log posts, a plaster back wall with a window, counters
  // on its sides, lanterns at the front and a big red roof; open to the path, the sword
  // case floating over a blue rug inside. Its sign floats over the roof.
  const stations = []
  const sx = cx + 14
  {
    const x = sx
    const z = SZ
    fill(x - 3, y, z - 3, x + 3, y, z + 3, B.PLANKS)
    for (const dx of [-3, 3]) for (const dz of [-3, 3]) fill(x + dx, y + 1, z + dz, x + dx, y + 4, z + dz, B.LOG)
    fill(x + 3, y + 1, z - 2, x + 3, y + 4, z + 2, B.PLASTER)
    fill(x + 3, y + 2, z - 1, x + 3, y + 3, z + 1, B.GLASS)
    for (const dz of [-3, 3]) fill(x - 2, y + 1, z + dz, x + 2, y + 1, z + dz, B.PLANKS)
    fill(x - 1, y + 1, z - 1, x + 1, y + 1, z + 1, B.WOOL_BLUE)
    for (const dz of [-3, 3]) set(x - 3, y + 4, z + dz, B.LAMP)
    roof(x, z, B.ROOF_RED)
    stations.push({ id: 'case:sword', x: x + 0.5, y: y + 2, z: z + 0.5, r: 4, labelY: y + 11.5 })
  }

  // Across the path, a cottage: plaster walls in a log frame, a wooden door facing the
  // path, windows (flower boxes under the front ones), a teal roof and a brick chimney;
  // a pumpkin patch and hay bales beside it.
  {
    const x = mirror(sx)
    const z = SZ
    fill(x - 3, y, z - 3, x + 3, y, z + 3, B.PLANKS)
    for (let dx = -3; dx <= 3; dx += 1) {
      for (let dz = -3; dz <= 3; dz += 1) {
        if (Math.abs(dx) !== 3 && Math.abs(dz) !== 3) continue
        const corner = Math.abs(dx) === 3 && Math.abs(dz) === 3
        for (let yy = y + 1; yy <= y + 4; yy += 1) set(x + dx, yy, z + dz, corner || yy === y + 4 ? B.LOG : B.PLASTER)
      }
    }
    fill(x + 3, y + 1, z, x + 3, y + 2, z, B.PLANKS)
    for (const dz of [-2, 2]) {
      fill(x + 3, y + 2, z + dz, x + 3, y + 3, z + dz, B.GLASS)
      set(x + 4, y + 1, z + dz, B.PLANKS)
      set(x + 4, y + 2, z + dz, flower())
    }
    for (const dz of [-3, 3]) fill(x - 1, y + 2, z + dz, x + 1, y + 3, z + dz, B.GLASS)
    roof(x, z, B.ROOF_TEAL)
    fill(x - 2, y + 5, z + 2, x - 2, y + 9, z + 2, B.BRICK)
    // The patch: tilled earth, pumpkins, a few weeds; two bales by it, one on top.
    fill(x - 4, y, z - 8, x + 2, y, z - 6, B.DIRT)
    for (const [dx, dz] of [[-3, -7], [-1, -8], [0, -6], [2, -7]]) set(x + dx, y + 1, z + dz, B.PUMPKIN)
    for (const [dx, dz] of [[-4, -6], [1, -8], [-2, -6]]) set(x + dx, y + 1, z + dz, B.TALL_GRASS)
    fill(x - 6, y + 1, z - 7, x - 6, y + 1, z - 6, B.HAY)
    set(x - 6, y + 2, z - 6, B.HAY)
  }

  // The leaderboard: a notice board in a log frame on the west side, under a little roof,
  // a lantern either end.
  const bx = X0 + 1
  const bz0 = HUB_Z0 + 16
  const bz1 = HUB_Z0 + 28
  for (let z = bz0; z <= bz1; z += 1) {
    for (let yy = y + 1; yy <= y + 8; yy += 1) {
      const frame = z === bz0 || z === bz1 || yy === y + 1 || yy === y + 8
      set(bx, yy, z, frame ? B.LOG : B.DARKSTONE)
    }
  }
  fill(bx - 1, y + 9, bz0 - 1, bx + 1, y + 9, bz1 + 1, B.ROOF_RED)
  fill(bx, y + 10, bz0 - 1, bx, y + 10, bz1 + 1, B.ROOF_RED)
  for (const z of [bz0 - 1, bz1 + 1]) lantern(bx, z)

  // A pond on the east side, reeds and flowers round it; two giant toadstools by it and
  // little ones about.
  const px = cx + 20
  const pz = HUB_Z0 + 24
  for (let x = px - 6; x <= px + 6; x += 1) {
    for (let z = pz - 4; z <= pz + 4; z += 1) {
      const e = ((x + 0.5 - px) / 4.6) ** 2 + ((z + 0.5 - pz) / 3.1) ** 2
      if (e <= 1) set(x, y, z, B.WATER)
      else if (e <= 1.5 && rng() < 0.6) plant(x, z, rng() < 0.45 ? B.TALL_GRASS : flower())
    }
  }
  const toadstool = (x, z, h) => {
    fill(x, y + 1, z, x, y + h, z, B.QUARTZ)
    for (let dx = -2; dx <= 2; dx += 1) for (let dz = -2; dz <= 2; dz += 1) if (Math.abs(dx) + Math.abs(dz) < 4) set(x + dx, y + h + 1, z + dz, B.MUSHROOM)
    fill(x - 1, y + h + 2, z - 1, x + 1, y + h + 2, z + 1, B.MUSHROOM)
  }
  toadstool(px + 5, pz + 3, 4)
  toadstool(px - 4, pz + 3, 3)
  for (const [x, z] of [[px + 1, pz - 5], [px + 6, pz - 3], [px - 8, pz + 2], [mirror(sx) - 6, SZ - 4], [X0 + 3, SZ]]) {
    if (get(x, y, z) !== B.GRASS || get(x, y + 1, z) !== B.AIR) continue
    set(x, y + 1, z, B.QUARTZ)
    set(x, y + 2, z, B.MUSHROOM)
  }

  // Cherry-blossom trees: two by the start line, one either side further back - petals
  // fallen round each - and a green tree in each near corner.
  const blossom = (x, z) => {
    const h = 4 + Math.floor(rng() * 2)
    fill(x, y + 1, z, x, y + h, z, B.LOG)
    for (let dx = -3; dx <= 3; dx += 1) {
      for (let dy = -1; dy <= 2; dy += 1) {
        for (let dz = -3; dz <= 3; dz += 1) {
          const d = Math.hypot(dx, dy * 1.35, dz)
          if (d <= 2.9 - (rng() < 0.2 ? 0.7 : 0) && get(x + dx, y + h + dy, z + dz) === B.AIR) set(x + dx, y + h + dy, z + dz, B.BLOSSOM)
        }
      }
    }
    for (let i = 0; i < 6; i += 1) {
      const dx = Math.floor(rng() * 5) - 2
      const dz = Math.floor(rng() * 5) - 2
      if ((dx || dz) && get(x + dx, y + h - 2, z + dz) === B.AIR && get(x + dx, y + h - 1, z + dz) === B.BLOSSOM) set(x + dx, y + h - 2, z + dz, B.BLOSSOM)
    }
    for (let i = 0; i < 7; i += 1) plant(x + Math.floor(rng() * 7) - 3, z + Math.floor(rng() * 7) - 3, B.FLOWER_PINK)
  }
  for (const x of [cx - 7, mirror(cx - 7)]) blossom(x, HUB_Z1 - 3)
  for (const x of [X0 + 6, mirror(X0 + 6)]) blossom(x, SZ + 2)
  for (const x of [X0 + 4, mirror(X0 + 4)]) tree(world, MAPS.meadow, x, y + 1, HUB_Z0 + 7, rng)

  // Flower beds along the path near the spawn and the start line.
  for (const x of [cx - 5, cx - 4, mirror(cx - 5), mirror(cx - 4)]) {
    for (let z = HUB_Z0 + 3; z <= SZ - 2; z += 1) if (rng() < 0.8) plant(x, z, flower())
    for (let z = HUB_Z1 - 3; z < HUB_Z1; z += 1) if (rng() < 0.8) plant(x, z, flower())
  }

  // A ring of flowers round the plaza, then a sprinkle of flowers and grass on the rest
  // (none right in front of the leaderboard).
  for (let x = cx - 8; x < cx + 8; x += 1) {
    for (let z = PZ - 8; z < PZ + 8; z += 1) {
      const d = plazaD(x, z)
      if (d > 6.6 && d <= 7.6) plant(x, z, flower())
    }
  }
  for (let x = X0; x <= X1; x += 1) {
    for (let z = HUB_Z0; z <= HUB_Z1; z += 1) {
      if (x <= bx + 3 && z >= bz0 - 1 && z <= bz1 + 1) continue
      const r = rng()
      if (r < 0.05) plant(x, z, B.TALL_GRASS)
      else if (r < 0.085) plant(x, z, flower())
    }
  }

  // Lucky blocks to pop while you wait for a round (they come back a few seconds later):
  // one either side of the spawn, one either side of the fountain.
  const practice = []
  for (const [x, z] of [[cx - 4, HUB_Z0 + 6], [mirror(cx - 4), HUB_Z0 + 6], [cx - 5, PZ - 1], [mirror(cx - 5), PZ - 1]]) {
    set(x, y + 1, z, B.LUCKY)
    practice.push({ x, y: y + 1, z })
  }

  // Where lucky stars can sit while you wait: every spot you can walk to from the spawn
  // (ground underfoot, room for a body, steps of one block at most), not right at the spawn.
  const feetAt = (x, z) => {
    for (let fy = y + 3; fy >= y; fy -= 1) {
      if (world.isSolid(x, fy - 1, z)) return world.isSolid(x, fy, z) || world.isSolid(x, fy + 1, z) ? -1 : fy
    }
    return -1
  }
  const starSpots = []
  const seen = new Set()
  const queue = [[cx, HUB_Z0 + 6]]
  seen.add(`${cx},${HUB_Z0 + 6}`)
  while (queue.length) {
    const [x, z] = queue.shift()
    const fy = feetAt(x, z)
    if (fy < 0) continue
    if (Math.hypot(x + 0.5 - cx, z + 0.5 - (HUB_Z0 + 6.5)) > 3) starSpots.push({ x: x + 0.5, y: fy, z: z + 0.5 })
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx
      const nz = z + dz
      const key = `${nx},${nz}`
      if (seen.has(key) || !inHub(nx, nz)) continue
      const ny = feetAt(nx, nz)
      if (ny < 0 || Math.abs(ny - fy) > 1) continue
      seen.add(key)
      queue.push([nx, nz])
    }
  }

  return {
    spawn: { x: cx, y: y + 1, z: HUB_Z0 + 6.5, yaw: Math.PI },
    stations,
    pedestals,
    practice,
    starSpots,
    board: { x: bx + 0.52, y: y + 4.5, z: HUB_Z0 + 22.5, w: 11, h: 6, ry: Math.PI / 2 },
    title: { x: cx, y: y + 14, z: START_Z + 4 },
  }
}

/**
 * Builds a round's world: the lobby in front, then the race course (the map picks the
 * sky and the arena's theme).
 * @returns {{ world: VoxelWorld, spawns: {x,y,z,yaw}[], lucky: {x,y,z,rare,lane}[],
 *   middle: {x,y,z}, arenaSpawns: {x,y,z}[], checkpoints: number[], finishZ: number }}
 *   spawns are the floating cages' floors (feet), one per lane, in lane order;
 *   checkpoints the z of each checkpoint strip after the start line.
 */
export function generateMatch(mapId, seed, modeId = 'classic') {
  const mode = MODES[modeId] || MODES.classic
  const rng = mulberry32(seed)
  const world = new VoxelWorld(MATCH_SIZE.x, MATCH_SIZE.y, MATCH_SIZE.z)
  world.groundY = TRACK_Y
  const plans = coursePlans(rng, mode)
  buildHub(world)
  const course = buildCourse(world, plans, true)
  buildPlaza(world)
  const arenaSpawns = buildArena(world, ARENA_THEMES[mapId] || ARENA_THEMES.desert, seed)
  return {
    world,
    spawns: course.spawns,
    lucky: course.lucky,
    middle: { x: ARENA.x, y: TRACK_Y + 1, z: ARENA.z },
    arenaSpawns,
    checkpoints: course.checkpoints,
    finishZ: LANE_END,
  }
}

// --- The lobby ----------------------------------------------------------------------------

/**
 * The lobby's world: the hub, and the whole course ahead of it (lucky blocks on show,
 * no cages) with the plaza and the desert arena at the end - the same layout as a
 * round's, so stepping into a round never changes the view. The wall at the back of the
 * start pads keeps everyone on the hub. Static: nobody can break or place blocks here.
 */
export function generateLobby() {
  const world = new VoxelWorld(MATCH_SIZE.x, MATCH_SIZE.y, MATCH_SIZE.z)
  world.groundY = TRACK_Y
  const hub = buildHub(world)
  const rng = mulberry32(2024)
  buildCourse(world, coursePlans(rng, MODES.classic), false)
  buildPlaza(world)
  buildArena(world, ARENA_THEMES.desert)
  return { world, ...hub, center: { x: hub.title.x, z: hub.title.z } }
}
