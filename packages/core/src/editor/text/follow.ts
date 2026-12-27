import { applyBoundTextEdit } from '#core/editor/components/authoring/text-edit'
import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

import { generatedTextRename } from './name'

/**
 * What follows new text in a layer, in the undo step open now: text a variable decided lets go of
 * the variable and text a property drives becomes the property's value, as in Figma, and a
 * generated frame named by the text is renamed.
 */
export function followTextChange(
  ctx: EditorContext,
  nodeId: string,
  text: string,
  unbindVariable: (nodeId: string, field: string) => void
): void {
  const node = ctx.graph.getNode(nodeId)
  if (node && 'text' in node.boundVariables) unbindVariable(nodeId, 'text')
  applyBoundTextEdit(ctx, nodeId, text)
  const rename = generatedTextRename(ctx.graph, nodeId, text)
  if (!rename) return
  recordEdit(ctx, { label: 'Rename', selection: 'keep' }, () =>
    ctx.graph.updateNode(rename.frameId, { name: rename.name })
  )
}
