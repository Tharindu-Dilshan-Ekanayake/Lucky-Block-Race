import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BoxGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedMesh, Matrix4, MeshBasicMaterial, Object3D, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import { MAX_MOBS, MOBS } from '@shared/balance'

import { interpolateMobs } from '../net/remotes'
import { getQuality } from '../store/quality'
import { flushInstances } from './instances'
import { runtime } from './runtime'
import { worldState } from './world'

/**
 * The race's mobs, each with a health bar over its head:
 * - Brutes: a hulking stone body (legs, chest with glowing lava cracks, head with red
 *   eyes and tusks) and a pair of long arms that slam down when it swings.
 * - Spiders: a low dark body with red eyes, a red marking and fangs, eight legs that
 *   scuttle as it runs; it lunges when it bites.
 * Every mob of a kind is an instance of the same meshes (two per kind, two for the
 * bars), so all of them cost six draw calls; at most MAX_MOBS.
 */

const MAX = MAX_MOBS

/** A box with lit-from-above face shading baked into its vertex colours. */
function box(w, h, d, x, y, z, color) {
  const geo = new BoxGeometry(w, h, d)
  geo.translate(x, y, z)
  const c = new Color(color)
  const shade = [0.82, 0.72, 1, 0.55, 0.92, 0.7]
  const glow = c.getHSL({}).l > 0.5
  const colors = []
  for (let f = 0; f < 6; f += 1) {
    const k = glow ? 1 : shade[f]
    for (let v = 0; v < 4; v += 1) colors.push(c.r * k, c.g * k, c.b * k)
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geo
}

function merged(parts) {
  const geo = mergeGeometries(parts)
  for (const p of parts) p.dispose()
  return geo
}

const STONE = '#3b4a72'
const DARK = '#2b3656'
const LAVA = '#ff8a1a'

/** The body, feet at 0, facing -z. */
function bodyGeometry() {
  return merged([
    box(0.42, 0.8, 0.45, -0.28, 0.4, 0, DARK),
    box(0.42, 0.8, 0.45, 0.28, 0.4, 0, DARK),
    box(1.2, 1.0, 0.75, 0, 1.3, 0, STONE),
    box(0.2, 0.08, 0.02, -0.22, 1.42, -0.38, LAVA),
    box(0.08, 0.24, 0.02, -0.14, 1.3, -0.38, LAVA),
    box(0.26, 0.08, 0.02, 0.22, 1.12, -0.38, LAVA),
    box(0.08, 0.2, 0.02, 0.32, 1.22, -0.38, LAVA),
    box(0.16, 0.08, 0.02, 0.04, 1.6, -0.38, LAVA),
    box(0.7, 0.6, 0.62, 0, 2.08, -0.06, '#334166'),
    box(0.16, 0.08, 0.02, -0.17, 2.16, -0.38, '#ff3030'),
    box(0.16, 0.08, 0.02, 0.17, 2.16, -0.38, '#ff3030'),
    box(0.08, 0.18, 0.08, -0.22, 1.86, -0.38, '#f4f1e8'),
    box(0.08, 0.18, 0.08, 0.22, 1.86, -0.38, '#f4f1e8'),
    box(0.3, 0.16, 0.3, -0.5, 1.86, 0, DARK),
    box(0.3, 0.16, 0.3, 0.5, 1.86, 0, DARK),
  ])
}

/** Both arms, hanging from the shoulders (the origin is the shoulder line). */
function armsGeometry() {
  return merged([
    box(0.36, 1.05, 0.4, -0.8, -0.52, 0, DARK),
    box(0.36, 1.05, 0.4, 0.8, -0.52, 0, DARK),
    box(0.44, 0.4, 0.46, -0.8, -1.2, 0, STONE),
    box(0.44, 0.4, 0.46, 0.8, -1.2, 0, STONE),
    box(0.1, 0.22, 0.02, -0.8, -0.6, -0.21, LAVA),
    box(0.1, 0.22, 0.02, 0.8, -0.6, -0.21, LAVA),
  ])
}

/** Moves the spider forward a little: head to tail it's centred on where it stands. */
const SPIDER_SHIFT = -0.07

/** A spider's body, feet at 0, facing -z. */
function spiderGeometry() {
  return centred([
    box(0.85, 0.55, 0.85, 0, 0.5, 0.3, '#2a2320'),
    box(0.32, 0.02, 0.32, 0, 0.785, 0.35, '#b8322a'),
    box(0.5, 0.42, 0.5, 0, 0.45, -0.32, '#3a2f2a'),
    box(0.07, 0.07, 0.02, -0.1, 0.54, -0.58, '#ff3030'),
    box(0.07, 0.07, 0.02, 0.1, 0.54, -0.58, '#ff3030'),
    box(0.06, 0.06, 0.02, -0.19, 0.46, -0.58, '#ff3030'),
    box(0.06, 0.06, 0.02, 0.19, 0.46, -0.58, '#ff3030'),
    box(0.05, 0.12, 0.05, -0.08, 0.28, -0.58, '#f4f1e8'),
    box(0.05, 0.12, 0.05, 0.08, 0.28, -0.58, '#f4f1e8'),
  ])
}

/** Its eight legs, fanned out and bent down to the ground. */
function spiderLegsGeometry() {
  const legs = []
  for (const side of [-1, 1]) {
    for (let k = 0; k < 4; k += 1) {
      const leg = box(0.8, 0.08, 0.08, 0, 0, 0, '#1f1916')
      leg.rotateZ(-side * 0.5)
      leg.translate(side * 0.45, 0, 0)
      leg.rotateY((k - 1.5) * 0.45 * side)
      leg.translate(0, 0.42, 0)
      legs.push(leg)
    }
  }
  return centred(legs)
}

function centred(parts) {
  return merged(parts).translate(0, 0, SPIDER_SHIFT)
}

const SHOULDER = 1.72
const BAR_W = 1.1
const BAR_H = 0.12

// Scratch, reused every frame.
const dummy = new Object3D()
const root = new Matrix4()
const local = new Matrix4()
const out = new Matrix4()
const right = new Vector3()
const q = new Quaternion()
const scale = new Vector3()
const pos = new Vector3()
const WHITE = new Color('#ffffff')
const HURT = new Color('#ff6060')

export default function Mobs() {
  const scene = useMemo(() => {
    const group = new Group()
    // Never moves: no matrix work for it (or, through it, its children) every frame.
    group.matrixAutoUpdate = false
    const material = new MeshBasicMaterial({ vertexColors: true })
    const make = (geometry, mat) => {
      const m = new InstancedMesh(geometry, mat, MAX)
      m.instanceMatrix.setUsage(DynamicDrawUsage)
      m.count = 0
      m.frustumCulled = false
      m.matrixAutoUpdate = false
      group.add(m)
      return m
    }
    const body = make(bodyGeometry(), material)
    const arms = make(armsGeometry(), material)
    const spider = make(spiderGeometry(), material)
    const legs = make(spiderLegsGeometry(), material)
    const barGeometry = new PlaneGeometry(1, 1)
    const barBack = make(barGeometry, new MeshBasicMaterial({ color: '#1a1424', depthWrite: false, transparent: true, opacity: 0.85 }))
    const barFill = make(barGeometry, new MeshBasicMaterial({ color: '#ff4040', depthWrite: false, transparent: true }))
    barFill.renderOrder = 1
    for (let i = 0; i < MAX; i += 1) for (const m of [body, arms, spider, legs]) m.setColorAt(i, WHITE)
    return { group, body, arms, spider, legs, barBack, barFill, material, barGeometry }
  }, [])

  useEffect(
    () => () => {
      for (const m of [scene.body, scene.arms, scene.spider, scene.legs]) m.geometry.dispose()
      scene.barGeometry.dispose()
      scene.material.dispose()
      scene.barBack.material.dispose()
      scene.barFill.material.dispose()
    },
    [scene],
  )

  useFrame(({ camera }, dt) => {
    const { body, arms, spider, legs, barBack, barFill } = scene
    let n = 0
    let nb = 0
    let ns = 0
    if (worldState.kind === 'match' && runtime.mobs.size) {
      interpolateMobs(dt)
      const now = performance.now()
      const far = getQuality().remoteDrawDistance
      right.set(1, 0, 0).applyQuaternion(camera.quaternion)
      for (const mob of runtime.mobs.values()) {
        if (n >= MAX) break
        if (Math.hypot(mob.x - camera.position.x, mob.z - camera.position.z) > far) continue
        const hurt = now - mob.hurtAt < 200
        const swingT = (now - mob.swingAt) / 420
        const swing = swingT >= 0 && swingT < 1 ? Math.sin(swingT * Math.PI) : 0
        if (mob.kind === 'spider') {
          // Low and quick: a little hop as it scuttles, a lunge forward when it bites.
          const scuttle = mob.anim ? Math.sin(mob.walkPhase * 4) : 0
          dummy.position.set(mob.x, mob.y + Math.abs(scuttle) * 0.04, mob.z)
          dummy.rotation.set(0, mob.yaw, 0)
          dummy.scale.set(1, 1, 1)
          dummy.updateMatrix()
          root.copy(dummy.matrix)
          dummy.position.set(0, 0, -swing * 0.25)
          dummy.rotation.set(-swing * 0.2, 0, 0)
          dummy.updateMatrix()
          out.multiplyMatrices(root, dummy.matrix)
          spider.setMatrixAt(ns, out)
          dummy.position.set(0, 0, 0)
          dummy.rotation.set(0, scuttle * 0.14, 0)
          dummy.scale.set(1, 1 + scuttle * 0.12, 1)
          dummy.updateMatrix()
          out.multiplyMatrices(root, dummy.matrix)
          legs.setMatrixAt(ns, out)
          spider.setColorAt(ns, hurt ? HURT : WHITE)
          legs.setColorAt(ns, hurt ? HURT : WHITE)
          ns += 1
        } else {
          const walk = mob.anim ? Math.sin(mob.walkPhase * 1.4) : 0
          // Root: feet on the ground, facing its yaw, bobbing as it stomps.
          dummy.position.set(mob.x, mob.y + Math.abs(walk) * 0.06, mob.z)
          dummy.rotation.set(-swing * 0.15, mob.yaw, walk * 0.04)
          dummy.scale.set(1, 1, 1)
          dummy.updateMatrix()
          root.copy(dummy.matrix)
          body.setMatrixAt(nb, root)
          // Arms from the shoulders: swaying as it walks, raised and slammed down on a swing.
          dummy.position.set(0, SHOULDER, 0)
          dummy.rotation.set(swing * 2.1 + walk * 0.35, 0, 0)
          dummy.updateMatrix()
          out.multiplyMatrices(root, dummy.matrix)
          arms.setMatrixAt(nb, out)
          body.setColorAt(nb, hurt ? HURT : WHITE)
          arms.setColorAt(nb, hurt ? HURT : WHITE)
          nb += 1
        }
        // The health bar faces the camera; the fill shrinks toward its left end. Smaller up
        // close, so a mob in your face never puts a big red slab across the view.
        pos.set(mob.x, mob.y + (MOBS[mob.kind] || MOBS.brute).height + 0.45, mob.z)
        const near = Math.min(1, Math.max(0.4, pos.distanceTo(camera.position) / 6))
        const bw = BAR_W * near
        const bh = BAR_H * near
        local.compose(pos, camera.quaternion, scale.set(bw + 0.06 * near, bh + 0.06 * near, 1))
        barBack.setMatrixAt(n, local)
        const hp = Math.max(0, Math.min(1, mob.hp))
        pos.addScaledVector(right, (-(1 - hp) * bw) / 2)
        q.copy(camera.quaternion)
        local.compose(pos, q, scale.set(Math.max(0.001, bw * hp), bh, 1))
        barFill.setMatrixAt(n, local)
        n += 1
      }
    }
    flushInstances(body, nb)
    flushInstances(arms, nb)
    flushInstances(spider, ns)
    flushInstances(legs, ns)
    flushInstances(barBack, n)
    flushInstances(barFill, n)
  })

  return <primitive object={scene.group} />
}
