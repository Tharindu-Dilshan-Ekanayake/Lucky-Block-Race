import { advance, Canvas, useFrame, useThree } from '@react-three/fiber'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BoxGeometry, Group, Mesh, Scene, WebGLRenderer } from 'three'

import { prepareAudio } from '../audio/sfx'
import { useBloxity } from '../bloxity/BloxityContext'
import { useBloxityStore } from '../bloxity/store'
import { useGame } from '../store/game'
import { RENDER_SCALES, useQuality } from '../store/quality'
import ErrorBoundary from '../ui/ErrorBoundary'
import { warmFallbackFonts } from '../ui/fontWarmup'
import { heldItemMaterials, warmItemModels } from './art/items'
import Characters from './Characters'
import { Backdrop, BlockOutline, Liquid, Motes, Sky, ZoneWall } from './Environment'
import GhostRacer from './GhostRacer'
import Mobs from './Mobs'
import Player from './Player'
import PerfGuard from './PerfGuard'
import PerfProbe from './PerfProbe'
import ViewModel from './ViewModel'
import Terrain from './voxel/Terrain'
import Trails from './Trails'
import { equippedKey, selfDressed } from './avatar/state'
import { runtime } from './runtime'
import { enterLobby, worldState } from './world'

/**
 * Longest the loading screen waits for your avatar after the world is drawn - enough for a
 * quick device (dressed about a second after the first frame); a slow phone starts this soon
 * anyway and your outfit appears a moment later (getting in fast comes first).
 */
const AVATAR_WAIT_MS = 1200
/** Longest it waits for the shader warm-up (see warmShaders). */
const WARMUP_WAIT_MS = 2000
/**
 * Behind the loading screen, once the first frame is out, only one frame in this many is
 * drawn: the screen covers the game, so the main thread goes to what's still loading (your
 * avatar, the lobby's scenery) instead of drawing frames nobody sees. The frame loop itself
 * runs on as ever (slowing it down instead stalled a desktop GPU for seconds).
 */
const LOADING_DRAW_EVERY = 8

// r3f-perf: dev-only overlay (?perf in the URL); the DEV check drops it from builds.
const DevPerf = import.meta.env.DEV ? lazy(() => import('r3f-perf').then((m) => ({ default: m.Perf }))) : null
const showDevPerf = import.meta.env.DEV && new URLSearchParams(window.location.search).has('perf')

// The effects and the lobby's scenery: their own small chunks, downloaded right away
// alongside the rest of the game and kept hidden until the first frame is out - so the
// first frame isn't held up, and their shaders are compiled while the loading screen is
// still up rather than in the first seconds of play.
const loadEffects = () => import('./Effects')
const Effects = lazy(loadEffects)
const loadLobbyProps = () => import('./LobbyProps')
const LobbyProps = lazy(loadLobbyProps)
loadEffects()
loadLobbyProps()
// Bloxity avatars (and the glTF / OBJ loaders they need): after the first frame too.
// Fetched at once (not when first rendered): your avatar's code and body model download
// alongside the rest of the game, so it's on by the time the loading screen goes.
const loadAvatars = () => import('./avatar/Avatars')
const Avatars = lazy(loadAvatars)
loadAvatars()

/**
 * After the renderer has actually drawn once: compiles the shaders of what isn't drawn yet
 * (warmShaders - before the hidden scenery is shown, so its first draw compiles nothing),
 * then fires `onFirstFrame`; `onWarmed` once those shaders are ready.
 */
function FirstFrameSignal({ onFirstFrame, onWarmed }) {
  const fired = useRef(false)
  useFrame(({ gl, scene, camera }) => {
    if (fired.current) return
    fired.current = true
    performance.mark('pp:first-frame')
    setTimeout(() => {
      warmShaders(gl, scene, camera).then(onWarmed)
      onFirstFrame()
    }, 0)
  })
  return null
}

/** `fn` in the browser's next idle moment (at most `ms` from now). Returns a cancel. */
function whenIdle(fn, ms) {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(() => fn(), { timeout: ms })
    return () => cancelIdleCallback(id)
  }
  const id = setTimeout(fn, 200)
  return () => clearTimeout(id)
}

/** Keeps the camera's far plane in step with the preset's view distance. */
function ViewDistance({ far }) {
  const get = useThree((s) => s.get)
  useEffect(() => {
    const { camera } = get()
    camera.far = far
    camera.updateProjectionMatrix()
  }, [get, far])
  return null
}

/**
 * Compiles the shaders of everything the game can show but hasn't drawn yet: the effects and
 * lobby scenery (in the scene, hidden until the first frame is out), mobs, the zone wall,
 * hidden helpers (the compiler goes through hidden things too) and held items, which aren't
 * in the scene until someone holds one (stand-ins, as seen in the world with its fog and in
 * the first-person hand's own fog-less scene). Otherwise each compiles the first time it
 * shows up, freezing the game for a moment: early in the lobby, at a round's start or
 * mid-fight. `compileAsync` lets the GPU do it in the background where it can. Resolves once
 * the shaders are ready, or after WARMUP_WAIT_MS at most (the loading screen waits for it).
 */
