/**
 * Hands an instanced pool's first `n` instances to the GPU, once a frame after writing
 * them: only those `n` are uploaded (setting `instanceMatrix.needsUpdate` alone re-sends
 * every slot of the pool, used or not), and an empty pool is hidden instead - no upload and
 * no draw call at all. (Hidden pools still get their shaders compiled ahead by the
 * warm-up, so showing one later doesn't stall.)
 */
export function flushInstances(mesh, n) {
  mesh.count = n
  mesh.visible = n > 0
  if (n === 0) return
  for (const attr of [mesh.instanceMatrix, mesh.instanceColor]) {
    if (!attr) continue
    attr.clearUpdateRanges()
    attr.addUpdateRange(0, n * attr.itemSize)
    attr.needsUpdate = true
  }
}
