import { useEffect, useRef, useState } from 'react'

import { useBloxity } from '../../bloxity/BloxityContext'
import { getInviteLink, inviteFriend, refreshFriends, useFriends } from '../../bloxity/services'
import { currentRoomId } from '../../net/connection'
import { useGame } from '../../store/game'
import { u } from '../format'
import GameIcon from '../GameIcon'
import { Button } from '../kit'
import { t } from '../i18n'

/**
 * PLAY WITH FRIENDS: a link that brings friends straight into this server (copy it, or on
 * a phone share it to a chat app), how many seats are left, and your Bloxity friends with
 * an INVITE button each (guests are asked to sign in for that part).
 */
export function FriendsPanel() {
  const net = useGame((s) => s.net)
  const online = net.mode === 'online'
  return (
    <div className="flex flex-col" style={{ gap: u(16) }}>
      {online ? <InviteLink key={net.lobbyId || 'room'} net={net} /> : <NotOnline connecting={net.mode === 'connecting'} />}
      <FriendList canInvite={online} />
    </div>
  )
}

/** This page's own address with the room in it (`?roomId=`, read at launch): without Bloxity. */
function ownLink() {
  const roomId = currentRoomId()
  if (!roomId) return null
  const url = new URL(window.location.href)
  url.search = ''
  url.hash = ''
  url.searchParams.set('roomId', roomId)
  return url.toString()
}

/** Puts `text` on the clipboard; inside a frame without clipboard access, the old copy command. */
async function copyText(text, field) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const el = field.current
    if (!el) return false
    el.focus()
    el.select()
    try {
      return document.execCommand('copy')
    } catch {
      return false
    }
  }
}

/** The link to this server, to copy or share, and how many seats it has left. */
function InviteLink({ net }) {
  const [link, setLink] = useState(null)
  const [copied, setCopied] = useState(false)
  const field = useRef(null)
  const canShare = typeof navigator.share === 'function'

  useEffect(() => {
    let alive = true
    // Bloxity's own invite link (it may come back straight away or as a promise).
    Promise.resolve(getInviteLink())
      .catch(() => null)
      .then((fromBloxity) => alive && setLink(fromBloxity || ownLink()))
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!copied) return undefined
    const id = setTimeout(() => setCopied(false), 2200)
    return () => clearTimeout(id)
  }, [copied])

  const copy = async () => {
    if (link && (await copyText(link, field))) setCopied(true)
  }
  const share = async () => {
    if (!link) return
    try {
      await navigator.share({ title: 'Lucky Block Race', text: t('Come race me in Lucky Block Race!'), url: link })
    } catch (err) {
      // Not allowed here (a frame without sharing): copy it instead. Cancelled: nothing.
      if (err?.name !== 'AbortError') copy()
    }
  }

  const free = Math.max(0, (net.maxPlayers || 0) - (net.players || 0))
  return (
    <div className="flex flex-col" style={{ gap: u(10) }}>
      <div className="txt-o" style={{ fontSize: u(18), lineHeight: 1.3 }}>
        {t('Send this link to your friends - it brings them straight into this server with you.')}
      </div>
      <div className="flex flex-wrap items-center" style={{ gap: u(10) }}>
        <input
          ref={field}
          readOnly
          value={link || t('Getting your link...')}
          onFocus={(e) => e.target.select()}
          className="invite-field"
          style={{ flex: '1 1 260px', minWidth: 0, fontSize: u(15), padding: `${u(10)} ${u(12)}` }}
          aria-label={t('Invite link')}
        />
        <Button color={copied ? '#3fae4a' : '#3a6fd8'} disabled={!link} style={{ padding: `${u(10)} ${u(18)}`, fontSize: u(18) }} onClick={copy}>
          {copied ? t('COPIED!') : t('COPY LINK')}
        </Button>
        {canShare && (
          <Button color="#e2508c" disabled={!link} style={{ padding: `${u(10)} ${u(18)}`, fontSize: u(18) }} onClick={share}>
            {t('SHARE')}
          </Button>
        )}
      </div>
      <div className="txt-o" style={{ fontSize: u(15), color: free > 0 ? '#9fe8ff' : '#ffb27a' }}>
        {free > 0
          ? t('{n} of {max} seats free in this server', { n: free, max: net.maxPlayers })
          : t('This server is full - friends who open the link go to another one.')}
        {net.isPrivate && net.code ? ` (${t('room code {code}', { code: net.code })})` : ''}
      </div>
    </div>
  )
}

