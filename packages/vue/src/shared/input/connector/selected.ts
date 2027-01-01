import type { Editor } from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'

/** The connector that is the whole selection and is not locked, whose handles are drawn. */
export function onlySelectedConnector(editor: Editor): SceneNode | null {
  const { selectedIds } = editor.state
  if (selectedIds.size !== 1) return null
  const [id] = selectedIds
  const connector = editor.graph.getNode(id)
  return connector?.type === 'CONNECTOR' && !connector.locked ? connector : null
}
