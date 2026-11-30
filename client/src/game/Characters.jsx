import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from 'three'

import { FUN, LOBBY_SWORD, TEAMS, TITLES } from '@shared/balance'

import { bubbleFor } from '../bloxity/chat'
import { quickBubble } from '../net/quickChat'
import { getGame } from '../store/game'
import { getQuality } from '../store/quality'
import { itemModel } from './art/items'
import { avatarShown } from './avatar/state'
import { HURT_MS, slash, slashAt, SWING_MS } from './avatar/avatarPose'
import { flushInstances } from './instances'
import { runtime } from './runtime'
import { feedTrail } from './trailPool'

/**
 * Every player and bot as a blocky figure: head, hair, eyes, body, arms and legs are
 * all instances of one box (one draw call for everyone), and the item in each hand is a
 * shared model. Armor isn't drawn (only its protection counts). Names float above as
 * HTML labels.
 */

const MAX = 16
const PARTS = 10
const SKINS = ['#f2c9a0', '#e0ac7e', '#c68b59', '#8d5a3b', '#5c3a24', '#ffd9b8']
const HAIR = ['#3b2414', '#1b1b1b', '#a8692b', '#e8c25a', '#6b3a1e', '#b8432f', '#ececec']
const SHIRTS = ['#3fa2ff', '#e8463a', '#46c25a', '#f6b52d', '#a35cff', '#22c3c3', '#ff7bc0', '#f2f2f2', '#333a4d']
const PANTS = ['#2b3a73', '#3a3a3a', '#5a3a24', '#1f4d2b', '#4a2b5c']

function hashName(name) {
  let h = 2166136261
  for (let i = 0; i < name.length; i += 1) h = Math.imul(h ^ name.charCodeAt(i), 16777619)
  return h >>> 0
}

const lookCache = new Map()
/** Skin, hair, shirt and pants colours picked from the name, so everyone keeps their look. */
function lookFor(name) {
  if (lookCache.has(name)) return lookCache.get(name)
  const h = hashName(name || 'Player')
  const look = {
    skin: new Color(SKINS[h % SKINS.length]),
    hair: new Color(HAIR[(h >>> 4) % HAIR.length]),
    shirt: new Color(SHIRTS[(h >>> 8) % SHIRTS.length]),
    pants: new Color(PANTS[(h >>> 12) % PANTS.length]),
  }
  lookCache.set(name, look)
  return look
}
const EYE = new Color('#1a1a2e')

/** A unit box with each face shaded (lit from above) baked into vertex colours. */
function shadedBox() {
  const geo = new BoxGeometry(1, 1, 1)
  const shade = [0.82, 0.72, 1, 0.55, 0.9, 0.7]
  const colors = []
  for (let f = 0; f < 6; f += 1) for (let v = 0; v < 4; v += 1) colors.push(shade[f], shade[f], shade[f])
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geo
}

const partGeometry = shadedBox()
const partMaterial = new MeshBasicMaterial({ vertexColors: true })

// Scratch objects, reused every frame.
const tmp = new Object3D()
const root = new Matrix4()
const local = new Matrix4()
const pivot = new Matrix4()
const m4 = new Matrix4()
const q = new Quaternion()
const v = new Vector3()
const s = new Vector3()
const tint = new Color()
const HURT = new Color('#ff5050')
const handMatrix = new Matrix4()
const bodyPivot = new Matrix4()
const headPivot = new Matrix4()
const legPivotL = new Matrix4()
const legPivotR = new Matrix4()

/** Matrix for a box `w x h x d` hanging from `pivot` (top centre) rotated by (rx, 0, rz). */
function limb(out, base, px, py, pz, rx, rz, w, h, d, ox = 0, oy = -h / 2, oz = 0) {
  tmp.position.set(px, py, pz)
  tmp.rotation.set(rx, 0, rz)
  tmp.scale.set(1, 1, 1)
  tmp.updateMatrix()
  pivot.multiplyMatrices(base, tmp.matrix)
  local.compose(v.set(ox, oy, oz), q.identity(), s.set(w, h, d))
  out.multiplyMatrices(pivot, local)
  return pivot
}

