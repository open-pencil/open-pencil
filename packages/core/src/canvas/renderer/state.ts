import type { SkPicture } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { NodePathCaches } from '#core/canvas/paths/cache'
import { clearPatternTiles, invalidatePatternTargets } from '#core/canvas/patterns/tiles'
import type { PageKey } from '#core/canvas/renderer/page-key'
import { type SampledPicture, SamplingSlots } from '#core/canvas/renderer/sampling-slots'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { changesShaping } from '#core/canvas/text/paragraph/inputs'
import {
  AI_DONE_DURATION_MS,
  FLASH_ATTACK_MS,
  FLASH_HOLD_MS,
  FLASH_RELEASE_MS
} from '#core/constants'

export interface NodeFlash {
  nodeId: string
  startTime: number
}

/** Layers flashing for attention, and those the AI is working on or has just finished. */
export interface FeedbackMarks {
  readonly flashes: NodeFlash[]
  readonly aiActive: Set<string>
  readonly aiDone: NodeFlash[]
}

export function createFeedbackMarks(): FeedbackMarks {
  return { flashes: [], aiActive: new Set(), aiDone: [] }
}

/** A node's picture of itself with its effects, good while the font generation holds. */
export interface NodePictureEntry extends SampledPicture {
  picture: SkPicture
  fontGeneration: number
  dithered: boolean
}

export interface ScenePicture extends SampledPicture {
  picture: SkPicture
}

export interface WholeScenePicture {
  readonly pictures: SamplingSlots<ScenePicture>
  /** The page the pictures show, or null before any is recorded and once they are let go. */
  page: PageKey | null
  fontGeneration: number
}

export function createWholeScenePicture(): WholeScenePicture {
  return { pictures: new SamplingSlots(), page: null, fontGeneration: -1 }
}

export function invalidateScenePicture(r: SkiaRenderer): void {
  r.wholeScene.pictures.release()
  r.wholeScene.page = null
  r.wholeScene.fontGeneration = -1
}

export function clearNodePictures(r: Pick<SkiaRenderer, 'nodePictures'>): void {
  for (const slots of r.nodePictures.values()) {
    slots.release()
  }
  r.nodePictures.clear()
}

type NodePictureCache = Pick<SkiaRenderer, 'nodePictures' | 'nodePictureGraph'>

/** A cached picture can only be reused for a layer in the graph that recorded it. */
export function useNodePictureGraph(r: NodePictureCache, graph: SceneGraph): void {
  if (r.nodePictureGraph === graph) return
  clearNodePictures(r)
  r.nodePictureGraph = graph
}

/**
 * Draws `graph` with its own paths. Another document's export builds them apart, so what reads the
 * open document's paths before its next frame, such as Flatten, still gets its own.
 */
export function withGraphPaths<T>(
  r: Pick<SkiaRenderer, 'nodePaths' | 'images'>,
  graph: SceneGraph,
  draw: () => T
): T {
  const open = r.nodePaths
  if (open.holds(graph)) return draw()
  if (!r.images.memoryGraph || r.images.memoryGraph === graph) {
    open.useGraph(graph)
    return draw()
  }
  const own = new NodePathCaches()
  own.useGraph(graph)
  r.nodePaths = own
  try {
    return draw()
  } finally {
    r.nodePaths = open
    own.clear()
  }
}

/** Draw an export of another graph without replacing pictures belonging to the open document. */
export function withGraphNodePictures<T>(
  r: NodePictureCache & Pick<SkiaRenderer, 'images'>,
  graph: SceneGraph,
  draw: () => T
): T {
  if (!r.images.memoryGraph || r.images.memoryGraph === graph) {
    useNodePictureGraph(r, graph)
    return draw()
  }
  const viewportPictures = new Map(r.nodePictures)
  r.nodePictures.clear()
  try {
    return draw()
  } finally {
    clearNodePictures(r)
    for (const [id, slots] of viewportPictures) r.nodePictures.set(id, slots)
  }
}

