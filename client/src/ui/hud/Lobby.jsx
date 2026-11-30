import { useEffect, useRef, useState } from 'react'

import { BATTLE, CASES, MODES, MODE_IDS, ROUND, stageTiming } from '@shared/balance'
import { dailyStatus } from '@shared/logic'

import { exitPointerLock } from '../../game/input'
import { runtime } from '../../game/runtime'
import { actions } from '../../net/actions'
import { switchLobby } from '../../net/connection'
import { useGame } from '../../store/game'
import { formatCash, formatClock, u, useCountUp, useNow } from '../format'
import { Button, Fancy } from '../kit'
import { t } from '../i18n'
import GameIcon from '../GameIcon'

/** The lobby HUD: the round bar and mode picker, server fill, the menu, wallet and case prompt, the welcome gift. */

/** How many people are in this server (online only: offline there's nothing to say). */
export function PlayerCount() {
  const net = useGame((s) => s.net)
  if (net.mode !== 'online') return null
  const text = net.isPrivate ? t('PRIVATE ROOM {code} · {n}/{max} PLAYERS', { code: net.code || '', n: net.players, max: net.maxPlayers }) : t('{n}/{max} PLAYERS', { n: net.players, max: net.maxPlayers })
  return (
    <div className="flex items-center" style={{ gap: u(10) }}>
      <span className="txt-o" style={{ fontSize: u(14), color: '#bfe8ff' }}>
        {text}
      </span>
      {net.mode === 'online' && net.isPrivate && (
        <Button className="pointer-events-auto" color="#3a6fd8" style={{ padding: `${u(2)} ${u(10)}`, fontSize: u(13) }} onClick={() => switchLobby({ mode: 'public' })}>
          PUBLIC SERVER
        </Button>
      )}
    </div>
  )
}

/**
 * The mode picker ("CHOOSE YOUR MODE", from the MODES button, and opened for you when the
 * vote starts): a card per mode with its votes, and whether to play with bots. Votes made
 * while waiting count once the vote opens; the vote ends when its time is up or everyone
 * has voted, then the round starts.
 */
export function ModesPanel() {
  const phase = useGame((s) => s.phase)
  const now = useNow(250)
  const label = (n) => t(n === 1 ? '{n} VOTE' : '{n} VOTES', { n: n || 0 })
  const voting = phase.phase === 'intermission' && phase.voteStage === 'mode'
  const canVote = phase.phase === 'waiting' || phase.phase === 'intermission'
  const left = Math.max(0, phase.endsAt - now)
  const status = voting
    ? t('The vote closes in {s}s', { s: Math.ceil(left / 1000) })
    : canVote
      ? t('Pick now: your vote counts when the vote opens')
      : t('A round is on: vote for the next one when it ends')
  return (
    <div className="flex flex-col items-center" style={{ gap: u(10) }}>
      <span className="chip" style={{ fontSize: u(15), color: '#ffd23b' }}>
        {status}
      </span>
      <div className="grid w-full" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${u(200)}, 1fr))`, gap: u(8) }}>
        {MODE_IDS.map((id, i) => {
          const m = MODES[id]
          const mine = phase.myVote === id
          return (
            <button
              key={id}
              type="button"
              disabled={!canVote}
              className={`mc-btn vote-card flex flex-col items-center text-center ${mine ? 'picked' : ''}`}
              style={{ '--c': m.color, '--i': i, padding: u(8), opacity: canVote ? 1 : 0.7 }}
              onClick={() => actions.vote(id)}
            >
              <img
                src={`${import.meta.env.BASE_URL}modes/${id}.webp`}
                alt=""
                className="pixelated"
                draggable={false}
                style={{ width: '100%', aspectRatio: '16 / 9', objectFit: 'cover', border: `${u(2)} solid #000`, marginBottom: u(4), boxShadow: '0 2px 0 rgba(0,0,0,0.25)' }}
              />
              <span className="txt-o" style={{ fontSize: u(19), fontWeight: 700 }}>
                {t(m.name)}
              </span>
              <span className="mode-blurb txt-o" style={{ fontSize: u(12), lineHeight: 1.2, minHeight: u(44), opacity: 0.95, fontWeight: 500 }}>
                {t(m.blurb)}
              </span>
              <span key={phase.votes?.[id] || 0} className="vote-count bump">
                {label(phase.votes?.[id])}
              </span>
            </button>
          )
        })}
      </div>
      <div className="flex items-center" style={{ gap: u(8) }}>
        <span className="txt-o" style={{ fontSize: u(16), color: '#d9ccff', fontWeight: 700 }}>
          {t('BOTS')}
        </span>
        {[
          ['easy', 'WITH BOTS', '#3fae4a'],
          ['off', 'NO BOTS', '#d8443a'],
        ].map(([id, text, color]) => {
          const mine = phase.myBotVote === id
          return (
            <button
              key={id}
              type="button"
              disabled={!canVote}
              className={`mc-btn txt-o ${mine ? 'picked' : ''}`}
              style={{ '--c': mine ? color : '#4b5468', padding: `${u(4)} ${u(14)}`, fontSize: u(15) }}
              onClick={() => actions.voteBots(id)}
            >
              {t(text)} · {phase.botVotes?.[id] || 0}
            </button>
          )
        })}
      </div>
      <span className="txt-o text-center" style={{ fontSize: u(13), color: '#bdb3e0', fontWeight: 500 }}>
        {t('Most votes wins. Bots fill the fight up to 4 players (none once 4 of you are here) unless most vote NO BOTS. The arena changes every round')}
      </span>
    </div>
  )
}

