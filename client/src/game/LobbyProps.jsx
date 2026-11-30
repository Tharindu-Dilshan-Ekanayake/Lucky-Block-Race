import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

import { CASES, STARS } from '@shared/balance'

import { useGame } from '../store/game'
import { itemModel, starModel } from './art/items'
import { flushInstances } from './instances'
import { runtime } from './runtime'
import { lobbyLayout } from './world'

// Scratch for placing the lucky stars, reused every frame.
const starDummy = new Object3D()

/**
 * The lobby's set dressing: a toy-chest case floating in each case stall with its name
 * and price over the roof, the diamond shop's best items turning over the plaza's pots, the
 * game's title over the start line, and the leaderboard wall. Mounted only while you're
 * in the lobby.
 */

export const FONT = "'Pixelify Sans', system-ui, sans-serif"

function box(w, h, d, x, y, z, color) {
  const geo = new BoxGeometry(w, h, d)
  geo.translate(x, y, z)
  const c = new Color(color)
  const shade = [0.82, 0.72, 1, 0.55, 0.92, 0.7]
  const colors = []
  for (let f = 0; f < 6; f += 1) for (let v = 0; v < 4; v += 1) colors.push(c.r * shade[f], c.g * shade[f], c.b * shade[f])
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geo
}

/** A chunky toy chest in the case's colour. */
function caseGeometry(color) {
  const dark = new Color(color).multiplyScalar(0.7).getStyle()
  const parts = [
    box(1.5, 0.8, 0.95, 0, 0, 0, color),
    box(1.56, 0.38, 1.0, 0, 0.56, 0, dark),
    box(1.6, 0.12, 1.04, 0, 0.36, 0, '#ffffff'),
    box(0.22, 0.26, 0.08, 0, 0.3, -0.52, '#ffffff'),
    box(0.16, 0.16, 0.06, -0.38, 0.05, -0.49, '#ff5fd2'),
    box(0.16, 0.16, 0.06, 0.38, 0.05, -0.49, '#ff5fd2'),
    box(0.28, 0.18, 0.14, -0.55, -0.45, -0.3, '#ffffff'),
    box(0.28, 0.18, 0.14, 0.55, -0.45, -0.3, '#ffffff'),
  ]
  const geo = mergeGeometries(parts)
  for (const p of parts) p.dispose()
  return geo
}

function textCanvas(w, h, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d'), w, h)
  const tex = new CanvasTexture(canvas)
  tex.colorSpace = SRGBColorSpace
  tex.minFilter = LinearFilter
  tex.generateMipmaps = false
  return tex
}

