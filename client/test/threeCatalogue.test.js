import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import * as catalogue from '../src/game/threeCatalogue'

/**
 * In builds, React Three Fiber's <Canvas> only knows the three.js classes listed in
 * src/game/threeCatalogue.js (the rest of three.js is left out of the bundle). An element
 * the scene uses that isn't listed would work in `vite dev` but break the built game - so
 * every lowercase JSX element in scene code must be listed (or be HTML, or <primitive>).
 */

const here = dirname(fileURLToPath(import.meta.url))
const src = join(here, '../src')
const HTML = new Set(['div', 'span', 'canvas', 'img', 'p', 'a', 'button', 'input', 'label', 'section', 'svg', 'path', 'g', 'rect', 'circle', 'ul', 'li', 'b', 'i', 'br', 'small', 'strong', 'em', 'h1', 'h2', 'h3', 'video', 'audio', 'source'])
const BUILT_IN = new Set(['primitive'])

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : [path]
  })
}

describe('three.js catalogue', () => {
  it('lists every three.js element the 3D scene uses', () => {
    const missing = []
    for (const file of files(src).filter((f) => f.endsWith('.jsx'))) {
      const code = readFileSync(file, 'utf8')
      if (!code.includes('@react-three/fiber')) continue
      for (const m of code.matchAll(/<([a-z][a-zA-Z0-9]*)[\s/>]/g)) {
        const tag = m[1]
        if (HTML.has(tag) || BUILT_IN.has(tag)) continue
        if (!(tag[0].toUpperCase() + tag.slice(1) in catalogue)) missing.push(`<${tag}> in ${relative(src, file)}`)
      }
    }
    expect(missing).toEqual([])
  })
})
