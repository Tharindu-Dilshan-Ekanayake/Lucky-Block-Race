import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * Fullscreen (bloxity/fullscreen.js): through the Boxity portal's SDK inside the portal,
 * the browser's Fullscreen API on its own page, hidden where neither works. Each case
 * sets up its own window / document / SDK and imports the module fresh (it looks at
 * where it runs when it loads).
 */

/** A document whose fullscreen requests work, and that reports changes like a browser. */
function browserDocument() {
  const listeners = {}
  const doc = {
    fullscreenEnabled: true,
    fullscreenElement: null,
    addEventListener: (type, fn) => {
      listeners[type] = fn
    },
    exitFullscreen: vi.fn(() => {
      doc.fullscreenElement = null
      listeners.fullscreenchange?.()
      return Promise.resolve()
    }),
  }
  doc.documentElement = {
    requestFullscreen: vi.fn(() => {
      doc.fullscreenElement = doc.documentElement
      listeners.fullscreenchange?.()
      return Promise.resolve()
    }),
  }
  return doc
}

async function load({ embedded, portal = null, doc }) {
  vi.resetModules()
  const win = { Legion: portal ? { SDK: { portal } } : undefined }
  win.self = win
  win.top = embedded ? {} : win
  globalThis.window = win
  globalThis.document = doc
  return import('../src/bloxity/fullscreen.js')
}

describe('fullscreen', () => {
  afterEach(() => {
    delete globalThis.window
    delete globalThis.document
  })

  it('inside the Boxity portal: asks the portal through the SDK, and keeps in step with its setting', async () => {
    const portal = { requestFullscreen: vi.fn(), exitFullscreen: vi.fn() }
    const doc = { fullscreenEnabled: false, fullscreenElement: null, addEventListener: () => {} }
    const fs = await load({ embedded: true, portal, doc })
    expect(fs.canFullscreen()).toBe(true)
    const seen = []
    fs.onFullscreenChange((on) => seen.push(on))
    fs.toggleFullscreen()
    expect(portal.requestFullscreen).toHaveBeenCalledTimes(1)
    expect(fs.isFullscreen()).toBe(true)
    fs.toggleFullscreen()
    expect(portal.exitFullscreen).toHaveBeenCalledTimes(1)
    expect(fs.isFullscreen()).toBe(false)
    // The player used the portal's own fullscreen setting (integration.js tells us).
    fs.notePortalFullscreen(true)
    expect(fs.isFullscreen()).toBe(true)
    expect(seen).toEqual([true, false, true])
  })

  it('inside the portal, even when the frame could go fullscreen itself, the portal does it', async () => {
    const portal = { requestFullscreen: vi.fn(), exitFullscreen: vi.fn() }
    const doc = browserDocument()
    const fs = await load({ embedded: true, portal, doc })
    fs.toggleFullscreen()
    expect(portal.requestFullscreen).toHaveBeenCalledTimes(1)
    expect(doc.documentElement.requestFullscreen).not.toHaveBeenCalled()
  })

  it('on its own page: the browser Fullscreen API, following its fullscreenchange', async () => {
    const doc = browserDocument()
    // The SDK may be loaded here too, but with no portal around it the browser does it.
    const portal = { requestFullscreen: vi.fn(), exitFullscreen: vi.fn() }
    const fs = await load({ embedded: false, portal, doc })
    expect(fs.canFullscreen()).toBe(true)
    const seen = []
    fs.onFullscreenChange((on) => seen.push(on))
    fs.toggleFullscreen()
    expect(doc.documentElement.requestFullscreen).toHaveBeenCalledWith({ navigationUI: 'hide' })
    expect(portal.requestFullscreen).not.toHaveBeenCalled()
    expect(fs.isFullscreen()).toBe(true)
    fs.toggleFullscreen()
    expect(doc.exitFullscreen).toHaveBeenCalledTimes(1)
    expect(fs.isFullscreen()).toBe(false)
    expect(seen).toEqual([true, false])
  })

  it('where nothing can go fullscreen, the controls hide and pressing F does nothing', async () => {
    const doc = { fullscreenEnabled: false, fullscreenElement: null, addEventListener: () => {} }
    const fs = await load({ embedded: false, doc })
    expect(fs.canFullscreen()).toBe(false)
    expect(() => fs.toggleFullscreen()).not.toThrow()
    expect(fs.isFullscreen()).toBe(false)
  })
})
