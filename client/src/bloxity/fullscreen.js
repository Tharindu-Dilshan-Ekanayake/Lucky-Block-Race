import { useSyncExternalStore } from 'react'

import { getSDK, safeCall } from './sdk'

/**
 * Fullscreen, from the F key, the corner button and the settings row.
 *
 * Inside the Boxity portal (the game in the portal's frame) the portal goes fullscreen
 * through the SDK - the same `portal.requestFullscreen()` / `exitFullscreen()` calls the
 * portal's own fullscreen setting makes (integration.js), so the two never disagree. On
 * its own page the browser's Fullscreen API does it. Where neither can (an iPhone's
 * Safari, a frame without permission) `canFullscreen()` is false and the controls hide.
 *
 * The portal doesn't say when it leaves fullscreen by itself (Esc), so inside it the
 * state is what we last asked for, corrected whenever the portal's setting changes;
 * on its own page the browser's `fullscreenchange` keeps it exact.
 */

const embedded = typeof window !== 'undefined' && window.self !== window.top
let portalOn = false
const listeners = new Set()

/** The portal's fullscreen calls, when the game runs inside the portal and the SDK has them. */
function portal() {
  const p = getSDK()?.portal
  return embedded && typeof p?.requestFullscreen === 'function' ? p : null
}

function browserCan() {
  return typeof document !== 'undefined' && Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled)
}

function browserOn() {
  return typeof document !== 'undefined' && Boolean(document.fullscreenElement || document.webkitFullscreenElement)
}

export function canFullscreen() {
  return Boolean(portal()) || browserCan()
}

export function isFullscreen() {
  return browserOn() || portalOn
}

function notify() {
  const on = isFullscreen()
  for (const fn of listeners) fn(on)
}

/** Enters (`on`) or leaves fullscreen. Must run from a click or key press. */
export function setFullscreen(on) {
  const p = portal()
  if (p) {
    safeCall(on ? p.requestFullscreen.bind(p) : p.exitFullscreen?.bind(p))
    portalOn = on
    notify()
    return
  }
  if (!browserCan()) return
  const el = document.documentElement
  if (on && !browserOn()) {
    const request = el.requestFullscreen || el.webkitRequestFullscreen
    // Phones: hide the browser's own bars too.
    request?.call(el, { navigationUI: 'hide' })?.catch?.(() => {})
  } else if (!on && browserOn()) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen
    exit?.call(document)?.catch?.(() => {})
  }
}

export function toggleFullscreen() {
  setFullscreen(!isFullscreen())
}

/** Calls `fn(on)` whenever fullscreen changes; returns the unsubscribe. */
export function onFullscreenChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Whether the game is fullscreen, kept up to date (the corner button, the settings row). */
export function useFullscreen() {
  return useSyncExternalStore(onFullscreenChange, isFullscreen, () => false)
}

/** The portal's own fullscreen setting changed (integration.js): keep in step. */
export function notePortalFullscreen(on) {
  portalOn = Boolean(on)
  notify()
}

if (typeof document !== 'undefined') {
  document.addEventListener('fullscreenchange', notify)
  document.addEventListener('webkitfullscreenchange', notify)
}