/**
 * Roughly how long until the next round starts, from where the current one is: an upper
 * bound (a battle usually ends sooner).
 */
function nextRoundIn(phase, now) {
  const left = Math.max(0, phase.endsAt - now)
  const after = ROUND.endMs + ROUND.intermissionAfterMs
  if (phase.phase === 'ended') return left + ROUND.intermissionAfterMs
  if (phase.phase === 'cages') return left + stageTiming(phase.mode, 'raceMs') + BATTLE.cagesMs + BATTLE.ms + after
  if (phase.stage === 'race') return left + BATTLE.cagesMs + BATTLE.ms + after
  if (phase.stage === 'arena') return left + BATTLE.ms + after
  return left + after
}

/**
 * The lobby's round bar (bottom middle; at the top on phones): when the next round
 * starts, PLAYING / AFK (sit the next round out), and the MODES picker - or, with a
 * round on, joining or watching it. Opens the picker once when the vote starts.
 */
export function RoundBar() {
  const phase = useGame((s) => s.phase)
  const touchUI = useGame((s) => s.touchUI)
  // Until the server answers, there is no round state yet: say so, not "waiting".
  const connecting = useGame((s) => s.net.mode === 'connecting')
  const now = useNow(250)
  const left = Math.max(0, phase.endsAt - now)
  const voting = phase.phase === 'intermission' && phase.voteStage === 'mode' && !phase.afk
  const inRound = phase.phase === 'cages' || phase.phase === 'fight' || phase.phase === 'ended'

  useEffect(() => {
    if (!voting) return
    const game = useGame.getState()
    if (game.panel || game.caseOpen || game.phase.myVote) return
    exitPointerLock()
    game.openPanel('modes')
  }, [voting])

  let text
  if (connecting) text = t('Connecting to the server...')
  else if (phase.afk) text = t('You are AFK: you sit the next round out')
  else if (phase.phase === 'waiting') text = t('Waiting for players...')
  else if (voting) text = t('Vote for a mode: {s}s', { s: Math.ceil(left / 1000) })
  else if (phase.phase === 'intermission') text = t('Round starts in {time}', { time: formatClock(left) })
  else if (phase.canJoin) text = t('A round is on: jump in, the race is still going!')
  // "about", not "~": in the pixel font a tilde reads like a minus sign.
  else text = t('Round in progress: next round in about {time}', { time: formatClock(nextRoundIn(phase, now)) })

  const openModes = () => {
    exitPointerLock()
    useGame.getState().togglePanel('modes')
  }
  const chosen = MODES[phase.myVote]
  return (
    <div className="round-bar pointer-events-auto absolute left-1/2 flex -translate-x-1/2 flex-col items-center" style={{ bottom: u(16), gap: u(8) }}>
      <Fancy size={touchUI ? 22 : 28} from="#ffffff" to={voting ? '#ffd23b' : '#c9b8ff'}>
        {text}
      </Fancy>
      {!voting && (
        <div className="txt-o" style={{ fontSize: u(touchUI ? 14 : 16), color: '#ffe58a' }}>
          {t('Pop the lucky blocks while you wait!')}
        </div>
      )}
      <div className="flex" style={{ gap: u(10) }}>
        {inRound ? (
          <>
            {phase.canJoin && (
              <Button color="#3fae4a" className="bob" style={{ padding: `${u(8)} ${u(24)}`, fontSize: u(22) }} onClick={() => actions.joinRound()}>
                {t('JOIN ROUND')}
              </Button>
            )}
            <Button color="#3a6fd8" className={phase.canJoin ? '' : 'bob'} style={{ padding: `${u(8)} ${u(24)}`, fontSize: u(22) }} onClick={() => actions.spectate()}>
              {t('WATCH')}
            </Button>
          </>
        ) : (
          <>
            <Button color={phase.afk ? '#5b5f6b' : '#3fae4a'} style={{ padding: `${u(8)} ${u(24)}`, fontSize: u(22), minWidth: u(180) }} onClick={() => actions.afk(!phase.afk)}>
              {phase.afk ? t('AFK') : t('PLAYING')}
            </Button>
            <Button color="#e0a21b" className={voting && !phase.myVote ? 'bob' : ''} style={{ padding: `${u(8)} ${u(24)}`, fontSize: u(22), minWidth: u(180) }} onClick={openModes}>
              {chosen ? `${t('MODES')} · ${t(chosen.name)}` : t('MODES')}
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

function MenuButton({ label, short, icon, color, badge, className = '', onClick }) {
  return (
    <Button color={color} className={`menu-btn relative flex flex-col items-center justify-center ${className}`} onClick={onClick}>
      <GameIcon name={icon} size={34} />
      <span className="menu-label txt-o">{label}</span>
      <span className="menu-label-short txt-o">{short || label}</span>
      {badge && (
        <span className="absolute flex items-center justify-center rounded-full bg-red-600" style={{ right: u(-10), top: u(-10), width: u(24), height: u(24), fontSize: u(15), border: `${u(3)} solid #0d0a18` }}>
          !
        </span>
      )}
    </Button>
  )
}

export function LobbyMenu() {
  const open = useGame((s) => s.openPanel)
  const profile = useGame((s) => s.profile)
  const [openedAt] = useState(() => Date.now())
  const dailyReady = dailyStatus(profile, openedAt).ready
  const go = (panel, data) => {
    exitPointerLock()
    open(panel, data)
  }
  return (
    <div className="lobby-menu pointer-events-auto absolute" style={{ left: u(14), gap: u(12) }}>
      <MenuButton label={t('SHOP')} icon="bag" color="#e0a21b" onClick={() => go('shop')} />
      <MenuButton label={t('CASES')} icon="chest" color="#c25cff" onClick={() => go('cases', { caseId: 'sword' })} />
      <MenuButton label={t('BACKPACK')} short={t('BAG')} icon="backpack" color="#b0633a" onClick={() => go('backpack')} />
      <MenuButton label={t('DAILY')} icon="gift" color="#3fa2ff" badge={dailyReady} onClick={() => go('daily')} />
      <MenuButton label={t('QUESTS')} icon="scroll" color="#e0702b" onClick={() => go('quests')} />
      <MenuButton label={t('TOP')} icon="trophy" color="#2bb3a3" onClick={() => go('leaderboards')} />
      {/* Wide across the menu on a computer: bringing friends is what grows a game. */}
      <MenuButton label={t('PLAY WITH FRIENDS')} short={t('FRIENDS')} icon="friends" color="#e2508c" className="menu-wide" onClick={() => go('friends')} />
    </div>
  )
}

export function Wallet() {
  const wins = useGame((s) => s.profile.wins)
  const cash = useGame((s) => s.profile.cash)
  const stars = useGame((s) => s.stars)
  const shown = useCountUp(cash)
  return (
    <div className="wallet slide-in-up absolute flex flex-col" style={{ left: u(14), bottom: u(14), gap: u(6) }}>
      <div className="txt-o" style={{ fontSize: u(28), fontWeight: 700, color: '#ffd23b' }}>
        👑 {wins}
      </div>
      <div key={cash} className="txt-o bump" style={{ fontSize: u(30), fontWeight: 700, color: '#7cff6b', transformOrigin: 'left center' }}>
        {formatCash(shown)}
      </div>
      {/* Lucky stars picked up this round, once you've found one. */}
      {stars.n > 0 && (
        <div key={stars.n} className="star-count txt-o bump flex items-center" style={{ fontSize: u(24), fontWeight: 700, gap: u(6), transformOrigin: 'left center', color: stars.n >= stars.max ? '#7cff6b' : '#fff1a6' }}>
          <GameIcon name="star" size={24} color="#ffd23b" />
          {stars.n}/{stars.max}
        </div>
      )}
    </div>
  )
}

export function StationPrompt() {
  const prompt = useGame((s) => s.prompt)
  const open = useGame((s) => s.openPanel)
  if (!prompt?.startsWith('case:')) return null
  const caseId = prompt.slice(5)
  const c = CASES[caseId]
  return (
    <div className="station-prompt absolute left-1/2 -translate-x-1/2" style={{ bottom: u(150) }}>
      <Button
        className="pointer-events-auto bob"
        color={c.color}
        style={{ padding: `${u(10)} ${u(26)}`, fontSize: u(24), fontWeight: 700 }}
        onClick={() => {
          exitPointerLock()
          open('cases', { caseId })
        }}
      >
        {runtime.input.touch ? 'OPEN' : '[E]'} {c.name.toUpperCase()} · ${c.price}
      </Button>
    </div>
  )
}

/** First visit: a free Sword Case, opened right away. */
export function WelcomeGift() {
  const loaded = useGame((s) => s.profileLoaded)
  const given = useGame((s) => s.profile.welcomeGift)
  const phase = useGame((s) => s.phase)
  const now = useNow(1000)
  const asked = useRef(false)
  // Only in the countdown before the votes (or while waiting for players): never over
  // the vote, never with a round about to start.
  const calm = phase.phase === 'waiting' || (phase.phase === 'intermission' && phase.voteStage === 'wait' && phase.endsAt - now > 12_000)
  useEffect(() => {
    if (!loaded || given || asked.current || !calm) return undefined
    const id = setTimeout(() => {
      asked.current = true
      actions.welcomeGift()
    }, 2500)
    return () => clearTimeout(id)
  }, [loaded, given, calm])
  return null
}
