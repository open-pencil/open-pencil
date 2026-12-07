import { exportBounds } from '@open-pencil/core/io/formats/raster'
import type { SceneGraph, Stroke, VectorNetwork } from '@open-pencil/scene-graph'
import { computeAccurateBounds } from '@open-pencil/scene-graph/geometry'

import { solid } from '../paints'

/** World x of a tile edge at device scale 1 and 2, which the tips below cross. */
const TILE_EDGE = 512
const WEIGHT = 20
const TIP_X = TILE_EDGE + 44
const ZERO = { x: 0, y: 0 }

const line = (start: number, end: number) => ({
  start,
  end,
  tangentStart: ZERO,
  tangentEnd: ZERO
})

/** A triangle whose right edge a segment from its tip splits, all of it one region. */
function splitEdgeTriangle(): VectorNetwork {
  return {
    vertices: [
      { x: 0, y: 30 },
      { x: 100, y: 0 },
      { x: 100, y: 60 },
      { x: 100, y: 30 }
    ],
    segments: [line(0, 1), line(1, 3), line(3, 2), line(2, 0), line(0, 3)],
    regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] }]
  }
}

/** One curve from its vertex back to it, a teardrop pointing left. */
function teardrop(): VectorNetwork {
  return {
    vertices: [{ x: 0, y: 30 }],
    segments: [
      { start: 0, end: 0, tangentStart: { x: 100, y: -40 }, tangentEnd: { x: 100, y: 40 } }
    ],
    regions: [{ windingRule: 'NONZERO', loops: [[0]] }]
  }
}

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
    { name: 'Split edge triangle', network: splitEdgeTriangle(), halfAngle: Math.atan(30 / 100) },
    { name: 'Teardrop', network: teardrop(), halfAngle: Math.atan(40 / 100) }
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
