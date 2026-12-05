import {
  generatedFrameKind,
  generatedFrameOwner,
  generatedFrameText
} from '@open-pencil/scene-graph/generated'
import { defaultNodeName } from '@open-pencil/scene-graph/node-defaults'

import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

/**
 * Typing in the text a generated frame is named by, such as a sticky note's body or a shape's
 * label, renames a frame that was never renamed, as FigJam does; emptied, it takes its type's
 * name back. The caller records the text edit; this records the rename beside it.
 */
export function applyGeneratedTextNameEdit(ctx: EditorContext, nodeId: string, text: string): void {
  const node = ctx.graph.getNode(nodeId)
  const frame = node && generatedFrameOwner(ctx.graph, node)
  if (!frame?.autoRename || !generatedFrameKind(frame)?.namedByText) return
  if (generatedFrameText(ctx.graph, frame)?.id !== nodeId) return
  const before = frame.name
  const after = text.trim() === '' ? defaultNodeName(frame.type) : text
  if (before === after) return
  recordEdit(ctx, { label: 'Rename', selection: 'keep' }, () =>
    ctx.graph.updateNode(frame.id, { name: after })
  )
}
