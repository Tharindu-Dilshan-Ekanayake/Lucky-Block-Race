import { BufferAttribute, BufferGeometry, MeshBasicMaterial } from 'three'

import { ITEMS, SWORD_SKINS } from '@shared/balance'
import { B, BLOCKS } from '@shared/voxel'

import { getAtlas, getAtlasCanvas, tileRect, tileUV } from './atlas'

/**
 * Items as 16x16 pixel art, painted in code. Each sprite becomes:
 * - a hotbar icon (a data URL, drawn crisp with `image-rendering: pixelated`), and
 * - a 3D model: every pixel pushed out one pixel thick, like held items in classic
 *   block games. Built once per item (and sword skin) and shared.
 * Block items are little textured cubes instead.
 */

const S = 16

const TIERS = {
  wood: ['#a77a47', '#cfa06a', '#6d4a2a', '#4f3319'],
  stone: ['#8f8f8f', '#bdbdbd', '#6d4a2a', '#4f3319'],
  iron: ['#d9dde2', '#ffffff', '#6d4a2a', '#4f3319'],
  diamond: ['#45dbe6', '#bdfaff', '#2b8c94', '#4f3319'],
  blaze: ['#ff7a1a', '#ffe14d', '#b3200e', '#3a1405'],
}

/** Armor colours per tier: [base, highlight, shadow]. */
const ARMOR_TIERS = {
  iron: ['#d5d9de', '#ffffff', '#8e949b'],
  diamond: ['#45dbe6', '#c8fbff', '#24898f'],
  lucky: ['#ffcb1f', '#fff3a6', '#c7860a'],
}
/** Armor shapes, 12 wide: x = base, o = highlight (the last row is shaded). A set shows its chestplate. */
const ARMOR_SHAPES = {
  head: ['..oooooooo..', '.oxxxxxxxxx.', '.xxxxxxxxxx.', '.xxx....xxx.', '.xx......xx.', '.xx......xx.'],
  chest: ['.ooo....ooo.', 'oxxxx..xxxxx', 'xxxxxxxxxxxx', 'xxxxxxxxxxxx', '.xxxxxxxxxx.', '..xxxxxxxx..', '..xxxxxxxx..', '..xxxxxxxx..', '..xxxxxxxx..', '..xxxxxxxx..'],
  legs: ['..oooooooo..', '..xxxxxxxx..', '..xxxxxxxx..', '..xxx..xxx..', '..xxx..xxx..', '..xxx..xxx..', '..xxx..xxx..', '..xxx..xxx..', '..xxx..xxx..'],
  feet: ['..oo....oo..', '..xx....xx..', '..xx....xx..', '.xxx....xxx.', 'xxxx....xxxx', 'xxxx....xxxx'],
}

const hex = (h) => {
  const n = parseInt(h.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const darker = (c, k = 0.7) => c.map((v) => Math.round(v * k))

/** A 16x16 RGBA pixel grid: `null` for empty. */
function grid() {
  return Array.from({ length: S * S }, () => null)
}

function painters(px) {
  const put = (x, y, c) => {
    if (x >= 0 && y >= 0 && x < S && y < S) px[y * S + x] = typeof c === 'string' ? hex(c) : c
  }
  const disc = (cx, cy, r, color, shadeFn) => {
    for (let y = 0; y < S; y += 1) {
      for (let x = 0; x < S; x += 1) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
        if (d <= r) put(x, y, shadeFn ? shadeFn(x, y, d) : color)
      }
    }
  }
  return { put, disc }
}

/**
 * How far pixel centre (x, y) is from the segment a-b (`d`), how far along it (`t`, 0 to 1)
 * and on which side (`side`: positive up and to the left of a line running up-right).
 */
function segmentAt(x, y, ax, ay, bx, by) {
  const dx = bx - ax
  const dy = by - ay
  const len = Math.hypot(dx, dy)
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (len * len)))
  return { d: Math.hypot(x - (ax + dx * t), y - (ay + dy * t)), t, side: ((x - ax) * dy - (y - ay) * dx) / len }
}

