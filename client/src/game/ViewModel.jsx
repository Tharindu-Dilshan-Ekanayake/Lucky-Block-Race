import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BoxGeometry, Color, Euler, Float32BufferAttribute, Group, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three'

import { ITEMS } from '@shared/balance'

import { getGame } from '../store/game'
import { drawnBowModel, itemModel } from './art/items'
import { recordFrame } from './perf'
import { runtime } from './runtime'

/**
 * The first-person hand and the item in it, drawn in a second pass over the world with
 * the depth cleared, so it never pokes into walls. This component also owns the frame's
 * main render (a useFrame with priority 1 replaces R3F's automatic render).
 *
 * The item sits in a fist at the lower right, big enough to read, its blade reaching in
 * toward the crosshair, and everything turns round the wrist: a blade's swing winds up,
 * cuts across and recovers, anything else punches forward; it bobs with your steps, sways
 * a little as you breathe, dips when you sprint, and a new item comes up from below.
 */

function armGeometry() {
  const geo = new BoxGeometry(0.22, 0.22, 0.75)
  const shade = [0.85, 0.7, 1, 0.55, 0.9, 0.75]
  const colors = []
  for (let f = 0; f < 6; f += 1) for (let v = 0; v < 4; v += 1) colors.push(shade[f], shade[f], shade[f])
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geo
}

/**
 * Per kind: its size, how it's turned in the fist (tilt, turn, roll in radians) and which
 * point of its picture is in the fist (u, v from -0.5 to 0.5). Pictures are drawn with the
 * handle at the bottom left; they're mirrored here, so the blade points in toward the
 * crosshair. Blocks sit on the fist instead.
 */
const POSES = {
  // Held round the middle of the grip (the pommel shows below the fist), the blade up
  // and a little in, clear of the crosshair even on a narrow window.
  sword: { size: 0.68, grip: [-0.27, -0.27], rot: [-0.45, -0.35, -0.4] },
  tool: { size: 0.68, grip: [-0.3, -0.36], rot: [-0.45, -0.35, -0.05] },
  // Held by its grip (the dark middle of the wood), not mirrored, turned by BOW_REST / BOW_DRAWN.
  // `hand`: the hand's spot moved by this much; `draw`: and by this much more at full draw;
  // `front`: held this far in front of the fist, at rest and drawn (the hand never hides the
  // string and the arrow).
  bow: { size: 0.5, grip: [-0.16, 0.16], rot: null, mirror: false, hand: [-0.04, 0.08], draw: [-0.12, 0.06, 0.03], front: [0.04, 0.08] },
  item: { size: 0.42, grip: [0, -0.32], rot: [-0.25, -0.55, 0.1] },
  block: { size: 0.26, grip: null, rot: [0.35, 0.75, 0] },
}

/**
 * The bow's turn in the fist: its arrow pointing along `aim`, its top limb toward `up` (x
 * right, y up, -z into the screen). In its picture the arrow points up-left, the limbs run
 * up-right.
 */
function bowTurn(aim, up) {
  const d = new Vector3(...aim).normalize()
  const u = new Vector3(...up).projectOnPlane(d).normalize()
  const picture = new Matrix4().makeBasis(new Vector3(-1, 1, 0).normalize(), new Vector3(1, 1, 0).normalize(), new Vector3(0, 0, 1))
  const want = new Matrix4().makeBasis(d, u, new Vector3().crossVectors(u, d))
  return new Quaternion().setFromRotationMatrix(want.multiply(picture.transpose()))
}
/** At rest: upright, string toward you, seen three-quarters on, pointing in toward the crosshair. */
const BOW_REST = bowTurn([-0.5, 0.1, -1], [-0.2, 1, 0])
/** Drawn: lifted a little, the arrow across the fist toward the crosshair. */
const BOW_DRAWN = bowTurn([-0.5, 0.15, -1], [-0.2, 1, 0])
const BLADES = new Set(['sword', 'tool'])
const NO_MOVE = [0, 0, 0]
/** A swing, start to end. */
const SWING_MS = 280

