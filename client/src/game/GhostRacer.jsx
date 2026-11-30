import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BoxGeometry, CanvasTexture, Group, LinearFilter, Mesh, MeshBasicMaterial, Sprite, SpriteMaterial, SRGBColorSpace } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import { laneAt } from '@shared/maps'

import { getGame } from '../store/game'
import { formatClock } from '../ui/format'
import { ghostAt, ghostBest } from './ghost'
import { runtime } from './runtime'

/** The pixel font (as LobbyProps' labels; not imported from there, which loads on its own). */
const FONT = "'Pixelify Sans', system-ui, sans-serif"

/**
 * Your best run as a see-through runner in your lane during the race (see ghost.js), with
 * its time over its head: one mesh and one label, hidden the rest of the time.
 */

function ghostGeometry() {
  const parts = [
    new BoxGeometry(0.5, 0.72, 0.28).translate(0, 1.08, 0),
    new BoxGeometry(0.46, 0.46, 0.46).translate(0, 1.7, 0),
    new BoxGeometry(0.22, 0.72, 0.24).translate(-0.13, 0.36, 0),
    new BoxGeometry(0.22, 0.72, 0.24).translate(0.13, 0.36, 0),
    new BoxGeometry(0.18, 0.68, 0.2).translate(-0.36, 1.08, 0),
    new BoxGeometry(0.18, 0.68, 0.2).translate(0.36, 1.08, 0),
  ]
  const geo = mergeGeometries(parts)
  for (const p of parts) p.dispose()
  return geo
}

function drawLabel(canvas, ms) {
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.font = `700 34px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 7
  ctx.lineJoin = 'round'
  ctx.strokeStyle = '#123044'
  const text = `YOUR BEST ${formatClock(ms)}`
  ctx.strokeText(text, canvas.width / 2, canvas.height / 2)
  ctx.fillStyle = '#bff3ff'
  ctx.fillText(text, canvas.width / 2, canvas.height / 2)
}

const spot = { x: 0, y: 0, z: 0, yaw: 0 }

export default function GhostRacer() {
  const ghost = useMemo(() => {
    const group = new Group()
    const body = new Mesh(ghostGeometry(), new MeshBasicMaterial({ color: '#b8f4ff', transparent: true, opacity: 0.5, depthWrite: false }))
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 64
    const tex = new CanvasTexture(canvas)
    tex.colorSpace = SRGBColorSpace
    tex.minFilter = LinearFilter
    tex.generateMipmaps = false
    const label = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false }))
    label.scale.set(2.2, 0.44, 1)
    label.position.y = 2.35
    group.add(body, label)
    group.visible = false
    return { group, body, label, canvas, tex, shownMs: 0 }
  }, [])

  useEffect(
    () => () => {
      ghost.body.geometry.dispose()
      ghost.body.material.dispose()
      ghost.tex.dispose()
      ghost.label.material.dispose()
    },
    [ghost],
  )

  useFrame(() => {
    const game = getGame()
    const phase = game.phase
    const best = ghostBest()
    const b = runtime.player.body
    const lane = laneAt(b.x, b.z)
    const racing = best && runtime.zone === 'match' && phase.phase === 'fight' && phase.stage === 'race' && !game.me.finished && lane >= 0
    if (!racing || !ghostAt(performance.now() - (runtime.runStartAt || phase.stageStartAt), lane, spot)) {
      ghost.group.visible = false
      return
    }
    if (ghost.shownMs !== best.ms) {
      ghost.shownMs = best.ms
      drawLabel(ghost.canvas, best.ms)
      ghost.tex.needsUpdate = true
    }
    ghost.group.visible = true
    ghost.group.position.set(spot.x, spot.y, spot.z)
    ghost.body.rotation.y = spot.yaw
  })

  return <primitive object={ghost.group} />
}
