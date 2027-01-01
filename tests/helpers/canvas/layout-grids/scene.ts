import type { SceneGraph } from '@open-pencil/scene-graph'
import { solid } from '@open-pencil/test-support/paints'

/** A flipped grid extends outside a rotated card, over its opaque child and a later sibling. */
export function clippedGrid(graph: SceneGraph, pageId: string): void {
  const card = graph.createNode('FRAME', pageId, {
    name: 'Card',
    x: 70,
    y: 58,
    width: 130,
    height: 90,
    rotation: 15,
    cornerRadius: 16,
    clipsContent: true,
    fills: [solid(1, 1, 1)]
  })
  const grid = graph.createNode('FRAME', card.id, {
    x: -18,
    y: 10,
    width: 162,
    height: 100,
    flipX: true,
    fills: [],
    layoutGrids: [
      {
        pattern: 'COLUMNS',
        alignment: 'MIN',
        sectionSize: 13,
        gutterSize: 9,
        offset: 4,
        count: 8,
        color: { r: 1, g: 0, b: 0, a: 0.6 }
      }
    ]
  })
  graph.createNode('RECTANGLE', grid.id, {
    x: 30,
    y: 28,
    width: 48,
    height: 36,
    fills: [solid(0, 0, 1)]
  })
  graph.createNode('ELLIPSE', pageId, {
    x: 57,
    y: 85,
    width: 54,
    height: 54,
    fills: [solid(0, 0.65, 0.2)]
  })
}