/**
 * A sword in its tier's (or skin's) colours, [blade, edge, guard, handle]: a blade three
 * pixels wide from the guard to a point at the top right (its edge lit, its back in shade),
 * a thick crossguard with a bright stud, a wrapped grip and a round pommel at the bottom
 * left. Solid shapes only - no pixel touching the next at just a corner, which held big in
 * the hand came apart into floating blocks.
 */
function paintSword(px, [blade, edge, guard, handle]) {
  const { put } = painters(px)
  const side = darker(blade, 0.7)
  const guardDark = darker(guard, 0.72)
  const handleDark = darker(handle, 0.7)
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const cx = x + 0.5
      const cy = y + 0.5
      // The blade: three pixels wide, its last stretch two (edge side), up to the point.
      const b = segmentAt(cx, cy, 6.1, 9.9, 14.6, 1.4)
      const tip = b.t > 0.8
      if (b.d <= (tip ? 0.75 : 1.35) && (!tip || b.side > -0.2)) put(x, y, b.side > 0.45 ? edge : b.side < -0.45 ? side : blade)
      // The grip: wrapped in stripes, from under the guard down to the pommel.
      const h = segmentAt(cx, cy, 4.6, 11.4, 2.7, 13.3)
      if (h.d <= 0.8) put(x, y, Math.floor(h.t * 3.99) % 2 ? handleDark : handle)
    }
  }
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const cx = x + 0.5
      const cy = y + 0.5
      // The pommel, round, lit at its top left.
      if (Math.hypot(cx - 2.1, cy - 13.9) <= 1.2) put(x, y, cx + cy < 15.6 ? guard : guardDark)
      // The crossguard: a thick bar across the blade's foot, lit on the blade's side.
      const g = segmentAt(cx, cy, 2.8, 8.0, 7.9, 13.1)
      if (g.d <= 0.8) put(x, y, g.side > 0 ? guard : guardDark)
    }
  }
  // A bright stud in the middle of the guard.
  put(5, 10, edge)
}

/**
 * The Lucky Pickaxe: a wooden handle (two pixels thick, lit along its top edge, a leather
 * grip near the end) from the bottom left up to a steel band, and a thick gold head curved
 * like a crescent across the top right - fat in the middle, sharp at both tips, bright on
 * its outer edge and darker underneath.
 */
