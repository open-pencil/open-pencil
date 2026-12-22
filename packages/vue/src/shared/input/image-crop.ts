import {
  editedImageCrop,
  editedImageCropLayout,
  getNodeEditCapability,
  resolveEditorProfile,
  type Editor
} from '@open-pencil/core'
import {
  createSceneGeometry,
  hitTestImageCrop,
  updateImageCropTransform
} from '@open-pencil/core/geometry'
import type { Fill, SceneNode } from '@open-pencil/scene-graph'

import type { DragImageCrop, DragState } from '#vue/shared/input/types'

function editableTarget(editor: Editor, nodeId: string, paint: 'fills' | 'strokes', index: number) {
  const profile = resolveEditorProfile(editor.state)
  if (!profile.edits || profile.layerEdits !== 'all' || editor.state.activeTool !== 'SELECT')
    return null
  const node = editor.graph.getNode(nodeId)
  const target = node?.[paint][index]
  if (
    !node ||
    node.locked ||
    editor.graph.closest(node.id, (layer) => !layer.visible) ||
    !getNodeEditCapability(editor.graph, node.id).editable ||
    !target?.visible ||
    target.opacity <= 0
  )
    return null
  return node
}

/** Enters crop mode for exactly one editable image fill or stroke. */
export function enterImageCrop(
  editor: Editor,
  nodeId: string,
  paint: 'fills' | 'strokes',
  index: number
): boolean {
  const node = editableTarget(editor, nodeId, paint, index)
  const edit = { nodeId, paint, index, aspectRatio: 'original' } as const
  if (!node || !editedImageCrop(editor.graph, edit)) return false

  if (!editor.state.selectedIds.has(nodeId) || editor.state.selectedIds.size !== 1)
    editor.select([nodeId])
  editor.state.gradientEdit = null
  editor.state.blurRampEdit = null
  editor.state.shaderEdit = null
  editor.state.meshEdit = null
  editor.state.imageCropEdit = edit
  editor.requestRender()
  return true
}

/** Applies the current transform by leaving crop mode. */
export function exitImageCrop(editor: Editor): void {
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
  const preview = editor.beginNodePreview('Crop image')
  let finished = false

  function currentTarget(): SceneNode | null {
    const latest = editor.state.imageCropEdit
    if (preview.closed || !latest || !sameTarget(latest, node.id, paintKey, paintIndex)) return null
    return editor.graph.getNode(node.id) ?? null
  }

  function finish(commit: boolean) {
    if (finished) return
    finished = true
    if (preview.closed) return
    if (commit) preview.commit()
    else preview.cancel()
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
    const paints = current[paintKey].map((paint, index) =>
      index === paintIndex ? { ...original, imageTransform } : paint
    )
    preview.update(node.id, { [paintKey]: paints } as Partial<SceneNode>)
  }

  const drag: DragImageCrop = {
    type: 'image-crop',
    update,
    commit: () => finish(true),
    cancel: () => finish(false)
  }
  setDrag(drag)
  return true
}
