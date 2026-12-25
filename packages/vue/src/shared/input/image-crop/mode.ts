import {
  activatePaintEdit,
  editedImageCrop,
  getNodeEditCapability,
  resolveEditorProfile,
  type Editor,
  type ImageCropEdit
} from '@open-pencil/core'

import type { DragImageCrop } from '#vue/shared/input/types'

export type ImageCropTarget = Pick<ImageCropEdit, 'nodeId' | 'paint' | 'index'>

const activeDrags = new WeakMap<Editor['state'], DragImageCrop>()

/** Whether a paint is an image shown on an unlocked layer, in a document whose layers can change. */
export function isImageCroppable(
  editor: Editor,
  { nodeId, paint, index }: ImageCropTarget
): boolean {
  const profile = resolveEditorProfile(editor.state)
  const target = editor.graph.getNode(nodeId)?.[paint].at(index)
  return (
    profile.edits &&
    profile.layerEdits === 'all' &&
    editor.state.activeTool === 'SELECT' &&
    target?.type === 'IMAGE' &&
    target.visible &&
    target.opacity > 0 &&
    !editor.graph.closest(nodeId, (layer) => !layer.visible || layer.locked) &&
    getNodeEditCapability(editor.graph, nodeId).editable
  )
}

export function sameImageCropTarget(a: ImageCropTarget, b: ImageCropTarget): boolean {
  return a.nodeId === b.nodeId && a.paint === b.paint && a.index === b.index
}

/**
 * Starts cropping one image fill or stroke, and selects its layer. The document stays as it is
 * until the crop first changes something, as in Figma.
 */
export function enterImageCrop(
  editor: Editor,
  nodeId: string,
  paint: ImageCropEdit['paint'],
  index: number
): boolean {
  const target = { nodeId, paint, index }
  const imageHash = editor.graph.getNode(nodeId)?.[paint].at(index)?.imageHash
  if (!imageHash || !isImageCroppable(editor, target)) return false
  const edit: ImageCropEdit = { ...target, imageHash, aspectRatio: 'free' }
  if (!editedImageCrop(editor.graph, edit)) return false

  const current = editor.state.imageCropEdit
  if (current && sameImageCropTarget(current, target)) return true
  if (!editor.state.selectedIds.has(nodeId) || editor.state.selectedIds.size !== 1)
    editor.select([nodeId])
  activatePaintEdit(editor.state, { kind: 'image-crop', edit })
  editor.requestRender()
  return true
}

/** Leaves crop mode, keeping what it changed; a drag still held is kept only with `commitDrag`. */
export function exitImageCrop(editor: Editor, commitDrag = false): void {
  const drag = activeDrags.get(editor.state)
  if (commitDrag) drag?.commit()
  else drag?.cancel()
  if (!editor.state.imageCropEdit) return
  editor.state.imageCropEdit = null
  editor.requestRender()
}

/** Whether a crop drag is held in this editor. */
export function isImageCropDragging(editor: Editor): boolean {
  return activeDrags.has(editor.state)
}

/**
 * The held drag for one crop gesture, which ends once. A crop that ended under the pointer, such
 * as when the document turned read-only, puts the layer back instead of keeping the change.
 */
export function holdImageCropDrag(
  editor: Editor,
  target: ImageCropTarget,
  { update, commit, cancel }: Omit<DragImageCrop, 'type'>
): DragImageCrop {
  let finished = false

  function stillCropping() {
    const edit = editor.state.imageCropEdit
    return !!edit && sameImageCropTarget(edit, target) && isImageCroppable(editor, target)
  }

  function finish(keep: boolean) {
    if (finished) return
    finished = true
    activeDrags.delete(editor.state)
    if (keep && stillCropping()) commit()
    else cancel()
  }

  const drag: DragImageCrop = {
    type: 'image-crop',
    update: (sx, sy, modifiers) => {
      if (finished) return
      if (stillCropping()) update(sx, sy, modifiers)
      else finish(false)
    },
    commit: () => finish(true),
    cancel: () => finish(false)
  }
  activeDrags.set(editor.state, drag)
  return drag
}
