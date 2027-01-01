import type { SceneGraph } from '@open-pencil/scene-graph'
import { solid } from '@open-pencil/test-support/paints'

export function exportArtwork(graph: SceneGraph, pageId: string): string[] {
  return [
    { name: 'Cover', x: 100, width: 40 },
    { name: 'Back', x: 200, width: 60 }
  ].map(
    ({ name, x, width }) =>
      graph.createNode('RECTANGLE', pageId, {
        name,
        x,
        y: 100,
        width,
        height: 40,
        fills: [solid(0.5, 0.5, 0.5)],
        exportSettings: [{ scale: 1, format: 'svg' }]
      }).id
  )
}
