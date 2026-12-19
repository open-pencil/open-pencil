import { resolveEditorProfile, type Editor } from '@open-pencil/core'
import {
  canQuickAddShape,
  QUICK_ADD_HANDLE,
  quickAddHandles,
  worldToScreen
} from '@open-pencil/core/geometry'

import type { DragState } from '#vue/shared/input/types'

import { createConnectorDrag } from './draw'

function quickAddHandleAt(editor: Editor, sx: number, sy: number) {
  const { state, graph } = editor
  if (!resolveEditorProfile(state).quickAddHandles || state.selectedIds.size !== 1) return null
  const [id] = state.selectedIds
  const node = graph.getNode(id)
  if (!node || !canQuickAddShape(graph, node, state.currentPageId)) return null
  const hit = quickAddHandles(graph, node, state).find(
    ({ point }) => Math.hypot(point.x - sx, point.y - sy) <= QUICK_ADD_HANDLE.hitRadius
  )
  return hit ? { id, side: hit.side } : null
}

/** The pointer cursor over a selected shape's quick-add handle. */
export function quickAddCursor(editor: Editor, cx: number, cy: number): string | null {
  const screen = worldToScreen(editor.state, { x: cx, y: cy })
  return quickAddHandleAt(editor, screen.x, screen.y) ? 'pointer' : null
}

/** Starts a connector from a quick-add handle; a click creates its other shape. */
export function tryStartQuickAdd(
  editor: Editor,
  sx: number,
  sy: number,
  setDrag: (drag: DragState) => void
): boolean {
  const hit = quickAddHandleAt(editor, sx, sy)
  if (!hit || !editor.connectorBeginFromShape(hit.id, hit.side)) return false
  const { x, y } = editor.screenToCanvas(sx, sy)
  setDrag(createConnectorDrag(x, y, sx, sy, editor, {}))
  return true
}
