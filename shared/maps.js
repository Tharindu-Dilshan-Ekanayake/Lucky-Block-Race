import { MODES } from './balance.js'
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

function buildArena(world, theme) {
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
        // The floor: rings round the middle and by the wall, spokes between them.
        const ring = (r >= 9 && r < 10) || (r >= R - 2 && r < R - 1)
        const spoke = r > 10 && r < R - 2 && Math.abs(Math.sin(angle * 4)) * r < 0.55
        world.set(x, y, z, ring || spoke ? theme.inlay : theme.floor)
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
  // Cover: quartz blocks with stone brick caps and slim stone brick columns, in turn,
  // round the middle (none right in front of the gate).
  for (let k = 0; k < 8; k += 1) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8
    const px = Math.floor(cx + Math.cos(a) * 15)
    const pz = Math.floor(cz + Math.sin(a) * 15)
    if (k % 2 === 0) {
      fillBox(world, px, y + 1, pz, px + 1, y + 3, pz + 1, theme.cover)
      fillBox(world, px, y + 4, pz, px + 1, y + 4, pz + 1, theme.cap)
    } else {
      fillBox(world, px, y + 1, pz, px, y + 4, pz, theme.column)
    }
  }
  // Where fighters line up for the battle: a ring round the middle.
  const spawns = []
  for (let k = 0; k < LANES; k += 1) {
    const a = (k / LANES) * Math.PI * 2 + Math.PI / LANES
    spawns.push({ x: Math.floor(cx + Math.cos(a) * 21) + 0.5, y: y + 1, z: Math.floor(cz + Math.sin(a) * 21) + 0.5 })
  }
  return spawns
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
 * The lobby (the "hub"): a small fenced plaza floating right in front of the lanes'
 * start, so the whole race lies ahead of you while you wait. A gold runway runs from the spawn up
 * to the start line between showcase pedestals and candy canes; the two case stalls sit
 * by the spawn, the leaderboard on the west wall, a fountain on the east side, with
 * flower beds, hedges, little trees and lamp posts round the edge. It is in the round's
 * world too (built the same way every time), so the lobby and the round look like one
 * place: when the round starts you're simply up in your cage over your lane.
 */