/**
 * The forearm when holding something: its end (the fist) round the handle, reaching down
 * and back off the bottom right of the screen - it stays put while the wrist swings.
 */
const HOLD_ARM_ROT = new Euler(1.0, 0.32, 0)
const HOLD_ARM_SCALE = 0.8
const HOLD_ARM_POS = new Vector3(0, 0, 0.375).applyEuler(HOLD_ARM_ROT).add(new Vector3(0.01, -0.03, 0.03))

const easeOut = (t) => 1 - (1 - t) ** 3
const smooth = (t) => t * t * (3 - 2 * t)

export default function ViewModel() {
  const size = useThree((s) => s.size)
  const { scene, camera, holder, arm, pose, item, state } = useMemo(() => {
    const sc = new Scene()
    const cam = new PerspectiveCamera(70, 1, 0.01, 10)
    const h = new Group()
    const a = new Mesh(armGeometry(), new MeshBasicMaterial({ vertexColors: true, color: new Color('#e0ac7e') }))
    const p = new Group()
    const it = new Mesh(undefined, undefined)
    it.visible = false
    p.add(it)
    h.add(a, p)
    sc.add(h)
    return { scene: sc, camera: cam, holder: h, arm: a, pose: p, item: it, state: { held: '', at: 0, sprint: 0, skip: 0 } }
  }, [])

  useEffect(() => {
    camera.aspect = size.width / Math.max(1, size.height)
    camera.updateProjectionMatrix()
  }, [camera, size])

  useEffect(
    () => () => {
      arm.geometry.dispose()
      arm.material.dispose()
    },
    [arm],
  )

  useFrame(({ gl, scene: world, camera: worldCamera }, delta) => {
    // Behind the loading screen most frames aren't drawn at all (see GameScene).
    if (runtime.drawEvery > 1) {
      state.skip = (state.skip + 1) % runtime.drawEvery
      if (state.skip !== 0) return
    }
    recordFrame(gl)
    gl.autoClear = true
    gl.render(world, worldCamera)

    const p = runtime.player
    const show = runtime.camera.mode === 'first' && runtime.zone === 'match' && runtime.me.alive && !getGame().panel
    if (!show) return
    const now = performance.now()
    const held = runtime.me.inv?.[runtime.me.sel]?.id || 'fist'
    const def = ITEMS[held]
    const model = itemModel(held, getGame().profile.sword)
    const kind = model ? (model.block ? 'block' : def?.kind) : 'fist'
    const blade = BLADES.has(kind)

    // Steps, breath, sprint.
    const walk = p.grounded ? Math.min(1, p.speed / 5) : 0
    const bobX = Math.cos(p.walkPhase) * 0.03 * walk
    const bobY = Math.abs(Math.sin(p.walkPhase)) * 0.035 * walk
    const breathe = Math.sin(now * 0.0017)
    state.sprint += ((p.sprinting ? walk : 0) - state.sprint) * Math.min(1, delta * 10)
    const sprint = state.sprint

    // The swing: a blade winds up (to 18%), cuts across (to 50%) and recovers; anything
    // else jabs forward and back.
    const t = (now - runtime.swingAt) / SWING_MS
    const swinging = t >= 0 && t < 1
    let wind = 0
    let cut = 0
    let jab = 0
    if (swinging && blade) {
      wind = t < 0.18 ? Math.sin((t / 0.18) * Math.PI * 0.5) : Math.max(0, 1 - (t - 0.18) / 0.14)
      cut = t < 0.18 ? 0 : t < 0.5 ? easeOut((t - 0.18) / 0.32) : 1 - smooth((t - 0.5) / 0.5)
    } else if (swinging) jab = Math.sin(t * Math.PI)

    const eating = now < runtime.useAnimUntil ? Math.sin(((runtime.useAnimUntil - now) / 350) * Math.PI) : 0
    const pull = kind === 'bow' && runtime.bowPullAt ? Math.min(1, (now - runtime.bowPullAt) / 900) : 0
    // Held at full draw, the arms tremble a little.
    const strain = pull >= 1 ? 1 : 0
    // A new item comes up from below the screen with a little overshoot.
    if (held !== state.held) {
      state.held = held
      state.at = now
    }
    const e = Math.min(1, (now - state.at) / 240)
    const raise = 1 - e
    const settle = e < 1 ? Math.sin(e * Math.PI) * 0.06 : 0
    const landT = (now - runtime.camera.landAt) / 260
    const land = landT >= 0 && landT < 1 ? Math.sin(landT * Math.PI) * (1 - landT) * runtime.camera.landAmp : 0

    // How far right the hand can go and still be on screen (narrow in portrait).
    const halfW = Math.tan((35 * Math.PI) / 180) * camera.aspect * 0.64
    const handX = Math.min(0.5, halfW * 0.66)
    // A little smaller on a tall, narrow screen so it doesn't fill it.
    holder.scale.setScalar(camera.aspect < 1 ? 0.8 : 1)
    // Where this kind of item sits in the hand (and where drawing a bow takes it), if not the
    // usual spot.
    const look = model ? POSES[kind] || POSES.item : null
    const hand = look?.hand || NO_MOVE
    const draw = look?.draw || NO_MOVE
    // The hand moves; the wrist (the item round its handle) does the turning.
    holder.position.set(
      hand[0] + handX + bobX - cut * 0.16 - eating * 0.22 + pull * draw[0] + strain * Math.sin(now * 0.047) * 0.004,
      hand[1] - 0.31 - bobY + breathe * 0.006 - sprint * 0.06 + wind * 0.05 - cut * 0.05 + jab * 0.02 + eating * 0.14 - raise * raise * 0.5 + settle * 0.3 - land * 0.08 + pull * draw[1] + strain * Math.cos(now * 0.061) * 0.003,
      -0.64 - cut * 0.06 - jab * 0.16 + pull * draw[2],
    )
    holder.rotation.set(
      -jab * 0.15 + sprint * 0.12 + breathe * 0.008 + eating * 0.3 - raise * 0.5 + land * 0.12,
      pull * 0.1,
      Math.cos(p.walkPhase) * 0.03 * walk - sprint * 0.08 + raise * 0.2,
    )

    if (model) {
      // Drawing the bow: the string pulled back and an arrow on it, in three steps.
      const shown = pull > 0.04 ? drawnBowModel(pull < 0.34 ? 1 : pull < 0.7 ? 2 : 3) : model
      if (item.geometry !== shown.geometry) {
        item.geometry = shown.geometry
        item.material = shown.material
      }
      item.visible = true
      const s = look.size
      const drawT = smooth(pull)
      pose.position.set(0, 0, look.front ? look.front[0] + (look.front[1] - look.front[0]) * drawT : 0)
      if (kind === 'bow') {
        pose.quaternion.slerpQuaternions(BOW_REST, BOW_DRAWN, drawT)
        pose.rotateX(sprint * 0.15)
      } else {
        pose.rotation.set(look.rot[0] + wind * 0.5 - cut * 1.1 + sprint * 0.15, look.rot[1] - cut * 0.5, look.rot[2] + wind * 0.3 + cut * 0.6)
      }
      if (look.grip && look.mirror === false) {
        item.scale.set(s, s, s)
        item.position.set(-s * look.grip[0], -s * look.grip[1], 0)
      } else if (look.grip) {
        item.scale.set(-s, s, s)
        item.position.set(s * look.grip[0], -s * look.grip[1], 0)
      } else {
        item.scale.set(s, s, s)
        item.position.set(0, s * 0.62, -0.04)
      }
      // The fist round the handle.
      arm.position.copy(HOLD_ARM_POS)
      arm.rotation.copy(HOLD_ARM_ROT)
      arm.scale.set(HOLD_ARM_SCALE, HOLD_ARM_SCALE, 1)
    } else {
      item.visible = false
      pose.position.set(0, 0, 0)
      pose.rotation.set(0, 0, 0)
      arm.position.set(0.05, -0.05, 0.1)
      arm.rotation.set(0.25, 0.15, 0)
      arm.scale.set(1, 1, 1)
    }
    gl.autoClear = false
    gl.clearDepth()
    gl.render(scene, camera)
    gl.autoClear = true
  }, 1)

  return null
}
