import { isEqual } from 'es-toolkit'

import {
  activatePaintEdit,
  editedImageCrop,
  editedImageCropLayout,
  getNodeEditCapability,
  imageCropPaintIdentity,
  inheritImageCropPaintIdentity,
  resolveEditorProfile,
  type Editor
} from '@open-pencil/core'
import {
  createSceneGeometry,
  hitTestImageCrop,
  updateImageCropTransform
} from '@open-pencil/core/geometry'
import type { Fill, SceneNode } from '@open-pencil/scene-graph'
import { cropImageTransform, imageHeader } from '@open-pencil/scene-graph/images'

import type { DragImageCrop, DragState } from '#vue/shared/input/types'

const activeCropDrags = new WeakMap<Editor['state'], DragImageCrop>()

function editableTarget(editor: Editor, nodeId: string, paint: 'fills' | 'strokes', index: number) {
  const profile = resolveEditorProfile(editor.state)
  if (!profile.edits || profile.layerEdits !== 'all' || editor.state.activeTool !== 'SELECT')
    return null
  const node = editor.graph.getNode(nodeId)
  const target = node?.[paint][index]
  if (
    !node ||
    editor.graph.closest(node.id, (layer) => !layer.visible || layer.locked) ||
    !getNodeEditCapability(editor.graph, node.id).editable ||
    !target?.visible ||
    target.opacity <= 0
  )
    return null
  return node
}

function cropReadyTarget(
  editor: Editor,
  nodeId: string,
  paint: 'fills' | 'strokes',
  index: number
) {
  let node = editableTarget(editor, nodeId, paint, index)
  if (!node) return null
  const target = node[paint][index]
  if (target.type !== 'IMAGE') return null
  const mode = target.imageScaleMode ?? 'FILL'
  if (mode === 'CROP') return { node, target }
  if (mode !== 'FILL' && mode !== 'FIT') return null
  const bytes = target.imageHash ? editor.graph.images.get(target.imageHash) : undefined
  const header = bytes && imageHeader(bytes)
  if (!header) return null
  const replacement = inheritImageCropPaintIdentity(target, {
    ...target,
    imageScaleMode: 'CROP',
    imageTransform: cropImageTransform(target, node, header.width, header.height)
  })
  editor.updateNodeWithUndo(
    node.id,
    {
      [paint]: node[paint].map((candidate, candidateIndex) =>
        candidateIndex === index ? replacement : candidate
      )
    },
    'Crop image'
  )
  node = editor.graph.getNode(nodeId) ?? null
  const converted = node?.[paint][index]
  return node && converted?.type === 'IMAGE' ? { node, target: converted } : null
}

/** Enters crop mode for exactly one editable image fill or stroke. */
export function enterImageCrop(
  editor: Editor,
  nodeId: string,
  paint: 'fills' | 'strokes',
  index: number
): boolean {
  const ready = cropReadyTarget(editor, nodeId, paint, index)
  if (!ready) return false
  const { node, target } = ready

  const edit = {
    nodeId,
    paint,
    index,
    aspectRatio: 'original',
    paintIdentity: imageCropPaintIdentity(target),
    paintListLength: node[paint].length
  } as const
  if (!editedImageCrop(editor.graph, edit)) return false

  if (
    editor.state.imageCropEdit &&
    sameTarget(editor.state.imageCropEdit, nodeId, paint, index) &&
    editedImageCrop(editor.graph, editor.state.imageCropEdit)
  )
    return true
  if (!editor.state.selectedIds.has(nodeId) || editor.state.selectedIds.size !== 1)
    editor.select([nodeId])
  activatePaintEdit(editor.state, { kind: 'image-crop', edit })
  editor.requestRender()
  return true
}

/** Applies the current transform by leaving crop mode. */
export function exitImageCrop(editor: Editor, commitPreview = false): void {
  const drag = activeCropDrags.get(editor.state)
  if (drag) {
    if (commitPreview) drag.commit()
    else drag.cancel()
  }
  if (!editor.state.imageCropEdit) return
  editor.state.imageCropEdit = null
  editor.requestRender()
}

function sameTarget(
  edit: NonNullable<Editor['state']['imageCropEdit']>,
  nodeId: string,
  paint: 'fills' | 'strokes',
  index: number
): boolean {
  return edit.nodeId === nodeId && edit.paint === paint && edit.index === index
}

function retainCropIdentity(editor: Editor, edit: Editor['state']['imageCropEdit'] | null) {
  if (!edit || editor.state.imageCropEdit) return
  const node = editor.graph.getNode(edit.nodeId)
  const paint = node?.[edit.paint][edit.index]
  if (!node || !paint) return
  const retained = {
    ...edit,
    paintIdentity: imageCropPaintIdentity(paint),
    paintListLength: node[edit.paint].length
  }
  if (!editedImageCrop(editor.graph, retained)) return
  activatePaintEdit(editor.state, { kind: 'image-crop', edit: retained })
}

