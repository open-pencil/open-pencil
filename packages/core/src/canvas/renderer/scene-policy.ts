import type { SkPicture } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'

import type { RenderOverlays, SkiaRenderer } from '#core/canvas/renderer/skia'

import { navigating } from './navigation'
import type { RenderLayer } from './pipeline'
import { hasTransientPreviews } from './transient-previews'

/*
 * Whether a frame may replay the whole scene's recorded picture or must draw the scene again, and
 * why a replay missed, for the profiler.
 */

function sceneContentDependsOnOverlay(overlays: RenderOverlays): boolean {
  return (
    overlays.rotationPreview != null ||
    overlays.nodeEditState != null ||
    overlays.playing === true ||
    // A build or a timeline playing on the canvas moves its layers every frame.
    overlays.layerMotion != null ||
    overlays.motion != null
  )
}

function scenePictureMissReason(
  r: SkiaRenderer,
  graph: SceneGraph,
  overlays: RenderOverlays,
  sceneVersion: number,
  hasPositionPreview: boolean
): string {
  if (hasPositionPreview) return 'position-preview'
  if (hasTransientPreviews(r, graph)) return 'transient-preview'
  if (sceneContentDependsOnOverlay(overlays)) return 'volatile-overlay'
  if (r.wholeScene.pictures.size === 0) {
    return 'missing-picture'
  }
  if (graph.positionPreviewVersion !== r.wholeScene.positionPreviewVersion)
    return 'position-preview-version'
  if (sceneVersion !== r.wholeScene.version) return 'scene-version'
  if (r.fontGeneration !== r.wholeScene.fontGeneration) return 'font-generation'
  if (r.pageId !== r.wholeScene.pageId) return 'page'
  if (!scenePictureToReplay(r)) {
    return 'image-sampling'
  }
  return 'unknown'
}

interface SceneReplay {
  picture: SkPicture
  sampledAlike: boolean
}

export function scenePictureToReplay(r: SkiaRenderer): SceneReplay | undefined {
  const { pictures } = r.wholeScene
  const sampledAlike = pictures.at(r.images.detailScale)
  if (sampledAlike) {
    return { picture: sampledAlike.picture, sampledAlike: true }
  }
  const latest = navigating(r.navigationPhase) ? pictures.latest : undefined
  return latest && { picture: latest.picture, sampledAlike: false }
}

export function scenePicturesRecordedFor(
  r: SkiaRenderer,
  graph: SceneGraph,
  sceneVersion: number
): boolean {
  return (
    graph.positionPreviewVersion === r.wholeScene.positionPreviewVersion &&
    sceneVersion === r.wholeScene.version &&
    r.fontGeneration === r.wholeScene.fontGeneration &&
    r.pageId === r.wholeScene.pageId
  )
}

function canUseScenePicture(
  r: SkiaRenderer,
  graph: SceneGraph,
  sceneVersion: number,
  requiresUncachedSceneRender: boolean
): boolean {
  return (
    !requiresUncachedSceneRender &&
    scenePicturesRecordedFor(r, graph, sceneVersion) &&
    scenePictureToReplay(r) !== undefined
  )
}

export function getSceneRenderPolicy(
  r: SkiaRenderer,
  graph: SceneGraph,
  overlays: RenderOverlays,
  sceneVersion: number,
  layer: RenderLayer,
  interactive: boolean
) {
  const hasPositionPreview =
    graph.positionPreviewVersion !== r.wholeScene.positionPreviewVersion &&
    sceneVersion === r.wholeScene.version
  // Image previews arrive over time; the uncached path redraws everything to show each one, the
  // tiled path redraws only the nodes that drew the image (flushDecodedPreviews).
  const tilesHoldPreviews = layer === 'scene'
  const requiresUncachedSceneRender =
    (r.viewportImageRendering && !tilesHoldPreviews) ||
    interactive ||
    hasPositionPreview ||
    sceneContentDependsOnOverlay(overlays) ||
    hasTransientPreviews(r, graph)
  return {
    requiresUncachedSceneRender,
    canUsePicture: canUseScenePicture(r, graph, sceneVersion, requiresUncachedSceneRender),
    cacheMissReason: interactive
      ? 'active-edit'
      : scenePictureMissReason(r, graph, overlays, sceneVersion, hasPositionPreview)
  }
}
