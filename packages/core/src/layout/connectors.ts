import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  connectorRoute,
  connectorSublayers,
  layoutConnector
} from '@open-pencil/scene-graph/connectors'

import { sizeAutoResizingText } from './text/auto-resize'

/**
 * Routes each connector that has no route yet, as one read from a file that saved none, once its
 * label is measured, as FigJam routes such a connector when it opens. A saved route is kept,
 * unless it is an elbow's that runs through a layer it now goes around, as FigJam would not.
 */
export function routeShownConnectors(graph: SceneGraph, rootId: string): void {
  for (const { node } of graph.flattenTree(rootId)) {
    if (node.type !== 'CONNECTOR') continue
    const line = connectorSublayers(graph, node)?.line
    if (!line) continue
    const saved = (line.vectorNetwork?.vertices.length ?? 0) > 0
    if (saved && !connectorRoute(graph, node)?.around) continue
    sizeAutoResizingText(graph, node.id)
    layoutConnector(graph, node)
  }
}
