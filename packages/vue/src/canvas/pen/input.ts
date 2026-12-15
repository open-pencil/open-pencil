import type { Ref } from 'vue'

import type { Editor } from '@open-pencil/core'
import { PEN_CLOSE_MIN_POINTS, PEN_CLOSE_THRESHOLD } from '@open-pencil/core/constants'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { createPenDrag, handlePenDragMove } from '#vue/canvas/pen/drag'
import { placePenPoint } from '#vue/canvas/pen/place'
import { PEN_CURSOR } from '#vue/editor/tool-cursor'
import { findDrawParent } from '#vue/shared/input/drop-target'
import type { DragState } from '#vue/shared/input/types'
import { handlePenNodeEditDown } from '#vue/shared/input/vector'

type SetDrag = (drag: DragState) => void

/** Whether a canvas point lies within the close threshold, in screen pixels, of a path's point. */
function nearVertex(cx: number, cy: number, vertex: Vector, editor: Editor) {
  const zoom = editor.renderer?.zoom ?? 1
  return Math.hypot(cx - vertex.x, cy - vertex.y) < PEN_CLOSE_THRESHOLD / zoom
}

/**
 * The vertices the pen's next point lines up with, which in Figma are only the path's own: the
 * path being drawn with the one it continues, or the path being edited before the pen picks it up;
 * and the points the host adds (`setSnapTargets`).
 */
function penSnapVertices(editor: Editor): readonly Vector[] {
  const host = editor.state.snapTargets.points
  const penState = editor.state.penState
  if (!penState) return [...(editor.state.nodeEditState?.vertices ?? []), ...host]
  const resumed = penState.resumedPath?.network.vertices ?? []
  return [...resumed, ...penState.vertices, ...host]
}

export function startPenInput(
  e: Pick<MouseEvent, 'altKey' | 'shiftKey'>,
  cx: number,
  cy: number,
  editor: Editor,
  setDrag: SetDrag,
  cursorOverride: Ref<string | null>
): boolean {
  editor.state.penCursorX = null
  editor.state.penCursorY = null

  const { point } = placePenPoint({ x: cx, y: cy }, penSnapVertices(editor), editor, e.shiftKey)
  editor.setSnapGuides([])
  if (editor.state.nodeEditState) {
    handlePenNodeEditDown(e, cx, cy, editor, point)
    return true
  }

  // The editor decides what the press does and tells the host, which may refuse it.
  const press = { x: cx, y: cy }
  // A new path goes into the frame under its first point, as other drawn layers do.
  const parentId = editor.state.penState
    ? undefined
    : findDrawParent(point.x, point.y, 'VECTOR', editor)
  const pressed = editor.penPress(press, point, parentId)
  if (!pressed) return true
  setDrag(createPenDrag(pressed.anchor, press, pressed.incoming))
  cursorOverride.value = PEN_CURSOR
  return true
}

export function updatePenHover(cx: number, cy: number, editor: Editor, shift = false): boolean {
  if (editor.state.activeTool !== 'PEN') return false
  if (!editor.state.penState && !editor.state.nodeEditState) return false
  const snap = placePenPoint({ x: cx, y: cy }, penSnapVertices(editor), editor, shift)
  editor.setSnapGuides(snap.guides)
  if (!editor.state.penState) return true
  editor.state.penCursorX = snap.point.x
  editor.state.penCursorY = snap.point.y

  const first = editor.state.penState.vertices[0]
  if (editor.state.penState.vertices.length >= PEN_CLOSE_MIN_POINTS) {
    editor.penSetClosingToFirst(nearVertex(cx, cy, first, editor))
  }
  editor.requestRepaint()
  return true
}

export { handlePenDragMove }
