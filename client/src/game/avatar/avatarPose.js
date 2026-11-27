/**
 * Body language for Bloxity avatars in this game: breathing and looking around when
 * standing, a bouncing walk, a leaning sprint with pumping arms, jumping, sneaking, a
 * sword slash with a wind-up and a follow-through, flinching when hit, and looking up and
 * down.
 *
 * `computePose(motion)` turns a motion state into joint angles; avatarRig.animateRig
 * applies them. Angles are radians in character space (the rig faces +Z, its left
 * side is +X), about each joint's pivot:
 *   swing - about X: negative swings a hanging limb forward; on the spine and neck,
 *           which point up, positive bends them forward
 *   sway  - about Z: positive moves a limb towards +X
 *   twist - about Y
 * `lift` raises (or lowers) the whole body, in metres.
 *
 * Pure maths on numbers: nothing is allocated (it runs for every avatar every frame).
 */

export const POSED_BONES = ['Spine1', 'Neck1', 'ArmL1', 'ArmL2', 'ArmR1', 'ArmR2', 'LegL1', 'LegL2', 'LegR1', 'LegR2']

/** How long a sword swing and a flinch last, in ms (Avatars.jsx turns times into 0..1). */
export const SWING_MS = 360
export const HURT_MS = 320

/** Written by `computePose` every frame; one shared result, never reallocated. */
export const pose = {
  lift: 0,
  bones: Object.fromEntries(POSED_BONES.map((name) => [name, { swing: 0, sway: 0, twist: 0 }])),
}

const set = (name, swing = 0, sway = 0, twist = 0) => {
  const b = pose.bones[name]
  b.swing = swing
  b.sway = sway
  b.twist = twist
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)
const lerp = (a, b, t) => a + (b - a) * t
const easeOut = (t) => 1 - (1 - t) * (1 - t)
const easeIn = (t) => t * t * t
const smooth = (t) => t * t * (3 - 2 * t)

// The slash, as fractions of SWING_MS: arm back and up, the strike down and across, then
// back to where it was.
const WIND = 0.2
const STRIKE = 0.42

// Scratch for the slash (one avatar at a time); Characters.jsx uses it too.
export const slash = { arm: 0, across: 0, turn: 0, elbow: 0, weight: 0 }

/** Fills `slash` for a swing `t` (0..1, or <0 for none), from the arm's rest angle `rest`. */
export function slashAt(t, rest) {
  slash.weight = 0
  slash.arm = rest
  slash.across = 0
  slash.turn = 0
  slash.elbow = 0
  if (t < 0 || t >= 1) return
  const UP = -2.6
  const DOWN = -0.55
  if (t < WIND) {
    const u = easeOut(t / WIND)
    slash.arm = lerp(rest, UP, u)
    slash.across = 0.35 * u
    slash.turn = 0.3 * u
    slash.elbow = -0.6 * u
  } else if (t < STRIKE) {
    const u = easeIn((t - WIND) / (STRIKE - WIND))
    slash.arm = lerp(UP, DOWN, u)
    slash.across = lerp(0.35, -0.5, u)
    slash.turn = lerp(0.3, -0.4, u)
    slash.elbow = lerp(-0.6, -0.1, u)
  } else {
    const u = smooth((t - STRIKE) / (1 - STRIKE))
    slash.arm = lerp(DOWN, rest, u)
    slash.across = lerp(-0.5, 0, u)
    slash.turn = lerp(-0.4, 0, u)
    slash.elbow = lerp(-0.1, 0, u)
  }
  slash.weight = 1
}

/**
 * @param {{ walkPhase: number, speed: number, anim: number, swingT: number, hurt: number,
 *   holding: boolean, pitch: number, time: number, seed: number }} m
 *   anim: 0 idle, 1 walk, 2 sprint, 3 sneak, 4 in the air (host ANIMS); swingT 0..1
 *   through a slash (negative: none); hurt 1 at a hit fading to 0; pitch the camera's
 *   (up positive); seed keeps each avatar's idle out of step with the others.
 */