function paintPickaxe(px) {
  const { put } = painters(px)
  // The handle: pixels within one of the line from (2.5, 13.5) up into the head.
  const hx0 = 2.5
  const hy0 = 13.5
  const hx1 = 10.8
  const hy1 = 5.2
  const hl = Math.hypot(hx1 - hx0, hy1 - hy0)
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const cx = x + 0.5 - hx0
      const cy = y + 0.5 - hy0
      const along = (cx * (hx1 - hx0) + cy * (hy1 - hy0)) / hl
      const side = (cx * (hy1 - hy0) - cy * (hx1 - hx0)) / hl
      if (along < -0.3 || along > hl + 0.3 || Math.abs(side) > 1.05) continue
      const grip = along > 1.2 && along < 4.6
      if (grip) put(x, y, Math.floor(along * 1.4) % 2 ? '#5a3418' : '#3f230d')
      else put(x, y, side < -0.25 ? '#d29a5c' : side > 0.25 ? '#6e4522' : '#a06b38')
    }
  }
  // The head: a crescent along a curve from tip to tip, bowed out away from the handle.
  const A = [5.6, 1.2]
  const C = [14.6, 1.4]
  const Bt = [14.8, 10.4]
  const samples = []
  for (let i = 0; i <= 48; i += 1) {
    const t = i / 48
    const u = 1 - t
    const x = u * u * A[0] + 2 * u * t * C[0] + t * t * Bt[0]
    const y = u * u * A[1] + 2 * u * t * C[1] + t * t * Bt[1]
    // The outward normal (away from the handle): the tangent turned a quarter.
    const dx = 2 * u * (C[0] - A[0]) + 2 * t * (Bt[0] - C[0])
    const dy = 2 * u * (C[1] - A[1]) + 2 * t * (Bt[1] - C[1])
    const dl = Math.hypot(dx, dy) || 1
    samples.push({ t, x, y, nx: dy / dl, ny: -dx / dl })
  }
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      let best = null
      let bestD = Infinity
      for (const s of samples) {
        const d = Math.hypot(x + 0.5 - s.x, y + 0.5 - s.y)
        if (d < bestD) {
          bestD = d
          best = s
        }
      }
      const half = (1.1 + 2.3 * Math.sin(Math.PI * best.t)) / 2
      if (bestD > half) continue
      const out = (x + 0.5 - best.x) * best.nx + (y + 0.5 - best.y) * best.ny
      const tip = best.t < 0.07 || best.t > 0.93
      put(x, y, tip ? '#fff0a0' : out > half * 0.35 ? '#ffdc55' : out < -half * 0.35 ? '#b87400' : '#f5b800')
    }
  }
  // The steel band holding the head on.
  put(9, 6, '#9aa0aa')
  put(10, 6, '#6c727c')
  put(9, 5, '#c3c8d0')
  put(10, 5, '#9aa0aa')
  // A glint: it's lucky.
  put(12, 2, '#ffffff')
}

/**
 * A bow's wooden limbs, tip (1, 14) to tip (14, 1), bowed out toward the top left with the
 * dark grip in the middle; `draw` (0 to 1) bends them a touch further.
 */
function bowLimbs(put, draw) {
  for (let t = 0; t <= 1.0001; t += 0.04) {
    const off = Math.sin(Math.PI * t) * (4.2 + draw * 0.6)
    put(Math.round(2 + 11 * t - off * 0.707), Math.round(13 - 11 * t - off * 0.707), t > 0.4 && t < 0.6 ? '#4f3319' : '#8a5a2b')
  }
  put(1, 14, '#a0a0a0')
  put(14, 1, '#a0a0a0')
}

/**
 * The bow drawn back, `stage` 1 to 3: the string pulled into a V and an arrow on it - red
 * and white feathers at the string, a steel head out past the grip.
 */
function paintDrawnBow(px, stage) {
  const { put } = painters(px)
  const draw = stage / 3
  // The string, from each end back to the nock (pulled from its middle toward the bottom right).
  const n = Math.round(7.5 + draw * 3.2)
  for (const [x0, y0] of [[13, 2], [2, 13]]) {
    for (let t = 0; t <= 1.0001; t += 0.05) put(Math.round(x0 + (n - x0) * t), Math.round(y0 + (n - y0) * t), '#e8e8e8')
  }
  bowLimbs(put, draw)
  // The arrow, up and left from the nock.
  put(n, n, '#e94b4b')
  put(n - 1, n, '#f4f4f4')
  put(n, n - 1, '#f4f4f4')
  put(n - 1, n - 1, '#e94b4b')
  for (let i = 2; i <= 6; i += 1) put(n - i, n - i, '#c9b48a')
  put(n - 7, n - 7, '#9aa0a8')
  put(n - 7, n - 8, '#6f757d')
  put(n - 8, n - 7, '#6f757d')
  put(n - 8, n - 8, '#e4e8ec')
}

