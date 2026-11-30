/**
 * The voxel world shared by the server (authority, bots) and the client (rendering,
 * movement): block types, the grid, and a voxel raycast.
 *
 * Coordinates are whole blocks; block (x, y, z) fills [x, x+1) x [y, y+1) x [z, z+1).
 * Anything outside the grid is air: falling off the islands drops you into the lava.
 */

/** Block ids. Stored one byte per cell. */
export const B = {
  AIR: 0,
  GRASS: 1,
  DIRT: 2,
  STONE: 3,
  PLANKS: 4,
  LOG: 5,
  LEAVES: 6,
  SAND: 7,
  SANDSTONE: 8,
  SNOW_GRASS: 9,
  ICE: 10,
  SNOW: 11,
  WOOL_WHITE: 12,
  WOOL_RED: 13,
  WOOL_BLUE: 14,
  CANDY_PINK: 15,
  CANDY_STRIPE: 16,
  BRICK: 17,
  GLASS: 18,
  LUCKY: 19,
  LUCKY_RARE: 20,
  CAGE: 21,
  GOLD: 22,
  DARKSTONE: 23,
  TNT: 24,
  LAMP: 25,
  CACTUS: 26,
  STONE_BRICKS: 27,
  PATH: 28,
  FLOWER_RED: 29,
  FLOWER_YELLOW: 30,
  TALL_GRASS: 31,
  FROSTING: 32,
  ORE: 33,
  WOOL_YELLOW: 34,
  WATER: 35,
  QUARTZ: 36,
  // The race course: a floor and a rail colour per lane (rainbow order, lane 0 first).
  LANE_RED: 37,
  LANE_ORANGE: 38,
  LANE_YELLOW: 39,
  LANE_GREEN: 40,
  LANE_CYAN: 41,
  LANE_BLUE: 42,
  LANE_PURPLE: 43,
  LANE_PINK: 44,
  RAIL_RED: 45,
  RAIL_ORANGE: 46,
  RAIL_YELLOW: 47,
  RAIL_GREEN: 48,
  RAIL_CYAN: 49,
  RAIL_BLUE: 50,
  RAIL_PURPLE: 51,
  RAIL_PINK: 52,
  CHECKER: 53,
  PORTAL: 54,
  BARRIER: 55,
  // Race course features (and a lucky surprise).
  JUMP_PAD: 56,
  SPEED_STRIP: 57,
  GEL: 58,
  // The lobby village.
  BLOSSOM: 59,
  MUSHROOM: 60,
  ROOF_RED: 61,
  ROOF_TEAL: 62,
  PLASTER: 63,
  FLOWER_PINK: 64,
  FLOWER_BLUE: 65,
  FLOWER_WHITE: 66,
  HAY: 67,
  PUMPKIN: 68,
}

/** Lane colours in course order: the floor and rail block of each lane. */
export const LANE_COLORS = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'pink']
export const LANE_FLOORS = LANE_COLORS.map((c) => B[`LANE_${c.toUpperCase()}`])
export const LANE_RAILS = LANE_COLORS.map((c) => B[`RAIL_${c.toUpperCase()}`])

/**
 * Per-block rules. `tex` is [top, side, bottom] tile names (the client paints them),
 * `hard` the seconds to break by hand (Infinity = unbreakable), `drop` the item a
 * broken block gives (null = nothing). `render`: 'solid' | 'cutout' (leaves, glass:
 * see-through pixels, still a full block) | 'cross' (flowers: two crossed quads, no
 * collision). `ghost`: the crosshair goes straight through it (portals).
 */
const def = (name, tex, hard, drop, extra = {}) => ({
  name,
  tex: Array.isArray(tex) ? tex : [tex, tex, tex],
  hard,
  drop,
  solid: true,
  render: 'solid',
  ...extra,
})

