import { isEqual } from 'es-toolkit'

import { editedImageCrop, editedImageCropLayout, type Editor } from '@open-pencil/core'
import {
  createSceneGeometry,
  hitTestImageCrop,
  updateImageCropTransform,
  type HandlePosition,
  type ImageCropHit,
  type ImageCropLayout
} from '@open-pencil/core/geometry'
import { layerResizes } from '@open-pencil/scene-graph/generated'

import { getHitHandleByMatrix } from '#vue/shared/input/geometry'
import type { DragState } from '#vue/shared/input/types'

import { createCropFrameResize } from './frame'
import { holdImageCropDrag, isImageCroppable } from './mode'
import { cropOf, paintsWithCrop } from './paints'

/** What a point takes while cropping: the layer's own handles first, then its picture. */
type ImageCropPress =
  | { kind: 'frame'; handle: HandlePosition; rotation: number }
  | { kind: 'picture'; hit: ImageCropHit; layout: ImageCropLayout }

export function imageCropPressAt(editor: Editor, sx: number, sy: number): ImageCropPress | null {
  const edit = editor.state.imageCropEdit
  const { graph, state } = editor
  const layout = editedImageCropLayout(graph, edit, state, state.rotationPreview)
  const node = edit && graph.getNode(edit.nodeId)
  if (!layout || !node) return null
  const { x, y } = editor.screenToCanvas(sx, sy)
  const frame = layerResizes(node)
    ? getHitHandleByMatrix(x, y, node, graph, state.zoom, state.rotationPreview)
    : null
  if (frame) return { kind: 'frame', ...frame }
  const hit = hitTestImageCrop(layout, { x: sx, y: sy })
  return hit && { kind: 'picture', hit, layout }
}

/**
 * Starts the crop drag under the pointer, one undo step: the layer's handles resize it over a
 * picture that stays put, and the picture's edges, corners, and rotation handle change the picture
 * under a layer that does, as a drag on the picture itself moves it.
 */
export function tryStartImageCropDrag(
  editor: Editor,
  sx: number,
  sy: number,
  setDrag: (drag: DragState) => void
): boolean {
  const edit = editor.state.imageCropEdit
  const edited = editedImageCrop(editor.graph, edit)
  const press = imageCropPressAt(editor, sx, sy)
  if (!edit || !edited || !press || !isImageCroppable(editor, edit)) return false

  if (press.kind === 'frame') {
    const { x: cx, y: cy } = editor.screenToCanvas(sx, sy)
    const resize = createCropFrameResize(editor, edit, edited, press.handle, { cx, cy })
    setDrag(
      holdImageCropDrag(editor, edit, {
        update(screenX, screenY, modifiers) {
          const to = editor.screenToCanvas(screenX, screenY)
          resize.drag(to.x, to.y, modifiers)
        },
        commit: () => resize.commit(),
        cancel: () => resize.cancel()
      })
    )
    return true
  }

  const { graph } = editor
  const { node, transform } = edited
  const { hit } = press
  const toLocal = (x: number, y: number) =>
    createSceneGeometry(editor.graph).screenToLocal(node, { x, y }, editor.state)
  const from = toLocal(sx, sy)
  if (!from) return false
  const uncropped = cropOf(node[edit.paint][edit.index])
  const preview = editor.beginNodePreview('Crop image')
  let moved = false
  setDrag(
    holdImageCropDrag(editor, edit, {
      update(screenX, screenY, modifiers) {
        const current = editor.graph.getNode(node.id)
        const to = toLocal(screenX, screenY)
        if (!current || !to) return
        moved = true
        // Back where it was pressed, the picture is as it was stored.
        if (to.x === from.x && to.y === from.y) {
          preview.update(node.id, paintsWithCrop(graph, edit, uncropped))
          return
        }
        const { width, height } = current
        const imageTransform = updateImageCropTransform(
          transform,
          width,
          height,
          hit,
          from,
          to,
          modifiers
        )
        preview.update(
          node.id,
          paintsWithCrop(graph, edit, { imageScaleMode: 'CROP', imageTransform })
        )
      },
      commit: () => preview.commit(),
      cancel() {
        // The preview puts back the whole list of paints, so what others changed in it meanwhile
        // is written again, unless the document the drag was in has been replaced.
        const paints = paintsWithCrop(graph, edit, uncropped)
        preview.cancel()
        const current = graph.getNode(node.id)
        if (!moved || graph !== editor.graph || !current) return
        if (isEqual(current[edit.paint], paints[edit.paint])) return
        graph.runOutsideEdits(() => graph.updateNode(node.id, paints))
      }
    })
  )
  return true
}
