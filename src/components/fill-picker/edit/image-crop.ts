import {
  editedImageCrop,
  editedImageCropLayout,
  getNodeEditCapability,
  inheritImageCropPaintIdentity,
  resolveEditorProfile,
  type ImageCropEdit
} from '@open-pencil/core'
import {
  hitTestImageCrop,
  imageCropCorners,
  updateImageCropTransform
} from '@open-pencil/core/geometry'
import type { Fill } from '@open-pencil/scene-graph'
import { imageTransformMetrics } from '@open-pencil/scene-graph/images'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { enterImageCrop } from '@open-pencil/vue/shared/input'

import { useEditorStore } from '@/app/editor/active-store'

export type ImageCropTarget = Pick<ImageCropEdit, 'nodeId' | 'paint' | 'index'>
type CropAspectRatio = ImageCropEdit['aspectRatio']

function sameTarget(a: ImageCropTarget, b: ImageCropTarget): boolean {
  return a.nodeId === b.nodeId && a.paint === b.paint && a.index === b.index
}

function centeredZoom(transform: Fill['imageTransform'] & {}, factor: number, center: Vector) {
  const x = transform.m00 * 0.5 + transform.m01 * 0.5 + transform.m02
  const y = transform.m10 * 0.5 + transform.m11 * 0.5 + transform.m12
  const m00 = transform.m00 * factor
  const m01 = transform.m01 * factor
  const m10 = transform.m10 * factor
  const m11 = transform.m11 * factor
  return {
    m00,
    m01,
    m02: center.x + factor * (transform.m02 - x),
    m10,
    m11,
    m12: center.y + factor * (transform.m12 - y)
  }
}