/**
 * Runs `fn` as an export or thumbnail sees the document: saved glyphs included, whatever is being
 * edited. Its bounds and its drawing both take the text as it is saved, so neither crops the other;
 * the edited text's picture is of its live layout, so it is dropped on the way in and out.
 */
export function withoutTextEdit<T>(
  r: Pick<SkiaRenderer, 'editingTextId' | 'invalidateNodePicture'>,
  fn: () => T
): T {
  const editing = r.editingTextId
  if (!editing) return fn()
  r.editingTextId = null
  r.invalidateNodePicture(editing)
  try {
    return fn()
  } finally {
    r.editingTextId = editing
    r.invalidateNodePicture(editing)
  }
}

export function invalidateAllPictures(r: SkiaRenderer): void {
  r.textPreparationCache.clear()
  r.textFonts.readiness.clear()
  invalidateScenePicture(r)
  r.tiledScene.invalidateStructure()
  clearNodePictures(r)
  r.nodePictureGraph = null
  r.renderedBounds.clear()
  clearPatternTiles(r)
}

export function invalidateNodePicture(
  r: SkiaRenderer,
  nodeId: string,
  changedKeys?: readonly (keyof SceneNode)[]
): void {
  r.textPreparationCache.deleteNode(nodeId, {
    keepShaping: changedKeys !== undefined && !changesShaping(changedKeys)
  })
  r.textFonts.readiness.delete(nodeId)
  invalidatePatternTargets(r, nodeId)
  r.renderedBounds.forget(nodeId)
  r.layoutGrids.forget(nodeId)
  r.nodePictures.get(nodeId)?.release()
  r.nodePictures.delete(nodeId)
}

export function flashNode(r: SkiaRenderer, nodeId: string): void {
  r.feedback.flashes.push({ nodeId, startTime: performance.now() })
}

export function aiMarkActive(r: SkiaRenderer, nodeIds: string[]): void {
  for (const id of nodeIds) r.feedback.aiActive.add(id)
}

export function aiMarkDone(r: SkiaRenderer, nodeIds: string[]): void {
  const now = performance.now()
  for (const id of nodeIds) {
    if (r.feedback.aiActive.delete(id)) {
      r.feedback.aiDone.push({ nodeId: id, startTime: now })
    }
  }
}

export function aiFlashDone(r: SkiaRenderer, nodeIds: string[]): void {
  const now = performance.now()
  for (const id of nodeIds) {
    r.feedback.aiDone.push({ nodeId: id, startTime: now })
  }
}

/** Stops the pulse on the layers named, or on every layer. */
export function aiClearActive(r: SkiaRenderer, nodeIds?: readonly string[]): void {
  if (!nodeIds) {
    r.feedback.aiActive.clear()
    return
  }
  for (const id of nodeIds) r.feedback.aiActive.delete(id)
}

export function aiClearAll(r: SkiaRenderer): void {
  r.feedback.aiActive.clear()
  r.feedback.aiDone.length = 0
}

function dropExpired(flashes: NodeFlash[], durationMs: number, now: number): void {
  for (let i = flashes.length - 1; i >= 0; i--) {
    if (now - flashes[i].startTime > durationMs) flashes.splice(i, 1)
  }
}

/**
 * Whether feedback is still showing. Timed flashes past their end are dropped here as well as
 * when drawn, since a canvas that never draws overlays would otherwise keep them for good.
 */
export function hasActiveFlashes(r: Pick<SkiaRenderer, 'feedback'>): boolean {
  const now = performance.now()
  dropExpired(r.feedback.flashes, FLASH_ATTACK_MS + FLASH_HOLD_MS + FLASH_RELEASE_MS, now)
  dropExpired(r.feedback.aiDone, AI_DONE_DURATION_MS, now)
  return (
    r.feedback.flashes.length > 0 || r.feedback.aiActive.size > 0 || r.feedback.aiDone.length > 0
  )
}
