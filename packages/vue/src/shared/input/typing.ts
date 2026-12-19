import type { Editor } from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'
import { generatedFrameText } from '@open-pencil/scene-graph/generated'

/** A new text, or a new shape's label, takes typing at once, as in FigJam. */
export function startTyping(editor: Editor, node: SceneNode) {
  const typed = node.type === 'TEXT' ? node : generatedFrameText(editor.graph, node)
  if (typed) editor.startTextEditing(typed.id)
}
