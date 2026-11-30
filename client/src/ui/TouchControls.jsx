import { useEffect, useRef, useState } from 'react'

import { ITEMS } from '@shared/balance'

import { runtime } from '../game/runtime'
import { getGame, useGame } from '../store/game'
import { u } from './format'
import GameIcon from './GameIcon'
import { isTouchDevice } from './device'

/**
 * Phone and tablet controls (on when the device is one, or once the screen is touched;
 * off again as soon as a real mouse or the keyboard is used, so a touch-screen laptop
 * plays with its mouse): a floating stick on the left (its resting spot is shown),
 * drag anywhere on the right to look, and round buttons with pixel icons on the right -
 * jump, hit / break (hold), the use button that changes with what you hold (place, eat,
 * drink, throw, shoot), sneak (a toggle) and the camera. Auto-jump is on with touch.
 *
 * The hit and use buttons aim too: keep your thumb down and slide it to turn while you
 * keep hitting (or placing), so you never have to let go to face someone. Each button
 * tracks its own finger, so one thumb can look while the other hits and turns.
 */

const LOOK_SPEED = 0.0055
const STICK = 74
/** The touch buttons' unit (--tb in index.css): `n` of it, as CSS. */
const tb = (n) => `calc(var(--tb) * ${n})`

/** Fingers on the aiming buttons (hit, use): button key -> { id, x, y } or null. */
const aimFingers = {}

/** Turns the view by a finger's movement since last time (`t` a Touch, `p` its tracker). */
function turn(t, p) {
  const sens = useGame.getState().settings.sensitivity
  runtime.input.lookX += (t.clientX - p.x) * LOOK_SPEED * sens
  runtime.input.lookY += (t.clientY - p.y) * LOOK_SPEED * sens
  p.x = t.clientX
  p.y = t.clientY
}


/** What the use button does with the item in hand. */
function actionFor(item) {
  switch (item?.kind) {
    case 'block':
    case 'tnt':
      return { icon: 'cube', label: 'PLACE', color: '58,111,216' }
    case 'food':
      return { icon: 'apple', label: 'EAT', color: '230,140,40' }
    case 'potion':
    case 'heart':
      return { icon: 'potion', label: 'DRINK', color: '190,80,220' }
    case 'throw':
      return { icon: 'ball', label: 'THROW', color: '70,170,200' }
    case 'bow':
      return { icon: 'bow', label: 'SHOOT', color: '150,100,50' }
    case 'build':
      return { icon: 'cube', label: 'BUILD', color: '220,140,40' }
    default:
      return null
  }
}