const SPRITES = {
  sword: (px, opts) => paintSword(px, (opts.colors || TIERS[opts.tier] || TIERS.wood).map(hex)),
  pickaxe: (px) => paintPickaxe(px),
  bow: (px) => {
    const { put } = painters(px)
    for (let i = 0; i <= 11; i += 1) put(2 + i, 13 - i, '#e8e8e8')
    bowLimbs(put, 0)
  },
  snowball: (px) => {
    const { disc } = painters(px)
    disc(8, 8, 5, null, (x, y) => (x + y < 13 ? hex('#ffffff') : x + y < 17 ? hex('#e6f2ff') : hex('#bcd6f2')))
  },
  pearl: (px) => {
    const { disc, put } = painters(px)
    disc(8, 8, 4.6, null, (x, y, d) => (d < 2 ? hex('#7dffd9') : d < 3.4 ? hex('#1f9c85') : hex('#0d5c4f')))
    put(6, 6, '#e8fff9')
  },
  bread: (px) => {
    const { put } = painters(px)
    for (let y = 5; y <= 11; y += 1) {
      for (let x = 2; x <= 13; x += 1) {
        const e = ((x - 7.5) / 6) ** 2 + ((y - 8) / 3.6) ** 2
        if (e <= 1) put(x, y, y < 8 ? (x % 4 === 1 ? '#f2d08a' : '#c98a3f') : '#a8692b')
      }
    }
  },
  gapple: (px) => {
    const { disc, put } = painters(px)
    disc(8, 9.5, 5, null, (x, y) => (x + y < 14 ? hex('#fff1a0') : x + y < 19 ? hex('#ffd23b') : hex('#d49a12')))
    put(8, 3, '#6d4a2a')
    put(8, 4, '#6d4a2a')
    put(9, 3, '#5cd65c')
    put(10, 2, '#5cd65c')
  },
  potion: (px, opts) => {
    const { disc, put } = painters(px)
    const liquid = hex(opts.color || '#ff5050')
    disc(8, 10.5, 4.6, null, (x, y) => (y < 8 ? hex('#dff4ff') : x + y < 17 ? liquid : darker(liquid, 0.75)))
    for (let y = 3; y <= 6; y += 1) {
      put(7, y, '#dff4ff')
      put(8, y, '#c5e6f7')
    }
    put(7, 2, '#8a5a2b')
    put(8, 2, '#8a5a2b')
    put(6, 9, '#ffffff')
  },
  heart: (px) => {
    const { put } = painters(px)
    const rows = ['..xx...xx..', '.xxxx.xxxx.', 'xxoxxxxxxxx', 'xoxxxxxxxxx', 'xxxxxxxxxxx', '.xxxxxxxxx.', '..xxxxxxx..', '...xxxxx...', '....xxx....', '.....x.....']
    rows.forEach((row, y) => [...row].forEach((ch, x) => ch !== '.' && put(x + 2, y + 3, ch === 'o' ? '#ffd0d8' : y > 5 ? '#b3122c' : '#ff2f55')))
  },
  armor: (px, opts) => {
    const { put } = painters(px)
    const [base, light, shadow] = (ARMOR_TIERS[opts.tier] || ARMOR_TIERS.iron).map(hex)
    const shape = ARMOR_SHAPES[opts.slot] || ARMOR_SHAPES.chest
    const top = Math.floor((S - shape.length) / 2)
    shape.forEach((row, y) =>
      [...row].forEach((ch, x) => {
        if (ch === '.') return
        put(x + 2, y + top, ch === 'o' ? light : y === shape.length - 1 ? shadow : base)
      }),
    )
    // A whole set: a sparkle in the corner.
    if (opts.slot === 'all') for (const [x, y] of [[13, 1], [12, 2], [14, 2], [13, 3], [13, 2]]) put(x, y, '#ffffff')
  },
  // One-tap building (our own pixel art).
  popwall: (px) => {
    const { put } = painters(px)
    for (let y = 8; y <= 14; y += 1) {
      for (let x = 2; x <= 13; x += 1) {
        const row = Math.floor((y - 8) / 3)
        const mortar = (y - 8) % 3 === 2 || (x + row * 2) % 4 === 0
        put(x, y, mortar ? '#5c3d20' : y < 11 ? '#d39a52' : '#b0733a')
      }
    }
    for (const [x, y] of [[7, 1], [8, 1], [6, 2], [7, 2], [8, 2], [9, 2], [5, 3], [6, 3], [7, 3], [8, 3], [9, 3], [10, 3], [7, 4], [8, 4], [7, 5], [8, 5], [7, 6], [8, 6]]) put(x, y, '#ffd23b')
  },
  tower: (px) => {
    const { put } = painters(px)
    for (let y = 6; y <= 15; y += 1) for (let x = 6; x <= 9; x += 1) put(x, y, x === 6 || (y % 3 === 0 && x < 9) ? '#8a5a2b' : '#c98a3f')
    for (let x = 3; x <= 12; x += 1) {
      put(x, 5, '#a8692b')
      put(x, 4, x === 3 || x === 12 || x % 2 ? '#c98a3f' : '#a8692b')
    }
    for (const [x, y] of [[7, 0], [8, 0], [6, 1], [7, 1], [8, 1], [9, 1], [7, 2], [8, 2]]) put(x, y, '#ffd23b')
  },
  orb: (px) => {
    const { disc, put } = painters(px)
    disc(8, 6.5, 4.6, null, (x, y, d) => (d < 1.6 ? hex('#ffffff') : d < 3.2 ? hex('#ffe680') : hex('#e8a915')))
    put(6, 4, '#ffffff')
    for (let x = 1; x <= 14; x += 1) {
      put(x, 13, x % 3 === 0 ? '#c9c9c9' : '#f4f4f4')
      put(x, 14, '#9a9a9a')
    }
  },
  fist: () => {},
}

