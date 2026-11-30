/**
 * A phone or tablet, where the game starts with touch controls: its main pointer is a
 * finger and nothing can hover, or the browser says it's a mobile one. A laptop - even
 * one with a touch screen, which can take touches but is used with a mouse or touchpad -
 * starts with the mouse; TouchControls switches over the moment the screen is touched
 * (and back when a mouse or the keyboard is used). One check for the controls and the
 * mouse hints, so they agree.
 */
export function isTouchDevice() {
  if (typeof window === 'undefined') return false
  const media = (q) => Boolean(window.matchMedia?.(q).matches)
  if (media('(pointer: coarse)') && media('(hover: none)')) return true
  if (navigator.userAgentData?.mobile) return true
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
}
