import { ITEMS } from '@shared/balance'
import { B } from '@shared/voxel'

import { createMusic } from './music'

/**
 * Sound effects and the background music, with WebAudio: real recordings for the physical
 * sounds (see "Recorded sounds" below), synthesised cues and music for the rest.
 *
 * Browsers only allow audio after a user gesture. The engine (AudioContext, echo, noise,
 * music) is built while the game loads (prepareAudio) and starts suspended; the first
 * tap/click/key resumes it and starts the music. Every sound before that is skipped.
 */

const MUTE_KEY = 'pp.muted'
const BASE_GAIN = 0.5

let ctx = null
let master = null
let echo = null
let noiseBuffer = null
let music = null
let muted = readMuted()
/** Muted for a Boxity ad break; kept apart from `muted` so the break restores your choice. */
let adMuted = false
let masterVolume = 1
let musicVolume = 1
const lastPlayed = new Map()
const muteListeners = new Set()

function readMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    return false
  }
}

const silent = () => muted || adMuted

function applyMaster() {
  if (master) master.gain.value = silent() ? 0 : BASE_GAIN * masterVolume
}

/** Builds the audio engine, suspended. Safe to call again. */
export function prepareAudio() {
  if (ctx) return
  const Ctor = window.AudioContext || window.webkitAudioContext
  if (!Ctor) return
  ctx = new Ctor()
  if (ctx.state === 'running') ctx.suspend()
  master = ctx.createGain()
  applyMaster()
  // A gentle limiter on the whole mix: a big fight's pile of hits and breaks stays clear
  // instead of crackling, and quiet sounds come up a little.
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -14
  limiter.knee.value = 10
  limiter.ratio.value = 6
  limiter.attack.value = 0.003
  limiter.release.value = 0.18
  master.connect(limiter).connect(ctx.destination)
  echo = createEcho()
  noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const data = noiseBuffer.getChannelData(0)
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1
  music = createMusic(ctx, master, noiseBuffer)
  music.setVolume(musicVolume)
}

let musicStarted = false
function unlock() {
  prepareAudio()
  if (!ctx) return
  if (!musicStarted) {
    musicStarted = true
    music.start()
    loadSamples()
  }
  if (adMuted) ctx.suspend()
  else if (ctx.state === 'suspended') ctx.resume()
}

function createEcho() {
  const input = ctx.createGain()
  input.gain.value = 0.22
  const delay = ctx.createDelay(1)
  delay.delayTime.value = 0.12
  const damp = ctx.createBiquadFilter()
  damp.type = 'lowpass'
  damp.frequency.value = 3000
  const feedback = ctx.createGain()
  feedback.gain.value = 0.3
  input.connect(delay)
  delay.connect(damp).connect(feedback).connect(delay)
  damp.connect(master)
  return input
}

/** Installs the first-gesture unlock. Call once at startup. */
export function installAudioUnlock() {
  const events = ['pointerdown', 'keydown', 'touchend']
  const handler = () => {
    unlock()
    for (const e of events) window.removeEventListener(e, handler, true)
  }
  for (const e of events) window.addEventListener(e, handler, true)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && ctx?.state === 'suspended' && !adMuted && musicStarted) ctx.resume()
  })
}

export function isMuted() {
  return muted
}

export function setMuted(value) {
  muted = value
  try {
    localStorage.setItem(MUTE_KEY, value ? '1' : '0')
  } catch {
    // Not persisted.
  }
  applyMaster()
  for (const listener of muteListeners) listener(muted)
}

const clampVolume = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1)

export function setMasterVolume(volume) {
  masterVolume = clampVolume(volume)
  applyMaster()
}

export function setMusicVolume(volume) {
  musicVolume = clampVolume(volume)
  music?.setVolume(musicVolume)
}

export function setAdBreakMuted(on) {
  adMuted = Boolean(on)
  applyMaster()
  if (!ctx) return
  if (adMuted) ctx.suspend()
  else if (ctx.state === 'suspended' && document.visibilityState === 'visible') ctx.resume()
}

/** 'lobby' | 'match' | 'tense': the music changes on its next bar. */
export function setMusicMood(mood) {
  music?.setMood(mood)
}

// --- Ambience: wind over the lobby, the lava's rumble and bubbles in a round ---------------

let amb = null
let bubbleTimer = null
let ambLevel = 0
let ambKind = 'none'