function warmShaders(gl, scene, camera) {
  performance.mark('pp:warmup')
  return new Promise((resolve) => {
    const cap = setTimeout(() => {
      performance.mark('pp:warmup-cap')
      resolve()
    }, WARMUP_WAIT_MS)
    const done = () => {
      clearTimeout(cap)
      performance.mark('pp:warmup-done')
      resolve()
    }
    const geometry = new BoxGeometry(0.1, 0.1, 0.1)
    try {
      const held = new Group()
      for (const material of heldItemMaterials()) held.add(new Mesh(geometry, material))
      gl.compile(held, camera, scene)
      gl.compile(held, camera, new Scene())
      if (gl.compileAsync) gl.compileAsync(scene, camera).then(done, done)
      else {
        gl.compile(scene, camera)
        done()
      }
    } catch (err) {
      console.warn('[warmup] shader compile failed', err)
      done()
    }
    // Compiling never uploads the stand-ins' shape: nothing to free on the GPU.
    geometry.dispose()
  })
}

/**
 * Draws the frames itself - at most `fps` a second - instead of one per screen refresh
 * (the Canvas's frameloop is 'never' meanwhile). A phone with a 90/120 Hz screen then
 * draws a steady 60 instead of chasing 120: cooler, kinder to the battery, no stutter
 * when it heats up. A weak phone gets a steady 30 (smoother than jumping about under 45).
 */
