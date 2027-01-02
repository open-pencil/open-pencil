import type { SceneGraph } from '@open-pencil/scene-graph'
import { solid } from '@open-pencil/test-support/paints'

const FRAMES = [
  { x: 60, width: 200, fill: solid(0.9, 0.2, 0.2) },
  { x: 290, width: 300, fill: solid(0.2, 0.7, 0.3) },
  { x: 620, width: 180, fill: solid(0.2, 0.4, 0.9) }
]
const DOT = solid(1, 1, 1)
const DOTS = 15
const COLUMNS = 5

/**
 * Three frames of fifteen dots each: small enough for each to be drawn whole on its own, and
 * together too many layers for a group of them to be. Returns the frames' IDs.
 */
export function createFramesToGroup(graph: SceneGraph, pageId: string): string[] {
  return FRAMES.map(({ x, width, fill }, index) => {
    const frame = graph.createNode('FRAME', pageId, {
      name: `frame ${index + 1}`,
      x,
      y: 60,
      width,
      height: 200,
      fills: [fill]
    })
    for (let dot = 0; dot < DOTS; dot++) {
      graph.createNode('RECTANGLE', frame.id, {
        name: `dot ${dot + 1}`,
        x: 20 + (dot % COLUMNS) * 28,
        y: 20 + Math.floor(dot / COLUMNS) * 28,
        width: 20,
        height: 20,
        fills: [DOT]
      })
    }
    return frame.id
  })
}
