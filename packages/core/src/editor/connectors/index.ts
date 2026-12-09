import type { NodeActions } from '#core/editor/nodes/actions'
import type { EditorContext } from '#core/editor/types'

import { createConnectorDrawActions, createConnectorEndpointActions } from './draw'
import { createConnectorLineActions } from './line'
import { createConnectorRouting } from './routing'
import { createConnectorStyleActions } from './style'

/**
 * Connectors in the editor: routing them as the layers they attach to change, drawing them,
 * dragging their ends and segments, and their styles.
 */
export function createConnectorActions(
  ctx: EditorContext,
  nodes: NodeActions,
  deleteNodes: (nodeIds: Iterable<string>) => void
) {
  createConnectorRouting(ctx)
  return {
    ...createConnectorDrawActions(ctx),
    ...createConnectorEndpointActions(ctx, nodes.beginNodePreview, deleteNodes),
    ...createConnectorLineActions(ctx, nodes.beginNodePreview),
    ...createConnectorStyleActions(ctx, nodes)
  }
}
