import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ROUND } from '../../shared/balance.js'
import { GameHost } from '../../shared/host.js'
import { mulberry32 } from '../../shared/rng.js'
import { readBloxityEnv } from '../src/bloxityEnv.js'

function makeHost() {
  let t = 1_000_000
  const host = new GameHost({ send: () => {}, now: () => t, random: mulberry32(1) })
  const advance = (ms, step = 50) => {
    for (let i = 0; i < ms; i += step) {
      t += step
      host.tick(step / 1000)
    }
  }
  return { host, advance }
}

test('shutting down for a deploy: the round being played finishes, and no new one starts', () => {
  const { host, advance } = makeHost()
  host.join('p1', 'A')
  advance(ROUND.intermissionMs + 300)
  assert.equal(host.roundOn(), true, 'a round is on')
  host.draining = true
  // The round plays on to its end and back to the lobby...
  advance(15 * 60_000, 250)
  assert.equal(host.roundOn(), false, 'it finished')
  // ...where nothing new starts: the room is waiting to be emptied onto a fresh pod.
  advance(ROUND.intermissionAfterMs + 5000, 250)
  assert.equal(host.phase, 'waiting')
})

test('on Legion the game is lucky-block-race: its id is injected and the slug follows it', () => {
  const legion = readBloxityEnv({ BLOXITY_GAME_ID: 'lucky-block-race', NODE_ENV: 'production', PORT: '2567' })
  assert.equal(legion.gameId, 'lucky-block-race')
  assert.equal(legion.gameSlug, 'lucky-block-race')
  assert.equal(legion.hosted, true)
  // Off Legion (a laptop) it falls back to the same id.
  assert.equal(readBloxityEnv({}).gameId, 'lucky-block-race')
})