export const BLOCKS = []
BLOCKS[B.AIR] = { name: 'Air', tex: [null, null, null], hard: 0, drop: null, solid: false, render: 'none' }
BLOCKS[B.GRASS] = def('Grass', ['grass_top', 'grass_side', 'dirt'], 0.55, 'dirt')
BLOCKS[B.DIRT] = def('Dirt', 'dirt', 0.5, 'dirt')
BLOCKS[B.STONE] = def('Stone', 'stone', 1.4, 'stone_bricks')
BLOCKS[B.PLANKS] = def('Planks', 'planks', 0.75, 'planks')
BLOCKS[B.LOG] = def('Log', ['log_top', 'log_side', 'log_top'], 0.9, 'planks')
BLOCKS[B.LEAVES] = def('Leaves', 'leaves', 0.2, null, { render: 'cutout' })
BLOCKS[B.SAND] = def('Sand', 'sand', 0.5, 'sandstone')
BLOCKS[B.SANDSTONE] = def('Sandstone', ['sandstone_top', 'sandstone', 'sandstone_top'], 0.9, 'sandstone')
BLOCKS[B.SNOW_GRASS] = def('Snowy Grass', ['snow', 'snow_side', 'dirt'], 0.55, 'snow')
BLOCKS[B.ICE] = def('Ice', 'ice', 0.45, null)
BLOCKS[B.SNOW] = def('Snow', 'snow', 0.4, 'snow')
BLOCKS[B.WOOL_WHITE] = def('White Wool', 'wool_white', 0.45, 'wool')
BLOCKS[B.WOOL_RED] = def('Red Wool', 'wool_red', 0.45, 'wool')
BLOCKS[B.WOOL_BLUE] = def('Blue Wool', 'wool_blue', 0.45, 'wool')
BLOCKS[B.WOOL_YELLOW] = def('Yellow Wool', 'wool_yellow', 0.45, 'wool')
BLOCKS[B.CANDY_PINK] = def('Candy', 'candy_pink', 0.5, 'candy')
BLOCKS[B.CANDY_STRIPE] = def('Candy Cane', 'candy_stripe', 0.6, 'candy')
BLOCKS[B.FROSTING] = def('Frosting', ['frosting_top', 'frosting_side', 'candy_pink'], 0.5, 'candy')
BLOCKS[B.BRICK] = def('Bricks', 'brick', 1.4, 'stone_bricks')
BLOCKS[B.GLASS] = def('Glass', 'glass', 0.3, null, { render: 'cutout' })
BLOCKS[B.LUCKY] = def('Lucky Block', 'lucky', 0.9, null, { lucky: 1 })
BLOCKS[B.LUCKY_RARE] = def('Mega Lucky Block', 'lucky_rare', 1.1, null, { lucky: 2 })
BLOCKS[B.CAGE] = def('Cage', 'cage', Infinity, null, { render: 'cutout' })
BLOCKS[B.GOLD] = def('Gold Block', 'gold', 2, null)
BLOCKS[B.DARKSTONE] = def('Darkstone', 'darkstone', 0.9, 'stone_bricks')
BLOCKS[B.TNT] = def('TNT', ['tnt_top', 'tnt_side', 'tnt_top'], 0.1, null)
BLOCKS[B.LAMP] = def('Lamp', 'lamp', 0.5, null, { glow: true })
BLOCKS[B.CACTUS] = def('Cactus', ['cactus_top', 'cactus_side', 'cactus_top'], 0.4, null)
BLOCKS[B.STONE_BRICKS] = def('Stone Bricks', 'stone_bricks', 1.2, 'stone_bricks')
BLOCKS[B.PATH] = def('Path', ['path_top', 'dirt', 'dirt'], 0.5, 'dirt')
BLOCKS[B.FLOWER_RED] = def('Poppy', 'flower_red', 0, null, { solid: false, render: 'cross' })
BLOCKS[B.FLOWER_YELLOW] = def('Dandelion', 'flower_yellow', 0, null, { solid: false, render: 'cross' })
BLOCKS[B.TALL_GRASS] = def('Tall Grass', 'tall_grass', 0, null, { solid: false, render: 'cross' })
BLOCKS[B.ORE] = def('Gem Ore', 'ore', 1.6, 'stone_bricks')
BLOCKS[B.WATER] = def('Water', 'water', Infinity, null, { solid: false })
BLOCKS[B.QUARTZ] = def('Quartz', ['quartz_top', 'quartz', 'quartz_top'], 0.9, 'stone_bricks')
// The course itself can't be broken: no digging through your lane or into the next one.
LANE_COLORS.forEach((c, i) => {
  const name = c[0].toUpperCase() + c.slice(1)
  BLOCKS[LANE_FLOORS[i]] = def(`${name} Lane`, `lane_${c}`, Infinity, null)
  BLOCKS[LANE_RAILS[i]] = def(`${name} Rail`, `rail_${c}`, Infinity, null)
})
BLOCKS[B.CHECKER] = def('Checkpoint', 'checker', Infinity, null)
BLOCKS[B.PORTAL] = def('Finish Portal', 'portal', Infinity, null, { solid: false, render: 'cutout', glow: true, ghost: true })
/** Invisible wall above the lane rails: keeps everyone (and their reach) in their own lane. */
BLOCKS[B.BARRIER] = { name: 'Barrier', tex: [null, null, null], hard: Infinity, drop: null, solid: true, render: 'none' }
// Part of the course, so unbreakable like the lane floor. physics.js reads `pad`, `gel`, `speed`.
/** Throws you high into the air (over the wall after it). */
BLOCKS[B.JUMP_PAD] = def('Jump Pad', ['pad_top', 'stone_bricks', 'stone_bricks'], Infinity, null, { pad: true })
/** You run faster on it. */
BLOCKS[B.SPEED_STRIP] = def('Speed Strip', ['speed_top', 'stone', 'stone'], Infinity, null, { speed: 1.6 })
/** Bounces you back up when you land on it hard. */
BLOCKS[B.GEL] = def('Bounce Gel', 'gel', Infinity, null, { gel: true })
// The lobby village's blocks (nobody can edit the lobby; they break like their look-alikes).
BLOCKS[B.BLOSSOM] = def('Blossom Leaves', 'blossom', 0.2, null, { render: 'cutout' })
BLOCKS[B.MUSHROOM] = def('Mushroom Cap', 'mushroom', 0.4, null)
BLOCKS[B.ROOF_RED] = def('Red Roof Tiles', 'roof_red', 1, null)
BLOCKS[B.ROOF_TEAL] = def('Teal Roof Tiles', 'roof_teal', 1, null)
BLOCKS[B.PLASTER] = def('Plaster', 'plaster', 0.8, null)
BLOCKS[B.FLOWER_PINK] = def('Pink Tulip', 'flower_pink', 0, null, { solid: false, render: 'cross' })
BLOCKS[B.FLOWER_BLUE] = def('Cornflower', 'flower_blue', 0, null, { solid: false, render: 'cross' })
BLOCKS[B.FLOWER_WHITE] = def('Daisy', 'flower_white', 0, null, { solid: false, render: 'cross' })
BLOCKS[B.HAY] = def('Hay Bale', ['hay_top', 'hay_side', 'hay_top'], 0.5, null)
BLOCKS[B.PUMPKIN] = def('Pumpkin', ['pumpkin_top', 'pumpkin_side', 'pumpkin_top'], 0.6, null)

