import { assetUrls, baseBodyUrl, skinCompositeUrl, skinIdOrDefault } from './avatarAssets'

/**
 * Starts the downloads your own avatar needs as early as possible - the base body as the
 * page starts, your skin the moment the sign-in says what you're wearing - as browser
 * preloads, so they're ready by the time the avatar is built (the loaders then take them
 * from the preload cache). Each file only once.
 */

const started = new Set()

function preload(url, as) {
  if (!url || started.has(url) || typeof document === 'undefined') return
  started.add(url)
  const link = document.createElement('link')
  link.rel = 'preload'
  link.as = as
  link.crossOrigin = 'anonymous'
  link.href = url
  document.head.appendChild(link)
}

/** The base body and the skin for `equipped` (null: the default skin). */
export function preloadAvatar(equipped = null) {
  preload(baseBodyUrl(), 'fetch')
  preload(skinCompositeUrl(equipped) || assetUrls.skinTexture(skinIdOrDefault(equipped?.skinId)), 'image')
}
