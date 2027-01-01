import type { SceneNode, VectorNetwork } from '@open-pencil/scene-graph'

/** Whether a layer is a path that does not close, whose strokes centre on it whatever their alignment. */
export function isOpenVector(node: Pick<SceneNode, 'type' | 'vectorNetwork'>): boolean {
  return (
    node.type === 'VECTOR' && node.vectorNetwork !== null && isOpenVectorNetwork(node.vectorNetwork)
  )
}

export function isOpenVectorNetwork(network: VectorNetwork): boolean {
  if (network.regions.length > 0) {
    return false
  }
  const segmentEnds = new Uint16Array(network.vertices.length)
  for (const segment of network.segments) {
    segmentEnds[segment.start]++
    segmentEnds[segment.end]++
  }
  return segmentEnds.some((count) => count === 1)
}