export default function Characters() {
  const { group, parts, hands, labels } = useMemo(() => {
    const g = new Group()
    // Never moves: no matrix work for it (or, through it, its children) every frame.
    g.matrixAutoUpdate = false
    const p = new InstancedMesh(partGeometry, partMaterial, MAX * PARTS)
    p.instanceMatrix.setUsage(DynamicDrawUsage)
    p.count = 0
    p.frustumCulled = false
    p.matrixAutoUpdate = false
    const h = []
    for (let i = 0; i < MAX; i += 1) {
      const mesh = new Mesh(undefined, undefined)
      mesh.matrixAutoUpdate = false
      mesh.visible = false
      mesh.userData.item = null
      h.push(mesh)
      g.add(mesh)
    }
    g.add(p)
    return { group: g, parts: p, hands: h, labels: [] }
  }, [])

  useEffect(() => {
    // Name labels: plain divs over the canvas, moved every frame.
    const layer = document.getElementById('nameplates')
    if (layer) {
      for (let i = 0; i < MAX; i += 1) {
        const el = document.createElement('div')
        el.className = 'nameplate'
        el.style.display = 'none'
        el.innerHTML = '<div class="np-bubble"></div><span class="np-lvl"></span><div class="np-name"></div><div class="np-title"></div>'
        layer.appendChild(el)
        labels.push({ el, bubble: el.firstChild, lvl: el.children[1], name: el.children[2], title: el.children[3], text: '', lvlText: '', titleKey: '', bubbleText: '', shown: false })
      }
    }
    return () => {
      for (const l of labels) l.el.remove()
      labels.length = 0
    }
  }, [labels])

  useFrame(({ camera, size }, dt) => {
    const now = performance.now()
    const q8 = getQuality()
    let n = 0
    const list = drawList(q8.remoteDrawDistance, camera)
    for (let i = 0; i < list.length && i < MAX; i += 1) {
      const c = list[i]
      const label = labels[i]
      if (label) placeLabel(label, c, camera, size, q8.remoteNameDistance, now)
      // Their trail (none on LOW: no particles there).
      if (c.trail && q8.particles) feedTrail(c, c.trail, dt, now)
      // Drawn as their Bloxity avatar (avatar/Avatars.jsx): only the name label here.
      if (avatarShown.has(c.self ? 'self' : c.eid)) {
        hands[i].visible = false
        continue
      }
      const look = lookFor(c.name)
      const hurt = now - c.hurtAt < 280
      const hurtW = Math.max(0, 1 - (now - (c.hurtAt || 0)) / HURT_MS)
      const walk = Math.min(1, c.speed / 4)
      const phase = c.walkPhase
      const air = c.anim === 4
      const sneak = c.anim === 3
      // Standing still: breathing and a slight sway; walking: a bounce in each step.
      const still = air ? 0 : Math.max(0, 1 - walk * 3)
      const breathe = Math.sin(now * 0.0017 + (c.eid || 0)) * 0.035 * (0.4 + still * 0.6)
      const bob = air ? 0 : walk * ((1 - Math.abs(Math.sin(phase))) * (0.05 + (c.anim === 2 ? 0.03 : 0)) - 0.02)
      // Root: feet at (x, y, z), facing yaw.
      tmp.position.set(c.x, c.y + bob, c.z)
      tmp.rotation.set(0, c.yaw, 0)
      // Giant mode (a lucky surprise): grows and shrinks back smoothly.
      c.giantScale = (c.giantScale || 1) + (((c.giantUntil || 0) > now ? FUN.giantScale : 1) - (c.giantScale || 1)) * 0.12
      tmp.scale.setScalar(c.giantScale)
      tmp.updateMatrix()
      root.copy(tmp.matrix)

      const legSwing = air ? 0.35 : Math.sin(phase) * 0.75 * walk
      const armSwing = air ? -0.4 : -Math.sin(phase) * 0.6 * walk
      // A slash: arm up and back, down hard, back again (the avatars' curve, avatarPose.js).
      const swingT = (now - c.swingAt) / SWING_MS
      const lean = (sneak ? 0.45 : c.anim === 2 ? 0.2 : 0) - hurtW * 0.3 + breathe * 0.5
      const drop = sneak ? -0.12 : 0
      const put = (color, matrix) => {
        parts.setMatrixAt(n, matrix)
        tint.copy(color)
        if (hurt) tint.lerp(HURT, 0.6)
        parts.setColorAt(n, tint)
        n += 1
      }

      // Legs from the hips.
      legPivotL.copy(limb(m4, root, -0.125, 0.72, sneak ? 0.12 : 0, legSwing, 0, 0.25, 0.72, 0.25))
      put(look.pants, m4)
      legPivotR.copy(limb(m4, root, 0.125, 0.72, sneak ? 0.12 : 0, -legSwing, 0, 0.25, 0.72, 0.25))
      put(look.pants, m4)
      // Body, leaning forward when sneaking.
      bodyPivot.copy(limb(m4, root, 0, 0.72 + drop, 0, -lean, 0, 0.5, 0.64, 0.26, 0, 0.32, 0))
      put(look.shirt, m4)
      const bodyM = bodyPivot
      // Arms from the shoulders (the right one swings when hitting or holding out an item).
      // Positive rotation about x swings a hanging limb forward (toward -z).
      const holdOut = c.held !== 'fist' ? 0.35 : 0
      const rRest = holdOut + armSwing * (c.held !== 'fist' ? 0.4 : 1) - breathe
      slashAt(swingT >= 0 && swingT < 1 ? swingT : -1, -rRest)
      const rArm = slash.weight ? -slash.arm : rRest
      limb(m4, bodyM, 0.37, 0.62, 0, rArm, 0.05 + hurtW * 0.35 - slash.across * 0.5, 0.22, 0.64, 0.22)
      handMatrix.copy(pivot)
      put(look.shirt, m4)
      limb(m4, bodyM, -0.37, 0.62, 0, -armSwing + breathe, -0.05 - still * 0.03 - hurtW * 0.35, 0.22, 0.64, 0.22)
      put(look.shirt, m4)
      // Head, looking up and down with the camera.
      headPivot.copy(limb(m4, bodyM, 0, 0.64, 0, c.pitch * 0.8 + lean, 0, 0.46, 0.46, 0.46, 0, 0.23, 0))
      put(look.skin, m4)
      // Hair: a cap and the back of the head.
      local.compose(v.set(0, 0.43, 0.01), q.identity(), s.set(0.48, 0.1, 0.48))
      m4.multiplyMatrices(headPivot, local)
      put(look.hair, m4)
      local.compose(v.set(0, 0.29, 0.22), q.identity(), s.set(0.48, 0.3, 0.06))
      m4.multiplyMatrices(headPivot, local)
      put(look.hair, m4)
      // Eyes on the front (-z).
      for (const ex of [-0.1, 0.1]) {
        local.compose(v.set(ex, 0.24, -0.232), q.identity(), s.set(0.075, 0.075, 0.02))
        m4.multiplyMatrices(headPivot, local)
        put(EYE, m4)
      }

      // The item in the right hand.
      const hand = hands[i]
      const model = itemModel(c.held, c.sword)
      if (model) {
        if (hand.userData.item !== model) {
          hand.geometry = model.geometry
          hand.material = model.material
          hand.userData.item = model
        }
        // Sprites are drawn blade-up-right: turned edge-on so the blade points ahead,
        // with the handle (bottom-left of the sprite) in the hand.
        const size = model.block ? 0.36 : 0.82
        if (model.block) {
          tmp.position.set(0, -0.62, -0.1)
          tmp.rotation.set(0, 0.6, 0)
        } else {
          tmp.position.set(0, -0.6 + 0.3 * size, -0.3 * size)
          tmp.rotation.set(0, Math.PI / 2, 0)
        }
        tmp.scale.set(size, size, size)
        tmp.updateMatrix()
        hand.matrix.multiplyMatrices(handMatrix, tmp.matrix)
        // Set by hand: its world matrix follows only when asked to.
        hand.matrixWorldNeedsUpdate = true
        hand.visible = true
      } else {
        hand.visible = false
      }
    }
    for (let i = list.length; i < MAX; i += 1) {
      hands[i].visible = false
      const label = labels[i]
      if (label?.shown) {
        label.el.style.display = 'none'
        label.shown = false
      }
    }
    flushInstances(parts, n)
  })

  return <primitive object={group} />
}

