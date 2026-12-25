import { editedImageCrop, type ImageCropEdit } from '@open-pencil/core'
import { imageCropCorners, updateImageCropTransform } from '@open-pencil/core/geometry'
import type { Fill } from '@open-pencil/scene-graph'
import { imageTransformMetrics } from '@open-pencil/scene-graph/images'
import type { Matrix } from '@open-pencil/scene-graph/primitives'
import {
  enterImageCrop,
  exitImageCrop,
  fitImageCropFrame,
  imageCropPressAt,
  isImageCroppable,
  sameImageCropTarget,
  setImageCropRatio,
  type ImageCropTarget
} from '@open-pencil/vue/shared/input'

import { useEditorStore } from '@/app/editor/active-store'

type CropAspectRatio = ImageCropEdit['aspectRatio']

/** The picture scaled about its own centre, as Figma's crop slider scales it. */
function scaledPicture(transform: Matrix, factor: number): Matrix {
  return {
    m00: transform.m00 * factor,
    m01: transform.m01 * factor,
    m02: 0.5 + (transform.m02 - 0.5) * factor,
    m10: transform.m10 * factor,
    m11: transform.m11 * factor,
    m12: 0.5 + (transform.m12 - 0.5) * factor
  }
}

/** Connects one paint picker's crop controls to the editor's single crop. */
export function useImageCropEditing() {
  const store = useEditorStore()

  /** The paint of a picker that can crop it: an image on the one selected layer. */
  function target(
    nodeIds: readonly string[],
    paint: ImageCropTarget['paint'],
    index: number
  ): ImageCropTarget | null {
    const [nodeId] = nodeIds
    if (nodeIds.length !== 1 || !nodeId) return null
    const target = { nodeId, paint, index }
    return isImageCroppable(store, target) ? target : null
  }

  function edited(target: ImageCropTarget | null) {
    const edit = store.state.imageCropEdit
    if (!target || !edit || !sameImageCropTarget(edit, target)) return null
    return editedImageCrop(store.graph, edit)
  }

  function active(target: ImageCropTarget | null): boolean {
    return edited(target) !== null
  }

  function enter(target: ImageCropTarget | null) {
    if (target) enterImageCrop(store, target.nodeId, target.paint, target.index)
  }

  function exit(target: ImageCropTarget | null) {
    if (active(target)) exitImageCrop(store)
  }

  function metrics(target: ImageCropTarget | null) {
    const crop = edited(target)
    if (!crop) return null
    const { transform, node, size } = crop
    return imageTransformMetrics(transform, node.width, node.height, size.width, size.height)
  }

  function setAspectRatio(target: ImageCropTarget | null, aspectRatio: CropAspectRatio) {
    if (active(target)) setImageCropRatio(store, aspectRatio)
  }

  function resizeToFit(target: ImageCropTarget | null) {
    if (active(target)) fitImageCropFrame(store)
  }

  function setZoom(target: ImageCropTarget | null, zoom: number): Fill | null {
    const crop = edited(target)
    const current = metrics(target)
    if (!crop || !current || !Number.isFinite(zoom) || !(zoom > 0)) return null
    return { ...crop.paint, imageTransform: scaledPicture(crop.transform, current.zoom / zoom) }
  }

  /** The picture turned a quarter clockwise about its own centre. */
  function rotate(target: ImageCropTarget | null): Fill | null {
    const crop = edited(target)
    if (!crop) return null
    const { transform, node, paint } = crop
    const corners = imageCropCorners(transform, node.width, node.height)
    const center = {
      x: (corners[0].x + corners[2].x) / 2,
      y: (corners[0].y + corners[2].y) / 2
    }
    const imageTransform = updateImageCropTransform(
      transform,
      node.width,
      node.height,
      { kind: 'handle', handle: 'rotate' },
      { x: center.x + 1, y: center.y },
      { x: center.x, y: center.y + 1 },
      { altKey: false, ctrlKey: false, shiftKey: false }
    )
    return { ...paint, imageTransform }
  }

  function aspectRatio(target: ImageCropTarget | null): CropAspectRatio {
    return (active(target) && store.state.imageCropEdit?.aspectRatio) || 'free'
  }

  function zoom(target: ImageCropTarget | null): number | null {
    return metrics(target)?.zoom ?? null
  }

  /** A crop press on the canvas leaves the picker of the paint being cropped open. */
  function pressesHandle(target: ImageCropTarget | null, event: PointerEvent): boolean {
    const canvas = event.target
    if (!active(target) || !(canvas instanceof HTMLCanvasElement)) return false
    const bounds = canvas.getBoundingClientRect()
    return imageCropPressAt(store, event.clientX - bounds.left, event.clientY - bounds.top) !== null
  }

  return {
    target,
    active,
    enter,
    exit,
    setAspectRatio,
    aspectRatio,
    setZoom,
    zoom,
    resizeToFit,
    rotate,
    pressesHandle
  }
}