export const isSolidBlock = (id) => Boolean(BLOCKS[id]?.solid)
export const isLucky = (id) => Boolean(BLOCKS[id]?.lucky)
/** Does the crosshair stop at this block? Not at air or portals (barriers stop it, unseen). */
export const stopsAim = (id) => id !== B.AIR && !BLOCKS[id]?.ghost

/** A box of blocks, `sx` x `sy` x `sz`, one byte each; y is the slowest axis. */
export class VoxelWorld {
  constructor(sx, sy, sz, data = null) {
    this.sx = sx
    this.sy = sy
    this.sz = sz
    this.data = data || new Uint8Array(sx * sy * sz)
    /**
     * The walking height (-1: none). Nothing ever looks up at the undersides of blocks
     * at or below it, so the renderer leaves those faces out.
     */
    this.groundY = -1
  }

  inBounds(x, y, z) {
    return x >= 0 && y >= 0 && z >= 0 && x < this.sx && y < this.sy && z < this.sz
  }

  index(x, y, z) {
    return x + z * this.sx + y * this.sx * this.sz
  }

  get(x, y, z) {
    x = Math.floor(x)
    y = Math.floor(y)
    z = Math.floor(z)
    if (!this.inBounds(x, y, z)) return B.AIR
    return this.data[x + z * this.sx + y * this.sx * this.sz]
  }