/** Who to draw this frame: everyone near enough, plus you in third person. */
const list = []
const selfEntry = { eid: -1, name: '', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, anim: 0, held: 'fist', speed: 0, walkPhase: 0, swingAt: 0, hurtAt: 0, sword: 'classic', self: true }
function drawList(maxDist, camera) {
  list.length = 0
  for (const r of runtime.remotes.values()) {
    if (Math.hypot(r.x - camera.position.x, r.z - camera.position.z) <= maxDist) list.push(r)
  }
  const thirdPerson = runtime.camera.mode === 'third' || runtime.zone === 'lobby'
  if (thirdPerson && runtime.zone !== 'spec') {
    const p = runtime.player
    const game = getGame()
    const e = selfEntry
    e.eid = runtime.eid
    e.name = game.profile.name
    e.x = p.body.x
    e.y = p.body.y
    e.z = p.body.z
    e.yaw = p.yaw
    e.pitch = p.pitch
    e.anim = p.anim
    e.held = runtime.zone === 'match' ? runtime.me.inv?.[runtime.me.sel]?.id || 'fist' : runtime.zone === 'lobby' ? LOBBY_SWORD : 'fist'
    e.speed = p.speed
    e.walkPhase = p.walkPhase
    e.swingAt = runtime.swingAt
    e.hurtAt = runtime.hurtAt
    e.giantUntil = runtime.giantUntil
    e.sword = game.profile.sword
    e.trail = game.profile.trail || null
    list.push(selfEntry)
  }
  return list
}

