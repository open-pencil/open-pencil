import { canvasRootId } from '@open-pencil/core'
import { createSceneGeometry } from '@open-pencil/core/geometry'
import { cycleSafeParent } from '@open-pencil/scene-graph/instances'

import type { EditorStore } from '@/app/editor/session'

/**
 * Where an inserted instance of `componentId` goes: centred in the viewport, inside the container
 * the user entered unless that would nest the component, or the `nested` components it brings
 * along, in itself.
 */
export function instancePlacement(
  editor: EditorStore,
  componentId: string,
  nested: readonly string[] = []
) {
  const component = editor.graph.getNode(componentId)
  const parentId = cycleSafeParent(
    editor.graph,
    editor.state.enteredContainerId ?? canvasRootId(editor.graph, editor.state),
    [componentId, ...nested]
  )
  const viewportCenter = editor.viewportCanvasCenter()
  const center = editor.screenToCanvas(viewportCenter.x, viewportCenter.y)
  // A rotated or flipped container has its own axes, so the centre is read in them.
  const parent = editor.graph.getNode(parentId)
  const local =
    parent && parentId !== editor.state.currentPageId
      ? (createSceneGeometry(editor.graph).toLocal(parent, center) ?? center)
      : center
  return {
    parentId,
    x: local.x - (component?.width ?? 0) / 2,
    y: local.y - (component?.height ?? 0) / 2
  }
}
