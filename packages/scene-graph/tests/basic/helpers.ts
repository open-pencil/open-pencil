import type { SceneGraph } from '@open-pencil/scene-graph'
import { firstPageId, SOLID_FILL } from '@open-pencil/test-support/scene'

export function rect(graph: SceneGraph, name: string, x = 0, y = 0, w = 50, h = 50) {
  return graph.createNode('RECTANGLE', firstPageId(graph), {
    name,
    x,
    y,
    width: w,
    height: h,
    fills: [SOLID_FILL]
  }).id
}
