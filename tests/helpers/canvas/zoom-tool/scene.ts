import type { SceneGraph } from '@open-pencil/scene-graph'
import { solid } from '@open-pencil/test-support/paints'

/** One rectangle under the zoom tool's clicks and drags, which must not select it. */
export function createZoomToolScene(graph: SceneGraph, pageId: string) {
  const layer = graph.createNode('RECTANGLE', pageId, {
    name: 'Target',
    x: 100,
    y: 100,
    width: 200,
    height: 100,
    fills: [solid(0.23, 0.51, 0.96)]
  })
  return { layer: layer.id }
}
