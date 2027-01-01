import { useEventListener } from '@vueuse/core'
import { getCurrentInstance, onDeactivated, onScopeDispose, ref, watch, type Ref } from 'vue'

import { resolveEditorProfile, type Editor } from '@open-pencil/core'
import type { SceneNode } from '@open-pencil/scene-graph'

import { createAutoLayoutValueEdit } from '#vue/canvas/auto-layout/value-edit'
import { createGuideInput } from '#vue/canvas/guides/input'
import { createCanvasLabelEdit } from '#vue/canvas/labels/edit'
import { finishPencilDrag } from '#vue/canvas/pencil/input'
import {
  discardCanvasDrag,
  ESCAPABLE_DRAGS,
  moveCanvasDrag,
  SELECTION_BOUND_DRAGS,
  TRANSFORMING_DRAGS,
  type CanvasDragMoveContext
} from '#vue/canvas/pointer/drag'
import { createCanvasPointer } from '#vue/canvas/pointer/use'
import { createTextEditInput } from '#vue/canvas/text-edit/input'
import { altCanvasTool, hoverCanvasTool, pressCanvasTool } from '#vue/canvas/tools/input'
import type { CanvasToolContext, CanvasToolPointer } from '#vue/canvas/tools/registry'
import { createTransformInputActions } from '#vue/canvas/transform/actions'
import { finishMarquee } from '#vue/canvas/transform/marquee'
import { commitRotationDrag } from '#vue/canvas/transform/rotation'
import { handleNodeEditPointerUp, updateNodeEditHover } from '#vue/canvas/vector-input/input'
import { isEditing } from '#vue/editor/keyboard/focus'
import { overlayHoldsKeys } from '#vue/editor/keyboard/overlays'
import { useActiveWindow } from '#vue/lifecycle/active-window'
import { useOpenOverlays } from '#vue/lifecycle/overlays'
import { resolveAutoLayoutHover } from '#vue/shared/input/auto-layout/hover'
import { createClickCounter } from '#vue/shared/input/click-count'
import { refreshConnectorDrag } from '#vue/shared/input/connector/draw'
import { followCanvas, hoverHandles } from '#vue/shared/input/handles/hover'
import { handleMoveUp } from '#vue/shared/input/move/drag'
import { usePanDragNavigation } from '#vue/shared/input/pan/drag'
import { setupPanZoom } from '#vue/shared/input/pan/zoom'
import { commitResizePreview } from '#vue/shared/input/resize/apply'
import { commitSelectionResize } from '#vue/shared/input/resize/selection'
import { updateHoverCursor } from '#vue/shared/input/select/hover'
import { useSpaceHeld } from '#vue/shared/input/space-key'
import type { DragState } from '#vue/shared/input/types'

/**
 * Wires pointer and mouse interaction to an OpenPencil canvas.
 *
 * This composable coordinates selection, dragging, resizing, rotation,
 * panning, drawing tools, scoped hit testing, and text-edit interaction.
 * It is primarily intended for editor shell components that own the canvas.
 */
