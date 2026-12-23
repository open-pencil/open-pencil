import { isEqual } from 'es-toolkit'

import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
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

const imageCropPaintIdentities = new WeakMap<object, number>()
let nextImageCropPaintIdentity = 0

interface ImageCropReplaySnapshot {
  nodeId: string
  paint: ImageCropEdit['paint']
  index: number
  paintIdentity: number
  paints: readonly Fill[]
}

const imageCropReplaySnapshots = new WeakMap<object, ImageCropReplaySnapshot>()

/** Returns the ephemeral identity for one exact paint object within this editor session. */
export function imageCropPaintIdentity(paint: Fill): number {
  const existing = imageCropPaintIdentities.get(paint)
  if (existing !== undefined) return existing
  nextImageCropPaintIdentity += 1
  imageCropPaintIdentities.set(paint, nextImageCropPaintIdentity)
  return nextImageCropPaintIdentity
}

/** Carries a crop target's ephemeral identity onto an intentional replacement paint. */
export function inheritImageCropPaintIdentity<T extends Fill>(source: Fill, replacement: T): T {
  const identity = imageCropPaintIdentity(source)
  imageCropPaintIdentities.set(replacement, identity)
  return replacement
}

function replayTargetIndex(snapshot: ImageCropReplaySnapshot, paints: readonly Fill[]) {
  if (snapshot.paints.length !== paints.length) return null
  const target = snapshot.paints.at(snapshot.index)
  if (!target) return null
  const candidates = paints.flatMap((paint, index) => (isEqual(paint, target) ? [index] : []))
  if (candidates.length !== 1) return null
  const used = new Set<number>()
  for (const paint of snapshot.paints) {
    const index = paints.findIndex(
      (candidate, candidateIndex) => !used.has(candidateIndex) && isEqual(candidate, paint)
    )
    if (index === -1) return null
    used.add(index)
  }
  return candidates.at(0) ?? null
}

function replayPaintList(graph: SceneGraph, edit: ImageCropEdit | null | undefined) {
  if (!edit) return null
  const paintIdentity = edit.paintIdentity
  if (paintIdentity === undefined) return null
  const node = graph.getNode(edit.nodeId)
  if (!node) return null
  const paints = node[edit.paint]
  if (paints.at(edit.index) === undefined) return null
  return { edit, paints, paintIdentity }
}

function reconcileImageCropPaintIdentity(ctx: EditorContext, edit: ImageCropEdit): boolean {
  if (edit.paintIdentity === undefined) return true
  const node = ctx.graph.getNode(edit.nodeId)
  const paints = node?.[edit.paint]
  const paint = paints?.[edit.index]
  if (!node || !paints || !paint) return false
  if (edit.paintListLength !== paints.length) return false
  const direct = paints.flatMap((candidate, index) =>
    imageCropPaintIdentities.get(candidate) === edit.paintIdentity ? [index] : []
  )
  if (direct.length > 1) return false
  let index = direct.at(0)
  if (index === undefined) {
    if (!ctx.undo.isReplaying) return false
    const snapshot = imageCropReplaySnapshots.get(ctx.state)
    if (
      !snapshot ||
      snapshot.nodeId !== edit.nodeId ||
      snapshot.paint !== edit.paint ||
      snapshot.index !== edit.index ||
      snapshot.paintIdentity !== edit.paintIdentity
    )
      return false
    const replayIndex = replayTargetIndex(snapshot, paints)
    if (replayIndex === null) return false
    const target = paints[replayIndex]
    imageCropPaintIdentities.set(target, edit.paintIdentity)
    index = replayIndex
  }
  if (index === edit.index) return true
  ctx.state.imageCropEdit = {
    ...edit,
    index,
    paintListLength: paints.length
  }
  return true
}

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
    imageCropReplaySnapshots.delete(ctx.state)
    if (!ctx.state.imageCropEdit) return
    ctx.state.imageCropEdit = null
    ctx.requestRepaint()
  }

  function valid() {
    const edit = ctx.state.imageCropEdit
    if (!edit || !reconcileImageCropPaintIdentity(ctx, edit)) return false
    const profile = resolveEditorProfile(ctx.state)
    const crop = editedImageCrop(ctx.graph, ctx.state.imageCropEdit)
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

  ctx.undo.onBeforeHistory(() => {
    const current = replayPaintList(ctx.graph, ctx.state.imageCropEdit)
    if (!current) {
      imageCropReplaySnapshots.delete(ctx.state)
      return
    }
    const { edit, paints } = current
    const snapshot: ImageCropReplaySnapshot = {
      nodeId: edit.nodeId,
      paint: edit.paint,
      index: edit.index,
      paintIdentity: current.paintIdentity,
      paints: structuredClone(paints)
    }
    imageCropReplaySnapshots.set(ctx.state, snapshot)
    queueMicrotask(() => {
      if (imageCropReplaySnapshots.get(ctx.state) === snapshot)
        imageCropReplaySnapshots.delete(ctx.state)
    })
  })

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
  ctx.onEditorEvent('history:changed', () => imageCropReplaySnapshots.delete(ctx.state))
  clearInvalid()
}
