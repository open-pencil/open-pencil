import { ISOMETRIC_FACES } from '@open-pencil/core/geometry'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { solid } from '@open-pencil/test-support/paints'

const SIZE = 160
const CENTER = { x: 260, y: 300 }

/** An isometric cube's three faces, each turned and leaned about its own middle. */
function createCube(graph: SceneGraph, pageId: string) {
  const rise = (SIZE * Math.sqrt(3)) / 2
  const faces = [
    { face: 'top', x: 0, y: -SIZE / 2, fill: solid(0.55, 0.75, 1) },
    { face: 'left', x: -rise / 2, y: SIZE / 4, fill: solid(0.2, 0.45, 0.9) },
    { face: 'right', x: rise / 2, y: SIZE / 4, fill: solid(0.1, 0.25, 0.6) }
  ] as const
  for (const { face, x, y, fill } of faces) {
    graph.createNode('RECTANGLE', pageId, {
      ...ISOMETRIC_FACES[face],
      x: CENTER.x + x - SIZE / 2,
      y: CENTER.y + y - SIZE / 2,
      width: SIZE,
      height: SIZE,
      fills: [fill]
    })
  }
}

/** The cube, beside a skewed frame that clips one layer and holds another that leans itself. */
export function createSkewedLayers(graph: SceneGraph, pageId: string) {
  createCube(graph, pageId)
  const frame = graph.createNode('FRAME', pageId, {
    x: 520,
    y: 180,
    width: 240,
    height: 160,
    skew: -20,
    clipsContent: true,
    fills: [solid(0.95, 0.95, 0.95)]
  })
  graph.createNode('ELLIPSE', frame.id, {
    x: 160,
    y: 90,
    width: 140,
    height: 140,
    fills: [solid(0.9, 0.3, 0.2)]
  })
  graph.createNode('RECTANGLE', frame.id, {
    x: 24,
    y: 24,
    width: 80,
    height: 60,
    rotation: 15,
    skew: 25,
    cornerRadius: 12,
    fills: [solid(0.1, 0.65, 0.35)]
  })
}
