import { canvasRootId } from '@open-pencil/core'
import { cycleSafeParent } from '@open-pencil/scene-graph/instances'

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
  const parentOffset =
    parentId === editor.state.currentPageId
      ? { x: 0, y: 0 }
      : editor.graph.getAbsolutePosition(parentId)
  return {
    parentId,
    x: center.x - parentOffset.x - (component?.width ?? 0) / 2,
    y: center.y - parentOffset.y - (component?.height ?? 0) / 2
  }
}
