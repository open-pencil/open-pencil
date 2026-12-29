import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { cropImageTransform, imageSize } from '@open-pencil/scene-graph/images'
import type { Matrix, Size } from '@open-pencil/scene-graph/primitives'

import { getNodeEditCapability } from '#core/editor/capabilities'
import { endPaintEdits } from '#core/editor/state'
import type { EditorContext, ImageCropEdit } from '#core/editor/types'
import { resolveEditorProfile } from '#core/editor/views/profile'
import {
  createSceneGeometry,
  imageCropHandleLayout,
  type ImageCropLayout,
  type RotationPreview,
  type SceneGeometry,
  type ViewportTransform
} from '#core/geometry'
import { imageCropSourceMatrix } from '#core/geometry/image-crop'

/** The paint as a crop: its own, or the one an image in another mode starts from. */
function croppedPaint(
  paint: Fill,
  node: SceneNode,
  size: Size
): (Fill & { imageTransform: Matrix }) | null {
  if (paint.imageScaleMode !== 'CROP') {
    const imageTransform = cropImageTransform(paint, node, size.width, size.height)
    return { ...paint, imageScaleMode: 'CROP', imageTransform }
  }
  return paint.imageTransform ? { ...paint, imageTransform: paint.imageTransform } : null
}

/**
 * The image paint being cropped and its image's size, if it is still there and its transform can
 * be inverted. An image in another mode comes back as the crop it would become: cropping writes nothing
 * until the first change, as in Figma.
 */
export function editedImageCrop(graph: SceneGraph, edit: ImageCropEdit | null | undefined) {
  if (!edit) return null
  const node = graph.getNode(edit.nodeId)
  const stored = node?.[edit.paint][edit.index]
  if (!node || stored?.type !== 'IMAGE' || stored.imageHash !== edit.imageHash) return null
  if (!(node.width > 0 && node.height > 0)) return null
  const bytes = graph.images.get(edit.imageHash)
  const size = bytes && imageSize(bytes)
  const paint = size && croppedPaint(stored, node, size)
  if (!paint || !imageCropSourceMatrix(paint.imageTransform, node.width, node.height)) return null
  return { node, paint, transform: paint.imageTransform, size }
}

/** Where the cropped layer and its whole picture sit on screen. */
export function editedImageCropLayout(
  graph: SceneGraph,
  edit: ImageCropEdit | null | undefined,
  viewport: ViewportTransform,
  preview?: RotationPreview | null
): ImageCropLayout | null {
  return editedImageCropLayoutWithGeometry(
    graph,
    edit,
    viewport,
    createSceneGeometry(graph, preview)
  )
}

/** Projects a crop with a SceneGeometry already shared by another part of this draw. */
export function editedImageCropLayoutWithGeometry(
  graph: SceneGraph,
  edit: ImageCropEdit | null | undefined,
  viewport: ViewportTransform,
  geometry: SceneGeometry
): ImageCropLayout | null {
  const edited = editedImageCrop(graph, edit)
  if (!edited) return null
  const node: SceneNode = edited.node
  return imageCropHandleLayout(edited.transform, node.width, node.height, (local) =>
    geometry.toScreen(node, local, viewport)
  )
}

/** Ends stale crop state as selection, navigation, restrictions, or the graph change around it. */
export function observeImageCropEdit(ctx: EditorContext): void {
  function clear() {
    if (!ctx.state.imageCropEdit) return
    ctx.state.imageCropEdit = null
    ctx.requestRepaint()
  }

  function valid() {
    const edit = ctx.state.imageCropEdit
    if (!edit) return false
    const profile = resolveEditorProfile(ctx.state)
    const crop = editedImageCrop(ctx.graph, edit)
    return (
      profile.edits &&
      profile.layerEdits === 'all' &&
      ctx.state.activeTool === 'SELECT' &&
      ctx.state.selectedIds.size === 1 &&
      ctx.state.selectedIds.has(edit.nodeId) &&
      !ctx.graph.closest(edit.nodeId, (node) => !node.visible || node.locked) &&
      getNodeEditCapability(ctx.graph, edit.nodeId).editable &&
      ctx.graph.pageOf(edit.nodeId) === ctx.state.currentPageId &&
      crop !== null &&
      crop.paint.visible &&
      crop.paint.opacity > 0
    )
  }

  function clearInvalid() {
    if (ctx.state.imageCropEdit && !valid()) clear()
  }

  /** Canvas paint edits end with the right to edit layers; other restrictions leave them open. */
  function clearRestricted() {
    const profile = resolveEditorProfile(ctx.state)
    if (profile.edits && profile.layerEdits === 'all') return clearInvalid()
    endPaintEdits(ctx.state)
    ctx.requestRepaint()
  }

  for (const event of [
    'selection:changed',
    'page:changed',
    'tool:changed',
    'graph:replaced'
  ] as const) {
    ctx.onEditorEvent(event, clear)
  }
  for (const event of [
    'document:read-only-changed',
    'node:updated',
    'node:previewUpdated',
    'node:deleted',
    'node:reparented'
  ] as const) {
    ctx.onEditorEvent(event, clearInvalid)
  }
  ctx.onEditorEvent('document:restrictions-changed', clearRestricted)
}
