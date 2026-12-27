import { editedImageCrop, type Editor, type ImageCropEdit } from '@open-pencil/core'
import {
  imageCropBounds,
  imageCropCorners,
  largestCropFrame,
  reframeImageCrop,
  type HandlePosition,
  type ImageCropModifiers
} from '@open-pencil/core/geometry'
import {
  getWorldMatrix,
  placeInResizedFrame,
  selectionPlacement
} from '@open-pencil/scene-graph/coordinate'
import { copyStrokes } from '@open-pencil/scene-graph/copy'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import {
  applyResize,
  applyResizedRect,
  cancelResizePreview,
  changedNothing,
  commitResizePreview,
  scaledChanges
} from '#vue/shared/input/resize/apply'
import { createResizeDrag } from '#vue/shared/input/resize/start'

import { cropOf, paintsWithCrop } from './paints'

type EditedImageCrop = NonNullable<ReturnType<typeof editedImageCrop>>

/**
 * A resize of the cropped layer under its picture, which stays where it is on the canvas while the
 * layer shows more or less of it. It is the layer's ordinary resize, with its constraints, sizing,
 * and snapping, and the paint follows. A locked ratio is set aside and takes the new size, as in
 * Figma; a ratio chosen for the crop is kept instead.
 */
export function createCropFrameResize(
  editor: Editor,
  edit: ImageCropEdit,
  crop: EditedImageCrop,
  handle: HandlePosition,
  from: { cx: number; cy: number }
) {
  const { graph } = editor
  const { node, transform } = crop
  const nodeId = node.id
  const resize = createResizeDrag(node, handle, from.cx, from.cy, editor)
  resize.lockedAspectRatio = keptRatio(edit, crop) === 'free' ? null : node.width / node.height
  let uncropped = cropOf(node[edit.paint][edit.index])
  const size = { width: node.width, height: node.height }
  const toLayer = Matrix.invert(getWorldMatrix(node, graph))
  let moved = false
  // What someone else gives the paints meanwhile is what the drag goes back to.
  const stopRebasing = editor.onEditorEvent('node:updated', (id, changes) => {
    const current = graph.getNode(nodeId)
    if (id !== nodeId || !current) return
    if (changes.strokes) resize.origStrokes = copyStrokes(current.strokes)
    const paint = changes[edit.paint] && current[edit.paint].at(edit.index)
    if (paint?.imageHash === edit.imageHash) uncropped = cropOf(paint)
  })

  function keepPicture() {
    const current = graph.getNode(nodeId)
    if (!current || !toLayer) return
    const toOriginal = Matrix.multiply(toLayer, getWorldMatrix(current, graph))
    const imageTransform = reframeImageCrop(transform, size, current, toOriginal)
    graph.updateNodePreview(
      nodeId,
      paintsWithCrop(graph, edit, { imageScaleMode: 'CROP', imageTransform })
    )
    moved = true
    editor.requestRepaint()
  }

  function putBack() {
    graph.updateNodePreview(nodeId, paintsWithCrop(graph, edit, uncropped))
  }

  return {
    drag(cx: number, cy: number, { altKey, ctrlKey, shiftKey }: ImageCropModifiers) {
      resize.fromCenter = altKey
      applyResize(resize, cx, cy, shiftKey, editor, ctrlKey)
      keepPicture()
    },
    /** Gives the layer a box in its own space. */
    place(box: Rect) {
      const { origRect } = resize
      const { rotation, skew, flipX, flipY, ...rect } = placeInResizedFrame(
        selectionPlacement(node, graph),
        origRect,
        { ...box, x: origRect.x + box.x, y: origRect.y + box.y }
      )
      const changes = { ...scaledChanges(resize, node, rect), rotation, skew, flipX, flipY }
      applyResizedRect(resize, node, rect, changes, editor)
      keepPicture()
    },
    commit() {
      stopRebasing()
      const node = graph.getNode(nodeId)
      const cropped = node?.[edit.paint][edit.index]
      if (!moved || !cropped) return
      const crop = cropOf(cropped)
      const kept = changedNothing(resize, node)
      // The resize records the layer as the drag found it, so its paint goes back first.
      putBack()
      if (kept) {
        cancelResizePreview(resize, editor)
        return
      }
      resize.freesLock = true
      editor.undo.runBatch('Crop image', () => {
        commitResizePreview(resize, editor)
        editor.updateNodeWithUndo(nodeId, paintsWithCrop(graph, edit, crop), 'Crop image')
      })
      editor.requestRender()
    },
    cancel() {
      stopRebasing()
      // A document that replaced this one may hold a layer of the same id.
      if (graph !== editor.graph || graph.getNode(nodeId) === undefined) return
      if (moved) putBack()
      cancelResizePreview(resize, editor)
    }
  }
}

