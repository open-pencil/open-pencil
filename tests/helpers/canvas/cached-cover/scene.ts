import type { SceneGraph } from '@open-pencil/scene-graph'
import { solid } from '@open-pencil/test-support/paints'

import { linearGradient } from '../paints'

/** A page of cards with a gradient band and a thin outline, wider than the cover's aspect. */
export function createCoverPage(graph: SceneGraph, pageId: string) {
  const colors = [solid(0.95, 0.35, 0.3), solid(0.25, 0.55, 0.95), solid(0.2, 0.7, 0.4)]
  colors.forEach((fill, index) => {
    const card = graph.createNode('FRAME', pageId, {
      name: `Card ${index + 1}`,
      x: index * 340,
      width: 300,
      height: 220,
      cornerRadius: 16,
      fills: [solid(1, 1, 1)],
      strokes: [{ ...solid(0.1, 0.1, 0.1), weight: 1, align: 'INSIDE' }]
    })
    graph.createNode('RECTANGLE', card.id, { width: 300, height: 80, fills: [fill] })
  })
  graph.createNode('RECTANGLE', pageId, {
    name: 'Band',
    y: 260,
    width: 980,
    height: 60,
    fills: [
      linearGradient([
        { r: 0.95, g: 0.8, b: 0.2, a: 1 },
        { r: 0.6, g: 0.2, b: 0.8, a: 1 }
      ])
    ]
  })
}