function FrameDriver({ fps, paused }) {
  const get = useThree((s) => s.get)
  useEffect(() => {
    if (paused) return undefined
    const interval = 1000 / fps
    let raf = 0
    let then = performance.now() - interval
    const tick = (now) => {
      raf = requestAnimationFrame(tick)
      // A hair of slack: a 60 Hz screen's frames don't land exactly 16.7 ms apart.
      if (now - then < interval - 1.5) return
      then += interval
      if (now - then > interval) then = now
      // In this mode r3f's clock is the time passed in: never a big first step.
      const clock = get().clock
      if (now / 1000 - clock.elapsedTime > 0.25) clock.elapsedTime = now / 1000 - interval / 1000
      advance(now / 1000)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [fps, paused, get])
  return null
}

/**
 * The 3D view: renderer lifecycle, quality-driven settings, automatic preset drops when
 * FPS falls under budget, and recovery from a lost WebGL context.
 */
export function GameScene({ onReady }) {
  const { game } = useBloxity()
  const settings = useQuality((s) => s.settings)
  const antialias = useQuality((s) => s.antialias)
  const rebuild = useQuality((s) => s.rebuild)
  const degrade = useQuality((s) => s.degrade)
  const recover = useQuality((s) => s.recover)
  const renderScale = useQuality((s) => RENDER_SCALES[s.renderStep])
  const adBreak = useBloxityStore((s) => s.adBreak)
  const zone = useGame((s) => s.zone)
  const fov = useGame((s) => s.settings.fov)
  // Frames a second at most (0: one per screen refresh, as on a PC): phones 60, a phone
  // that can't keep that up (steady30) or the player's battery saver 30.
  const isMobile = useQuality((s) => s.isMobile)
  const steady30 = useQuality((s) => s.steady30)
  const batterySaver = useGame((s) => s.settings.batterySaver)
  const fpsCap = batterySaver || steady30 ? 30 : isMobile ? 60 : 0

  const [firstFrame, setFirstFrame] = useState(false)
  // The loading screen has gone: the game is on show.
  const [shown, setShown] = useState(false)
  const [contextKey, setContextKey] = useState(0)
  const [contextLost, setContextLost] = useState(false)
  const readySent = useRef(false)

  useEffect(() => {
    game.loadingStep('Building the islands…')
    if (!worldState.world) enterLobby()
  }, [game])

  // The game shows once the world is drawn AND your own avatar is on (wearing what your
  // account has on, once the sign-in has answered) - or after AVATAR_WAIT_MS at most, so
  // a slow avatar server never keeps anyone out.
  const [avatarReady, setAvatarReady] = useState(false)
  useEffect(() => {
    if (!firstFrame) return undefined
    game.loadingStep('Dressing your avatar…')
    const started = performance.now()
    const id = setInterval(() => {
      const b = useBloxityStore.getState()
      const signInAnswered = b.status === 'ready' || b.status === 'error'
      const dressed = selfDressed.key !== undefined && selfDressed.key === equippedKey(b.equipped)
      if ((signInAnswered && dressed) || performance.now() - started > AVATAR_WAIT_MS) {
        clearInterval(id)
        setAvatarReady(true)
      }
    }, 100)
    return () => clearInterval(id)
  }, [firstFrame, game])

  // Meanwhile, in idle moments behind the loading screen: the emoji and symbol fonts the UI
  // needs (see fontWarmup) and the audio engine (suspended until the first tap).
  useEffect(() => {
    if (!firstFrame) return undefined
    const cancelFonts = whenIdle(warmFallbackFonts, 1500)
    const cancelAudio = whenIdle(prepareAudio, 2500)
    return () => {
      cancelFonts()
      cancelAudio()
    }
  }, [firstFrame])

  // ...and once the shaders of what isn't drawn yet are compiled (see warmShaders).
  const [warmed, setWarmed] = useState(false)
  const handleWarmed = useCallback(() => setWarmed(true), [])

  useEffect(() => {
    if (!firstFrame || !avatarReady || !warmed || readySent.current) return
    readySent.current = true
    performance.mark('pp:ready')
    game.loadingEnd()
    setShown(true)
    onReady?.()
    // Every item's model and icon, built ahead (a few at a time) so nothing is made mid-fight.
    whenIdle(warmItemModels, 3000)
  }, [firstFrame, avatarReady, warmed, game, onReady])

  const handleCreated = useCallback(({ gl, scene }) => {
    performance.mark('pp:gl-created')
    // `?debug` tooling: the scene and renderer, for counting what's in them.
    if (window.__pp) {
      window.__pp.scene = scene
      window.__pp.gl = gl
    }
    // The scene itself never moves: without this, its matrix update every frame would force
    // every object in it to recompute its world matrix too, moving or not.
    scene.matrixAutoUpdate = false
    gl.debug.checkShaderErrors = import.meta.env.DEV
    const canvas = gl.domElement
    let remountTimer = null
    const remount = () => {
      clearTimeout(remountTimer)
      setContextLost(false)
      setContextKey((k) => k + 1)
    }
    canvas.addEventListener('webglcontextlost', (e) => {
      if (!canvas.isConnected) return
      e.preventDefault()
      setContextLost(true)
      remountTimer = setTimeout(remount, 1500)
    })
    canvas.addEventListener('webglcontextrestored', remount)
  }, [])
  const handleFirstFrame = useCallback(() => setFirstFrame(true), [])
  const handleDecline = useCallback(() => setTimeout(degrade, 0), [degrade])
  const handleIncline = useCallback(() => setTimeout(recover, 0), [recover])

  const dpr = Math.min(settings.dpr, window.devicePixelRatio || 1) * renderScale

  // Few frames drawn while the loading screen covers the game (see LOADING_DRAW_EVERY).
  useEffect(() => {
    runtime.drawEvery = firstFrame && !shown ? LOADING_DRAW_EVERY : 1
  }, [firstFrame, shown])

  const createRenderer = useMemo(
    () => (defaults) => {
      performance.mark('pp:gl-start')
      const renderer = new WebGLRenderer({ ...defaults, alpha: false, antialias, stencil: false, powerPreference: 'high-performance' })
      performance.mark('pp:gl-end')
      return renderer
    },
    [antialias],
  )

  return (
    <>
      <Canvas
        key={`${contextKey}:${rebuild}`}
        frameloop={adBreak || fpsCap ? 'never' : 'always'}
        dpr={dpr}
        gl={createRenderer}
        shadows={false}
        flat
        camera={{ position: [36, 26, 50], fov, near: 0.08, far: settings.viewDistance }}
        onCreated={handleCreated}
      >
        <fog attach="fog" args={['#d4f3ff', settings.fogNear, settings.viewDistance * 0.95]} />
        <ViewDistance far={settings.viewDistance} />
        {fpsCap > 0 && <FrameDriver fps={fpsCap} paused={adBreak} />}
        {/* Only once the game is on show: loading's hitches (and its slow frames) don't
            count against the device. */}
        {shown && <PerfGuard low={fpsCap ? Math.min(45, fpsCap * 0.8) : 45} high={fpsCap ? fpsCap - 2 : 58} flipflops={4} onDecline={handleDecline} onIncline={handleIncline} />}

        <Player />
        {/* Light for the avatars only: the blocks' shading is baked into the terrain. */}
        <hemisphereLight args={['#eaf4ff', '#9a8466', 2.2]} />
        <directionalLight position={[42, 60, -82]} intensity={1.9} color="#fff1d6" />
        <Sky />
        <Backdrop />
        <Terrain />
        <Liquid />
        <ZoneWall />
        <Motes />
        <Characters />
        <Trails />
        <Mobs />
        <GhostRacer />
        <BlockOutline />
        {/* In the scene from the start but hidden until the first frame is out (not drawn,
            so they don't hold it up); their shaders are compiled right after it. */}
        <group visible={firstFrame} matrixAutoUpdate={false}>
          <Suspense fallback={null}>
            {zone === 'lobby' && <LobbyProps />}
            <Effects />
          </Suspense>
        </group>
        {/* From the start, so your own avatar loads while the loading screen is up. */}
        <ErrorBoundary>
          <Suspense fallback={null}>
            <Avatars />
          </Suspense>
        </ErrorBoundary>
        <ViewModel />
        <FirstFrameSignal onFirstFrame={handleFirstFrame} onWarmed={handleWarmed} />
        <PerfProbe />
        {showDevPerf && DevPerf && (
          <ErrorBoundary>
            <Suspense fallback={null}>
              <DevPerf position="bottom-left" minimal />
            </Suspense>
          </ErrorBoundary>
        )}
      </Canvas>

      {contextLost && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-sky-500/80 font-pixel text-2xl text-white">
          Reloading graphics…
        </div>
      )}
    </>
  )
}

export default GameScene
