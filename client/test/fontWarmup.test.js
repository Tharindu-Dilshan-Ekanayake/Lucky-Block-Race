import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { UI_GLYPHS } from '../src/ui/fontWarmup'

/**
 * The font warm-up (src/ui/fontWarmup.js) loads the fonts for every non-ASCII character the
 * UI's text uses before the game shows. A character added to the UI but not to UI_GLYPHS
 * would load its font the first time it appears instead - a freeze mid-game.
 */

const here = dirname(fileURLToPath(import.meta.url))
const client = join(here, '..')
const SOURCES = [join(client, 'src/ui'), join(client, 'src/game'), join(client, 'src/net'), join(client, 'src/App.jsx'), join(client, '../shared')]

function files(path) {
  if (statSync(path).isFile()) return [path]
  return readdirSync(path).flatMap((name) => (name === 'node_modules' || name === 'test' ? [] : files(join(path, name))))
}

describe('font warm-up', () => {
  it('covers every non-ASCII character the UI code shows', () => {
    const missing = new Map()
    for (const file of SOURCES.flatMap(files).filter((f) => /\.(js|jsx)$/.test(f))) {
      for (const line of readFileSync(file, 'utf8').split('\n')) {
        const code = line.trim()
        // Comments aren't shown.
        if (code.startsWith('//') || code.startsWith('*') || code.startsWith('/*')) continue
        for (const ch of code) {
          if (ch.codePointAt(0) > 0x7f && ch !== '️' && !UI_GLYPHS.includes(ch)) missing.set(ch, relative(client, file))
        }
      }
    }
    expect(Object.fromEntries(missing)).toEqual({})
  })
})