export function computePose(m) {
  const walk = Math.min(1, (m.speed || 0) / 4.5)
  const sprint = m.anim === 2 ? 1 : 0
  const air = m.anim === 4
  const sneak = m.anim === 3
  const time = m.time || 0
  const seed = m.seed || 0
  const phase = m.walkPhase || 0
  const s = Math.sin(phase)
  const c = Math.cos(phase)
  const hurt = clamp01(m.hurt || 0)
  // Standing still (and on the ground): the idle moves fade in.
  const still = air ? 0 : clamp01(1 - walk * 3)
  const breathe = Math.sin(time * 1.7 + seed) * 0.035 * (0.4 + still * 0.6)

  // Legs: alternate, knees bending on the back swing; tucked up in the air.
  const legAmp = (0.62 + sprint * 0.3) * walk
  let legL = s * legAmp
  let legR = -s * legAmp
  let kneeL = (Math.max(0, s) * 0.75 + Math.max(0, c) * 0.25 * sprint) * walk
  let kneeR = (Math.max(0, -s) * 0.75 + Math.max(0, -c) * 0.25 * sprint) * walk
  if (air) {
    legL = -0.55
    legR = 0.25
    kneeL = 0.85
    kneeR = 0.45
  }
  if (sneak) {
    legL = legL * 0.6 - 0.35
    legR = legR * 0.6 - 0.35
    kneeL += 0.55
    kneeR += 0.55
  }
  set('LegL1', legL, 0.02 * still)
  set('LegL2', kneeL)
  set('LegR1', legR, -0.02 * still)
  set('LegR2', kneeR)

  // Arms swing against the legs, elbows bending more as they pump in a sprint; up and
  // out for balance in the air; flung out a little on a hit.
  const armAmp = (0.5 + sprint * 0.45) * walk
  const armOut = air ? 0.55 : 0.07 + still * 0.03 + hurt * 0.35
  const airUp = air ? -0.55 : 0
  const elbow = -0.12 - walk * 0.25 - sprint * 0.6
  slashAt(m.swingT ?? -1, 0)
  set('ArmL1', -s * armAmp + breathe + airUp + slash.weight * 0.25 * Math.max(0, -slash.turn), armOut, 0)
  set('ArmL2', elbow + Math.sin(time * 1.7 + seed + 0.6) * 0.03 * still, 0, 0)

  // The right arm holds the item out in front, and slashes with it.
  const hold = m.holding ? -0.45 : 0
  const rightRest = (m.holding ? s * armAmp * 0.35 : s * armAmp) + hold - breathe + (m.holding ? 0 : airUp)
  slashAt(m.swingT ?? -1, rightRest)
  const rightArm = slash.weight ? slash.arm : rightRest
  set('ArmR1', rightArm, -armOut + slash.across, slash.across * 0.6)
  set('ArmR2', (m.holding ? -0.4 : elbow) + slash.elbow, 0, 0)

  // The body: leans into a sprint and down in a sneak, shoulders turning against the
  // hips as they walk, the slash turning the whole torso; a hit knocks it back.
  const lean = sneak ? 0.45 : sprint * 0.24 + walk * 0.05
  const torsoTwist = s * 0.14 * walk - slash.turn * slash.weight
  set('Spine1', lean + breathe * 0.6 - hurt * 0.28, Math.sin(time * 0.9 + seed) * 0.02 * still, torsoTwist)

  // The head follows the camera; standing about, it glances around now and then.
  const pitch = Math.max(-1.2, Math.min(1.2, m.pitch || 0))
  const glance = (Math.sin(time * 0.45 + seed * 1.7) + Math.sin(time * 0.23 + seed)) * 0.5
  const look = Math.sign(glance) * smooth(clamp01((Math.abs(glance) - 0.35) * 2.2)) * 0.45 * still
  set('Neck1', -pitch * 0.75 - lean * 0.8 - hurt * 0.2, 0, look - torsoTwist * 0.7)

  // Bounce: highest as the legs pass each other, lowest as a foot lands.
  const bob = walk * ((1 - Math.abs(s)) * (0.045 + sprint * 0.03) - 0.02)
  pose.lift = (sneak ? -0.1 : 0) + (air ? 0 : bob) + breathe * 0.15 - hurt * 0.03
  return pose
}