export default function TouchControls() {
  const [enabled, setEnabled] = useState(isTouchDevice)
  const zone = useGame((s) => s.zone)
  const panel = useGame((s) => s.panel)
  const flying = useGame((s) => s.zone === 'spec' && s.spectateFree)
  const heldId = useGame((s) => s.me.inv[s.me.sel]?.id)
  const [sneak, setSneak] = useState(false)
  const [held, setHeld] = useState({})
  const stick = useRef({ id: null, ox: 0, oy: 0 })
  const look = useRef({ id: null, x: 0, y: 0 })
  /** Where the stick is (set when a thumb lands and lifts); the knob itself moves through `knobRef`. */
  const [knob, setKnob] = useState(null)
  const knobRef = useRef(null)

  // A finger on the screen: touch controls. A real mouse moving or clicking, or a key:
  // back to the mouse and keyboard (pointer events say which made them; a phone's taps
  // never come as 'mouse').
  useEffect(() => {
    const onPointer = (e) => {
      if (e.pointerType === 'touch') {
        runtime.input.touch = true
        setEnabled(true)
      } else if (e.pointerType === 'mouse' && (e.type === 'pointerdown' || Math.abs(e.movementX) + Math.abs(e.movementY) > 2)) {
        setEnabled(false)
      }
    }
    const onKey = (e) => {
      // Typing in a text box (a phone's own keyboard, chat) isn't a sign of a real keyboard.
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (!e.repeat && !e.ctrlKey && !e.metaKey) setEnabled(false)
    }
    window.addEventListener('pointerdown', onPointer, { passive: true })
    window.addEventListener('pointermove', onPointer, { passive: true })
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onPointer)
      window.removeEventListener('pointermove', onPointer)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  // The layout follows: the store knows (the mouse hint shows or hides) and so does CSS
  // (compact HUD). Turning touch off lets go of anything a finger was holding.
  useEffect(() => {
    runtime.input.touch = enabled
    getGame().setTouchUI(enabled)
    document.body.classList.toggle('touch-ui', enabled)
    if (!enabled) {
      const input = runtime.input
      input.joyX = 0
      input.joyY = 0
      input.sneakToggle = false
      for (const key of ['attack', 'use', 'jump']) input[key] = false
      for (const key in aimFingers) aimFingers[key] = null
    }
  }, [enabled])

  useEffect(() => {
    if (enabled) runtime.input.sneakToggle = sneak
  }, [sneak, enabled])

  if (!enabled || panel) return null

  const onStart = (e) => {
    for (const t of e.changedTouches) {
      const left = t.clientX < window.innerWidth * 0.45
      if (left && stick.current.id === null) {
        stick.current = { id: t.identifier, ox: t.clientX, oy: t.clientY }
        setKnob({ ox: t.clientX, oy: t.clientY })
      } else if (!left && look.current.id === null) {
        look.current = { id: t.identifier, x: t.clientX, y: t.clientY }
      }
    }
  }
  const onMove = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stick.current.id) {
        const s = stick.current
        let dx = t.clientX - s.ox
        let dy = t.clientY - s.oy
        const len = Math.hypot(dx, dy)
        if (len > STICK) {
          dx = (dx / len) * STICK
          dy = (dy / len) * STICK
        }
        runtime.input.joyX = dx / STICK
        runtime.input.joyY = -dy / STICK
        // Straight onto the knob: a thumb sends 60-120 moves a second, too many to
        // re-render the controls for each.
        if (knobRef.current) knobRef.current.style.transform = `translate(${dx}px, ${dy}px)`
      } else if (t.identifier === look.current.id) {
        const sens = useGame.getState().settings.sensitivity
        runtime.input.lookX += (t.clientX - look.current.x) * LOOK_SPEED * sens
        runtime.input.lookY += (t.clientY - look.current.y) * LOOK_SPEED * sens
        look.current.x = t.clientX
        look.current.y = t.clientY
      } else {
        // A thumb held on the hit or use button and slid: aim with it.
        for (const key in aimFingers) {
          const p = aimFingers[key]
          if (p && p.id === t.identifier) turn(t, p)
        }
      }
    }
  }
  const onEnd = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === stick.current.id) {
        stick.current.id = null
        runtime.input.joyX = 0
        runtime.input.joyY = 0
        setKnob(null)
      } else if (t.identifier === look.current.id) {
        look.current.id = null
      }
      // An aiming finger whose button went away under it (the item changed): let go.
      for (const key in aimFingers) {
        if (aimFingers[key]?.id === t.identifier) {
          aimFingers[key] = null
          runtime.input[key] = false
          setHeld((h) => ({ ...h, [key]: false }))
        }
      }
    }
  }

  /**
   * A hold button writing `key` into the input while pressed. With `aims`, the finger on
   * it also turns the view as it slides (its moves bubble up to the root's handler).
   */
  const hold = (key, aims = false) => ({
    onTouchStart: (e) => {
      e.stopPropagation()
      const t = e.changedTouches[0]
      if (aims && t) aimFingers[key] = { id: t.identifier, x: t.clientX, y: t.clientY }
      runtime.input[key] = true
      setHeld((h) => ({ ...h, [key]: true }))
    },
    onTouchEnd: (e) => {
      e.stopPropagation()
      aimFingers[key] = null
      runtime.input[key] = false
      setHeld((h) => ({ ...h, [key]: false }))
    },
    onTouchCancel: () => {
      aimFingers[key] = null
      runtime.input[key] = false
      setHeld((h) => ({ ...h, [key]: false }))
    },
  })

  const item = ITEMS[heldId]
  const use = actionFor(item)
  const attackIcon = item?.kind === 'sword' ? 'sword' : 'pick'
  // Buttons are sized in the touch unit (--tb, index.css): a third bigger than the HUD's
  // and never small, so a thumb finds them on any phone. Their icons follow their size.
  const face = (size, rgb, alpha = 0.82) => ({
    width: tb(size),
    height: tb(size),
    background: `radial-gradient(circle at 35% 30%, rgba(${rgb},${alpha + 0.12}) 0%, rgba(${rgb},${alpha}) 55%, rgba(${rgb},${alpha - 0.15}) 100%)`,
  })
  const label = (text, size = 13) => (
    <span className="txt-o" style={{ fontSize: tb(size), marginTop: tb(2), letterSpacing: '0.05em' }}>
      {text}
    </span>
  )

  return (
    <div className="touch-root absolute inset-0 z-[5]" data-zone={zone} onTouchStart={onStart} onTouchMove={onMove} onTouchEnd={onEnd} onTouchCancel={onEnd} style={{ touchAction: 'none' }}>
      {/* The stick: where it rests until you touch, then under your thumb. */}
      {knob ? (
        <div className="pointer-events-none absolute" style={{ left: knob.ox - STICK, top: knob.oy - STICK, width: STICK * 2, height: STICK * 2, borderRadius: '50%', background: 'radial-gradient(circle, rgba(255,255,255,0.08), rgba(255,255,255,0.2))', border: '3px solid rgba(255,255,255,0.45)' }}>
          <div ref={knobRef} className="absolute" style={{ left: STICK - 32, top: STICK - 32, willChange: 'transform', width: 64, height: 64, borderRadius: '50%', background: 'radial-gradient(circle at 35% 30%, #ffffff, #cfd8ff)', border: '3px solid rgba(13,10,24,0.6)', boxShadow: '0 4px 0 rgba(0,0,0,0.3)' }} />
        </div>
      ) : (
        <div className="stick-ghost pointer-events-none absolute flex items-center justify-center" style={{ left: 28, bottom: 28, width: STICK * 2, height: STICK * 2, borderRadius: '50%', border: '3px dashed rgba(255,255,255,0.35)', background: 'rgba(255,255,255,0.06)' }}>
          <span className="txt-o" style={{ fontSize: u(14), opacity: 0.8 }}>
            MOVE
          </span>
        </div>
      )}

      <div className="touch-cluster absolute" style={{ right: u(16), bottom: u(16), width: tb(330), height: tb(330) }}>
        {/* Jump: the biggest, in the corner under your thumb's resting spot. */}
        <button type="button" className={`tbtn absolute ${held.jump ? 'held' : ''}`} style={{ ...face(116, '74,160,60'), right: 0, bottom: 0 }} {...hold('jump')}>
          <GameIcon name="up" size={40} />
          {label(flying ? 'UP' : 'JUMP', 14)}
        </button>
        {/* Beside it (sideways: up and to the left, over the hotbar - see .tb-hit). */}
        {flying && (
          <button type="button" className={`tbtn tb-hit absolute ${held.sneak ? 'held' : ''}`} style={{ ...face(96, '75,85,99', 0.8), right: tb(124) }} {...hold('sneak')}>
            <GameIcon name="down" size={32} />
            {label('DOWN', 12)}
          </button>
        )}
        {zone === 'match' && (
          <>
            <button type="button" className={`tbtn tb-hit absolute ${held.attack ? 'held' : ''}`} style={{ ...face(104, '216,68,58'), right: tb(124) }} {...hold('attack', true)}>
              <GameIcon name={attackIcon} size={36} />
              {label(item?.kind === 'sword' ? 'HIT' : 'BREAK', 14)}
            </button>
            {use && (
              <button type="button" className={`tbtn tb-use absolute ${held.use ? 'held' : ''}`} style={{ ...face(92, use.color), right: tb(130) }} {...hold('use', true)}>
                <GameIcon name={use.icon} size={32} />
                {label(use.label, 12)}
              </button>
            )}
            <button
              type="button"
              className="tbtn absolute"
              style={{ ...face(72, sneak ? '246,181,45' : '75,85,99', sneak ? 0.92 : 0.75), right: tb(22), bottom: tb(124) }}
              onTouchStart={(e) => {
                e.stopPropagation()
                setSneak((v) => !v)
              }}
            >
              <GameIcon name="down" size={24} />
              {label(sneak ? 'SNEAK ON' : 'SNEAK', 10)}
            </button>
            <button
              type="button"
              className="tbtn tb-eye absolute"
              style={{ ...face(60, '75,85,99', 0.7), right: tb(28), bottom: tb(204) }}
              onTouchStart={(e) => {
                e.stopPropagation()
                runtime.camera.mode = runtime.camera.mode === 'first' ? 'third' : 'first'
              }}
            >
              <GameIcon name="eye" size={22} />
            </button>
          </>
        )}
        {zone === 'lobby' && (
          <button type="button" className={`tbtn tb-hit absolute ${held.attack ? 'held' : ''}`} style={{ ...face(96, '216,68,58'), right: tb(124) }} {...hold('attack', true)}>
            <GameIcon name="sword" size={30} />
            {label('SWING', 13)}
          </button>
        )}
      </div>
    </div>
  )
}
