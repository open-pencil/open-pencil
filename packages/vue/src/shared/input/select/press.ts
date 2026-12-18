import {
  canvasRootId,
  editedBlurRamp,
  hasShaderHandles,
  editedGradient,
  editedMesh,
  resolveEditorProfile,
  type Editor
} from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'

import { tryStartBlurRampDrag } from '#vue/shared/input/blur-ramp'
import { tryStartConnectorEndDrag } from '#vue/shared/input/connector/end'
import { tryStartConnectorLineDrag } from '#vue/shared/input/connector/line'
import { tryStartQuickAdd } from '#vue/shared/input/connector/quick-add'
import { tryStartGradientDrag } from '#vue/shared/input/gradient'
import { tryStartLineEndDrag } from '#vue/shared/input/line/end'
import { tryStartMeshDrag } from '#vue/shared/input/mesh'
import { drawnGrip, restingPoint } from '#vue/shared/input/motion'
import { tryStartSelectionResize } from '#vue/shared/input/resize/selection'
import { tryStartResize } from '#vue/shared/input/resize/start'
import { tryStartScale } from '#vue/shared/input/scale'
import { hitTestLabel, resolveHit, tinySelectionAt } from '#vue/shared/input/select/hit'
import {
  createSelectionMoveDrag,
  pressedSelectedLayer,
  pressSelects,
  selectionIsLocked
} from '#vue/shared/input/select/move'
import { tryStartShaderDrag } from '#vue/shared/input/shader'
import { tryStartShapeHandleDrag } from '#vue/shared/input/shape-handles'
import { createSlidesDrag, selectionIsSlides } from '#vue/shared/input/slides/drag'
import { tryStartStickyScale } from '#vue/shared/input/sticky/scale'
import type { DragState } from '#vue/shared/input/types'
import { handleNodeEditDown } from '#vue/shared/input/vector'

export interface HitTestFns {
  hitTestLayer: (cx: number, cy: number, deep: boolean) => SceneNode | null
  hitTestSectionTitle: (cx: number, cy: number) => SceneNode | null
  hitTestComponentLabel: (cx: number, cy: number) => SceneNode | null
  hitTestFrameTitle: (cx: number, cy: number) => SceneNode | null
}

/**
 * A press on nothing: leaves any entered container, clears the selection, and starts a marquee in
 * the open frame or section under the press. Without a drag it selects that section only when
 * nothing was selected; with a selection it only deselects, as in Figma.
 */
function startMarquee(cx: number, cy: number, editor: Editor, setDrag: (d: DragState) => void) {
  const selectsSection = editor.state.selectedIds.size === 0
  editor.exitContainers()
  editor.clearSelection()
  const container = editor.graph.hitTestOpenContainer(
    cx,
    cy,
    canvasRootId(editor.graph, editor.state)
  )
  setDrag({ type: 'marquee', startX: cx, startY: cy, containerId: container?.id, selectsSection })
}

/**
 * Starts dragging a gradient or mesh handle, or else the selection's corner radius, resize, or rotation
 * handles. A layer's label takes the press before rotation but after resizing, as in Figma; a
 * read-only document has no handles.
 */
function tryStartHandleDrag(
  cx: number,
  cy: number,
  sx: number,
  sy: number,
  altKey: boolean,
  editor: Editor,
  fns: HitTestFns,
  tryStartRotation: (cx: number, cy: number) => boolean,
  setDrag: (d: DragState) => void
): boolean {
  if (resolveEditorProfile(editor.state).layerEdits !== 'all') return false
  if (tryStartGradientDrag(editor, sx, sy, setDrag)) return true
  if (tryStartBlurRampDrag(editor, sx, sy, setDrag)) return true
  if (tryStartMeshDrag(editor, sx, sy, setDrag)) return true
  if (tryStartShaderDrag(editor, sx, sy, setDrag)) return true
  // An open gradient's, mesh's, blur's, or shader's handles replace the layer's selection handles,
  // which then do not respond.
  if (editedGradient(editor.graph, editor.state.gradientEdit)) return false
  if (editedMesh(editor.graph, editor.state.meshEdit)) return false
  if (editedBlurRamp(editor.graph, editor.state.blurRampEdit)) return false
  if (hasShaderHandles(editor.graph, editor.state.shaderEdit)) return false
  if (tryStartQuickAdd(editor, sx, sy, setDrag)) return true
  if (tryStartShapeHandleDrag(editor, sx, sy, altKey, setDrag)) return true
  if (tryStartConnectorEndDrag(editor, sx, sy, setDrag)) return true
  if (tryStartConnectorLineDrag(editor, cx, cy, sx, sy, setDrag)) return true
  if (tryStartLineEndDrag(editor, cx, cy, setDrag)) return true
  const scaleDrag = tryStartStickyScale(cx, cy, editor)
  if (scaleDrag) {
    setDrag(scaleDrag)
    return true
  }
  // A multi-selection resizes from its bounds' handles, the only ones it draws.
  if (editor.state.selectedIds.size > 1) {
    const resizeDrag = tryStartSelectionResize(cx, cy, editor)
    if (resizeDrag) {
      setDrag(resizeDrag)
      return true
    }
    return !hitTestLabel(cx, cy, fns) && tryStartRotation(cx, cy)
  }
  return tryStartLayerTransform(cx, cy, editor, fns, tryStartRotation, setDrag)
}