/** Whether this editor still owns an in-progress crop pointer gesture. */
export function isImageCropDragging(editor: Editor): boolean {
  return activeCropDrags.has(editor.state)
}

/**
 * Starts one crop preview for a handle, or for movement inside the crop viewport. Every move is
 * derived from the immutable paint and press point, while the scene mapper keeps transformed and
 * zoomed layers in node-local coordinates.
 */
export function tryStartImageCropDrag(
  editor: Editor,
  sx: number,
  sy: number,
  setDrag: (drag: DragState) => void
): boolean {
  const edit = editor.state.imageCropEdit
  const edited = editedImageCrop(editor.graph, edit)
  const layout = editedImageCropLayout(editor.graph, edit, editor.state)
  if (!edit || !edited || !layout || !editableTarget(editor, edit.nodeId, edit.paint, edit.index))
    return false
  const hit = hitTestImageCrop(layout, { x: sx, y: sy })
  if (!hit) return false
  const cropHit = hit
  const from = createSceneGeometry(editor.graph).screenToLocal(
    edited.node,
    { x: sx, y: sy },
    editor.state
  )
  if (!from) return false
  const pressPoint = from

  const { node } = edited
  const paintKey = edit.paint
  const paintIndex = edit.index
  const original: Fill = structuredClone(edited.paint)
  const originalTransform = structuredClone(edited.transform)
  const originalWidth = node.width
  const originalHeight = node.height
  const preview = editor.beginNodePreview('Crop image')
  let expectedPaintList: readonly Fill[] = node[paintKey]
  let expectedPaintListState: readonly Fill[] = structuredClone(node[paintKey])
  let expectedPaint: Fill = edited.paint
  let finished = false

  function currentTarget(): SceneNode | null {
    const latest = editor.state.imageCropEdit
    if (preview.closed || !latest || !sameTarget(latest, node.id, paintKey, paintIndex)) return null
    const current = editor.graph.getNode(node.id)
    if (
      !current ||
      current !== node ||
      current.width !== originalWidth ||
      current.height !== originalHeight ||
      current[paintKey] !== expectedPaintList ||
      !isEqual(current[paintKey], expectedPaintListState) ||
      current[paintKey][paintIndex] !== expectedPaint ||
      editor.state.selectedIds.size !== 1 ||
      !editor.state.selectedIds.has(node.id) ||
      editableTarget(editor, node.id, paintKey, paintIndex) !== current
    )
      return null
    const crop = editedImageCrop(editor.graph, latest)
    if (!crop || crop.node !== current || crop.paint !== expectedPaint) return null
    return current
  }

  function finish(commit: boolean) {
    if (finished) return
    finished = true
    if (activeCropDrags.get(editor.state) === drag) activeCropDrags.delete(editor.state)
    if (preview.closed) return
    const shouldRestore = currentTarget() !== null
    const retainedEdit = shouldRestore ? editor.state.imageCropEdit : null
    if (commit && shouldRestore) preview.commit()
    else {
      if (!shouldRestore) editor.state.imageCropEdit = null
      preview.cancel()
    }
    retainCropIdentity(editor, retainedEdit)
  }

  function update(
    screenX: number,
    screenY: number,
    modifiers: {
      altKey: boolean
      ctrlKey: boolean
      shiftKey: boolean
      aspectRatio: number | 'original' | 'free'
    }
  ) {
    if (finished) return
    const current = currentTarget()
    if (!current) {
      finish(false)
      return
    }
    const to = createSceneGeometry(editor.graph).screenToLocal(
      current,
      { x: screenX, y: screenY },
      editor.state
    )
    if (!to) return
    const imageTransform = updateImageCropTransform(
      originalTransform,
      current.width,
      current.height,
      cropHit,
      pressPoint,
      to,
      modifiers
    )
    const nextPaint = inheritImageCropPaintIdentity(expectedPaint, {
      ...original,
      imageTransform
    })
    const paints = current[paintKey].map((paint, index) =>
      index === paintIndex ? nextPaint : paint
    )
    preview.update(node.id, { [paintKey]: paints })
    expectedPaintList = paints
    expectedPaintListState = structuredClone(paints)
    expectedPaint = nextPaint
  }

  const drag: DragImageCrop = {
    type: 'image-crop',
    update,
    commit: () => finish(true),
    cancel: () => finish(false)
  }
  activeCropDrags.set(editor.state, drag)
  setDrag(drag)
  return true
}