/** The image's own ratio as it lies in the layer: a picture turned on its side trades its sides. */
function pictureRatio({ transform, node, size }: EditedImageCrop): number {
  const [from, to] = imageCropCorners(transform, node.width, node.height)
  const onItsSide = Math.abs(to.y - from.y) > Math.abs(to.x - from.x)
  return onItsSide ? size.height / size.width : size.width / size.height
}

/**
 * The ratio given to the layer, while the layer still has it: an undo, a typed size, or a turn of
 * the picture leaves it. A whole-pixel size is as near a ratio as its sides' rounding lets it be.
 */
function keptRatio(edit: ImageCropEdit, crop: EditedImageCrop): ImageCropEdit['aspectRatio'] {
  if (edit.aspectRatio === 'free') return 'free'
  const ratio = edit.aspectRatio === 'original' ? pictureRatio(crop) : edit.aspectRatio
  const { width, height } = crop.node
  return Math.abs(width - height * ratio) <= (1 + ratio) / 2 ? edit.aspectRatio : 'free'
}

/** The ratio the cropped layer's handles keep now. */
export function imageCropRatio(editor: Editor): ImageCropEdit['aspectRatio'] {
  const edit = editor.state.imageCropEdit
  const crop = editedImageCrop(editor.graph, edit)
  return edit && crop ? keptRatio(edit, crop) : 'free'
}

function placeCropFrame(editor: Editor, boxIn: (picture: Rect, crop: EditedImageCrop) => Rect) {
  const edit = editor.state.imageCropEdit
  const crop = editedImageCrop(editor.graph, edit)
  if (!edit || !crop) return
  const box = boxIn(imageCropBounds(crop.transform, crop.node.width, crop.node.height), crop)
  const resize = createCropFrameResize(editor, edit, crop, 'se', { cx: 0, cy: 0 })
  resize.place(box)
  resize.commit()
}

/** Resizes the cropped layer to show the whole picture, as Figma's Resize to fit does. */
export function fitImageCropFrame(editor: Editor): void {
  placeCropFrame(editor, (picture) => picture)
  // The layer has left the ratio it was given for the picture's own.
  const edit = editor.state.imageCropEdit
  if (edit && edit.aspectRatio !== 'free')
    editor.state.imageCropEdit = { ...edit, aspectRatio: 'original' }
}

/**
 * Gives the cropped layer a ratio, which its handles then keep: the largest box of it the picture
 * holds, centred, as Figma's presets do. `free` leaves the layer as it is and lets its handles go.
 */
export function setImageCropRatio(editor: Editor, aspectRatio: ImageCropEdit['aspectRatio']): void {
  const edit = editor.state.imageCropEdit
  if (!edit) return
  if (aspectRatio !== 'free') {
    placeCropFrame(editor, (picture, crop) =>
      largestCropFrame(picture, aspectRatio === 'original' ? pictureRatio(crop) : aspectRatio)
    )
  }
  if (editor.state.imageCropEdit) editor.state.imageCropEdit = { ...edit, aspectRatio }
  editor.requestRepaint()
}
