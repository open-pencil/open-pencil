import { isEqual, noop } from 'es-toolkit'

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
  const correspondence = snapshot.paints.map((paint) =>
    paints.flatMap((candidate, index) => (isEqual(candidate, paint) ? [index] : []))
  )
  if (correspondence.some((candidates) => candidates.length !== 1)) return null
  const indices = correspondence.map(([index]) => index)
  if (new Set(indices).size !== indices.length) return null
  return indices[snapshot.index] ?? null
}

function replayPaintSnapshot(
  edit: ImageCropEdit | null | undefined,
  node: SceneNode | undefined
): ImageCropReplaySnapshot | null {
  if (edit?.paintIdentity === undefined || !node || node.id !== edit.nodeId) return null
  const paints = node[edit.paint]
  if (paints.at(edit.index) === undefined) return null
  return {
    nodeId: edit.nodeId,
    paint: edit.paint,
    index: edit.index,
    paintIdentity: edit.paintIdentity,
    paints: [...paints]
  }
}

function reconcileImageCropPaintIdentity(
  ctx: EditorContext,
  edit: ImageCropEdit,
  replaySnapshot: ImageCropReplaySnapshot | null
): boolean {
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
    if (
      !replaySnapshot ||
      replaySnapshot.nodeId !== edit.nodeId ||
      replaySnapshot.paint !== edit.paint ||
      replaySnapshot.index !== edit.index ||
      replaySnapshot.paintIdentity !== edit.paintIdentity
    )
      return false
    const replayIndex = replayTargetIndex(replaySnapshot, paints)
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
export function observeImageCropEdit(ctx: EditorContext): () => void {
  let replaySnapshot: ImageCropReplaySnapshot | null = null
  function observeGraph(graph: SceneGraph) {
    return graph.observeNodeChanges({
      before(node) {
        if (!ctx.undo.isReplaying) {
          replaySnapshot = null
          return
        }
        replaySnapshot ??= replayPaintSnapshot(ctx.state.imageCropEdit, node)
      },
      created: noop
    })
  }
  let stopObservingGraph = observeGraph(ctx.graph)

  function clear() {
    replaySnapshot = null
    if (!ctx.state.imageCropEdit) return
    ctx.state.imageCropEdit = null
    ctx.requestRepaint()
  }

  function valid() {
    const edit = ctx.state.imageCropEdit
    if (!edit || !reconcileImageCropPaintIdentity(ctx, edit, replaySnapshot)) return false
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
    try {
      const edit = ctx.state.imageCropEdit
      if (edit && !valid()) clear()
    } finally {
      replaySnapshot = null
    }
  }

  function clearInvalidPaintEdits() {
    if (valid()) return
    endPaintEdits(ctx.state)
    ctx.requestRepaint()
  }

  const stopSubscriptions = [
    ctx.onEditorEvent('selection:changed', clear),
    ctx.onEditorEvent('page:changed', clear),
    ctx.onEditorEvent('tool:changed', clear),
    ctx.onEditorEvent('graph:replaced', () => {
      stopObservingGraph()
      stopObservingGraph = observeGraph(ctx.graph)
      clear()
    }),
    ctx.onEditorEvent('document:read-only-changed', clearInvalid),
    ctx.onEditorEvent('document:restrictions-changed', clearInvalidPaintEdits),
    ctx.onEditorEvent('node:updated', clearInvalid),
    ctx.onEditorEvent('node:previewUpdated', clearInvalid),
    ctx.onEditorEvent('node:deleted', clearInvalid),
    ctx.onEditorEvent('node:reparented', clearInvalid),
    ctx.onEditorEvent('history:changed', () => {
      replaySnapshot = null
    })
  ]
  clearInvalid()

  return () => {
    for (const stop of stopSubscriptions.splice(0)) stop()
    stopObservingGraph()
    stopObservingGraph = noop
    replaySnapshot = null
  }
}
