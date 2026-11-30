import { useEffect, useMemo, useRef, useState } from 'react'

import { casePool, CASES, RARITIES, RARITY_ORDER, SWORD_SKINS, TITLE_IDS, TITLES, TRAIL_IDS, TRAILS } from '@shared/balance'
import { mulberry32 } from '@shared/rng'

import { sfx } from '../../audio/sfx'
import { itemIcon } from '../../game/art/items'
import { actions } from '../../net/actions'
import { useGame } from '../../store/game'
import { formatCash, u } from '../format'
import { Button } from '../kit'

/** Cosmetics: the case shop, the case-opening reel, and your backpack. */

const rarityColor = (r) => RARITIES[r]?.color || '#fff'

function CosmeticTile({ id, rarity, chance, owned, equipped, onClick }) {
  const def = SWORD_SKINS[id]
  return (
    <button
      type="button"
      className="slot flex flex-col items-center"
      style={{ padding: u(8), gap: u(4), borderColor: equipped ? '#fff' : rarityColor(rarity), opacity: owned === false ? 0.55 : 1 }}
      onClick={onClick}
    >
      <img src={itemIcon('diamond_sword', id)} alt="" className="pixelated" style={{ height: u(64), width: u(64) }} draggable={false} />
      <span className="txt-o text-center" style={{ fontSize: u(14), lineHeight: 1.1 }}>
        {def?.gemOnly ? `★ ${def.name}` : def?.name}
      </span>
      <span className="txt-o" style={{ fontSize: u(12), color: rarityColor(rarity) }}>
        {chance !== undefined ? `${(chance * 100).toFixed(chance < 0.01 ? 2 : 1)}%` : RARITIES[rarity]?.name}
        {equipped ? ' · ON' : ''}
      </span>
    </button>
  )
}

