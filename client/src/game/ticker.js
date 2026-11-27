import { isLucky } from '@shared/voxel'

import { setAmbience, setMusicMood, sfx } from '../audio/sfx'
import { actions, send } from '../net/actions'
import { getGame } from '../store/game'
import { runtime } from './runtime'
import { lobbyLayout, worldState } from './world'

/**
 * The only bridge from per-frame state to the UI: ten times a second, copies the slow
 * things the HUD shows out of `runtime` into the store - the station in reach, who you
 * are spectating, tutorial steps - and sets the music and ambience. Never from a frame loop.
 */
export function startGameTicker() {
  let edgeLessonAt = 0
  let tutorialSent = false
  let tutorialReported = 0
  let lastCount = -1
  const id = setInterval(() => {
    const game = getGame()
    const b = runtime.player.body

    // A case station in reach (lobby only).
    let prompt = null
    if (runtime.zone === 'lobby') {
      for (const st of lobbyLayout().stations) {
        if (Math.hypot(b.x - st.x, b.z - st.z) < st.r && Math.abs(b.y - st.y) < 3) prompt = st.id
      }
    }
    game.setPrompt(prompt)

    // Spectating: whose round we're watching.
    if (runtime.zone === 'spec') {
      const r = runtime.remotes.get(runtime.spectate.eid)
      game.setSpectating(r ? r.name || 'Player' : null)
    } else game.setSpectating(null)

    // The race: lucky blocks still standing in your lane.
    const lane = game.me.lane
    if (runtime.zone === 'match' && game.phase.stage === 'race' && lane >= 0 && worldState.gen) {
      let left = 0
      for (const l of worldState.gen.lucky) if (l.lane === lane && isLucky(worldState.world.get(l.x, l.y, l.z))) left += 1
      game.setLuckyLeft(left)
    } else game.setLuckyLeft(null)

    // Tutorial: through the finish; then a hit; then a few seconds on the edge lesson.
    if (game.tutorial === 2 && runtime.zone === 'match' && (game.me.finished > 0 || (game.phase.stage && game.phase.stage !== 'race'))) game.setTutorial(3)
    if (game.tutorial === 4) {
      edgeLessonAt ||= performance.now()
      if (performance.now() - edgeLessonAt > 9000) game.setTutorial(5)
    }
    // Analytics: how far through the tutorial people get.
    if (game.tutorial > tutorialReported && !game.profile.tutorial) {
      tutorialReported = game.tutorial
      send('tut', { step: game.tutorial })
    }
    if (game.tutorial >= 5 && !game.profile.tutorial && !tutorialSent) {
      tutorialSent = true
      actions.tutorialDone()
    }

    const phase = game.phase
    // Music and ambience follow where you are and how tight the round is.
    const inRound = runtime.zone !== 'lobby'
    const tense = inRound && phase.phase === 'fight' && (phase.teamSize > 1 ? phase.teamsLeft : phase.alive) <= 2
    setMusicMood(!inRound ? 'lobby' : tense ? 'tense' : 'match')
    // Wind high up in the open, in the lobby and out on the course alike.
    setAmbience('wind', 0.8)

    // Countdown beeps: the last three seconds in the cages.
    const count = phase.phase === 'cages' && inRound ? Math.ceil((phase.endsAt - performance.now()) / 1000) : -1
    if (count !== lastCount) {
      if (count >= 1 && count <= 3) sfx.countdown(count)
      // The cages just opened: GO!
      else if (lastCount >= 0 && phase.phase === 'fight') sfx.go()
      lastCount = count
    }

    game.pruneFeed()
  }, 100)
  return () => clearInterval(id)
}
