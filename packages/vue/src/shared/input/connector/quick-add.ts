import { resolveEditorProfile, type Editor } from '@open-pencil/core'
import {
  canQuickAddShape,
  createSceneGeometry,
  hitTestQuickAddHandles,
  quickAddHandles,
  worldToScreen,
  type QuickAddHover
} from '@open-pencil/core/geometry'

import { editsPaintHandles } from '#vue/shared/input/handles/paint'
import type { DragState } from '#vue/shared/input/types'
import { startTyping } from '#vue/shared/input/typing'

import { createConnectorDrag } from './draw'

/** The quick-add handle of the only selected shape that a screen point is near. */
export function resolveQuickAddHover(editor: Editor, sx: number, sy: number): QuickAddHover | null {
  const { state, graph } = editor
  if (state.activeTool !== 'SELECT' || state.selectedIds.size !== 1 || state.nodeEditState)
    return null
  if (!resolveEditorProfile(state).quickAddHandles || editsPaintHandles(editor)) return null
  const [nodeId] = state.selectedIds
  const node = graph.getNode(nodeId)
  if (!node || !canQuickAddShape(graph, node, state.currentPageId)) return null
  // Where an open Motion timeline draws the shape, as its handles are drawn.
  const geometry = createSceneGeometry(graph, state.rotationPreview, editor.motionView())
  const hit = hitTestQuickAddHandles(quickAddHandles(graph, node, state, geometry), {
    x: sx,
    y: sy
  })
  return hit && { nodeId, ...hit }
}

/** The pointer cursor over a selected shape's quick-add handle. */
export function quickAddCursor(editor: Editor, cx: number, cy: number): string | null {
  const screen = worldToScreen(editor.state, { x: cx, y: cy })
  return resolveQuickAddHover(editor, screen.x, screen.y)?.active ? 'pointer' : null
}

/**
 * Starts a connector from a quick-add handle; a click adds its other shape instead, whose label
 * takes typing at once, as in FigJam.
 */
export function tryStartQuickAdd(
  editor: Editor,
  sx: number,
  sy: number,
  setDrag: (drag: DragState) => void
): boolean {
  const hit = resolveQuickAddHover(editor, sx, sy)
  if (!hit?.active || !editor.connectorBeginFromShape(hit.nodeId, hit.side)) return false
  const { x, y } = editor.screenToCanvas(sx, sy)
  const drag = createConnectorDrag(x, y, sx, sy, editor, {})
  const commit = () => {
    const addedId = editor.connectorRelease(drag.x, drag.y, drag.moved, drag.modifiers)
    const added = addedId ? editor.graph.getNode(addedId) : undefined
    if (added) startTyping(editor, added)
  }
  setDrag(Object.assign(drag, { commit }))
  return true
}