function ensureAmbience() {
  if (amb || !ctx) return amb
  const src = ctx.createBufferSource()
  src.buffer = noiseBuffer
  src.loop = true
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 400
  filter.Q.value = 0.7
  const gain = ctx.createGain()
  gain.gain.value = 0
  // A slow swell, so it breathes instead of hissing.
  const lfo = ctx.createOscillator()
  lfo.frequency.value = 0.13
  const depth = ctx.createGain()
  depth.gain.value = 0
  lfo.connect(depth).connect(gain.gain)
  src.connect(filter).connect(gain).connect(master)
  src.start()
  lfo.start()
  amb = { filter, gain, depth }
  return amb
}

/**
 * `kind`: 'wind' (the lobby, high up in the open), 'lava' (a round: the closer the lava,
 * the louder its rumble and the more it bubbles), 'none'. `level` 0..1. Called ~10 Hz.
 */
export function setAmbience(kind, level) {
  if (!ctx || ctx.state !== 'running') return
  const a = ensureAmbience()
  if (!a) return
  const l = Math.max(0, Math.min(1, level))
  const t = ctx.currentTime
  if (kind !== ambKind) {
    ambKind = kind
    a.filter.type = kind === 'wind' ? 'bandpass' : 'lowpass'
    a.filter.frequency.setTargetAtTime(kind === 'wind' ? 520 : 170, t, 0.5)
  }
  const target = kind === 'none' ? 0 : kind === 'wind' ? 0.02 * l : 0.06 * l
  a.gain.gain.setTargetAtTime(target, t, 0.6)
  a.depth.gain.setTargetAtTime(target * 0.6, t, 0.6)
  ambLevel = kind === 'lava' ? l : 0
  if (!bubbleTimer) {
    bubbleTimer = setInterval(() => {
      if (ambLevel > 0.25 && !silent() && ctx.state === 'running' && Math.random() < ambLevel * 0.7) {
        const f = 90 + Math.random() * 120
        tone(f, { type: 'sine', duration: 0.12, volume: 0.05 * ambLevel, slideTo: f * 2.6 })
      }
    }, 450)
  }
}

/** What a block sounds like: 'soft' | 'stone' | 'wood' | 'cloth' | 'glass' | 'lucky'. */
const MATERIAL = new Map()
for (const id of [B.GRASS, B.DIRT, B.LEAVES, B.SAND, B.SNOW_GRASS, B.SNOW, B.PATH, B.FROSTING, B.CANDY_PINK, B.TALL_GRASS, B.FLOWER_RED, B.FLOWER_YELLOW, B.CACTUS]) MATERIAL.set(id, 'soft')
for (const id of [B.PLANKS, B.LOG, B.TNT]) MATERIAL.set(id, 'wood')
for (const id of [B.WOOL_WHITE, B.WOOL_RED, B.WOOL_BLUE, B.WOOL_YELLOW]) MATERIAL.set(id, 'cloth')
for (const id of [B.GLASS, B.ICE, B.CAGE]) MATERIAL.set(id, 'glass')
for (const id of [B.LUCKY, B.LUCKY_RARE]) MATERIAL.set(id, 'lucky')
export const materialOf = (id) => MATERIAL.get(id) || 'stone'

export function onMutedChange(listener) {
  muteListeners.add(listener)
  return () => muteListeners.delete(listener)
}

// --- Building blocks ----------------------------------------------------------------------

function ready(name, minGapMs = 0) {
  if (!ctx || silent() || ctx.state !== 'running') return false
  const now = performance.now()
  if (minGapMs && now - (lastPlayed.get(name) || 0) < minGapMs) return false
  lastPlayed.set(name, now)
  return true
}

const LEAD = 0.06
/** Runs `build(t)` for a sound due `at` s from now: at once if soon, else just before. */
function whenDue(at, build) {
  const due = ctx.currentTime + at
  if (at <= LEAD) {
    build(due)
    return
  }
  setTimeout(() => {
    if (ctx) build(Math.max(ctx.currentTime, due))
  }, (at - LEAD) * 1000)
}

/**
 * Sends a sound to the mix - panned left or right by `pan` (-1..1) when it happens off to
 * one side (other players, mobs, explosions), straight in the middle otherwise.
 */
function toMix(node, pan = 0) {
  if (pan && ctx.createStereoPanner) {
    const panner = ctx.createStereoPanner()
    panner.pan.value = Math.max(-1, Math.min(1, pan))
    node.connect(panner).connect(master)
  } else node.connect(master)
}

