import type { SceneGraph } from '@open-pencil/scene-graph'
import { solid } from '@open-pencil/test-support/paints'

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

/** Far past the widest page the canvas's tiles can hold whole, about half a million units. */
const TOO_LARGE_FOR_TILES = 2_000_000

/** A small frame whose layer reaches far out of it, so only what the frame draws is large. */
export function createOverflowingFrame(graph: SceneGraph, pageId: string): void {
  const frame = graph.createNode('FRAME', pageId, {
    width: 100,
    height: 100,
    clipsContent: false,
    fills: [solid(1, 1, 1)]
  })
  graph.createNode('RECTANGLE', frame.id, {
    width: TOO_LARGE_FOR_TILES,
    height: TOO_LARGE_FOR_TILES,
    fills: [solid(0.25, 0.55, 0.95)]
  })
}

/** A line without a stroke: it has a length on the page and draws nothing. */
export function createUndrawnLayer(graph: SceneGraph, pageId: string): void {
  graph.createNode('LINE', pageId, { width: 400, height: 0, strokes: [], fills: [] })
}
