import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BoxGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshBasicMaterial } from 'three'

import { flushInstances } from './instances'
import { TRAIL_MAX, trailBits } from './trailPool'

// Scratch, reused every frame.
const m4 = new Matrix4()
const tint = new Color()

/**
 * Everyone's trail bits (game/trailPool.js) as one instanced mesh of little cubes that drift
 * up, shrink and go. Nothing is fed on the LOW preset (no particles there), so it draws
 * nothing then.
 */
export default function Trails() {
  const mesh = useMemo(() => {
    const m = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), TRAIL_MAX)
    m.instanceMatrix.setUsage(DynamicDrawUsage)
    m.instanceColor = new InstancedBufferAttribute(new Float32Array(TRAIL_MAX * 3), 3)
    m.instanceColor.setUsage(DynamicDrawUsage)
    m.count = 0
    m.visible = false
    m.frustumCulled = false
    m.matrixAutoUpdate = false
    return m
  }, [])

  useEffect(
    () => () => {
      mesh.geometry.dispose()
      mesh.material.dispose()
      mesh.dispose()
    },
    [mesh],
  )

  useFrame((_, dt) => {
    const d = Math.min(dt, 0.05)
    const b = trailBits
    let n = 0
    for (let i = 0; i < TRAIL_MAX; i += 1) {
      if (b.life[i] <= 0) continue
      b.life[i] -= d
      if (b.life[i] <= 0) continue
      b.x[i] += b.vx[i] * d
      b.y[i] += b.vy[i] * d
      b.z[i] += b.vz[i] * d
      const s = 0.2 * (0.3 + 0.7 * (b.life[i] / b.span[i]))
      m4.makeScale(s, s, s).setPosition(b.x[i], b.y[i], b.z[i])
      mesh.setMatrixAt(n, m4)
      mesh.setColorAt(n, tint.setRGB(b.r[i], b.g[i], b.b[i]))
      n += 1
    }
    flushInstances(mesh, n)
  })

  return <primitive object={mesh} />
}
