import type { SceneGraph } from '@open-pencil/scene-graph'
import { solid } from '@open-pencil/test-support/paints'

export function scatteredExportLayers(graph: SceneGraph, pageId: string): string[] {
  return [0, 4_200].map(
    (offset, index) =>
      graph.createNode('RECTANGLE', pageId, {
        x: 100 + offset,
        y: 100 + offset,
        width: 80,
        height: 80,
        fills: [solid(1 - index, 0, index)],
        exportSettings: [{ format: 'png', scale: 1 }]
      }).id
  )
}

export function tallExportLayer(graph: SceneGraph, pageId: string): string[] {
  return [
    graph.createNode('RECTANGLE', pageId, {
      x: 100,
      y: 100,
      width: 96,
      height: 960,
      fills: [solid(1, 0, 0)],
      exportSettings: [{ format: 'png', scale: 1 }]
    }).id
  ]
}
