import { MODES, stageTiming } from '@shared/balance'
import { MAPS } from '@shared/maps'

import { useGame } from '../store/game'
import { formatClock, u, useNow } from './format'
import { Fancy } from './kit'
import { BigCount, BottomBar, Crosshair, LootPopup, Objective, SpectateBar, TeamChip } from './hud/Round'
import { LevelUpBanner, Toasts, TopRight } from './hud/Corner'
import { LobbyMenu, PlayerCount, RoundBar, StationPrompt, Wallet, WelcomeGift } from './hud/Lobby'
import { t } from './i18n'

/**
 * The heads-up display: round clock and players left, the objective, hearts, hotbar,
 * crosshair, kill feed, loot popups and toasts in a round; the vote, menu, wallet and
 * case prompt in the lobby; the spectator bar when you're out.
 */
export default function HUD() {
  const zone = useGame((s) => s.zone)
  return (
    <div className="pointer-events-none absolute inset-0 z-10 text-white">
      {/* Every zone change (lobby, round, spectating) fades in from dark. */}
      <div key={zone} className="zone-fade" />
      <TopCenter />
      {zone === 'match' && (
        <>
          <Objective />
          <BigCount />
          <Crosshair />
          <BottomBar />
          <LootPopup />
        </>
      )}
      {zone === 'lobby' && (
        <>
          <LobbyMenu />
          <RoundBar />
          <Wallet />
          <StationPrompt />
          <WelcomeGift />
        </>
      )}
      {zone === 'spec' && <SpectateBar />}
      <TopRight />
      <LevelUpBanner />
      <Toasts />
    </div>
  )
}

const PLACES = ['1st', '2nd', '3rd']

function TopCenter() {
  const phase = useGame((s) => s.phase)
  const zone = useGame((s) => s.zone)
  const finished = useGame((s) => s.me.finished)
  const luckyLeft = useGame((s) => s.luckyLeft)
  const now = useNow(250)
  const left = Math.max(0, phase.endsAt - now)

  // Title as parts: [text, highlighted?] - each drawn as gradient title text.
  let parts = null
  let sub = null
  let bar = null
  if (zone !== 'lobby') {
    if (phase.phase === 'cages') {
      parts = [[t('CAGES OPEN IN')], [String(Math.ceil(left / 1000)), true]]
      sub = MODES[phase.mode]?.name ? `${t(MODES[phase.mode].name)} · ${t(MAPS[phase.map]?.name || '')}` : null
    } else if (phase.phase === 'fight') {
      const teams = phase.teamSize > 1
      const clock = formatClock(left)
      bar = phase.stageMs ? left / phase.stageMs : null
      if (phase.stage === 'race') {
        parts = [[phase.finishing ? t('FINISH THE RUN') : t('RACE ENDS IN')], [clock, true]]
        if (finished) sub = t('You finished {place}! Wait on the plaza for the fight', { place: PLACES[finished - 1] || `${finished}th` })
        else if (luckyLeft !== null) sub = t('{n} lucky blocks left', { n: luckyLeft })
      } else if (phase.stage === 'arena') {
        parts = [[t('FIGHT IN')], [clock, true]]
        sub = t('Last one standing wins!')
      } else {
        const zoneIn = phase.zoneStartAt - now
        parts = zoneIn > 0 ? [[t('ZONE CLOSES IN')], [formatClock(zoneIn), true]] : [[t('ZONE CLOSING')], [clock, true]]
        if (zoneIn > 0) bar = zoneIn / Math.max(1, stageTiming(phase.mode, 'zoneDelayMs'))
        sub = teams ? t('{n} teams left', { n: phase.teamsLeft }) : t('{n} players alive', { n: phase.alive })
      }
    } else if (phase.phase === 'ended') parts = [[t('ROUND OVER')]]
  }
  // In the lobby the round bar at the bottom says when the next round starts.

  return (
    <div className="top-center absolute left-1/2 flex -translate-x-1/2 flex-col items-center" style={{ top: u(12), gap: u(8) }}>
      {parts && (
        <div key={`${zone}:${phase.phase}`} className="drop-in flex items-baseline" style={{ gap: u(14) }}>
          {parts.map(([text, hot], i) => (
            <Fancy key={i} size={30} from={hot ? '#fff7b0' : '#ffffff'} to={hot ? '#ffb21a' : '#d7ccff'}>
              {text.trim()}
            </Fancy>
          ))}
        </div>
      )}
      {bar !== null && (
        <div className="mc-panel" style={{ width: u(460), height: u(20), padding: u(3) }}>
          <div style={{ width: `${Math.max(0, Math.min(1, bar)) * 100}%`, height: '100%', background: bar < 0.25 ? 'linear-gradient(#ffb36b, #e2441c)' : 'linear-gradient(#d9a8ff 0%, #a35cff 50%, #7a2fe0 100%)', boxShadow: 'inset 0 2px 0 rgba(255,255,255,0.35)' }} />
        </div>
      )}
      {sub && (
        <div className="txt-o" style={{ fontSize: u(18), color: '#d9ccff' }}>
          {sub}
        </div>
      )}
      {zone !== 'lobby' && phase.teamSize > 1 && (phase.phase === 'cages' || phase.phase === 'fight') && <TeamChip />}
      {zone === 'lobby' && <PlayerCount />}
    </div>
  )
}
