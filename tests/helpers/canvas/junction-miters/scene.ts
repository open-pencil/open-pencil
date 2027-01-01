import { exportBounds } from '@open-pencil/core/io/formats/raster'
import type { SceneGraph, Stroke } from '@open-pencil/scene-graph'
import { computeAccurateBounds } from '@open-pencil/scene-graph/geometry'
import { teardrop, triangleAroundASplitEdge } from '@open-pencil/test-support/junction-networks'
import { solid } from '@open-pencil/test-support/paints'

/** World x of a tile edge at device scale 1 and 2, which the tips below cross. */
const TILE_EDGE = 512
const WEIGHT = 20
const TIP_X = TILE_EDGE + 44

const outsideStroke: Stroke = {
  type: 'SOLID',
  color: { r: 0.1, g: 0.1, b: 0.2, a: 1 },
  weight: WEIGHT,
  opacity: 1,
  visible: true,
  align: 'OUTSIDE',
  cap: 'NONE',
  join: 'MITER',
  dashPattern: []
}

/**
 * A filled triangle whose one region turns at junctions and a filled teardrop, both with an outside
 * mitered stroke whose tip, the layer's leftmost vertex, crosses a tile edge to the left. Returns
 * each layer's export bounds and how far left its miter tip reaches: `halfAngle` is half the tip's
 * corner angle.
 */
export function createJunctionMitersScene(
  graph: SceneGraph,
  pageId: string
): { name: string; tipX: number; boundsMinX: number }[] {
  const layers = [
    {
      name: 'Split edge triangle',
      network: triangleAroundASplitEdge,
      halfAngle: Math.atan(30 / 100)
    },
    { name: 'Teardrop', network: teardrop, halfAngle: Math.atan(40 / 100) }
  ]
  return layers.map(({ name, network, halfAngle }, row) => {
    const box = computeAccurateBounds(network)
    const vertices = network.vertices.map(({ x, y }) => ({ x: x - box.x, y: y - box.y }))
    const node = graph.createNode('VECTOR', pageId, {
      name,
      x: TIP_X,
      y: 120 + row * 200,
      width: box.width,
      height: box.height,
      vectorNetwork: { ...network, vertices },
      fills: [solid(0.96, 0.35, 0.35)],
      strokes: [outsideStroke],
      strokeMiterLimit: 4
    })
    const bounds = exportBounds(graph, [node.id])
    if (!bounds) {
      throw new Error(`${name} draws nothing`)
    }
    return { name, tipX: TIP_X - WEIGHT / Math.sin(halfAngle), boundsMinX: bounds.minX }
  })
}
