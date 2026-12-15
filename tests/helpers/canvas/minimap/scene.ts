import type { SceneGraph } from '@open-pencil/scene-graph'

import { solid } from '../paints'

/** A phone screen's size, and the gap between screens in the row. */
export const SCREEN = { width: 390, height: 800, gap: 110, count: 6 }

/** A row of phone screens, each with a blue header; returns their ids, left to right. */
export function createScreenRow(graph: SceneGraph, pageId: string): string[] {
  return Array.from({ length: SCREEN.count }, (_, index) => {
    const screen = graph.createNode('FRAME', pageId, {
      name: `Screen ${index + 1}`,
      x: index * (SCREEN.width + SCREEN.gap),
      width: SCREEN.width,
      height: SCREEN.height,
      fills: [solid(1, 1, 1)]
    })
    graph.createNode('RECTANGLE', screen.id, {
      width: SCREEN.width,
      height: 120,
      fills: [solid(0.25, 0.55, 0.95)]
    })
    return screen.id
  })
}
