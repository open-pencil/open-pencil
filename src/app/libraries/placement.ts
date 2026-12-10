import { canvasRootId } from '@open-pencil/core'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import { cycleSafeParent } from '@open-pencil/scene-graph/instances'
import Matrix from '@open-pencil/scene-graph/matrix'

import type { EditorStore } from '@/app/editor/session'

/**
 * Where an inserted instance of `componentId` goes: centred in the viewport, inside the container
 * the user entered unless that would nest the component in itself.
 */
export function instancePlacement(editor: EditorStore, componentId: string) {
  const component = editor.graph.getNode(componentId)
  const parentId = cycleSafeParent(
    editor.graph,
    editor.state.enteredContainerId ?? canvasRootId(editor.graph, editor.state),
    [componentId]
  )
  const viewportCenter = editor.viewportCanvasCenter()
  const center = editor.screenToCanvas(viewportCenter.x, viewportCenter.y)
  // A rotated or flipped container has its own axes, so the centre is read in them.
  const parent = editor.graph.getNode(parentId)
  const inverse =
    parent && parentId !== editor.state.currentPageId
      ? Matrix.invert(getWorldMatrix(parent, editor.graph))
      : null
  const local = inverse ? Matrix.mapPoint(inverse, center) : center
  return {
    parentId,
    x: local.x - (component?.width ?? 0) / 2,
    y: local.y - (component?.height ?? 0) / 2
  }
}
