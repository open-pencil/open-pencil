import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  generatedFrameKind,
  generatedFrameOwner,
  generatedFrameText
} from '@open-pencil/scene-graph/generated'
import { defaultNodeName } from '@open-pencil/scene-graph/node-defaults'

/**
 * Typing in the text a generated frame is named by, such as a sticky note's body or a shape's
 * label, renames a frame that was never renamed, as FigJam does; emptied, it takes its type's
 * name back. The frame and the name it takes after `nodeId` holds `text`, or null when the edit
 * renames nothing; the caller records the rename beside the text edit.
 */
export function generatedTextRename(
  graph: SceneGraph,
  nodeId: string,
  text: string
): { frameId: string; name: string } | null {
  const node = graph.getNode(nodeId)
  const frame = node && generatedFrameOwner(graph, node)
  if (!frame?.autoRename || !generatedFrameKind(frame)?.namedByText) return null
  if (generatedFrameText(graph, frame)?.id !== nodeId) return null
  const name = text.trim() === '' ? defaultNodeName(frame.type) : text
  return frame.name === name ? null : { frameId: frame.id, name }
}
