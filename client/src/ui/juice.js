import { Vector3 } from 'three'

import { ITEMS, RARITIES } from '@shared/balance'

import { itemIcon } from '../game/art/items'
import { runtime } from '../game/runtime'

/**
 * Hit feedback, drawn straight into the DOM (no React work per hit): the X over the
 * crosshair when your hit lands, and the damage number that floats up from it. And loot
 * flying from a lucky block into your hotbar.
 */

const MAX_NUMBERS = 8
let live = 0

export function showHit(dmg = 0) {
  const marker = document.getElementById('hitmarker')
  if (marker) {
    // Restart the flash: swap between two copies of the animation (a new animation name
    // starts over) instead of forcing a layout to restart the same one.
    const second = marker.classList.contains('on')
    marker.classList.toggle('on', !second)
    marker.classList.toggle('on-b', second)
  }
  const layer = document.getElementById('dmg-layer')
  if (!layer || !dmg || live >= MAX_NUMBERS) return
  const el = document.createElement('div')
  el.className = 'dmg-num fancy'
  const text = `-${dmg}`
  el.textContent = text
  el.dataset.text = text
  const big = dmg >= 6
  el.style.setProperty('--fs', `calc(var(--u) * ${big ? 30 : 24})`)
  el.style.setProperty('--f1', big ? '#fff3b0' : '#ffffff')
  el.style.setProperty('--f2', big ? '#ff7a1a' : '#ffd23b')
  el.style.left = `calc(50% + ${Math.round((Math.random() - 0.5) * 70)}px)`
  el.style.top = `calc(50% - ${30 + Math.round(Math.random() * 20)}px)`
  layer.appendChild(el)
  live += 1
  setTimeout(() => {
    el.remove()
    live -= 1
  }, 800)
}

// --- Loot flying into the hotbar ---------------------------------------------------------

const MAX_FLYING = 6
let flying = 0
const proj = new Vector3()

/** Where (x, y, z) in the world is on screen, or null when behind the camera. */
function screenOf(x, y, z) {
  const cam = runtime.cam3
  if (!cam) return null
  proj.set(x, y, z).project(cam)
  if (proj.z > 1 || proj.z < -1) return null
  return { x: ((proj.x + 1) / 2) * window.innerWidth, y: ((1 - proj.y) / 2) * window.innerHeight }
}

/** Where an item went: its hotbar slot, the armor bar, else the bag button. */
function landingOf(id) {
  const slots = document.querySelectorAll('.hotbar .slot')
  const inv = runtime.me.inv || []
  for (let i = 0; i < inv.length && i < slots.length; i += 1) if (inv[i]?.id === id) return slots[i]
  if (ITEMS[id]?.kind === 'armor') return document.querySelector('.armor-bar') || document.querySelector('.hotbar')
  return document.querySelector('.bag-btn') || document.querySelector('.hotbar')
}

/**
 * Loot from a lucky block at (x, y, z) flies out of it - up in an arc, glowing in its
 * rarity's colour - into the slot it went to, which bumps. DOM only (no React, nothing in
 * the 3D scene), at most MAX_FLYING at once.
 */
export function flyLoot(items, x, y, z, rarity = 'common') {
  if (!items?.length || typeof document === 'undefined') return
  const from = screenOf(x, y, z) || { x: window.innerWidth / 2, y: window.innerHeight * 0.45 }
  // The bonus wool every block gives isn't news - unless it's all there is.
  const list = (items.length > 1 ? items.slice(0, -1) : items).slice(0, 3)
  const glow = RARITIES[rarity]?.color || '#ffffff'
  list.forEach(([id], i) => {
    // A moment later: the hotbar has the item by then (the update comes just after).
    setTimeout(() => {
      if (flying >= MAX_FLYING) return
      const target = landingOf(id)
      if (!target) return
      const r = target.getBoundingClientRect()
      const dx = r.left + r.width / 2 - from.x
      const dy = r.top + r.height / 2 - from.y
      const el = document.createElement('img')
      el.src = itemIcon(id)
      el.alt = ''
      el.className = 'fly-loot'
      el.style.left = `${from.x - 22}px`
      el.style.top = `${from.y - 22}px`
      el.style.filter = `drop-shadow(0 0 6px ${glow}) drop-shadow(0 2px 0 rgba(0, 0, 0, 0.5))`
      document.body.appendChild(el)
      flying += 1
      const done = () => {
        if (!el.isConnected) return
        el.remove()
        flying -= 1
        target.animate?.([{ transform: 'scale(1)' }, { transform: 'scale(1.22)' }, { transform: 'scale(1)' }], { duration: 240 })
      }
      if (!el.animate) {
        setTimeout(done, 300)
        return
      }
      const anim = el.animate(
        [
          { transform: 'translate(0, 0) scale(0.5)', opacity: 0.4 },
          { transform: `translate(${dx * 0.25}px, ${dy * 0.25 - 70}px) scale(1.5)`, opacity: 1, offset: 0.35 },
          { transform: `translate(${dx}px, ${dy}px) scale(0.75)`, opacity: 1 },
        ],
        { duration: 720, easing: 'cubic-bezier(.35,.1,.3,1)' },
      )
      anim.onfinish = done
      anim.oncancel = done
    }, 90 + i * 110)
  })
}
