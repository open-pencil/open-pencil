import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { imageHeader } from '@open-pencil/scene-graph/images'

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

/** The Crop image paint and source dimensions, if its target still resolves and can be inverted. */
export function editedImageCrop(graph: SceneGraph, edit: ImageCropEdit | null | undefined) {
  if (!edit) return null
  const node = graph.getNode(edit.nodeId)
  const paint = node?.[edit.paint][edit.index]
  if (
    !node ||
    paint?.type !== 'IMAGE' ||
    paint.imageScaleMode !== 'CROP' ||
    !paint.imageTransform ||
    !paint.imageHash ||
    !Number.isFinite(node.width) ||
    !Number.isFinite(node.height) ||
    !(node.width > 0 && node.height > 0)
  )
    return null
  const bytes = graph.images.get(paint.imageHash)
  const header = bytes && imageHeader(bytes)
  if (!header || !imageCropSourceMatrix(paint.imageTransform, node.width, node.height)) return null
  return {
    node,
    paint,
    transform: paint.imageTransform,
    size: { width: header.width, height: header.height }
  }
}

/** Where a valid Crop image's viewport, source, and handles project on screen. */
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
    const edit = ctx.state.imageCropEdit
    if (edit && !valid()) clear()
  }

  function clearInvalidPaintEdits() {
    if (valid()) return
    endPaintEdits(ctx.state)
    ctx.requestRepaint()
  }

  ctx.onEditorEvent('selection:changed', clear)
  ctx.onEditorEvent('page:changed', clear)
  ctx.onEditorEvent('tool:changed', clear)
  ctx.onEditorEvent('graph:replaced', clear)
  ctx.onEditorEvent('document:read-only-changed', clearInvalid)
  ctx.onEditorEvent('document:restrictions-changed', clearInvalidPaintEdits)
  ctx.onEditorEvent('node:updated', clearInvalid)
  ctx.onEditorEvent('node:previewUpdated', clearInvalid)
  ctx.onEditorEvent('node:deleted', clearInvalid)
  ctx.onEditorEvent('node:reparented', clearInvalid)
  clearInvalid()
}