function centeredFit(
  transform: Fill['imageTransform'] & {},
  width: number,
  height: number
): Fill['imageTransform'] & {} {
  const corners = imageCropCorners(transform, width, height)
  let minX = corners[0].x
  let maxX = corners[0].x
  let minY = corners[0].y
  let maxY = corners[0].y
  for (const { x, y } of corners.slice(1)) {
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  const scale = Math.min(width / (maxX - minX), height / (maxY - minY))
  const basisScale = 1 / scale
  const boundsCenter = {
    x: (minX + maxX) / 2 / width,
    y: (minY + maxY) / 2 / height
  }
  const m00 = transform.m00 * basisScale
  const m01 = transform.m01 * basisScale
  const m10 = transform.m10 * basisScale
  const m11 = transform.m11 * basisScale
  return {
    m00,
    m01,
    m02:
      transform.m02 +
      transform.m00 * boundsCenter.x +
      transform.m01 * boundsCenter.y -
      (m00 + m01) / 2,
    m10,
    m11,
    m12:
      transform.m12 +
      transform.m10 * boundsCenter.x +
      transform.m11 * boundsCenter.y -
      (m10 + m11) / 2
  }
}

function changedTransform<T extends Fill['imageTransform']>(
  original: T,
  candidate: T
): candidate is NonNullable<T> {
  if (!candidate) return false
  return [
    original?.m00 !== candidate.m00,
    original?.m01 !== candidate.m01,
    original?.m02 !== candidate.m02,
    original?.m10 !== candidate.m10,
    original?.m11 !== candidate.m11,
    original?.m12 !== candidate.m12
  ].some(Boolean)
}

/** Connects one paint picker's crop controls to the editor's single crop-mode target. */
export function useImageCropEditing() {
  const store = useEditorStore()

  function validTarget(target: ImageCropTarget): boolean {
    const { nodeId, paint, index } = target
    const node = store.graph.getNode(nodeId)
    const candidate = node?.[paint][index]
    const profile = resolveEditorProfile(store.state)
    return !(
      !node ||
      candidate?.type !== 'IMAGE' ||
      !candidate.imageHash ||
      store.graph.closest(nodeId, (layer) => !layer.visible || layer.locked) ||
      !candidate.visible ||
      candidate.opacity <= 0 ||
      !profile.edits ||
      profile.layerEdits !== 'all' ||
      store.state.activeTool !== 'SELECT' ||
      store.state.selectedIds.size !== 1 ||
      !store.state.selectedIds.has(nodeId) ||
      !getNodeEditCapability(store.graph, nodeId).editable
    )
  }

  function target(
    nodeIds: readonly string[],
    paint: ImageCropTarget['paint'],
    index: number
  ): ImageCropTarget | null {
    const [nodeId] = nodeIds
    if (nodeIds.length !== 1 || !nodeId) return null
    const target = { nodeId, paint, index }
    if (!validTarget(target)) return null
    return { nodeId, paint, index }
  }

  function edit(target: ImageCropTarget | null) {
    const current = store.state.imageCropEdit
    if (!target || !validTarget(target) || !current || !sameTarget(current, target)) return null
    return editedImageCrop(store.graph, current) ? current : null
  }

  function active(target: ImageCropTarget | null): boolean {
    return edit(target) !== null
  }

  function enter(target: ImageCropTarget | null): boolean {
    return target ? enterImageCrop(store, target.nodeId, target.paint, target.index) : false
  }

  function edited(target: ImageCropTarget | null) {
    const current = edit(target)
    return current ? editedImageCrop(store.graph, current) : null
  }

  function metrics(target: ImageCropTarget | null) {
    const crop = edited(target)
    return crop
      ? imageTransformMetrics(
          crop.transform,
          crop.node.width,
          crop.node.height,
          crop.size.width,
          crop.size.height
        )
      : null
  }

  function setAspectRatio(target: ImageCropTarget | null, aspectRatio: CropAspectRatio) {
    const current = edit(target)
    if (
      !current ||
      current.aspectRatio === aspectRatio ||
      (typeof aspectRatio === 'number' && (!Number.isFinite(aspectRatio) || !(aspectRatio > 0)))
    )
      return
    store.state.imageCropEdit = { ...current, aspectRatio }
    store.requestRepaint()
  }

  function withTransform(
    target: ImageCropTarget | null,
    transform: Fill['imageTransform'] & {}
  ): Fill | null {
    const crop = edited(target)
    if (!crop || !changedTransform(crop.transform, transform)) return null
    return inheritImageCropPaintIdentity(crop.paint, { ...crop.paint, imageTransform: transform })
  }

  function preserveIdentity<T extends Fill>(
    target: ImageCropTarget | null,
    _source: Fill,
    replacement: T
  ): T {
    const crop = edited(target)
    return crop ? inheritImageCropPaintIdentity(crop.paint, replacement) : replacement
  }

  function setZoom(target: ImageCropTarget | null, zoom: number): Fill | null {
    const crop = edited(target)
    const current = metrics(target)
    if (!crop || !current || !Number.isFinite(zoom) || !(zoom > 0)) return null
    const factor = current.zoom / zoom
    if (!Number.isFinite(factor) || factor <= 0) return null
    const sourceCenter = {
      x: crop.transform.m00 * 0.5 + crop.transform.m01 * 0.5 + crop.transform.m02,
      y: crop.transform.m10 * 0.5 + crop.transform.m11 * 0.5 + crop.transform.m12
    }
    return withTransform(target, centeredZoom(crop.transform, factor, sourceCenter))
  }

  function resizeToFit(target: ImageCropTarget | null): Fill | null {
    const crop = edited(target)
    if (!crop) return null
    return withTransform(target, centeredFit(crop.transform, crop.node.width, crop.node.height))
  }

  function rotate(target: ImageCropTarget | null): Fill | null {
    const crop = edited(target)
    if (!crop) return null
    const corners = imageCropCorners(crop.transform, crop.node.width, crop.node.height)
    const center = {
      x: (corners[0].x + corners[2].x) / 2,
      y: (corners[0].y + corners[2].y) / 2
    }
    const transform = updateImageCropTransform(
      crop.transform,
      crop.node.width,
      crop.node.height,
      { kind: 'handle', handle: 'rotate' },
      { x: center.x + 1, y: center.y },
      { x: center.x, y: center.y + 1 },
      { altKey: false, ctrlKey: false, shiftKey: false, aspectRatio: 'free' }
    )
    return withTransform(target, transform)
  }

  function aspectRatio(target: ImageCropTarget | null): CropAspectRatio | null {
    return edit(target)?.aspectRatio ?? null
  }

  function zoom(target: ImageCropTarget | null): number | null {
    return metrics(target)?.zoom ?? null
  }

  function rotation(target: ImageCropTarget | null): number | null {
    return metrics(target)?.rotation ?? null
  }

  /** A crop handle press stays in its paint picker while the canvas begins the crop drag. */
  function pressesHandle(target: ImageCropTarget | null, event: PointerEvent): boolean {
    if (!target || !edit(target)) return false
    const canvas = event.target
    if (!(canvas instanceof HTMLCanvasElement)) return false
    const layout = editedImageCropLayout(store.graph, store.state.imageCropEdit, store.state)
    if (!layout) return false
    const bounds = canvas.getBoundingClientRect()
    return (
      hitTestImageCrop(layout, {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top
      }) !== null
    )
  }

  return {
    target,
    active,
    enter,
    preserveIdentity,
    setAspectRatio,
    aspectRatio,
    setZoom,
    zoom,
    resizeToFit,
    rotate,
    rotation,
    pressesHandle
  }
}