  set(x, y, z, id) {
    if (!this.inBounds(x, y, z)) return false
    this.data[x + z * this.sx + y * this.sx * this.sz] = id
    return true
  }

  isSolid(x, y, z) {
    return isSolidBlock(this.get(x, y, z))
  }

  /** Highest solid block in column (x, z) at or below `fromY`, or -1. */
  surface(x, z, fromY = this.sy - 1) {
    for (let y = Math.min(fromY, this.sy - 1); y >= 0; y -= 1) if (this.isSolid(x, y, z)) return y
    return -1
  }

  clone() {
    const copy = new VoxelWorld(this.sx, this.sy, this.sz, this.data.slice())
    copy.groundY = this.groundY
    return copy
  }
}

/**
 * Steps a ray through the grid (Amanatides & Woo) and returns the first block `test`
 * accepts (default: anything that isn't air), within `maxDist`:
 * `{ x, y, z, id, nx, ny, nz, dist }` (n = the face it entered through), or null.
 * `dir` need not be normalised.
 */
export function raycastVoxels(world, ox, oy, oz, dx, dy, dz, maxDist, test = (id) => id !== B.AIR) {
  const len = Math.hypot(dx, dy, dz) || 1
  dx /= len
  dy /= len
  dz /= len
  let x = Math.floor(ox)
  let y = Math.floor(oy)
  let z = Math.floor(oz)
  const stepX = dx > 0 ? 1 : -1
  const stepY = dy > 0 ? 1 : -1
  const stepZ = dz > 0 ? 1 : -1
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity
  const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : Infinity
  let tMaxX = dx !== 0 ? (dx > 0 ? x + 1 - ox : ox - x) * tDeltaX : Infinity
  let tMaxY = dy !== 0 ? (dy > 0 ? y + 1 - oy : oy - y) * tDeltaY : Infinity
  let tMaxZ = dz !== 0 ? (dz > 0 ? z + 1 - oz : oz - z) * tDeltaZ : Infinity
  let nx = 0
  let ny = 0
  let nz = 0
  let t = 0
  while (t <= maxDist) {
    const id = world.get(x, y, z)
    if (test(id)) return { x, y, z, id, nx, ny, nz, dist: t }
    if (tMaxX < tMaxY && tMaxX < tMaxZ) {
      x += stepX
      t = tMaxX
      tMaxX += tDeltaX
      nx = -stepX
      ny = 0
      nz = 0
    } else if (tMaxY < tMaxZ) {
      y += stepY
      t = tMaxY
      tMaxY += tDeltaY
      nx = 0
      ny = -stepY
      nz = 0
    } else {
      z += stepZ
      t = tMaxZ
      tMaxZ += tDeltaZ
      nx = 0
      ny = 0
      nz = -stepZ
    }
  }
  return null
}

/**
 * Distance along a ray to an axis-aligned box, or -1 if it misses (slab method).
 * Used for hitting players.
 */
export function rayBox(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = -Infinity
  let tmax = Infinity
  const axes = [
    [ox, dx, minX, maxX],
    [oy, dy, minY, maxY],
    [oz, dz, minZ, maxZ],
  ]
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return -1
      continue
    }
    let t1 = (lo - o) / d
    let t2 = (hi - o) / d
    if (t1 > t2) [t1, t2] = [t2, t1]
    tmin = Math.max(tmin, t1)
    tmax = Math.min(tmax, t2)
    if (tmin > tmax) return -1
  }
  if (tmax < 0) return -1
  return Math.max(0, tmin)
}

/** Packs a block position into one integer key (worlds are under 1024 on each side). */
export const blockKey = (x, y, z) => (x & 1023) | ((y & 1023) << 10) | ((z & 1023) << 20)
export const unpackKey = (k) => [k & 1023, (k >> 10) & 1023, (k >> 20) & 1023]
