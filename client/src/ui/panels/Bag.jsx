import { useState } from 'react'

import { BAG_SIZE, HOTBAR, ITEMS } from '@shared/balance'

import { itemIcon } from '../../game/art/items'
import { actions } from '../../net/actions'
import { useGame } from '../../store/game'
import { u } from '../format'
import { t } from '../i18n'

const ARMOR_SLOTS = [
  ['head', 'HEAD'],
  ['chest', 'CHEST'],
  ['legs', 'LEGS'],
  ['feet', 'FEET'],
]

/**
 * The bag (E, or the bag button by the hotbar): what you wear, the 27 bag slots and your
 * hotbar. Tap a slot, then another, to move a stack there (onto the same thing, or
 * swapping). The host does the move; the slots show what it says you have.
 */
export function BagPanel() {
  const me = useGame((s) => s.me)
  const sword = useGame((s) => s.profile.sword)
  const [picked, setPicked] = useState(null)
  const slotAt = (i) => (i < HOTBAR ? me.inv?.[i] : me.bag?.[i - HOTBAR]) || null
  const shown = picked !== null ? slotAt(picked) : null

  const tap = (i) => {
    if (picked === null) {
      if (slotAt(i)) setPicked(i)
      return
    }
    if (picked !== i) actions.invMove(picked, i)
    setPicked(null)
  }

  const slotButton = (i) => {
    const slot = slotAt(i)
    return (
      <button
        key={i}
        type="button"
        className={`slot relative flex items-center justify-center ${picked === i ? 'sel' : ''}`}
        style={{ width: 'var(--bag-slot)', height: 'var(--bag-slot)' }}
        onClick={() => tap(i)}
        title={slot ? t(ITEMS[slot.id]?.name || slot.id) : ''}
      >
        {slot && <img src={itemIcon(slot.id, sword)} alt="" className="pixelated" style={{ width: '70%', height: '70%' }} draggable={false} />}
        {slot && slot.n > 1 && (
          <span className="txt-o absolute" style={{ right: u(3), bottom: u(-1), fontSize: u(16), fontWeight: 700 }}>
            {slot.n}
          </span>
        )}
      </button>
    )
  }

  return (
    <div className="bag-panel flex flex-col items-center" style={{ gap: u(10), '--bag-slot': `min(${u(62)}, calc((100vw - 64px) / 9.6))` }}>
      <div className="flex w-full items-end justify-between" style={{ gap: u(10) }}>
        <div className="flex" style={{ gap: u(6) }}>
          {ARMOR_SLOTS.map(([slot, label]) => {
            const id = me.armor?.[slot]
            return (
              <div key={slot} className="flex flex-col items-center" style={{ gap: u(2) }}>
                <div className="slot flex items-center justify-center" style={{ width: 'var(--bag-slot)', height: 'var(--bag-slot)' }} title={id ? t(ITEMS[id].name) : ''}>
                  {id && <img src={itemIcon(id)} alt="" className="pixelated" style={{ width: '70%', height: '70%' }} draggable={false} />}
                </div>
                <span className="txt-o" style={{ fontSize: u(11), color: '#bdb3e0' }}>
                  {t(label)}
                </span>
              </div>
            )
          })}
        </div>
        <div className="txt-o text-right" style={{ fontSize: u(15), color: '#e6dcff', minHeight: u(40) }}>
          {shown ? `${t(ITEMS[shown.id]?.name || shown.id)}${shown.n > 1 ? ` x${shown.n}` : ''}` : t('Tap a slot, then another, to move it')}
        </div>
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(9, var(--bag-slot))', gap: u(3) }}>
        {Array.from({ length: BAG_SIZE }, (_, k) => slotButton(HOTBAR + k))}
      </div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(9, var(--bag-slot))', gap: u(3), marginTop: u(6) }}>
        {Array.from({ length: HOTBAR }, (_, k) => slotButton(k))}
      </div>
    </div>
  )
}
