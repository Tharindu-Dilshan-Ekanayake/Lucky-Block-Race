import { useEffect, useState } from 'react'

import { REWARDS, TITLES } from '@shared/balance'

import { exitPointerLock } from '../game/input'
import { actions } from '../net/actions'
import { useGame } from '../store/game'
import { useQuality } from '../store/quality'
import { formatClock, u, useCountUp } from './format'
import GameIcon from './GameIcon'
import { Button, Fancy } from './kit'
import { t } from './i18n'

const HOW = {
  lava: 'You melted in the lava',
  void: 'You fell off the world',
  tnt: 'Blown up by TNT',
  lightning: 'Struck by lightning',
  burn: 'You burned up',
  zone: 'The zone got you',
  brute: 'Slain by a Brute',
  spider: 'Bitten by spiders',
}

const MEDAL_NAME = { gold: 'GOLD', silver: 'SILVER', bronze: 'BRONZE' }

/**
 * The end of your round: knocked out (with your place and what you earned, and the
 * choice to watch the rest or go back), or the win - a gold-framed card with a trophy
 * crest, light turning behind it and confetti (not on LOW), what you earned popping in as
 * coloured chips one after another, and a bar running down to the lobby.
 */
export default function ResultOverlay() {
  const result = useGame((s) => s.result)
  const reward = useGame((s) => s.roundReward)
  const fighters = useGame((s) => s.phase.fighters)
  const phaseName = useGame((s) => s.phase.phase)
  const endsAt = useGame((s) => s.phase.endsAt)
  const party = useQuality((s) => s.settings.particles)
  // "Spectate" hides this card for this result only; a new result shows again.
  const [hiddenFor, setHiddenFor] = useState(null)

  useEffect(() => {
    if (result && result.kind !== 'over') exitPointerLock()
  }, [result])

  if (!result || hiddenFor === result) return null
  const win = result.kind === 'win'
  const dead = result.kind === 'dead'

  if (result.kind === 'over') {
    return (
      <div className="pointer-events-none absolute left-1/2 z-20 -translate-x-1/2 text-center" style={{ top: u(220) }}>
        <div className="pop-in">
          <Fancy size={44} from="#fff7b0" to="#ffb21a">{t('{name} WINS!', { name: result.winner })}</Fancy>
        </div>
      </div>
    )
  }

  return (
    <div
      className="fade-in absolute inset-0 z-20 flex items-center justify-center"
      style={{ background: win ? 'radial-gradient(circle at 50% 45%, rgba(255, 196, 60, 0.3), rgba(28, 14, 0, 0.6) 72%)' : 'radial-gradient(circle at 50% 45%, rgba(255, 70, 60, 0.18), rgba(30, 0, 10, 0.62) 72%)' }}
    >
      {win && party && <Confetti />}
      <div className={`result-card ${win ? 'win' : 'lose'} pop-in`} style={{ padding: `${u(win ? 8 : 20)} ${u(30)} ${u(20)}`, gap: u(10), minWidth: u(440), marginTop: win ? u(40) : 0 }}>
        {win && (
          <div className="result-crest">
            {party && <div className="result-rays" />}
            <span className="result-crest-plate" />
            <span className="result-crest-icon">
              <GameIcon name="trophy" size={46} color="#ffe27a" />
            </span>
          </div>
        )}
        <div className={win ? 'victory-title' : 'shake-in'}>
          <Fancy size={56} from={win ? '#fff7b0' : '#ffd0c4'} to={win ? '#ffb21a' : '#ff3a2a'}>
            {win ? t('VICTORY!') : t('ELIMINATED')}
          </Fancy>
        </div>
        {win && fighters > 1 && (
          <div className="txt-o" style={{ fontSize: u(18), color: '#ffe9a8', marginTop: u(-4) }}>
            {t('#1 of {n} - nobody could stop you!', { n: fighters })}
          </div>
        )}
        {dead && (
          <div className="txt-o" style={{ fontSize: u(20), color: '#ffd9cf' }}>
            {result.by ? `by ${result.by}` : HOW[result.how] || 'Better luck next round'}
          </div>
        )}
        {dead && result.placement === 0 && (
          <div className="txt-o" style={{ fontSize: u(20), color: '#7fdcff' }}>
            Your team is still fighting - spectate and cheer them on!
          </div>
        )}
        {result.placement > 0 && !win && (
          <div className="txt-o" style={{ fontSize: u(26) }}>
            #{result.placement} of {fighters}
          </div>
        )}
        {(result.placement === 2 || result.placement === 3) && !win && (
          <div className="txt-o" style={{ fontSize: u(20), color: '#ffd23b', fontWeight: 700 }}>
            {`${t('TOP 3!')} +$${REWARDS.placement[result.placement - 1]} ${t('bonus')}`}
          </div>
        )}
        {reward && <RewardChips reward={reward} />}
        {dead && (
          <div className="flex" style={{ gap: u(12), marginTop: u(8) }}>
            <Button color="#3a6fd8" style={{ padding: `${u(8)} ${u(22)}`, fontSize: u(20) }} onClick={() => setHiddenFor(result)}>
              {t('SPECTATE')}
            </Button>
            <Button color="#3fae4a" className="bob" style={{ padding: `${u(8)} ${u(22)}`, fontSize: u(20) }} onClick={() => actions.toLobby()}>
              {t('NEXT ROUND')}
            </Button>
          </div>
        )}
        {dead && (
          <div className="txt-o" style={{ fontSize: u(14), color: '#e9d9ee' }}>
            {t('Wait in the lobby for the next round - and pop its lucky blocks meanwhile!')}
          </div>
        )}
        {win && (
          <div className="flex w-full flex-col items-center" style={{ gap: u(6), marginTop: u(4) }}>
            {/* Restarted when the round's end (and so the time left) is known. */}
            {phaseName === 'ended' && <LobbyBar key={endsAt} endsAt={endsAt} />}
            <div className="txt-o" style={{ fontSize: u(15), color: '#e7dcff' }}>
              {t('Back to the lobby in a moment…')}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/** What the round paid, as chips popping in one after another. */
function RewardChips({ reward }) {
  const chips = [
    { tone: 'cash', icon: <span className="chip-coin">$</span>, body: <RollingCash value={reward.cash} /> },
    reward.xp > 0 && { tone: 'xp', icon: <span className="chip-badge">XP</span>, body: `+${reward.xp}` },
    { tone: 'kills', icon: <GameIcon name="sword" size={20} />, body: `${reward.kills} ${reward.kills === 1 ? t('kill') : t('kills')}` },
    reward.win && { tone: 'win', icon: <GameIcon name="trophy" size={20} color="#fff3b0" />, body: t('+1 win') },
    reward.medal && {
      tone: reward.medal,
      icon: <span className="chip-medal" />,
      body: `${t(MEDAL_NAME[reward.medal] || '')} ${reward.raceMs ? formatClock(reward.raceMs) : ''}${reward.newBest ? ` · ${t('NEW BEST!')}` : ''}`,
    },
    reward.levelUps?.length > 0 && { tone: 'level', icon: <GameIcon name="up" size={20} />, body: t('LEVEL {n}!', { n: reward.level }) },
    reward.quests?.length > 0 && { tone: 'quest', icon: <GameIcon name="scroll" size={20} />, body: reward.quests.length === 1 ? t('1 quest done!') : t('{n} quests done!', { n: reward.quests.length }) },
    // Titles this round earned.
    ...(reward.newTitles || [])
      .filter((id) => TITLES[id])
      .map((id) => ({ tone: 'title', key: `title-${id}`, icon: <GameIcon name="trophy" size={20} color="#fff3b0" />, body: t('NEW TITLE: {name}', { name: TITLES[id].name }) })),
  ].filter(Boolean)
  return (
    <div className="flex flex-wrap justify-center" style={{ gap: u(8), maxWidth: u(480), marginTop: u(2) }}>
      {chips.map((c, i) => (
        <span key={c.key || c.tone} className={`reward-chip txt-o ${c.tone}`} style={{ animationDelay: `${0.25 + i * 0.12}s` }}>
          <span className="chip-icon">{c.icon}</span>
          {c.body}
        </span>
      ))}
    </div>
  )
}

function RollingCash({ value }) {
  const shown = useCountUp(value, 900, 0)
  return <span>+${shown}</span>
}

/** Runs down to the trip back to the lobby (one CSS animation: nothing re-renders meanwhile). */
function LobbyBar({ endsAt }) {
  const [ms] = useState(() => Math.max(300, endsAt - performance.now()))
  return (
    <div className="lobby-bar">
      <span style={{ animationDuration: `${ms}ms` }} />
    </div>
  )
}

const CONFETTI_COLORS = ['#ffd23b', '#ff5a8a', '#5fd3ff', '#7cff6b', '#c58bff', '#ffffff']

/** A burst of confetti: CSS only (transform + opacity), 36 little rectangles, gone in 3 s. */
function Confetti() {
  const [bits] = useState(() =>
    Array.from({ length: 36 }, (_, i) => ({
      left: 5 + Math.random() * 90,
      dx: (Math.random() - 0.5) * 30,
      rot: 360 + Math.random() * 720,
      delay: Math.random() * 0.5,
      dur: 2 + Math.random() * 1.2,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      w: 6 + Math.random() * 6,
    })),
  )
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {bits.map((b, i) => (
        <span
          key={i}
          className="confetti"
          style={{ left: `${b.left}%`, width: u(b.w), height: u(b.w * 1.6), background: b.color, '--dx': `${b.dx}vw`, '--rot': `${b.rot}deg`, animationDelay: `${b.delay}s`, animationDuration: `${b.dur}s` }}
        />
      ))}
    </div>
  )
}