export function CasesPanel() {
  const data = useGame((s) => s.panelData)
  const cash = useGame((s) => s.profile.cash)
  const [caseId, setCaseId] = useState(data?.caseId && CASES[data.caseId] && !CASES[data.caseId].gems ? data.caseId : 'sword')
  const c = CASES[caseId]
  const pool = useMemo(() => casePool(caseId), [caseId])
  const afford = cash >= c.price
  return (
    <div className="flex flex-col" style={{ gap: u(12) }}>
      <div className="flex" style={{ gap: u(10) }}>
        {Object.entries(CASES)
          .filter(([, cs]) => !cs.gems)
          .map(([id, cs]) => (
          <Button key={id} color={id === caseId ? cs.color : '#4b5563'} style={{ padding: `${u(8)} ${u(16)}`, fontSize: u(20) }} onClick={() => setCaseId(id)}>
            {cs.name.toUpperCase()}
          </Button>
          ))}
      </div>
      <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${u(110)}, 1fr))`, gap: u(8) }}>
        {pool.map((e) => (
          <CosmeticTile key={e.id} id={e.id} rarity={e.rarity} chance={e.chance} />
        ))}
      </div>
      <div className="flex items-center justify-between" style={{ gap: u(10) }}>
        <div className="txt-o" style={{ fontSize: u(22), color: '#7cff6b' }}>
          You have {formatCash(cash)}
        </div>
        <Button
          color={c.color}
          disabled={!afford}
          style={{ padding: `${u(10)} ${u(28)}`, fontSize: u(24), fontWeight: 700 }}
          onClick={() => {
            sfx.buy()
            actions.openCase(caseId)
          }}
        >
          OPEN · ${c.price}
        </Button>
      </div>
      <div className="txt-o" style={{ fontSize: u(14), color: '#bdb3e0' }}>
        Win rounds and get kills to earn cash. Duplicates give {Math.round(0.4 * 100)}% of the price back.
      </div>
    </div>
  )
}

let strips = 1

/** The reel's easing, as CSS's cubic-bezier(x1, y1, x2, y2): progress 0..1 -> eased 0..1. */
function cubicBezier(x1, y1, x2, y2) {
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  const sampleX = (t) => ((ax * t + bx) * t + cx) * t
  const sampleY = (t) => ((ay * t + by) * t + cy) * t
  return (x) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    // Bisection on the curve's x (steady, whatever the control points).
    let lo = 0
    let hi = 1
    let t = x
    for (let i = 0; i < 24; i += 1) {
      const v = sampleX(t)
      if (Math.abs(v - x) < 1e-5) break
      if (v < x) lo = t
      else hi = t
      t = (lo + hi) / 2
    }
    return sampleY(t)
  }
}
const REEL_EASE = cubicBezier(0.08, 0.7, 0.12, 1)
const REEL_MS = 4600

/** The case reel: a strip of prizes scrolls fast, slows, and stops on what you got. */
export function CaseOpening({ result }) {
  const setCaseOpen = useGame((s) => s.setCaseOpen)
  const c = CASES[result.caseId] || CASES.sword
  const pool = useMemo(() => casePool(result.caseId || 'sword'), [result.caseId])
  const [stage, setStage] = useState('spin')
  const strip = useMemo(() => {
    // 40 tiles drawn by chance, with the prize at index 34.
    let seed = 0
    for (const ch of `${result.id}${result.caseId}${result.refund}`) seed = (seed * 31 + ch.charCodeAt(0)) | 0
    const rng = mulberry32(seed ^ strips++)
    const pick = () => {
      let r = rng()
      for (const e of pool) {
        r -= e.chance
        if (r <= 0) return e
      }
      return pool[0]
    }
    const tiles = Array.from({ length: 40 }, pick)
    tiles[34] = pool.find((e) => e.id === result.id) || { id: result.id, rarity: 'common' }
    return tiles
  }, [pool, result])
  const stripRef = useRef(null)
  const TILE = 130

  useEffect(() => {
    const el = stripRef.current
    if (!el) return undefined
    const width = el.parentElement.clientWidth
    const scale = el.firstChild ? el.firstChild.getBoundingClientRect().width / 1 : TILE
    const tileW = scale + 8
    const target = 34 * tileW + tileW / 2 - width / 2 + (Math.random() - 0.5) * tileW * 0.6
    el.style.transition = 'none'
    el.style.transform = 'translateX(0px)'
    let raf = 0
    let lastTile = -1
    let start = performance.now()
    // A tick each time a new tile passes the marker: where the reel is comes from the time
    // and the same easing as the CSS transition (no reading the page back every frame).
    const tickSounds = () => {
      const x = target * REEL_EASE((performance.now() - start) / REEL_MS)
      const tile = Math.floor((x + width / 2) / tileW)
      if (tile !== lastTile) {
        lastTile = tile
        sfx.caseTick(1 + Math.min(1, (performance.now() - start) / 5000) * 0.3)
      }
      raf = requestAnimationFrame(tickSounds)
    }
    requestAnimationFrame(() => {
      el.style.transition = `transform ${REEL_MS / 1000}s cubic-bezier(0.08, 0.7, 0.12, 1)`
      el.style.transform = `translateX(${-target}px)`
      start = performance.now()
      raf = requestAnimationFrame(tickSounds)
    })
    const done = setTimeout(() => {
      cancelAnimationFrame(raf)
      setStage('done')
      sfx.reveal(RARITY_ORDER.indexOf(pool.find((e) => e.id === result.id)?.rarity || 'common'))
    }, 4800)
    return () => {
      clearTimeout(done)
      cancelAnimationFrame(raf)
    }
  }, [strip, pool, result])

  const prize = strip[34]
  const def = SWORD_SKINS[result.id]
  return (
    <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/60" style={{ gap: u(18) }}>
      <div className="txt-o" style={{ fontSize: u(40), fontWeight: 700, color: c.color }}>
        {result.gift ? 'WELCOME GIFT · ' : ''}
        {c.name.toUpperCase()}
      </div>
      <div className="mc-panel relative overflow-hidden" style={{ width: `min(92vw, ${u(760)})`, padding: `${u(12)} 0` }}>
        <div className="absolute left-1/2 top-0 z-10 h-full -translate-x-1/2" style={{ width: u(4), background: '#ffd23b', boxShadow: '0 0 8px #ffd23b' }} />
        <div ref={stripRef} className="flex" style={{ gap: 8, willChange: 'transform' }}>
          {strip.map((e, i) => (
            <div key={i} className="slot flex shrink-0 flex-col items-center justify-center" style={{ width: u(TILE), height: u(150), borderColor: rarityColor(e.rarity), gap: u(4) }}>
              <img src={itemIcon('diamond_sword', e.id)} alt="" className="pixelated" style={{ height: u(80), width: u(80) }} draggable={false} />
              <span className="txt-o text-center" style={{ fontSize: u(13), lineHeight: 1.1 }}>
                {SWORD_SKINS[e.id]?.name}
              </span>
            </div>
          ))}
        </div>
      </div>
      {stage === 'done' && (
        <div className="pop-in flex flex-col items-center" style={{ gap: u(8) }}>
          <div className="txt-o" style={{ fontSize: u(20), color: rarityColor(prize.rarity) }}>
            {RARITIES[prize.rarity]?.name.toUpperCase()}
          </div>
          <div className="txt-o" style={{ fontSize: u(38), fontWeight: 700, color: rarityColor(prize.rarity) }}>
            {def?.name}
          </div>
          <div className="txt-o" style={{ fontSize: u(18) }}>
            {result.duplicate ? `Duplicate! +$${result.refund} back` : 'NEW! Added to your backpack'}
          </div>
          <div className="flex" style={{ gap: u(12) }}>
            {!result.duplicate && (
              <Button
                color="#3a6fd8"
                style={{ padding: `${u(8)} ${u(20)}`, fontSize: u(20) }}
                onClick={() => {
                  actions.equip('sword', result.id)
                  setCaseOpen(null)
                }}
              >
                EQUIP
              </Button>
            )}
            <Button style={{ padding: `${u(8)} ${u(20)}`, fontSize: u(20) }} onClick={() => setCaseOpen(null)}>
              NICE!
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

export function BackpackPanel() {
  const profile = useGame((s) => s.profile)
  const table = SWORD_SKINS
  const owned = profile.swords
  const equipped = profile.sword
  const ids = Object.keys(table).sort((a, b) => RARITY_ORDER.indexOf(table[b].rarity) - RARITY_ORDER.indexOf(table[a].rarity))
  return (
    <div className="flex flex-col" style={{ gap: u(12) }}>
      <div className="flex" style={{ gap: u(10) }}>
        <div className="txt-o" style={{ fontSize: u(20), color: '#9fd0ff' }}>
          SWORD SKINS {profile.swords.length}/{Object.keys(SWORD_SKINS).length}
        </div>
      </div>
      <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${u(110)}, 1fr))`, gap: u(8) }}>
        {ids.map((id) => (
          <CosmeticTile
            key={id}
            id={id}
            rarity={table[id].rarity}
            owned={owned.includes(id)}
            equipped={equipped === id}
            onClick={() => owned.includes(id) && actions.equip('sword', id)}
          />
        ))}
      </div>
      <div className="txt-o" style={{ fontSize: u(14), color: '#bdb3e0' }}>
        Tap something you own to wear it. Get more from cases; ★ items are Gem exclusives (Shop).
      </div>
      <TitlesSection profile={profile} />
      <TrailsSection profile={profile} />
    </div>
  )
}