const proj = new Vector3()
function placeLabel(label, c, camera, size, maxDist, now) {
  if (c.self) {
    if (label.shown) {
      label.el.style.display = 'none'
      label.shown = false
    }
    return
  }
  proj.set(c.x, c.y + 2.15, c.z)
  const d = proj.distanceTo(camera.position)
  proj.project(camera)
  const visible = d < maxDist && proj.z < 1 && Math.abs(proj.x) < 1.1 && Math.abs(proj.y) < 1.1
  if (!visible) {
    if (label.shown) {
      label.el.style.display = 'none'
      label.shown = false
    }
    return
  }
  if (!label.shown) {
    label.el.style.display = 'block'
    label.shown = true
  }
  // Whole pixels, and only when it moved: most frames a standing player costs no style write.
  const x = Math.round((proj.x * 0.5 + 0.5) * size.width)
  const y = Math.round((-proj.y * 0.5 + 0.5) * size.height)
  if (x !== label.px || y !== label.py) {
    label.px = x
    label.py = y
    label.el.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -100%)`
  }
  const shownName = c.vip ? `👑 ${c.name}` : c.name
  if (label.text !== shownName) {
    label.text = shownName
    label.name.textContent = shownName
    label.name.classList.toggle('np-vip', Boolean(c.vip))
  }
  const lvl = c.level ? String(c.level) : ''
  if (label.lvlText !== lvl) {
    label.lvlText = lvl
    label.lvl.textContent = lvl
    label.lvl.style.display = lvl ? 'inline-block' : 'none'
  }
  // The title they wear, in its colour, under the name.
  const titleKey = c.title && TITLES[c.title] ? c.title : ''
  if (label.titleKey !== titleKey) {
    label.titleKey = titleKey
    label.title.textContent = titleKey ? TITLES[titleKey].name : ''
    label.title.style.color = titleKey ? TITLES[titleKey].color : ''
    label.title.style.display = titleKey ? 'block' : 'none'
  }
  // Team modes: the label wears the team colour (teammates also get a marker).
  const team = runtime.teamSize > 1 && runtime.zone !== 'lobby' ? c.team ?? -1 : -1
  if (label.team !== team) {
    label.team = team
    const t = team >= 0 ? TEAMS[team % TEAMS.length] : null
    label.name.style.background = t ? `${t.color}cc` : ''
    label.name.style.color = t ? '#0d0a18' : ''
    label.name.textContent = team >= 0 && team === runtime.myTeam ? `▼ ${shownName}` : shownName
  }
  const bubble = quickBubble(c.eid, now) || bubbleFor(null, c.name, now) || ''
  if (bubble !== label.bubbleText) {
    label.bubbleText = bubble
    label.bubble.textContent = bubble
    label.bubble.style.display = bubble ? 'block' : 'none'
  }
}
