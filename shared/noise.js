/**
 * Seeded 2D gradient noise (Perlin style), for natural ground: smooth hills that are the
 * same on the server and on every client for the same seed - integer hashing (Math.imul)
 * and plain arithmetic only, no Math.random, no library.
 */

const GRADIENTS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.7071, 0.7071],
  [-0.7071, 0.7071],
  [0.7071, -0.7071],
  [-0.7071, -0.7071],
]

/** A well-mixed 32-bit hash of a lattice point and the seed. */
function hash(ix, iy, seed) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, -2048144789)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return (h ^ (h >>> 16)) >>> 0
}

/** Smooth start and stop between lattice points (no creases in the hills). */
const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10)

/**
 * Returns `noise(x, y)`: about -1..1, changing smoothly, one bump per unit or so - divide
 * the coordinates to make the hills wider.
 */
export function makeNoise2D(seed) {
  const s = seed | 0
  const corner = (ix, iy, x, y) => {
    const g = GRADIENTS[hash(ix, iy, s) & 7]
    return g[0] * (x - ix) + g[1] * (y - iy)
  }
  return (x, y) => {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const u = fade(x - x0)
    const v = fade(y - y0)
    const a = corner(x0, y0, x, y)
    const b = corner(x0 + 1, y0, x, y)
    const c = corner(x0, y0 + 1, x, y)
    const d = corner(x0 + 1, y0 + 1, x, y)
    const top = a + (b - a) * u
    const bottom = c + (d - c) * u
    return (top + (bottom - top) * v) * 1.4142
  }
}
