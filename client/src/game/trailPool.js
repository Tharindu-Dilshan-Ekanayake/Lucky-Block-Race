import { TRAILS } from '@shared/balance'

/**
 * Trail bits: one fixed pool (the oldest bit is reused first), fed by Characters.jsx for
 * everyone running with a trail and drawn by Trails.jsx as a single instanced mesh. Plain
 * typed arrays: nothing is allocated while playing.
 */
export const TRAIL_MAX = 200

export const trailBits = {
  x: new Float32Array(TRAIL_MAX),
  y: new Float32Array(TRAIL_MAX),
  z: new Float32Array(TRAIL_MAX),
  vx: new Float32Array(TRAIL_MAX),
  vy: new Float32Array(TRAIL_MAX),
  vz: new Float32Array(TRAIL_MAX),
  /** Seconds left, and how long it had (for shrinking as it fades). */
  life: new Float32Array(TRAIL_MAX),
  span: new Float32Array(TRAIL_MAX),
  r: new Float32Array(TRAIL_MAX),
  g: new Float32Array(TRAIL_MAX),
  b: new Float32Array(TRAIL_MAX),
  next: 0,
}

/** A screen (sRGB) channel as the renderer's linear light, so the colours show as written. */
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

/** Each trail's colours as linear 0-1 RGB, worked out once. */
const RGB = {}
for (const [id, def] of Object.entries(TRAILS)) {
  RGB[id] = def.colors.map((hex) => {
    const n = parseInt(hex.slice(1), 16)
    return [linear(((n >> 16) & 255) / 255), linear(((n >> 8) & 255) / 255), linear((n & 255) / 255)]
  })
}

/** A bit of hue `h` (0-1), bright and full, into slot `i`. */
function rainbow(i, h) {
  const k = (n) => (n + h * 12) % 12
  const f = (n) => linear(0.55 - 0.45 * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))
  trailBits.r[i] = f(0)
  trailBits.g[i] = f(8)
  trailBits.b[i] = f(4)
}

/**
 * Character `c` (a remote or you) runs with trail `kind`: bits drop behind their feet,
 * more the faster they go, none standing still. `c.trailAcc` carries the fractions over.
 */
export function feedTrail(c, kind, dt, now) {
  const colors = RGB[kind]
  if (!colors) return
  const pace = Math.min(1, (c.speed || 0) / 5)
  if (pace < 0.25) {
    c.trailAcc = 0
    return
  }
  c.trailAcc = (c.trailAcc || 0) + Math.min(dt, 0.1) * 26 * pace
  const bx = Math.sin(c.yaw || 0) * 0.25
  const bz = Math.cos(c.yaw || 0) * 0.25
  while (c.trailAcc >= 1) {
    c.trailAcc -= 1
    const i = trailBits.next
    trailBits.next = (i + 1) % TRAIL_MAX
    trailBits.x[i] = c.x + bx + (Math.random() - 0.5) * 0.5
    trailBits.y[i] = c.y + 0.12 + Math.random() * 0.5
    trailBits.z[i] = c.z + bz + (Math.random() - 0.5) * 0.5
    trailBits.vx[i] = (Math.random() - 0.5) * 0.5
    trailBits.vy[i] = 0.5 + Math.random() * 0.7
    trailBits.vz[i] = (Math.random() - 0.5) * 0.5
    const life = 0.7 + Math.random() * 0.4
    trailBits.life[i] = life
    trailBits.span[i] = life
    if (TRAILS[kind].rainbow) rainbow(i, (now * 0.0005 + i * 0.03) % 1)
    else {
      const rgb = colors[i % colors.length]
      trailBits.r[i] = rgb[0]
      trailBits.g[i] = rgb[1]
      trailBits.b[i] = rgb[2]
    }
  }
}
