import type { SceneGraph } from '@open-pencil/scene-graph'
import { solid } from '@open-pencil/test-support/paints'

const SQUARE = 80
const OVERLAP = 30
const COLORS = [solid(0.9, 0.2, 0.2), solid(0.2, 0.7, 0.3), solid(0.2, 0.4, 0.9)]

/**
 * Two auto layout rows of three squares that a negative gap overlaps, red first: the top row
 * stacks its first layer on top, the bottom row its last, as auto layout does by default.
 */
export function createStackingScene(graph: SceneGraph, pageId: string): void {
  for (const [row, firstOnTop] of [true, false].entries()) {
    const frame = graph.createNode('FRAME', pageId, {
      name: firstOnTop ? 'first on top' : 'last on top',
      x: 60,
      y: 60 + row * 140,
      width: SQUARE * 3 - OVERLAP * 2,
      height: SQUARE,
      layoutMode: 'HORIZONTAL',
      itemSpacing: -OVERLAP,
      itemReverseZIndex: firstOnTop,
      fills: []
    })
    for (const [index, fill] of COLORS.entries()) {
      graph.createNode('RECTANGLE', frame.id, {
        name: `square ${index + 1}`,
        x: index * (SQUARE - OVERLAP),
        width: SQUARE,
        height: SQUARE,
        cornerRadius: 12,
        fills: [fill]
      })
    }
  }
}