function tone(freq, opts = {}) {
  whenDue(opts.at ?? 0, (t) => toneAt(freq, t, opts))
}

function toneAt(freq, t, { type = 'square', duration = 0.12, volume = 0.2, slideTo = null, attack = 0.005, echo: wet = false, pan = 0 } = {}) {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t)
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + duration)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), t + attack)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  osc.connect(gain)
  toMix(gain, pan)
  if (wet) gain.connect(echo)
  osc.start(t)
  osc.stop(t + duration + 0.02)
}

function noise(opts = {}) {
  whenDue(opts.at ?? 0, (t) => noiseAt(t, opts))
}

function noiseAt(t, { duration = 0.2, volume = 0.2, from = 800, to = 300, q = 1, type = 'bandpass', pan = 0 } = {}) {
  const src = ctx.createBufferSource()
  src.buffer = noiseBuffer
  const filter = ctx.createBiquadFilter()
  filter.type = type
  filter.Q.value = q
  filter.frequency.setValueAtTime(from, t)
  filter.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration)
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(Math.max(0.0002, volume), t)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  src.connect(filter).connect(gain)
  toMix(gain, pan)
  src.loop = true
  src.start(t, Math.random() * 0.5)
  src.stop(t + duration + 0.02)
}

/** A blade's ring: two bright partials that die away fast. */
function ring(freq, { at = 0, volume = 0.02, duration = 0.18, pan = 0 } = {}) {
  tone(freq, { at, type: 'sine', duration, volume, attack: 0.002, pan })
  tone(freq * 1.51, { at, type: 'sine', duration: duration * 0.7, volume: volume * 0.6, attack: 0.002, pan })
}

/** How brightly each sword's blade rings as it swings (0: wood doesn't). */
const BLADE_RING = { wood: 0, stone: 1500, iron: 2600, diamond: 3300, blaze: 2900 }

/** An arpeggio of chiptune notes (semitones above `base`), `step` s apart. */
function arp(base, semis, { step = 0.06, type = 'square', volume = 0.08, duration = 0.12, echo: wet = true } = {}) {
  semis.forEach((s, i) => tone(base * 2 ** (s / 12), { at: i * step, type, volume, duration, echo: wet }))
}

// --- Recorded sounds ------------------------------------------------------------------
//
// Real recordings for the physical sounds (footsteps, blocks, hits, swings, mobs...):
// small mono MP3s in public/sfx (public domain, CC0: see public/sfx/CREDITS.txt), loaded
// once the first tap unlocks audio. Each play picks one of a group's takes and nudges its
// pitch, so repeats don't sound copied. Until a file has loaded the synthesised version
// plays instead; the musical cues (countdown, fanfares) stay synthesised.

const SAMPLES = {
  step: ['step_1', 'step_2'],
  stepWood: ['step_wood_1', 'step_wood_2'],
  stepSoft: ['step_soft'],
  stone: ['stone_1', 'stone_2', 'stone_3'],
  wood: ['wood_1', 'wood_2'],
  knock: ['knock_1', 'knock_2'],
  hit: ['hit_1', 'hit_2', 'hit_3'],
  punch: ['punch'],
  glass: ['glass_1', 'glass_2'],
  boxOpen: ['box_open'],
  chime: ['chime'],
  chimeBig: ['chime_big'],
  plop: ['plop'],
  slam: ['slam'],
  gong: ['gong'],
  boom: ['boom'],
  thunder: ['thunder'],
  whoosh: ['whoosh'],
  swing: ['swing_1', 'swing_2', 'swing_3'],
  eat: ['eat_1', 'eat_2'],
  drink: ['drink'],
  bubble: ['bubble'],
  coin: ['coin_1'],
  coinBig: ['coin_2'],
  armor: ['armor'],
  chain: ['chain'],
  uiClick: ['ui_click'],
  uiPop: ['ui_pop'],
  switch: ['switch'],
  bruteRoar: ['brute_roar_1', 'brute_roar_2', 'brute_roar_3'],
  bruteHurt: ['brute_hurt'],
  bruteDie: ['brute_die'],
  spiderBite: ['spider_bite_1', 'spider_bite_2'],
  spiderHiss: ['spider_hiss'],
}
const buffers = new Map()
let samplesRequested = false

