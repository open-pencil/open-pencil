import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  createMeshPaint,
  uniformMesh,
  withMeshHandle,
  withMeshPointAt,
  withMeshPaints
} from '@open-pencil/scene-graph/mesh'

const WARM = { r: 0.98, g: 0.56, b: 0.45, a: 1 }
const VIOLET = { r: 0.61, g: 0.36, b: 0.9, a: 1 }
const CYAN = { r: 0.3, g: 0.79, b: 0.94, a: 1 }
const YELLOW = { r: 0.98, g: 0.88, b: 0.5, a: 1 }

/**
 * A 200 × 140 rectangle at the origin filled with a 3 × 3 mesh whose centre point is moved up and
 * left and whose right handle is bent, so the snapshot shows curved cells and smooth blending.
 */
export function createMeshScene(graph: SceneGraph, pageId: string) {
  const colors = [
    [WARM, VIOLET, CYAN],
    [WARM, YELLOW, VIOLET],
    [YELLOW, WARM, VIOLET]
  ]
  let mesh = uniformMesh(3, 3, (column, row) => colors[row][column])
  mesh = withMeshPointAt(mesh, 4, { x: 0.35, y: 0.4 })
  mesh = withMeshHandle(mesh, 4, 'right', { x: 0.3, y: -0.2 }, true)
  const { paint, mesh: entry } = createMeshPaint(mesh)
  const node = graph.createNode('RECTANGLE', pageId, {
    name: 'Mesh',
    x: 0,
    y: 0,
    width: 200,
    height: 140,
    fills: [paint]
  })
  graph.updateNode(node.id, { pluginData: withMeshPaints(node, [paint], [entry]) })
  return { nodeId: node.id }
}
