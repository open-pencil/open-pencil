import type { SceneGraph } from '@open-pencil/scene-graph'
import { straightNetwork } from '@open-pencil/scene-graph/vector-network'
import { solid } from '@open-pencil/test-support/paints'

/** Solid and dashed translucent paths whose two ends take different caps. */
export function createPathEndCapsScene(graph: SceneGraph, pageId: string) {
  const ends = [
    ['ROUND', 'SQUARE'],
    ['NONE', 'ROUND'],
    ['SQUARE', 'ARROW_EQUILATERAL']
  ] as const
  for (const [column, [start, end]] of ends.entries()) {
    for (const [row, dashPattern] of [[], [18, 12]].entries()) {
      const vectorNetwork = straightNetwork({ x: 0, y: 0 }, { x: 120, y: 40 })
      vectorNetwork.vertices[0].strokeCap = start
      vectorNetwork.vertices[1].strokeCap = end
      graph.createNode('VECTOR', pageId, {
        name: `${start} to ${end}`,
        x: 92 + column * 190,
        y: 72 + row * 120,
        width: 120,
        height: 41,
        vectorNetwork,
        strokes: [{ ...solid(0.23, 0.51, 0.96, 0.5), weight: 20, align: 'CENTER', dashPattern }]
      })
    }
  }
}