/** Fetches and decodes every recording (once, after the first tap). */
function loadSamples() {
  if (samplesRequested || !ctx) return
  samplesRequested = true
  const base = import.meta.env.BASE_URL
  for (const name of new Set(Object.values(SAMPLES).flat())) {
    fetch(`${base}sfx/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.status))))
      .then((data) => new Promise((resolve, reject) => ctx.decodeAudioData(data, resolve, reject)))
      .then((buffer) => buffers.set(name, buffer))
      .catch(() => {})
  }
}

/** Plays a take from a group: `rate` shifts its pitch. False if none has loaded yet. */
function play(group, { volume = 0.5, rate = 1, vary = 0.07, at = 0, wet = false, pan = 0 } = {}) {
  const list = SAMPLES[group]
  const buffer = list && (buffers.get(list[Math.floor(Math.random() * list.length)]) || list.map((n) => buffers.get(n)).find(Boolean))
  if (!buffer) return false
  whenDue(at, (t) => {
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * vary)
    const gain = ctx.createGain()
    gain.gain.value = volume
    src.connect(gain)
    toMix(gain, pan)
    if (wet) gain.connect(echo)
    src.start(t)
  })
  return true
}

// --- The sounds -----------------------------------------------------------------------

export const sfx = {
  click() {
    if (!ready('click', 40)) return
    if (play('uiClick', { volume: 0.35 })) return
    tone(740, { type: 'triangle', duration: 0.05, volume: 0.08 })
    tone(1480, { at: 0.03, type: 'sine', duration: 0.06, volume: 0.04 })
  },
  /** Picking a hotbar slot: a sword comes out with a quick metal slide, anything else clicks. */
  select(itemId = null) {
    if (!ready('select', 30)) return
    const item = ITEMS[itemId]
    if (item?.kind === 'sword') {
      noise({ duration: 0.11, volume: 0.24, from: 6000, to: 2800, q: 1.5 })
      if (BLADE_RING[item.tier]) ring(BLADE_RING[item.tier] * 1.2, { at: 0.06, volume: 0.05, duration: 0.25 })
      return
    }
    if (!play('switch', { volume: 0.22, rate: 1.3 })) tone(1200, { type: 'triangle', duration: 0.03, volume: 0.06 })
  },
  step(soft = 1, material = 'soft') {
    if (!ready('step', 120)) return
    const group = material === 'wood' ? 'stepWood' : material === 'cloth' ? 'stepSoft' : 'step'
    const rate = material === 'stone' || material === 'glass' ? 1.15 : material === 'soft' ? 0.9 : 1
    if (play(group, { volume: 0.26 * soft, rate, vary: 0.1 })) return
    const k = { soft: [700, 250, 0.06], stone: [2200, 900, 0.05], wood: [900, 400, 0.06], cloth: [500, 200, 0.04], glass: [3000, 1500, 0.04], lucky: [1500, 700, 0.05] }[material] || [900, 300, 0.05]
    noise({ duration: 0.05, volume: k[2] * soft, from: k[0], to: k[1], q: 1.4 })
  },
  hover() {
    if (ready('hover', 60)) tone(1320, { type: 'sine', duration: 0.03, volume: 0.025 })
  },
  go() {
    if (!ready('go', 800)) return
    play('chime', { volume: 0.35, rate: 1.2, vary: 0 })
    tone(784, { type: 'square', duration: 0.1, volume: 0.05 })
    tone(1175, { at: 0.09, type: 'square', duration: 0.12, volume: 0.05 })
    tone(1568, { at: 0.18, type: 'triangle', duration: 0.35, volume: 0.06, echo: true })
  },
  countdown(n) {
    if (ready('countdown', 300)) tone(n <= 1 ? 1175 : 880, { type: 'square', duration: 0.09, volume: 0.07, echo: true })
  },
  land() {
    if (!ready('land', 150)) return
    if (!play('step', { volume: 0.4, rate: 0.7 })) noise({ duration: 0.1, volume: 0.12, from: 500, to: 120 })
  },
  dig() {
    if (!ready('dig', 160)) return
    if (!play('hit', { volume: 0.18, rate: 1.25, vary: 0.12 })) noise({ duration: 0.07, volume: 0.09, from: 1400, to: 500, q: 2 })
  },
  breakBlock(level = 1, material = 'stone') {
    if (!ready('break', 50)) return
    const group = { glass: 'glass', wood: 'wood', lucky: 'boxOpen', soft: 'stepSoft', cloth: 'stepSoft' }[material] || 'stone'
    if (play(group, { volume: (group === 'stepSoft' ? 0.7 : 0.5) * level, rate: group === 'stepSoft' ? 0.8 : 1 })) return
    if (material === 'glass') {
      for (let i = 0; i < 4; i += 1) tone(2200 + Math.random() * 1800, { at: i * 0.03, type: 'triangle', duration: 0.12, volume: 0.05 * level, echo: true })
      noise({ duration: 0.25, volume: 0.15 * level, from: 6000, to: 2500, q: 1 })
      return
    }
    const k = { soft: [900, 150, 0.2, 110], stone: [2600, 400, 0.22, 180], wood: [1200, 250, 0.22, 150], cloth: [600, 150, 0.16, 90], lucky: [2000, 600, 0.2, 240] }[material] || [1600, 200, 0.22, 140]
    noise({ duration: 0.18, volume: k[2] * level, from: k[0], to: k[1], q: 1.4 })
    tone(k[3], { type: 'triangle', duration: 0.08, volume: 0.08 * level, slideTo: k[3] / 2 })
  },
  place(material = 'stone') {
    if (!ready('place', 60)) return
    const group = material === 'soft' || material === 'cloth' ? 'stepSoft' : 'knock'
    if (play(group, { volume: 0.35, rate: material === 'stone' ? 0.85 : material === 'glass' ? 1.4 : 1 })) return
    const k = { soft: [600, 200, 150], stone: [1500, 600, 260], wood: [900, 350, 200], cloth: [450, 180, 140], glass: [2500, 1200, 520] }[material] || [700, 250, 220]
    noise({ duration: 0.08, volume: 0.16, from: k[0], to: k[1], q: 2 })
    tone(k[2], { type: 'triangle', duration: 0.05, volume: 0.06, slideTo: k[2] * 0.7 })
  },
  /**
   * A swing with whatever's in your hand: a sword cuts the air sharper and its blade rings
   * (brighter for finer swords, a breath of fire for blaze), a pickaxe whooshes heavier, a
   * fist or anything else swishes lighter.
   */
  swing(itemId = 'fist') {
    if (!ready('swing', 90)) return
    const item = ITEMS[itemId]
    if (item?.kind === 'sword') {
      if (!play('swing', { volume: 0.34, rate: item.tier === 'wood' ? 0.95 : 1.12 })) noise({ duration: 0.12, volume: 0.06, from: 2500, to: 700, q: 3 })
      noise({ duration: 0.09, volume: 0.07, from: 7000, to: 2600, q: 0.9, type: 'highpass' })
      const f = BLADE_RING[item.tier]
      if (f) ring(f * (1 + (Math.random() - 0.5) * 0.05), { at: 0.02, volume: item.tier === 'stone' ? 0.02 : 0.035 })
      if (item.tier === 'diamond') tone(6200, { at: 0.05, type: 'sine', duration: 0.12, volume: 0.015 })
      if (item.tier === 'blaze') noise({ at: 0.01, duration: 0.22, volume: 0.05, from: 900, to: 220, q: 0.7, type: 'lowpass' })
    } else if (item?.kind === 'tool') {
      if (!play('swing', { volume: 0.34, rate: 0.82 })) noise({ duration: 0.14, volume: 0.06, from: 1800, to: 500, q: 3 })
      noise({ duration: 0.14, volume: 0.03, from: 900, to: 300, q: 1, type: 'lowpass' })
    } else if (!play('swing', { volume: 0.22, rate: 1.3 })) noise({ duration: 0.1, volume: 0.05, from: 2800, to: 900, q: 3 })
  },
  /**
   * A hit landing. `level` 0..1 (how near). `mine`: your own hit - a fuller thwack and a
   * crisp tick on top, so every hit you land is felt; `item` what struck it (a blade adds a
   * slash), `dmg` how hard (a big hit thumps deeper), `pan` which side it came from.
   */
  hit(level = 1, { mine = false, item = null, dmg = 0, pan = 0 } = {}) {
    if (!ready('hit', 60) || level <= 0.02) return
    const heavy = dmg >= 6
    if (play('hit', { volume: 0.55 * level, pan })) play('punch', { volume: (heavy ? 0.32 : 0.22) * level, rate: heavy ? 0.9 : 1.1, pan })
    else {
      noise({ duration: 0.09, volume: 0.25 * level, from: 1800, to: 400, q: 1.5, pan })
      tone(180, { type: 'square', duration: 0.07, volume: 0.1 * level, slideTo: 90, pan })
    }
    tone(heavy ? 120 : 150, { type: 'sine', duration: heavy ? 0.16 : 0.11, volume: (heavy ? 0.22 : 0.15) * level, slideTo: 50, pan })
    if (ITEMS[item]?.kind === 'sword') noise({ duration: 0.08, volume: 0.07 * level, from: 3400, to: 900, q: 1.2, pan })
    if (mine) {
      tone(1760, { at: 0.012, type: 'triangle', duration: 0.045, volume: 0.05 })
      tone(2640, { at: 0.02, type: 'sine', duration: 0.06, volume: 0.03 })
    }
  },
  /** You got hit: the punch, with a deep thud under it you feel more than hear. */
  hurt() {
    if (!ready('hurt', 120)) return
    tone(110, { type: 'sine', duration: 0.18, volume: 0.2, slideTo: 42 })
    if (play('punch', { volume: 0.55, rate: 0.85 })) return
    tone(420, { type: 'square', duration: 0.12, volume: 0.14, slideTo: 200 })
    noise({ duration: 0.1, volume: 0.18, from: 1200, to: 300 })
  },
  lucky(rare = false) {
    if (!ready('lucky', 100)) return
    if (play('boxOpen', { volume: 0.5 })) {
      play(rare ? 'chimeBig' : 'chime', { volume: rare ? 0.45 : 0.32, rate: rare ? 1 : 1.25, at: 0.06, vary: 0.03, wet: true })
      return
    }
    noise({ duration: 0.25, volume: 0.18, from: 3000, to: 600, q: 0.8 })
    arp(rare ? 659 : 523, rare ? [0, 4, 7, 12, 16, 19, 24] : [0, 4, 7, 12, 16], { step: 0.055, volume: 0.07 })
  },
  /** A lucky block's loot: a richer chime the rarer its best item (RARITIES order). */
  loot(rarity = 'common') {
    if (!ready('lucky', 100)) return
    const tier = Math.max(0, ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'].indexOf(rarity))
    if (play('boxOpen', { volume: 0.5 })) {
      play(tier >= 2 ? 'chimeBig' : 'chime', { volume: 0.3 + tier * 0.05, rate: tier >= 2 ? 1.06 - (tier - 2) * 0.08 : 1.3 - tier * 0.1, at: 0.06, vary: 0.03, wet: true })
      if (tier >= 3) play('coinBig', { volume: 0.4, at: 0.2 })
      if (tier >= 4) play('chimeBig', { volume: 0.32, rate: 1.5, at: 0.42, wet: true })
      return
    }
    noise({ duration: 0.25, volume: 0.18, from: 3000, to: 600, q: 0.8 })
    arp(523 + tier * 66, [0, 4, 7, 12, 16, 19, 24].slice(0, 4 + Math.min(3, tier)), { step: 0.055, volume: 0.07 })
  },
  /** A fun surprise: a whoosh (rocket), a deep chime (giant), a wobbly bubble (bouncy floor). */
  fun(kind) {
    if (!ready('fun', 150)) return
    play('boxOpen', { volume: 0.45 })
    if (kind === 'rocket') {
      if (!play('whoosh', { volume: 0.6, rate: 0.8, at: 0.05 })) noise({ duration: 0.6, volume: 0.2, from: 400, to: 3000, q: 1 })
    } else if (kind === 'giant') {
      if (!play('chimeBig', { volume: 0.45, rate: 0.6, at: 0.05, wet: true })) arp(196, [0, 7, 12], { step: 0.12, volume: 0.09 })
    } else if (!play('bubble', { volume: 0.55, rate: 0.75, at: 0.05 })) tone(300, { type: 'sine', duration: 0.3, volume: 0.08, slideTo: 900 })
  },
  /** One-tap building: a quick rattle of blocks going up. */
  build() {
    if (!ready('build', 120)) return
    for (let i = 0; i < 3; i += 1) {
      if (!play('knock', { volume: 0.32, rate: 0.9 + i * 0.12, at: i * 0.06 })) tone(500 + i * 120, { type: 'square', duration: 0.05, volume: 0.05, at: i * 0.06 })
    }
  },
  unlucky() {
    if (!ready('unlucky', 150)) return
    play('slam', { volume: 0.3, rate: 0.8 })
    arp(392, [0, -1, -5, -12], { step: 0.1, volume: 0.07, type: 'sawtooth' })
  },
  pop(level = 1, pan = 0) {
    if (!ready('pop', 80)) return
    if (!play('plop', { volume: 0.45 * level, pan })) tone(900, { type: 'square', duration: 0.08, volume: 0.06 * level, slideTo: 1600, pan })
  },
  fuse(level = 1, pan = 0) {
    if (ready('fuse', 200)) noise({ duration: 0.8, volume: 0.07 * level, from: 4000, to: 3000, q: 4, type: 'highpass', pan })
  },
  boom(level = 1, pan = 0) {
    if (!ready('boom', 60)) return
    // The recording for the crack, a deep synth rumble under it for the weight.
    if (!play('boom', { volume: 0.9 * level, vary: 0.05, pan })) noise({ duration: 0.9, volume: 0.5 * level, from: 900, to: 40, q: 0.7, type: 'lowpass', pan })
    tone(70, { type: 'sine', duration: 0.7, volume: 0.28 * level, slideTo: 28 })
  },
  zap(level = 1) {
    if (!ready('zap', 100)) return
    if (play('thunder', { volume: 0.8 * level, vary: 0.04 })) return
    noise({ duration: 0.5, volume: 0.35 * level, from: 6000, to: 200, q: 0.5 })
    tone(1600, { type: 'sawtooth', duration: 0.2, volume: 0.06 * level, slideTo: 60 })
  },
  /** Pulling the bowstring back: a creak that tightens. */
  bowDraw() {
    if (!ready('bowDraw', 300)) return
    noise({ duration: 0.5, volume: 0.6, from: 400, to: 1800, q: 3 })
    tone(90, { type: 'sawtooth', duration: 0.45, volume: 0.09, slideTo: 140, attack: 0.08 })
  },
  /** Letting go: the string's twang, then the arrow's whoosh. */
  bow() {
    if (!ready('bow', 80)) return
    tone(196, { type: 'triangle', duration: 0.24, volume: 0.07, slideTo: 150 })
    tone(392, { type: 'triangle', duration: 0.12, volume: 0.035, slideTo: 330 })
    if (play('whoosh', { volume: 0.4, rate: 1.7, at: 0.02 })) return
    noise({ at: 0.02, duration: 0.15, volume: 0.08, from: 3000, to: 1200, q: 2 })
  },
  throw(level = 1, pan = 0) {
    if (!ready('throw', 80)) return
    if (!play('whoosh', { volume: 0.35 * level, rate: 1.3, pan })) noise({ duration: 0.15, volume: 0.1 * level, from: 1200, to: 3000, q: 2, pan })
  },
  eat(level = 1, pan = 0) {
    if (!ready('eat', 120)) return
    if (play('eat', { volume: 0.5 * level, pan })) return
    for (let i = 0; i < 3; i += 1) noise({ at: i * 0.1, duration: 0.06, volume: 0.14 * level, from: 1100, to: 500, q: 3, pan })
  },
  drink(level = 1, pan = 0) {
    if (!ready('drink', 120)) return
    if (play('drink', { volume: 0.45 * level, pan })) {
      play('bubble', { volume: 0.28 * level, at: 0.18, pan })
      return
    }
    for (let i = 0; i < 4; i += 1) tone(500 + i * 60, { at: i * 0.07, type: 'sine', duration: 0.06, volume: 0.08 * level, slideTo: 300, pan })
  },
  armorOn() {
    if (!ready('armor', 150)) return
    if (!play('armor', { volume: 0.45 })) play('chain', { volume: 0.4 })
  },
  /** A kill: each one in a streak rings a whole tone higher than the last. */
  kill(streak = 1) {
    if (!ready('kill', 200)) return
    play('coin', { volume: 0.35 })
    arp(523 * 2 ** ((Math.min(5, Math.max(1, streak)) - 1) / 6), [0, 7, 12, 19], { step: 0.07, volume: 0.07 })
  },
  death() {
    if (!ready('death', 500)) return
    play('slam', { volume: 0.35, rate: 0.7 })
    arp(392, [0, -3, -7, -12], { step: 0.16, volume: 0.09, type: 'triangle', duration: 0.25 })
  },
  win() {
    if (!ready('win', 1000)) return
    play('chimeBig', { volume: 0.4, vary: 0, wet: true })
    arp(523, [0, 4, 7, 12, 7, 12, 16, 19, 24], { step: 0.11, volume: 0.09, duration: 0.2 })
  },
  tick() {
    if (ready('tick', 400)) tone(1046, { type: 'square', duration: 0.05, volume: 0.07 })
  },
  cagesOpen() {
    if (!ready('cages', 500)) return
    if (!play('glass', { volume: 0.55 })) noise({ duration: 0.4, volume: 0.25, from: 5000, to: 800, q: 0.6 })
    arp(392, [0, 7, 12, 19], { step: 0.05, volume: 0.08 })
  },
  /** The battle starts: a gong over the arena. */
  battleStart() {
    if (!ready('battle', 1000)) return
    if (!play('gong', { volume: 0.55, vary: 0, wet: true })) tone(220, { type: 'triangle', duration: 1.2, volume: 0.12, echo: true })
  },
  reward() {
    if (!ready('reward', 200)) return
    if (!play('coin', { volume: 0.4 })) arp(784, [0, 4, 7, 12], { step: 0.06, volume: 0.07 })
  },
  /** A lucky star picked up: the coin, a step higher with each one this round. */
  starPickup(n = 1) {
    if (!ready('star', 60)) return
    const rate = 1 + Math.min(10, n) * 0.045
    if (!play('coin', { volume: 0.42, rate, vary: 0 })) arp(880 * rate, [0, 7, 12], { step: 0.05, volume: 0.06 })
  },
  levelUp() {
    if (!ready('levelUp', 1000)) return
    play('chimeBig', { volume: 0.35, vary: 0, wet: true })
    arp(523, [0, 4, 7, 12, 16, 19, 24], { step: 0.07, volume: 0.07 })
  },
  buy() {
    if (!ready('buy', 100)) return
    if (!play('coinBig', { volume: 0.4 })) arp(659, [0, 7, 12], { step: 0.05, volume: 0.08 })
  },
  error() {
    if (ready('error', 150)) tone(160, { type: 'square', duration: 0.18, volume: 0.1, slideTo: 110 })
  },
  caseTick(pitch = 1) {
    if (ready('caseTick', 25)) tone(1400 * pitch, { type: 'square', duration: 0.025, volume: 0.05 })
  },
  reveal(rarityIndex = 0) {
    if (!ready('reveal', 300)) return
    const notes = [[0, 7], [0, 4, 7], [0, 4, 7, 12], [0, 4, 7, 12, 16], [0, 4, 7, 12, 16, 19], [0, 4, 7, 12, 16, 19, 24]][Math.min(5, rarityIndex)]
    arp(523, notes, { step: 0.07, volume: 0.08, duration: 0.18 })
    if (rarityIndex >= 3) play('chimeBig', { volume: 0.35, at: 0.3, vary: 0, wet: true }) || noise({ at: 0.3, duration: 0.6, volume: 0.15, from: 6000, to: 1500, q: 0.6 })
  },

  // --- Mobs (`level`: how near, 0..1; `pan`: which side) ---------------------------------
  mobRoar(kind, level = 1, pan = 0) {
    if (!ready(`roar:${kind}`, 300) || level <= 0.05) return
    if (kind === 'spider') play('spiderHiss', { volume: 0.55 * level, rate: 1.3, pan })
    else play('bruteRoar', { volume: 0.75 * level, rate: 0.85, pan })
  },
  mobAttack(kind, level = 1, pan = 0) {
    if (!ready(`attack:${kind}`, 200) || level <= 0.05) return
    if (kind === 'spider') play('spiderBite', { volume: 0.65 * level, pan })
    else {
      play('bruteRoar', { volume: 0.45 * level, rate: 1.05, pan })
      play('slam', { volume: 0.45 * level, rate: 0.75, at: 0.18, pan })
    }
  },
  mobHurt(kind, level = 1, pan = 0) {
    if (!ready(`hurt:${kind}`, 120) || level <= 0.05) return
    if (kind === 'spider') play('spiderHiss', { volume: 0.35 * level, rate: 1.8, pan })
    else play('bruteHurt', { volume: 0.55 * level, pan })
  },
  mobDie(kind, level = 1, pan = 0) {
    if (!ready(`die:${kind}`, 200) || level <= 0.05) return
    if (kind === 'spider') play('spiderHiss', { volume: 0.5 * level, rate: 0.8, pan })
    else play('bruteDie', { volume: 0.75 * level, pan })
  },
}