/** Sprite pixels for an item id (with a sword skin), cached. */
const spriteCache = new Map()
function spriteFor(id, skin = 'classic') {
  const item = ITEMS[id]
  const key = item?.kind === 'sword' ? `${id}:${skin}` : id
  if (spriteCache.has(key)) return spriteCache.get(key)
  const px = grid()
  const draw = SPRITES[item?.icon] || SPRITES.fist
  draw(px, { tier: item?.tier, slot: item?.slot, colors: item?.kind === 'sword' && skin !== 'classic' ? SWORD_SKINS[skin]?.colors : null, color: item?.color })
  spriteCache.set(key, px)
  return px
}

export const isBlockItem = (id) => ITEMS[id]?.kind === 'block' || ITEMS[id]?.kind === 'tnt'
export const blockOfItem = (id) => (ITEMS[id]?.kind === 'tnt' ? B.TNT : ITEMS[id]?.block)

// --- Icons ------------------------------------------------------------------------------

const iconCache = new Map()

/** A 32x32 data URL for the hotbar/backpack. */
export function itemIcon(id, skin = 'classic') {
  const key = `${id}:${skin}`
  if (iconCache.has(key)) return iconCache.get(key)
  const canvas = document.createElement('canvas')
  canvas.width = 32
  canvas.height = 32
  if (isBlockItem(id)) {
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingEnabled = false
    drawIsoBlock(ctx, blockOfItem(id))
  } else {
    // Sprites: the pixels written straight in (each sprite pixel a 2x2 square) on a canvas
    // kept in CPU memory - same picture, about 3x cheaper than drawing it square by square.
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const img = ctx.createImageData(32, 32)
    const d = img.data
    spriteFor(id, skin).forEach((c, i) => {
      if (!c) return
      const x = (i % S) * 2
      const y = Math.floor(i / S) * 2
      for (let dy = 0; dy < 2; dy += 1) {
        for (let dx = 0; dx < 2; dx += 1) {
          const o = ((y + dy) * 32 + x + dx) * 4
          d[o] = c[0]
          d[o + 1] = c[1]
          d[o + 2] = c[2]
          d[o + 3] = 255
        }
      }
    })
    ctx.putImageData(img, 0, 0)
  }
  const url = canvas.toDataURL()
  iconCache.set(key, url)
  return url
}