function buildHub(world) {
  const rng = mulberry32(1337)
  const y = TRACK_Y
  const X0 = COURSE_X0 - 2
  const X1 = COURSE_X0 + COURSE_W + 1
  const cx = Math.floor(ARENA.x)
  const set = (x, yy, z, id) => world.set(x, yy, z, id)
  const fill = (x0, y0, z0, x1, y1, z1, id) => fillBox(world, x0, y0, z0, x1, y1, z1, id)
  // Rounded corners on the lobby's far (south) side; it meets the lanes square on.
  const inHub = (x, z) => x >= X0 && x <= X1 && z >= HUB_Z0 && z <= HUB_Z1 && !(Math.min(x - X0, X1 - x) + (z - HUB_Z0) < 6)
  const edgeDist = (x, z) => Math.min(x - X0, X1 - x, z - HUB_Z0)

  // The floor: stone bricks with a quartz rim, and a tapering rocky underside.
  for (let x = X0; x <= X1; x += 1) {
    for (let z = HUB_Z0; z <= HUB_Z1; z += 1) {
      if (!inHub(x, z)) continue
      const rim = !inHub(x - 1, z) || !inHub(x + 1, z) || !inHub(x, z - 1)
      set(x, y, z, rim ? B.QUARTZ : B.STONE_BRICKS)
      const depth = Math.min(9, 2 + Math.floor(edgeDist(x, z) * 0.5 + rng() * 1.5))
      for (let d = 1; d <= depth; d += 1) set(x, y - d, z, d < 3 ? B.DIRT : rng() < 0.08 ? B.ORE : B.STONE)
    }
  }

  // A fence all round (a quartz wall with glass on top: too high to jump, easy to see
  // through), quartz posts with lamps every few blocks. The lanes' own back wall closes
  // the north side; the fence closes the corners beside it.
  let post = 0
  const fence = (x, z) => {
    post += 1
    const isPost = post % 6 === 0
    set(x, y + 1, z, isPost ? B.STONE_BRICKS : B.QUARTZ)
    set(x, y + 2, z, isPost ? B.STONE_BRICKS : B.GLASS)
    if (isPost) set(x, y + 3, z, B.LAMP)
  }
  for (let x = X0; x <= X1; x += 1) {
    for (let z = HUB_Z0; z <= HUB_Z1; z += 1) {
      if (!inHub(x, z)) continue
      const rim = !inHub(x - 1, z) || !inHub(x + 1, z) || !inHub(x, z - 1)
      const besideLanes = z === HUB_Z1 && (x < COURSE_X0 || x >= COURSE_X0 + COURSE_W)
      if (rim || besideLanes) fence(x, z)
    }
  }

  // The gold runway, quartz edged, from the spawn to the start line.
  for (let z = HUB_Z0 + 4; z <= HUB_Z1; z += 1) for (let x = cx - 3; x <= cx + 2; x += 1) set(x, y, z, x === cx - 3 || x === cx + 2 ? B.QUARTZ : B.GOLD)
  // A checkered start strip right in front of the lanes.
  for (let x = X0 + 1; x < X1; x += 1) set(x, y, HUB_Z1, (x + HUB_Z1) % 2 ? B.CHECKER : B.QUARTZ)

  // Showcase pedestals along the runway (the diamond shop's best items float over them).
  const pedestals = []
  for (const z of [16, 24]) {
    for (const side of [-1, 1]) {
      const px = cx - 0.5 + side * 7.5
      const x = Math.floor(px)
      fill(x - 1, y + 1, z - 1, x + 1, y + 2, z + 1, B.STONE_BRICKS)
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) fill(x + dx, y + 1, z + dz, x + dx, y + 2, z + dz, B.LOG)
      set(x, y + 3, z, B.GOLD)
      pedestals.push({ x: x + 0.5, y: y + 4.6, z: z + 0.5 })
    }
  }

  // Candy canes in pairs along the runway.
  for (const z of [10, 20, 28]) {
    for (const side of [-1, 1]) {
      const x = side < 0 ? cx - 5 : cx + 4
      fill(x, y + 1, z, x, y + 4, z, B.CANDY_STRIPE)
      set(x + side, y + 5, z, B.CANDY_STRIPE)
      set(x + side * 2, y + 4, z, B.CANDY_STRIPE)
    }
  }

  // The case stall beside the spawn: striped roofs, the case floating inside.
  const stations = []
  const stall = (x, z, id, block, stripe) => {
    fill(x - 3, y, z - 3, x + 3, y, z + 3, B.STONE_BRICKS)
    fill(x - 1, y + 1, z - 1, x + 1, y + 1, z + 1, block)
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) fill(x + dx, y + 1, z + dz, x + dx, y + 4, z + dz, B.LOG)
    for (let dx = -3; dx <= 3; dx += 1) for (let dz = -3; dz <= 3; dz += 1) set(x + dx, y + 5, z + dz, (dx + 3) % 2 ? B.WOOL_WHITE : stripe)
    for (let dx = -2; dx <= 2; dx += 1) set(x + dx, y + 6, z, (dx + 2) % 2 ? B.WOOL_WHITE : stripe)
    stations.push({ id, x: x + 0.5, y: y + 2, z: z + 0.5, r: 4 })
  }
  stall(cx + 14, HUB_Z0 + 11, 'case:sword', B.WOOL_BLUE, B.WOOL_BLUE)

  // Across the runway from it, a round garden: a tree in a ring of flowers and a hedge,
  // with a lamp either side.
  {
    const gx = cx - 15
    const gz = HUB_Z0 + 11
    for (let dx = -4; dx <= 4; dx += 1) {
      for (let dz = -4; dz <= 4; dz += 1) {
        const d = Math.hypot(dx, dz)
        if (d > 4.3) continue
        set(gx + dx, y, gz + dz, d > 3.4 ? B.QUARTZ : B.GRASS)
        if (d > 3.4) continue
        if (d > 2.5) set(gx + dx, y + 1, gz + dz, B.LEAVES)
        else if (d > 1.2) set(gx + dx, y + 1, gz + dz, [B.FLOWER_RED, B.FLOWER_YELLOW, B.FLOWER_RED, B.TALL_GRASS][(dx * 3 + dz * 5 + 16) % 4])
      }
    }
    // A way in from the runway side.
    for (let dz = -1; dz <= 0; dz += 1) for (let dx = 2; dx <= 4; dx += 1) {
      set(gx + dx, y, gz + dz, B.PATH)
      set(gx + dx, y + 1, gz + dz, B.AIR)
    }
    tree(world, MAPS.meadow, gx, y + 1, gz, rng)
    for (const dz of [-5, 5]) {
      fill(gx, y + 1, gz + dz, gx, y + 2, gz + dz, B.LOG)
      set(gx, y + 3, gz + dz, B.LAMP)
    }
  }

  // The leaderboard on the west side, facing the runway.
  const bx = X0 + 1
  for (let z = HUB_Z0 + 16; z <= HUB_Z0 + 28; z += 1) {
    for (let yy = y + 1; yy <= y + 8; yy += 1) {
      const frame = z === HUB_Z0 + 16 || z === HUB_Z0 + 28 || yy === y + 1 || yy === y + 8
      set(bx, yy, z, frame ? B.QUARTZ : B.DARKSTONE)
    }
  }
  set(bx, y + 9, HUB_Z0 + 16, B.LAMP)
  set(bx, y + 9, HUB_Z0 + 28, B.LAMP)

  // A fountain on the east side.
  const fx = X1 - 7
  const fz = HUB_Z0 + 22
  for (let x = fx - 2; x <= fx + 2; x += 1) for (let z = fz - 2; z <= fz + 2; z += 1) set(x, y + 1, z, Math.abs(x - fx) === 2 || Math.abs(z - fz) === 2 ? B.QUARTZ : B.WATER)
  fill(fx, y + 1, fz, fx, y + 2, fz, B.QUARTZ)
  set(fx, y + 3, fz, B.WATER)

  // Flower beds and hedges along the edges, a little tree in each of the far corners,
  // lamp posts round the rim.
  for (let x = X0 + 2; x <= X1 - 2; x += 1) {
    for (let z = HUB_Z0 + 1; z <= HUB_Z1 - 2; z += 1) {
      if (!inHub(x, z) || world.get(x, y + 1, z) !== B.AIR || world.get(x, y, z) !== B.STONE_BRICKS) continue
      const d = edgeDist(x, z)
      if (d === 1 && rng() < 0.7) {
        set(x, y, z, B.GRASS)
        set(x, y + 1, z, rng() < 0.4 ? B.LEAVES : [B.FLOWER_RED, B.FLOWER_YELLOW, B.TALL_GRASS][Math.floor(rng() * 3)])
      }
    }
  }
  for (const [tx, tz] of [[X0 + 5, HUB_Z0 + 5], [X1 - 5, HUB_Z0 + 5]]) {
    fill(tx - 1, y, tz - 1, tx + 1, y, tz + 1, B.GRASS)
    for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) set(tx + dx, y + 1, tz + dz, B.AIR)
    tree(world, MAPS.meadow, tx, y + 1, tz, rng)
  }
  for (let x = X0 + 6; x <= X1 - 6; x += 9) {
    if (Math.abs(x - cx) < 6 || !inHub(x, HUB_Z0 + 1)) continue
    fill(x, y + 1, HUB_Z0 + 1, x, y + 2, HUB_Z0 + 1, B.LOG)
    set(x, y + 3, HUB_Z0 + 1, B.LAMP)
  }
  for (let z = HUB_Z0 + 8; z <= HUB_Z1 - 4; z += 7) {
    if (z >= HUB_Z0 + 15 && z <= HUB_Z0 + 29) continue
    fill(X0 + 1, y + 1, z, X0 + 1, y + 2, z, B.LOG)
    set(X0 + 1, y + 3, z, B.LAMP)
    fill(X1 - 1, y + 1, z, X1 - 1, y + 2, z, B.LOG)
    set(X1 - 1, y + 3, z, B.LAMP)
  }

  return {
    spawn: { x: cx + 0.5 - 0.5, y: y + 1, z: HUB_Z0 + 6.5, yaw: Math.PI },
    stations,
    pedestals,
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
  const plans = Array.from({ length: SECTIONS }, (_, s) => sectionPlan(rng, s, mode))
  buildHub(world)
  const course = buildCourse(world, plans, true)
  buildPlaza(world)
  const arenaSpawns = buildArena(world, ARENA_THEMES[mapId] || ARENA_THEMES.desert)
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
  buildCourse(world, Array.from({ length: SECTIONS }, (_, s) => sectionPlan(rng, s, MODES.classic)), false)
  buildPlaza(world)
  buildArena(world, ARENA_THEMES.desert)
  return { world, ...hub, center: { x: hub.title.x, z: hub.title.z } }
}