export function useCanvasInput(
  canvasRef: Ref<HTMLCanvasElement | null>,
  editor: Editor,
  hitTestSectionTitle: (cx: number, cy: number) => SceneNode | null,
  hitTestComponentLabel: (cx: number, cy: number) => SceneNode | null,
  hitTestFrameTitle: (cx: number, cy: number) => SceneNode | null,
  onCursorMove?: (cx: number, cy: number) => void,
  onActivate?: () => void,
  isEnabled: () => boolean = () => true,
  /** How far wheel and pinch zoom move per event; 1 is the default rate. */
  zoomSpeed: () => number = () => 1
) {
  const drag = ref<DragState | null>(null)
  const profile = () => resolveEditorProfile(editor.state)
  /** Whether layers may change: not in a read-only document, nor while the host keeps them. */
  const editsLayers = () => profile().layerEdits === 'all'
  // Canvas chrome that explains layout, such as auto layout child outlines, steps aside while
  // layers move, resize, or rotate.
  watch(
    () => drag.value?.type,
    (type) => editor.setTransforming(type !== undefined && TRANSFORMING_DRAGS.has(type))
  )
  const canvasLabelEdit = createCanvasLabelEdit(editor)
  const cursorOverride = ref<string | null>(null)
  /** Whether the primary button is held on a preview control, such as a slider thumb. */
  const valueEdit = createAutoLayoutValueEdit(editor)
  const lastPointer = ref<{ cx: number; cy: number; sx: number; sy: number } | null>(null)
  const pointerInside = ref(false)
  let altHeld = false
  let metaHeld = false
  let controlHeld = false
  const spaceHeld = useSpaceHeld()
  const panNavigation = usePanDragNavigation(editor)
  const { recordClick, getClickCount } = createClickCounter()

  const { getCoords, canvasToLocal, hitTestLayer, hitFns } = createCanvasPointer(
    canvasRef,
    editor,
    hitTestSectionTitle,
    hitTestComponentLabel,
    hitTestFrameTitle
  )

  function canMeasure() {
    return (
      pointerInside.value &&
      !drag.value &&
      editor.state.activeTool === 'SELECT' &&
      editor.state.selectedIds.size > 0 &&
      !editor.state.editingTextId &&
      !editor.state.nodeEditState &&
      !editor.state.penState
    )
  }

  /** ⌘ or Ctrl held: hover reaches the deepest layer, the one a click would select, as in Figma. */
  function hoverDeep(e?: MouseEvent) {
    return e ? e.metaKey || e.ctrlKey : metaHeld || controlHeld
  }

  function refreshMeasurement() {
    const mode = altHeld && canMeasure() ? (metaHeld || controlHeld ? 'deep' : 'shallow') : 'off'
    editor.setMeasurementMode(mode)
    const pointer = lastPointer.value
    if (!pointer || drag.value || editor.state.activeTool !== 'SELECT' || !pointerInside.value)
      return
    cursorOverride.value = updateHoverCursor(
      pointer.cx,
      pointer.cy,
      editor,
      hitFns,
      mode === 'deep' || hoverDeep()
    )
    editor.setAutoLayoutHover(autoLayoutHoverAt(pointer.cx, pointer.cy, mode))
    hoverHandles(editor, pointer, altHeld)
  }

  // Handles that edit, which a read-only document does not offer.
  function autoLayoutHoverAt(cx: number, cy: number, mode: typeof editor.state.measurementMode) {
    return mode === 'off' && editsLayers() ? resolveAutoLayoutHover(cx, cy, editor) : null
  }

  /** `altKey`: whether either Alt is down after the key, which one Alt let go of leaves on. */
  function updateModifier(code: string, held: boolean, altKey: boolean) {
    if (!isEnabled()) return
    if (code === 'AltLeft' || code === 'AltRight') {
      altHeld = held
      const d = drag.value
      if (d?.type === 'zoom') {
        d.alt(altKey)
        altCanvasTool(altKey, toolContext, 'ZOOM')
      } else if (!d && pointerInside.value) altCanvasTool(altKey, toolContext)
    }
    if (code === 'MetaLeft' || code === 'MetaRight') metaHeld = held
    if (code === 'ControlLeft' || code === 'ControlRight') controlHeld = held
    if (code.startsWith('Alt') || code.startsWith('Meta') || code.startsWith('Control')) {
      refreshMeasurement()
    }
  }

  function resetMeasurementModifiers() {
    altHeld = false
    metaHeld = false
    controlHeld = false
    editor.setMeasurementMode('off')
  }

  /** Set while the canvas was hidden: the next pointer move says which modifiers are held now. */
  let modifiersUnknown = false
  function reconcileModifiers(e: MouseEvent) {
    if (!modifiersUnknown) return
    modifiersUnknown = false
    altHeld = e.altKey
    metaHeld = e.metaKey
    controlHeld = e.ctrlKey
    refreshMeasurement()
  }

  function setDrag(d: DragState) {
    editor.setMeasurementMode('off')
    drag.value = d
  }

  const guideInput = createGuideInput({
    canvasRef,
    editor,
    canvasToLocal,
    setDrag,
    cancelGuideDrag() {
      if (drag.value?.type !== 'guide') return false
      drag.value = null
      return true
    },
    setCursor: (cursor) => {
      cursorOverride.value = cursor
    }
  })

  const { handleTextEditClick, pressDeeper, tickChecklistBoxAt } = createTextEditInput({
    editor,
    getCoords,
    hitTestLayer,
    hitTestSectionTitle,
    hitTestComponentLabel,
    hitTestFrameTitle,
    getClickCount,
    onEditCanvasLabel: canvasLabelEdit.start,
    setDrag
  })

  const transform = createTransformInputActions(editor, setDrag)
  const { tryStartRotation } = transform
  const dragMoveContext: CanvasDragMoveContext = {
    editor,
    guideInput,
    transform,
    spaceHeld: () => spaceHeld.value
  }

  /**
   * Only a plain press of the select tool takes a double-click on its press: a drawing tool, a
   * vector or picture being edited, and a Shift-press that adds to the selection keep their own press.
   */
  function takesMultiClick(e: MouseEvent): boolean {
    return (
      e.button === 0 &&
      !e.shiftKey &&
      editor.state.activeTool === 'SELECT' &&
      !editor.state.editingTextId &&
      !(editor.state.nodeEditState || editor.state.imageCropEdit) &&
      profile().pointer !== 'pan'
    )
  }

  /**
   * The second click of a run and every one after it, on its press: one level deeper, or a value
   * field, as in Figma. The press decides so that every click of a quick run counts; the browser
   * fires its double-click event by its own count, which a click shortly before the run shifts.
   */
  function onMultiClickDown(e: MouseEvent, clickCount: number) {
    const { cx, cy } = getCoords(e)
    if (clickCount === 2 && editsLayers() && valueEdit.start(cx, cy)) {
      e.preventDefault()
      e.stopPropagation()
      return
    }
    pressDeeper(e, clickCount > 2)
  }

  function onDblClick(e: MouseEvent) {
    // Handled on the press; the event only must not start a browser text selection.
    e.preventDefault()
  }

  function hoverLayers({ event, cx, cy, sx, sy }: CanvasToolPointer) {
    const guideCursor = editsLayers() ? guideInput.updateHover(sx, sy) : null
    cursorOverride.value =
      guideCursor ??
      (editor.state.activeTool === 'SCALE'
        ? null
        : updateHoverCursor(
            cx,
            cy,
            editor,
            hitFns,
            editor.state.measurementMode === 'deep' || hoverDeep(event)
          ))
    editor.setAutoLayoutHover(autoLayoutHoverAt(cx, cy, editor.state.measurementMode))
  }

  const toolContext: CanvasToolContext = {
    editor,
    hitFns,
    cursorOverride,
    setDrag,
    tryStartRotation,
    handleTextEditClick,
    hoverLayers
  }

  /**
   * Whether a press may edit a guide. Guides belong to the document, so a read-only one neither
   * moves nor gains them. A press with the Comment tool places a comment instead, and leaves a
   * selected guide selected; one with the zoom tool zooms wherever it lands.
   */
  function guidesTakePress() {
    const tool = editor.state.activeTool
    return editsLayers() && tool !== 'COMMENT' && tool !== 'ZOOM'
  }

  /** The button that started the drag; another one pressed or released during it does nothing. */
  let heldButton = 0

  function onMouseDown(e: MouseEvent) {
    onActivate?.()
    if (!isEnabled() || ignoresButton(e)) return
    heldButton = e.button
    // A canvas that only pans, as a preview's does, leaves its controls to the islands above it.
    const panOnly = profile().pointer === 'pan'
    if (panOnly && e.button === 0 && editor.state.activeTool !== 'HAND') {
      e.preventDefault()
      return
    }
    // Unprevented, a press starts a text selection drag in Safari, which freezes the cursor.
    if (e.button === 0) e.preventDefault()
    editor.setMeasurementMode('off')
    const openValueEdit = valueEdit.edit.value
    if (openValueEdit) valueEdit.commit(openValueEdit.value)
    if (!editor.state.editingTextId) canvasRef.value?.focus()
    editor.setHoveredNode(null)
    const { sx, sy, cx, cy } = getCoords(e)
    const commenting = editor.state.activeTool === 'COMMENT'
    const guidesEditable = e.button === 0 && guidesTakePress()
    if (guidesEditable && guideInput.tryStartExisting(sx, sy, e.altKey)) {
      e.preventDefault()
      return
    }
    if (guidesEditable && guideInput.tryStartFromRuler(sx, sy, cx, cy)) {
      e.preventDefault()
      return
    }
    if (!commenting) editor.setSelectedGuide(null)

    const clickCount = recordClick(sx, sy, e.detail)
    // Each press on a checklist box ticks it, however quickly they follow, as a checkbox does.
    if (pressesChecklistBox(e, cx, cy)) return
    if (clickCount >= 2 && takesMultiClick(e)) {
      onMultiClickDown(e, clickCount)
      return
    }
    pressCanvasTool({ event: e, cx, cy, sx, sy }, toolContext)
  }

  /** Whether a plain Select press ticks a checklist box; typing, vectors, and crops keep theirs. */
  function pressesChecklistBox(e: MouseEvent, cx: number, cy: number): boolean {
    if (e.button !== 0 || e.shiftKey || e.altKey || e.metaKey || e.ctrlKey) return false
    const { activeTool, editingTextId, nodeEditState, imageCropEdit } = editor.state
    if (activeTool !== 'SELECT' || !editsLayers()) return false
    if (editingTextId || nodeEditState || imageCropEdit) return false
    return tickChecklistBoxAt(cx, cy)
  }

  function onMouseMove(e: MouseEvent) {
    if (!isEnabled()) return
    pointerInside.value = true
    const coords = getCoords(e)
    lastPointer.value = { cx: coords.cx, cy: coords.cy, sx: coords.sx, sy: coords.sy }
    // After where the pointer is, which measuring reads.
    reconcileModifiers(e)
    if (onCursorMove) {
      onCursorMove(coords.cx, coords.cy)
    }

    if (profile().pointer === 'pan' && !drag.value) return

    if (!drag.value) {
      const { cx, cy, sx, sy } = coords
      updateNodeEditHover(editor, cx, cy)
      hoverHandles(editor, { sx, sy }, e.altKey)
      hoverCanvasTool({ event: e, ...coords }, toolContext)
    }

    if (drag.value?.type === 'pan') panNavigation.move()
    if (drag.value) moveCanvasDrag(drag.value, e, () => getCoords(e), dragMoveContext)
  }

  const ignoresButton = (e: MouseEvent) => !!drag.value && e.button !== 0 && e.button !== heldButton

  function onMouseUp() {
    if (!drag.value) return
    const d = drag.value
    if (d.type === 'pan') panNavigation.end()

    if (handleNodeEditPointerUp(drag, editor)) return

    if (d.type === 'guide') {
      guideInput.finish(d)
    } else if (d.type === 'move') handleMoveUp(d, editor)
    else if (d.type === 'text-select') {
      drag.value = null
      return
    } else if (d.type === 'resize')
      // On an open Motion timeline the resize keys what the layer ends as, as one step.
      editor.keyHeldMotion(d.nodeId, 'Resize', () => commitResizePreview(d, editor))
    else if (d.type === 'resize-selection') commitSelectionResize(d, editor)
    else if (d.type === 'pen-drag') {
      // Cleared first: a host that refuses the release cancels the gesture, which drops the drag.
      drag.value = null
      editor.penRelease()
      return
    } else if (d.type === 'pencil-drag') finishPencilDrag(editor)
    else if (d.type === 'rotate')
      editor.keyHeldMotion(d.nodeId, 'Rotate', () => commitRotationDrag(editor, d))
    else if (d.type === 'rotate-selection') commitRotationDrag(editor, d)
    else if ('commit' in d) d.commit()
    else if (d.type === 'marquee') finishMarquee(editor, d)

    drag.value = null
    cursorOverride.value = null
    refreshMeasurement()
  }

  function clearTransientInteractionFeedback() {
    editor.setSnapGuides([])
    editor.setLayoutInsertIndicator(null)
    editor.setDropTarget(null)
    hoverHandles(editor, null)
    guideInput.clearHoverAndPreview()
  }

  function cancelPointerInteraction() {
    const d = drag.value
    // Cleared first: ending a preview fires events whose listeners cancel again.
    drag.value = null
    if (d?.type === 'pan') panNavigation.end()
    if (d) discardCanvasDrag(d, editor)
    cursorOverride.value = null
    clearTransientInteractionFeedback()
  }

  function onPointerDown(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || (e.button !== 0 && e.button !== 1)) return
    canvasRef.value?.setPointerCapture(e.pointerId)
  }

  function onPointerUp(e: PointerEvent) {
    if (e.pointerType !== 'mouse') return
    onMouseUp()
    if (canvasRef.value?.hasPointerCapture(e.pointerId)) {
      canvasRef.value.releasePointerCapture(e.pointerId)
    }
  }

  function onPointerCancel(e: PointerEvent) {
    if (e.pointerType !== 'mouse') return
    cancelPointerInteraction()
    if (canvasRef.value?.hasPointerCapture(e.pointerId)) {
      canvasRef.value.releasePointerCapture(e.pointerId)
    }
  }

  // Keys reach this canvas only while its tab is in front.
  const activeWindow = useActiveWindow()
  const overlays = useOpenOverlays()
  useEventListener(canvasRef, 'pointerdown', onPointerDown)
  useEventListener(canvasRef, 'pointerup', onPointerUp)
  useEventListener(canvasRef, 'pointercancel', onPointerCancel)
  useEventListener(canvasRef, 'dblclick', onDblClick)
  useEventListener(canvasRef, 'mousedown', onMouseDown)
  useEventListener(canvasRef, 'mousemove', onMouseMove)
  useEventListener(activeWindow, 'keydown', (event: KeyboardEvent) => {
    // Guide deletion listens on the window separately from the editor's shortcut guard.
    if (
      editor.state.guides.selected &&
      isEnabled() &&
      !event.isComposing &&
      !isEditing(event) &&
      !overlayHoldsKeys(event, overlays) &&
      guideInput.deleteSelected(event)
    )
      return
    updateModifier(event.code, true, event.altKey)
    refreshConnectorDrag(drag.value, lastPointer.value, event, editor)
  })
  useEventListener(activeWindow, 'keyup', (event: KeyboardEvent) => {
    updateModifier(event.code, false, event.altKey)
    refreshConnectorDrag(drag.value, lastPointer.value, event, editor)
  })
  useEventListener(
    activeWindow,
    'keydown',
    (event: KeyboardEvent) => {
      if (event.code !== 'Escape' || event.isComposing || !isEnabled()) return
      const type = drag.value?.type
      // A vector edit marquee carries on through Escape, as in Figma, and keeps the path open.
      const swallowed = type === 'edit-marquee'
      if (!type || (!ESCAPABLE_DRAGS.has(type) && !swallowed)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!swallowed) cancelPointerInteraction()
    },
    { capture: true }
  )
  // Space during a move keeps layers in their parents, as in Figma, instead of switching to the hand.
  function holdParentsDuringMove(event: KeyboardEvent, held: boolean) {
    if (event.code !== 'Space' || drag.value?.type !== 'move' || !isEnabled()) return
    event.preventDefault()
    event.stopImmediatePropagation()
    // Where layers only move, they stay in their parents whatever the key.
    drag.value.keepParents = held || profile().layerEdits === 'move'
    if (held) editor.setDropTarget(null)
  }
  useEventListener(
    activeWindow,
    'keydown',
    (event: KeyboardEvent) => holdParentsDuringMove(event, true),
    { capture: true }
  )
  useEventListener(
    activeWindow,
    'keyup',
    (event: KeyboardEvent) => holdParentsDuringMove(event, false),
    { capture: true }
  )
  useEventListener(activeWindow, 'blur', () => {
    resetMeasurementModifiers()
    cancelPointerInteraction()
  })
  // A canvas kept hidden hears no key going up, as Alt released in another tab, nor the blur;
  // one held through the switch is read back from the first pointer move once it is shown.
  if (getCurrentInstance()) {
    onDeactivated(() => {
      resetMeasurementModifiers()
      cancelPointerInteraction()
      modifiersUnknown = true
    })
  }
  useEventListener(canvasRef, 'mouseleave', () => {
    pointerInside.value = false
    if (!isEnabled()) return
    editor.setMeasurementMode('off')
    if (!drag.value) {
      editor.setHoveredNode(null)
      editor.setHoveredGuide(null)
      hoverHandles(editor, null)
    }
  })
  function onMouseRelease(e: MouseEvent) {
    if (drag.value && !ignoresButton(e)) onMouseUp()
  }
  useEventListener(activeWindow, 'mouseup', onMouseRelease, { capture: true })

  // A host that refused the gesture in progress (`cancelGesture`): the drag is undone as Escape
  // undoes it, its preview put back.
  const stopGestureListener = editor.onEditorEvent('gesture:cancelled', cancelPointerInteraction)
  const stopRotationListener = editor.onEditorEvent('rotation:preview-changed', (preview) => {
    if (drag.value?.type === 'rotate' && preview?.nodeId !== drag.value.nodeId)
      cancelPointerInteraction()
  })
  const stopToolListener = editor.onEditorEvent('tool:changed', () => {
    if (!isEnabled()) return
    editor.setMeasurementMode('off')
    // A zoom drag outlives the Z that started it, as in Figma: letting Z go finishes it on release.
    if (drag.value?.type === 'zoom') return
    cancelPointerInteraction()
  })
  const stopViewportListener = editor.onEditorEvent('viewport:changed', () => {
    if (!isEnabled() || !pointerInside.value || drag.value) return
    if (followCanvas(editor, lastPointer.value, altHeld, cursorOverride.value)) refreshMeasurement()
  })
  // Undo or redo mid-drag in vector edit mode: history commits the drag's change so far as a step
  // first, so undo takes the drag back. The drag ends there, kept off the path history restored.
  const stopHistoryListener = editor.onEditorEvent('history:changed', (change) => {
    const type = drag.value?.type
    if (change !== 'undo' && change !== 'redo') return
    if (type !== 'edit-node' && type !== 'edit-handle' && type !== 'bend-handle') return
    drag.value = null
    cursorOverride.value = null
    clearTransientInteractionFeedback()
  })
  // A document that turns read-only mid-gesture drops the gesture and any open inline edit.
  /** Abandons the gestures that change layers once layers may no longer change. */
  function cancelLayerEdits() {
    valueEdit.cancel()
    canvasLabelEdit.cancel()
    cancelPointerInteraction()
  }
  const stopReadOnlyListener = editor.onEditorEvent('document:read-only-changed', (readOnly) => {
    if (readOnly) cancelLayerEdits()
  })
  const stopRestrictionsListener = editor.onEditorEvent('document:restrictions-changed', () => {
    if (!editsLayers()) cancelLayerEdits()
  })
  const stopPlayListeners = (['selection:changed', 'page:changed', 'graph:replaced'] as const).map(
    (event) =>
      editor.onEditorEvent(event, () => {
        const type = drag.value?.type
        if (type && SELECTION_BOUND_DRAGS.has(type)) cancelPointerInteraction()
      })
  )
  onScopeDispose(() => {
    stopGestureListener()
    stopRotationListener()
    stopToolListener()
    stopViewportListener()
    stopHistoryListener()
    stopReadOnlyListener()
    stopRestrictionsListener()
    for (const stop of stopPlayListeners) stop()
    cancelPointerInteraction()
    // A canvas unmounted mid-rename keeps the name typed, as the field's blur does in Chromium.
    canvasLabelEdit.commit()
  })

  setupPanZoom(
    canvasRef,
    editor,
    drag,
    { down: onMouseDown, move: onMouseMove, up: onMouseUp, cancel: cancelPointerInteraction },
    zoomSpeed
  )
  return {
    drag,
    cursorOverride,
    canvasLabelEdit: canvasLabelEdit.edit,
    startCanvasLabelEdit: canvasLabelEdit.start,
    updateCanvasLabelEdit: canvasLabelEdit.update,
    commitCanvasLabelEdit: canvasLabelEdit.commit,
    cancelCanvasLabelEdit: canvasLabelEdit.cancel,
    autoLayoutValueEdit: valueEdit.edit,
    updateAutoLayoutValueEdit: valueEdit.update,
    commitAutoLayoutValueEdit: valueEdit.commit,
    cancelAutoLayoutValueEdit: valueEdit.cancel,
    cleanupInteractions() {
      valueEdit.cancel()
      cancelPointerInteraction()
      pointerInside.value = false
      resetMeasurementModifiers()
    }
  }
}