/** A little isometric cube from a block's atlas tiles. */
function drawIsoBlock(ctx, blockId) {
  const def = BLOCKS[blockId]
  const atlas = getAtlasCanvas()
  const [tx, ty] = tileRect(def.tex[0])
  const [sx, sy] = tileRect(def.tex[1])
  // Top face.
  ctx.save()
  ctx.setTransform(1, 0.5, -1, 0.5, 16, 2)
  ctx.drawImage(atlas, tx, ty, 16, 16, 0, 0, 14, 14)
  ctx.restore()
  // Left face.
  ctx.save()
  ctx.setTransform(1, 0.5, 0, 1, 2, 9)
  ctx.drawImage(atlas, sx, sy, 16, 16, 0, 0, 14, 15)
  ctx.fillStyle = 'rgba(0,0,0,0.22)'
  ctx.fillRect(0, 0, 14, 15)
  ctx.restore()
  // Right face.
  ctx.save()
  ctx.setTransform(1, -0.5, 0, 1, 16, 16)
  ctx.drawImage(atlas, sx, sy, 16, 16, 0, 0, 14, 15)
  ctx.fillStyle = 'rgba(0,0,0,0.4)'
  ctx.fillRect(0, 0, 14, 15)
  ctx.restore()
}

export { SPRITES }

// --- 3D models ----------------------------------------------------------------------------

export const itemMaterial = new MeshBasicMaterial({ vertexColors: true })
export const blockItemMaterial = new MeshBasicMaterial({ vertexColors: true })
let blockMatReady = false

/** The block material gets the terrain texture the first time it's needed. */
function readyBlockMaterial() {
  if (blockMatReady) return
  blockItemMaterial.map = getAtlas()
  blockMatReady = true
}

/** The materials every held item is drawn with, ready to draw (for compiling their shaders ahead). */
export function heldItemMaterials() {
  readyBlockMaterial()
  return [itemMaterial, blockItemMaterial]
}

const modelCache = new Map()

/** Extruded sprite: 1 unit tall, centred on the origin, 1/16 thick. */
function extrude(px) {
  const pos = []
  const col = []
  const p = 1 / S
  const d = p / 2
  const face = (verts, c, shade) => {
    // Two triangles from a quad a-b-c-d.
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...verts[i])
      col.push((c[0] / 255) * shade, (c[1] / 255) * shade, (c[2] / 255) * shade)
    }
  }
  const at = (x, y) => (x < 0 || y < 0 || x >= S || y >= S ? null : px[y * S + x])
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      const c = at(x, y)
      if (!c) continue
      const x0 = x * p - 0.5
      const x1 = x0 + p
      const y1 = 0.5 - y * p
      const y0 = y1 - p
      face([[x0, y0, d], [x1, y0, d], [x1, y1, d], [x0, y1, d]], c, 1)
      face([[x1, y0, -d], [x0, y0, -d], [x0, y1, -d], [x1, y1, -d]], c, 0.7)
      if (!at(x - 1, y)) face([[x0, y0, -d], [x0, y0, d], [x0, y1, d], [x0, y1, -d]], c, 0.8)
      if (!at(x + 1, y)) face([[x1, y0, d], [x1, y0, -d], [x1, y1, -d], [x1, y1, d]], c, 0.8)
      if (!at(x, y - 1)) face([[x0, y1, d], [x1, y1, d], [x1, y1, -d], [x0, y1, -d]], c, 0.95)
      if (!at(x, y + 1)) face([[x0, y0, -d], [x1, y0, -d], [x1, y0, d], [x0, y0, d]], c, 0.6)
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  geo.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  geo.computeBoundingSphere()
  return geo
}