/** Titles: the ones you've earned to wear under your name, the rest with what earns them. */
function TitlesSection({ profile }) {
  const owned = profile.titles || []
  return (
    <div className="flex flex-col" style={{ gap: u(8), marginTop: u(6) }}>
      <div className="txt-o" style={{ fontSize: u(20), color: '#ffd23b' }}>
        TITLES {owned.length}/{TITLE_IDS.length}
      </div>
      <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${u(200)}, 1fr))`, gap: u(8) }}>
        {TITLE_IDS.map((id) => {
          const def = TITLES[id]
          const have = owned.includes(id)
          const on = profile.title === id
          return (
            <button
              key={id}
              type="button"
              className="slot title-tile flex flex-col text-left"
              style={{ padding: `${u(8)} ${u(10)}`, gap: u(3), borderColor: on ? '#fff' : have ? def.color : '#000', opacity: have ? 1 : 0.6 }}
              onClick={() => have && actions.equip('title', on ? null : id)}
            >
              <span className="txt-o" style={{ fontSize: u(17), fontWeight: 700, color: have ? def.color : '#a9a3c4' }}>
                {have ? def.name : `? ${def.name}`}
                {on ? ' · ON' : ''}
              </span>
              <span className="txt-o" style={{ fontSize: u(12), color: '#cfc6ee', lineHeight: 1.2 }}>
                {def.how}
              </span>
            </button>
          )
        })}
      </div>
      <div className="txt-o" style={{ fontSize: u(14), color: '#bdb3e0' }}>
        Everyone sees the title you wear under your name. Tap it again to take it off.
      </div>
    </div>
  )
}

/** Trails: little lights behind you when you run, unlocked as you level up. */
function TrailsSection({ profile }) {
  return (
    <div className="flex flex-col" style={{ gap: u(8), marginTop: u(6) }}>
      <div className="txt-o" style={{ fontSize: u(20), color: '#7fdcff' }}>
        TRAILS
      </div>
      <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${u(150)}, 1fr))`, gap: u(8) }}>
        {TRAIL_IDS.map((id) => {
          const def = TRAILS[id]
          const have = profile.level >= def.level
          const on = profile.trail === id
          const swatch = def.rainbow ? 'linear-gradient(90deg, #ff5a5a, #ffd23b, #7cff6b, #5fd3ff, #c58bff)' : `linear-gradient(90deg, ${def.colors.join(', ')})`
          return (
            <button
              key={id}
              type="button"
              className="slot flex flex-col items-center"
              style={{ padding: u(8), gap: u(5), borderColor: on ? '#fff' : '#000', opacity: have ? 1 : 0.55 }}
              onClick={() => have && actions.equip('trail', on ? null : id)}
            >
              <span className="trail-swatch" style={{ background: swatch, width: '100%', height: u(14) }} />
              <span className="txt-o" style={{ fontSize: u(15), fontWeight: 700 }}>
                {def.name}
                {on ? ' · ON' : ''}
              </span>
              <span className="txt-o" style={{ fontSize: u(12), color: have ? '#9fe8ff' : '#ffb27a' }}>
                {have ? (on ? 'Tap to take off' : 'Tap to wear') : `Level ${def.level}`}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