/**
 * Starts resizing or turning the one selected layer from a handle. On an open Motion timeline
 * the handles are drawn where the timeline moves the layer, so the press is read where the layer
 * rests, and the layer's motion is held while the drag runs, to key what it ends as.
 */
function tryStartLayerTransform(
  cx: number,
  cy: number,
  editor: Editor,
  fns: HitTestFns,
  tryStartRotation: (cx: number, cy: number) => boolean,
  setDrag: (d: DragState) => void
): boolean {
  const [id] = [...editor.state.selectedIds]
  if (!id) return false
  const at = restingPoint(editor, id, { x: cx, y: cy })
  const grip = drawnGrip(editor, id, { x: cx, y: cy })
  const resizeDrag = tryStartResize(at.x, at.y, editor)
  if (resizeDrag) {
    editor.holdLayerMotion(resizeDrag.nodeId, grip)
    setDrag(resizeDrag)
    return true
  }
  if (hitTestLabel(cx, cy, fns) || !tryStartRotation(at.x, at.y)) return false
  editor.holdLayerMotion(id, grip)
  return true
}

/**
 * Shift adds to the selection; a plain press selects the layer when the press selects it and
 * enters the container it was reached through, so Escape, pasting, and the marquee follow it.
 */
function selectOnPress(hit: SceneNode, shiftKey: boolean, selects: boolean, editor: Editor) {
  if (shiftKey) {
    editor.select([hit.id], true)
    return
  }
  if (!selects) return
  if (!editor.state.selectedIds.has(hit.id)) editor.select([hit.id])
  editor.enterContainerOf(hit.id)
}

export function handleSelectDown(
  e: MouseEvent,
  cx: number,
  cy: number,
  sx: number,
  sy: number,
  editor: Editor,
  fns: HitTestFns,
  tryStartRotation: (cx: number, cy: number) => boolean,
  handleTextEditClick: (cx: number, cy: number, shiftKey: boolean) => boolean,
  setDrag: (d: DragState) => void
) {
  // Node edit mode intercept
  if (editor.getNodeEditState()) {
    handleNodeEditDown(e, cx, cy, editor, setDrag)
    return
  }

  if (editor.state.editingTextId && handleTextEditClick(cx, cy, e.shiftKey)) return

  if (editor.state.editingTextId) editor.commitTextEdit()

  if (tryStartHandleDrag(cx, cy, sx, sy, e.altKey, editor, fns, tryStartRotation, setDrag)) return
  pressLayers(e, cx, cy, sx, sy, editor, fns, setDrag)
}

/**
 * A press that took no handle: on a layer it selects and drags the selection, on nothing it starts
 * a marquee.
 */
function pressLayers(
  e: MouseEvent,
  cx: number,
  cy: number,
  sx: number,
  sy: number,
  editor: Editor,
  fns: HitTestFns,
  setDrag: (d: DragState) => void
) {
  const deep = e.metaKey || e.ctrlKey
  const hit = tinySelectionAt(cx, cy, editor) ?? resolveHit(cx, cy, fns, deep)
  if (!hit) {
    startMarquee(cx, cy, editor, setDrag)
    return
  }

  const selects = pressSelects(hit, cx, cy, editor, deep)
  const shiftPressedSelectedId = e.shiftKey
    ? pressedSelectedLayer(hit, selects, cx, cy, editor)
    : undefined
  if (!shiftPressedSelectedId) {
    selectOnPress(hit, e.shiftKey, selects, editor)
  }

  const layerEdits = resolveEditorProfile(editor.state).layerEdits
  const nothingMoves = layerEdits === 'none' || selectionIsLocked(editor)
  if (nothingMoves) {
    if (shiftPressedSelectedId) {
      editor.select([shiftPressedSelectedId], true)
    }
    return
  }

  // Slides keep the deck's layout, so dragging them picks a new place in it.
  if (selectionIsSlides(editor)) {
    setDrag(createSlidesDrag(editor, sx, sy, shiftPressedSelectedId))
    return
  }

  // A press inside the selection drags it; its layers are a double-click or ⌘-click away, as in Figma.
  // Where layers only move, Alt copies nothing and layers stay in their parents.
  const drag = createSelectionMoveDrag(cx, cy, sx, sy, editor, e.altKey && layerEdits === 'all')
  drag.clickDeselectsId = shiftPressedSelectedId
  setDrag(drag)
}

/**
 * A press with the Scale tool: a handle scales the selection, and anywhere else the press selects
 * and moves layers as the Move tool's does, as in Figma.
 */
export function handleScaleDown(
  e: MouseEvent,
  cx: number,
  cy: number,
  sx: number,
  sy: number,
  editor: Editor,
  fns: HitTestFns,
  setDrag: (d: DragState) => void
) {
  if (editor.getNodeEditState()) {
    handleNodeEditDown(e, cx, cy, editor, setDrag)
    return
  }
  if (editor.state.editingTextId) editor.commitTextEdit()

  const scaleDrag = tryStartScale(cx, cy, editor)
  if (scaleDrag) {
    setDrag(scaleDrag)
    return
  }
  pressLayers(e, cx, cy, sx, sy, editor, fns, setDrag)
}