/** A unit cube with a block's atlas tiles and baked shading. */
function blockCube(blockId) {
  const def = BLOCKS[blockId]
  const pos = []
  const uv = []
  const col = []
  const faces = [
    { c: [[0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5]], t: 1, s: 0.8 },
    { c: [[-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5]], t: 1, s: 0.7 },
    { c: [[-0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]], t: 0, s: 1 },
    { c: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [-0.5, -0.5, 0.5]], t: 2, s: 0.5 },
    { c: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]], t: 1, s: 0.9 },
    { c: [[0.5, -0.5, -0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, -0.5]], t: 1, s: 0.65 },
  ]
  for (const f of faces) {
    const [u0, v0, u1, v1] = tileUV(def.tex[f.t])
    const quv = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...f.c[i])
      uv.push(...quv[i])
      col.push(f.s, f.s, f.s)
    }
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  geo.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  geo.computeBoundingSphere()
  return geo
}

/**
 * `{ geometry, material, block }` for holding item `id` (null for an empty hand).
 * Shared and cached: never dispose these.
 */
export function itemModel(id, skin = 'classic') {
  if (!id || id === 'fist' || !ITEMS[id]) return null
  const key = ITEMS[id].kind === 'sword' ? `${id}:${skin}` : id
  if (modelCache.has(key)) return modelCache.get(key)
  let model
  if (isBlockItem(id)) {
    readyBlockMaterial()
    model = { geometry: blockCube(blockOfItem(id)), material: blockItemMaterial, block: true }
  } else {
    model = { geometry: extrude(spriteFor(id, skin)), material: itemMaterial, block: false }
  }
  modelCache.set(key, model)
  return model
}

/** A lucky star: five gold points, bright up its top left, deeper gold below. */
function paintStar(px) {
  const { put } = painters(px)
  const pts = []
  for (let i = 0; i < 10; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const r = i % 2 ? 3.3 : 7.6
    pts.push([8 + Math.cos(a) * r, 8.6 + Math.sin(a) * r])
  }
  const inside = (x, y) => {
    let hit = false
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
      const [xi, yi] = pts[i]
      const [xj, yj] = pts[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
    }
    return hit
  }
  for (let y = 0; y < S; y += 1) {
    for (let x = 0; x < S; x += 1) {
      if (!inside(x + 0.5, y + 0.5)) continue
      const d = x - 8 + (y - 8.6)
      put(x, y, d < -3 ? '#ffd84a' : d > 3 ? '#c27c00' : '#f2b200')
    }
  }
  put(7, 7, '#fff3b0')
}

/** The lucky star's model (an extruded sprite, like a held item). Shared: never dispose it. */
export function starModel() {
  if (!modelCache.has('star')) {
    const px = grid()
    paintStar(px)
    modelCache.set('star', { geometry: extrude(px), material: itemMaterial, block: false })
  }
  return modelCache.get('star')
}

/** The bow drawn back (`stage` 1 to 3, see paintDrawnBow), for the first-person hand. Shared. */
export function drawnBowModel(stage) {
  const key = `bow-drawn:${stage}`
  if (!modelCache.has(key)) {
    const px = grid()
    paintDrawnBow(px, stage)
    modelCache.set(key, { geometry: extrude(px), material: itemMaterial, block: false })
  }
  return modelCache.get(key)
}

/**
 * Every item's model and icon, built ahead so nothing is made mid-fight - a few at a time in
 * the browser's idle moments between frames, never as one long freeze (all of them at once
 * held a phone up for half a second). Anything asked for before its turn is built then.
 */
export function warmItemModels() {
  const jobs = Object.keys(ITEMS).map((id) => () => {
    itemModel(id)
    itemIcon(id)
  })
  for (const stage of [1, 2, 3]) jobs.push(() => drawnBowModel(stage))
  let next = 0
  const later = (fn) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 1000 }) : setTimeout(() => fn(null), 50))
  const step = (deadline) => {
    // At least one each time (the timeout can call this with no idle time left).
    do {
      jobs[next]()
      next += 1
    } while (next < jobs.length && deadline && deadline.timeRemaining() > 4)
    if (next < jobs.length) later(step)
  }
  later(step)
}