function NotOnline({ connecting }) {
  return (
    <div className="txt-o" style={{ fontSize: u(18), lineHeight: 1.3, color: '#ffd9a8' }}>
      {connecting ? t('Connecting to the servers...') : t('You are playing offline right now - friends can join you once the game is back online.')}
    </div>
  )
}

const PRESENCE_ORDER = { in_game: 0, online: 1, offline: 2 }

/** Your Bloxity friends, online ones first, each with an INVITE button. */
function FriendList({ canInvite }) {
  const { isLoggedIn, login } = useBloxity()
  const friends = useFriends()
  useEffect(() => {
    if (isLoggedIn) refreshFriends()
  }, [isLoggedIn])

  return (
    <div className="flex flex-col" style={{ gap: u(8) }}>
      <div className="txt-o" style={{ fontSize: u(16), color: '#ffd23b', fontWeight: 700 }}>
        {t('YOUR BLOXITY FRIENDS')}
      </div>
      {!isLoggedIn && (
        <div className="flex flex-wrap items-center" style={{ gap: u(12) }}>
          <span className="txt-o" style={{ fontSize: u(16), color: '#e6dcff', flex: '1 1 220px' }}>
            {t('Sign in to see your Bloxity friends and invite them here.')}
          </span>
          <Button color="#3a6fd8" style={{ padding: `${u(8)} ${u(18)}`, fontSize: u(17) }} onClick={login}>
            {t('SIGN IN')}
          </Button>
        </div>
      )}
      {isLoggedIn && friends.length === 0 && (
        <span className="txt-o" style={{ fontSize: u(16), color: '#e6dcff' }}>
          {t('No Bloxity friends yet - send them the link above!')}
        </span>
      )}
      {isLoggedIn &&
        [...friends]
          .sort((a, b) => (PRESENCE_ORDER[a.presence?.status] ?? 2) - (PRESENCE_ORDER[b.presence?.status] ?? 2))
          .slice(0, 40)
          .map((friend) => <FriendRow key={friend._id} friend={friend} canInvite={canInvite} />)}
    </div>
  )
}

function FriendRow({ friend, canInvite }) {
  const [state, setState] = useState('idle')
  const status = friend.presence?.status || 'offline'
  const where =
    status === 'in_game' ? t('Playing {game}', { game: friend.presence?.gameName || t('a game') }) : status === 'online' ? t('Online') : t('Offline')
  const invite = async () => {
    setState('sending')
    setState((await inviteFriend(friend._id)) ? 'sent' : 'failed')
  }
  const label = { idle: t('INVITE'), sending: t('SENDING...'), sent: t('SENT!'), failed: t('TRY AGAIN') }[state]
  return (
    <div className="friend-row flex items-center" style={{ gap: u(10), padding: `${u(6)} ${u(10)}` }}>
      {friend.pfp ? (
        <img src={friend.pfp} alt="" className="friend-pfp" style={{ width: u(40), height: u(40) }} draggable={false} />
      ) : (
        <span className="friend-pfp flex items-center justify-center" style={{ width: u(40), height: u(40) }}>
          <GameIcon name="friends" size={24} />
        </span>
      )}
      <div className="flex flex-col" style={{ flex: 1, minWidth: 0, gap: u(3) }}>
        <span className="txt-o truncate" style={{ fontSize: u(17), fontWeight: 700 }}>
          {friend.displayName || friend.username}
        </span>
        <span className="flex items-center" style={{ gap: u(6), fontSize: u(13), color: '#cfc6ee' }}>
          <span className={`presence-dot ${status}`} />
          {where}
        </span>
      </div>
      {canInvite && (
        <Button color={state === 'sent' ? '#3fae4a' : '#e2508c'} disabled={state === 'sending' || state === 'sent'} style={{ padding: `${u(7)} ${u(14)}`, fontSize: u(16) }} onClick={invite}>
          {label}
        </Button>
      )}
    </div>
  )
}
