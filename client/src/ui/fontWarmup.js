/**
 * The UI shows some characters its pixel font doesn't have: the emoji in quick chat, crowns,
 * the kill feed's symbols, the panels' marks. The browser draws them from the system's emoji
 * and symbol fonts, which it loads the first time one of them shows up - a freeze of a few
 * hundred milliseconds on a phone, right as the HUD appears, or mid-fight at the first kill.
 * Laid out once (hidden) while the loading screen is still up, those fonts are ready before
 * anyone sees them.
 *
 * Every non-ASCII character the UI's text uses is listed (the ones the font does have cost
 * nothing): test/fontWarmup.test.js fails when a new one shows up in the code unlisted.
 */
export const UI_GLYPHS = '👑💬⚔➶❄✹🔥ϟ⇥✦◎☗✱★✔✕▼∞😂👋↓·•…‹›—'

let warmed = false

/** Lays the glyphs out once in a hidden box, in both weights the UI uses. The box stays. */
export function warmFallbackFonts() {
  if (warmed || typeof document === 'undefined' || !document.body) return
  warmed = true
  const box = document.createElement('div')
  box.setAttribute('aria-hidden', 'true')
  box.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;visibility:hidden;pointer-events:none;white-space:nowrap'
  for (const weight of [500, 700]) {
    const line = document.createElement('span')
    line.style.fontWeight = String(weight)
    line.textContent = UI_GLYPHS
    box.appendChild(line)
  }
  document.body.appendChild(box)
  // Laid out now (call this in an idle moment) rather than with the next frame.
  void box.offsetWidth
}