function outlined(ctx, text, x, y, size, fill, stroke = '#1b1430') {
  ctx.font = `700 ${size}px ${FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = Math.max(4, size / 6)
  ctx.strokeStyle = stroke
  ctx.lineJoin = 'round'
  ctx.strokeText(text, x, y)
  ctx.fillStyle = fill
  ctx.fillText(text, x, y)
}

function stationLabel(caseId) {
  const c = CASES[caseId]
  return textCanvas(256, 128, (ctx, w) => {
    outlined(ctx, c.name.toUpperCase(), w / 2, 34, 34, c.color)
    outlined(ctx, `$${c.price}`, w / 2, 76, 30, '#7cff6b')
    outlined(ctx, 'PRESS E', w / 2, 110, 20, '#ffffff')
  })
}

function titleLabel() {
  return textCanvas(512, 160, (ctx, w) => {
    outlined(ctx, 'LUCKY BLOCK', w / 2, 52, 60, '#ffd23b')
    outlined(ctx, 'RACE', w / 2, 116, 64, '#7fdcff')
  })
}

function drawBoard(ctx, w, h, boards) {
  ctx.fillStyle = '#1d1630'
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#2b2147'
  ctx.fillRect(8, 8, w - 16, h - 16)
  outlined(ctx, 'TOP PLAYERS', w / 2, 30, 30, '#ffd23b')
  const cols = [
    { key: 'wins', label: 'WINS', x: 20, color: '#ffd23b' },
    { key: 'kills', label: 'KILLS', x: w / 2 + 6, color: '#ff6b6b' },
  ]
  for (const col of cols) {
    ctx.textAlign = 'left'
    ctx.font = `700 20px ${FONT}`
    ctx.fillStyle = col.color
    ctx.fillText(col.label, col.x, 66)
    const rows = boards?.[col.key] || []
    ctx.font = `400 17px ${FONT}`
    for (let i = 0; i < 8; i += 1) {
      const r = rows[i]
      const y = 92 + i * 20
      ctx.fillStyle = i === 0 ? '#ffe58a' : '#e8e4ff'
      ctx.textAlign = 'left'
      ctx.fillText(`${i + 1}. ${r ? String(r.name).slice(0, 13) : '---'}`, col.x, y)
      ctx.textAlign = 'right'
      ctx.fillText(r ? String(Math.floor(r.value)) : '', col.x + w / 2 - 34, y)
    }
  }
}

export default function LobbyProps() {
  const boards = useGame((s) => s.leaderboards)
  const layout = lobbyLayout()

  const scene = useMemo(() => {
    const group = new Group()
    // Never moves: no matrix work for it (or, through it, its children) every frame.
    group.matrixAutoUpdate = false
    const caseMat = new MeshBasicMaterial({ vertexColors: true })
    const cases = []
    const textures = []
    for (const st of layout.stations) {
      const caseId = st.id.slice(5)
      const mesh = new Mesh(caseGeometry(CASES[caseId].color), caseMat)
      mesh.position.set(st.x, st.y + 1.2, st.z)
      group.add(mesh)
      cases.push({ mesh, baseY: st.y + 1.2 })
      const tex = stationLabel(caseId)
      textures.push(tex)
      const label = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthWrite: false }))
      label.scale.set(3.2, 1.6, 1)
      // Over the stall's roof (the layout says how high), or 5.8 above the case.
      label.position.set(st.x, st.labelY ?? st.y + 5.8, st.z)
      group.add(label)
    }
    // The diamond shop's best, turning slowly over the plaza's flower pots.
    const showcase = ['blaze_sword', 'lucky_set', 'diamond_sword', 'bow']
    const items = (layout.pedestals || []).map((p, i) => {
      const model = itemModel(showcase[i % showcase.length])
      const mesh = new Mesh(model.geometry, model.material)
      mesh.scale.setScalar(model.block ? 0.8 : 1.5)
      mesh.position.set(p.x, p.y, p.z)
      group.add(mesh)
      return { mesh, baseY: p.y }
    })
    const titleTex = titleLabel()
    textures.push(titleTex)
    const title = new Sprite(new SpriteMaterial({ map: titleTex, transparent: true, depthWrite: false }))
    title.scale.set(12, 3.75, 1)
    title.position.set(layout.title.x, layout.title.y, layout.title.z)
    group.add(title)

    const boardCanvas = document.createElement('canvas')
    boardCanvas.width = 512
    boardCanvas.height = 256
    const boardTex = new CanvasTexture(boardCanvas)
    boardTex.colorSpace = SRGBColorSpace
    boardTex.minFilter = LinearFilter
    boardTex.generateMipmaps = false
    textures.push(boardTex)
    const board = new Mesh(new PlaneGeometry(layout.board.w, layout.board.h), new MeshBasicMaterial({ map: boardTex }))
    board.position.set(layout.board.x, layout.board.y, layout.board.z)
    board.rotation.y = layout.board.ry || 0
    group.add(board)

    // The lucky stars to pick up while you wait: one instanced mesh, at most STARS.max.
    const star = starModel()
    const stars = new InstancedMesh(star.geometry, star.material, STARS.max)
    stars.instanceMatrix.setUsage(DynamicDrawUsage)
    stars.count = 0
    stars.visible = false
    stars.frustumCulled = false
    stars.matrixAutoUpdate = false
    group.add(stars)
    return { group, cases, items, textures, boardCanvas, boardTex, board, caseMat, title, titleY: title.position.y, stars }
  }, [layout])

  useEffect(() => {
    const draw = () => {
      drawBoard(scene.boardCanvas.getContext('2d'), 512, 256, boards)
      scene.boardTex.needsUpdate = true
    }
    draw()
    // Redraw once the pixel font has loaded (canvas text doesn't wait for it).
    document.fonts?.load(`700 20px ${FONT}`).then(draw).catch(() => {})
  }, [boards, scene])

  useEffect(
    () => () => {
      for (const c of scene.cases) c.mesh.geometry.dispose()
      for (const t of scene.textures) t.dispose()
      scene.caseMat.dispose()
      scene.board.geometry.dispose()
      scene.board.material.dispose()
      scene.group.traverse((o) => o.isSprite && o.material.dispose())
      // Its own instance buffer only: the star model is shared.
      scene.stars.dispose()
    },
    [scene],
  )

  useFrame(() => {
    const t = performance.now() / 1000
    scene.cases.forEach((c, i) => {
      c.mesh.rotation.y = t * 0.8 + i
      c.mesh.position.y = c.baseY + Math.sin(t * 2 + i) * 0.15
    })
    scene.items.forEach((c, i) => {
      c.mesh.rotation.y = t * 1.2 + i
      c.mesh.position.y = c.baseY + Math.sin(t * 1.8 + i) * 0.12
    })
    // The title floats and gently breathes.
    scene.title.position.y = scene.titleY + Math.sin(t * 1.3) * 0.35
    const breathe = 1 + Math.sin(t * 2.6) * 0.025
    scene.title.scale.set(12 * breathe, 3.75 * breathe, 1)

    // Lucky stars: turning and bobbing over the path, popping up when they appear.
    let n = 0
    const nowMs = t * 1000
    for (const s of runtime.stars.values()) {
      if (n >= STARS.max) break
      const age = s.at ? (nowMs - s.at) / 320 : 1
      const pop = age >= 1 ? 1 : Math.max(0, age) * (1 + Math.sin(Math.max(0, age) * Math.PI) * 0.5)
      starDummy.position.set(s.x, s.y + 0.95 + Math.sin(t * 2.4 + s.id) * 0.12, s.z)
      starDummy.rotation.set(0, t * 2.2 + s.id, 0)
      starDummy.scale.setScalar(0.85 * pop)
      starDummy.updateMatrix()
      scene.stars.setMatrixAt(n, starDummy.matrix)
      n += 1
    }
    flushInstances(scene.stars, n)
  })

  return <primitive object={scene.group} />
}
