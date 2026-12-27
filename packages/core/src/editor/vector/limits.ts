import type { SceneGraph } from '@open-pencil/scene-graph'
import { slotScope } from '@open-pencil/scene-graph/slots'

import { getNodeEditCapability } from '#core/editor/capabilities'
import { resolveEditorProfile } from '#core/editor/views'
import type { EditorProfileInputs } from '#core/editor/views'

/**
 * Whether a layer's path can be edited at all, by opening it or continuing it with the pen: a
 * vector with a network, outside an instance, which draws its component's path, and not a
 * library's own layer, which changes in the library rather than in a document that uses it.
 */
export function pathEditable(graph: SceneGraph, nodeId: string): boolean {
  const node = graph.getNode(nodeId)
  if (node?.type !== 'VECTOR' || !node.vectorNetwork) return false
  if (node.parentId && slotScope(graph, node.parentId).kind === 'locked') return false
  return getNodeEditCapability(graph, nodeId).editable
}

/**
 * Whether only a path's handles may change: its points keep their places and connections, so
 * nothing adds, removes, moves, joins, breaks, or aligns them, and the pen does not continue it.
 */
export function editsHandlesOnly(state: EditorProfileInputs): boolean {
  return resolveEditorProfile(state).pathEdits === 'handles'
}
