import { releaseTitleIcons } from '#core/canvas/labels/title/buttons/draw'
import { releaseLottieFrames } from '#core/canvas/lottie/frames'
import { releaseMeshCache } from '#core/canvas/mesh/fill'
import { disposeNodeEditPaints } from '#core/canvas/overlays/node-edit'
import { clearPatternTiles } from '#core/canvas/patterns/tiles'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { fontManager } from '#core/text/font/manager'

import { releaseDocumentSurface } from './document-surface'
import { releaseCompiledShaders } from './shaders'
import { clearNodePictures } from './state'

function disposePathCaches(r: SkiaRenderer): void {
  r.nodePaths.clear()
  r.textCaches.glyphSilhouettes.clear()
  r.textCaches.derivedGlyphPaths.clear()
  r.textCaches.emojiImages.clear()
  r.textCaches.strokes.clear()
}

/** Frees every live image `r`'s surface holds and forgets those an earlier surface held. */
export function releaseLiveImages(r: Pick<SkiaRenderer, 'images' | 'surface'>): void {
  for (const { image, surface } of r.images.live.values()) {
    if (surface === r.surface) image.delete()
  }
  r.images.live.clear()
}

function releaseFonts(r: SkiaRenderer): void {
  for (const font of Object.values(r.chromeFonts)) font?.delete()
  const fontProvider = r.fontProvider
  r.fontProvider = null
  r.fontsLoaded = false
  // Only its own share: a renderer that never loaded fonts leaves the others' provider alone.
  if (fontProvider) fontManager.releaseProvider(fontProvider)
}

export function destroyRenderer(r: SkiaRenderer): void {
  if (r.destroyed) return
  r.destroyed = true
  r.transientPreviews.clear()

  r.images.onPreviewReady = null
  r.images.previews.destroy()
  r.images.cache.clear()
  releaseLiveImages(r)
  releaseDocumentSurface(r)
  disposePathCaches(r)
  r.renderedBounds.dispose()
  r.layoutGrids.release()
  r.fillPaint.delete()
  releaseCompiledShaders(r.shaders)
  r.strokePaint.delete()
  r.selectionPaint.delete()
  r.snapPaint.delete()
  r.auxFill.delete()
  r.auxStroke.delete()
  r.opacityPaint.delete()
  releaseFonts(r)
  r.rulerBgPaint.delete()
  r.rulerTickPaint.delete()
  r.rulerTextPaint.delete()
  r.rulerHlPaint.delete()
  r.rulerBadgePaint.delete()
  r.rulerLabelPaint.delete()
  r.penPathPaint.delete()
  r.penLiveStrokePaint.delete()
  r.pencilStrokePaint.delete()
  r.penHandlePaint.delete()
  r.penVertexFill.delete()
  r.penVertexStroke.delete()
  r.effectLayerPaint.delete()
  r.glassMaps.clear()
  releaseMeshCache(r.meshes)
  releaseLottieFrames(r)
  releaseTitleIcons(r)
  r.imageFilterCache.clear()
  r.maskFilterCache.clear()
  r.dashEffects.clear()
  disposeNodeEditPaints(r.nodeEditPaints)
  clearNodePictures(r)
  r.nodePictureGraph = null
  r.issueMarkerStage.clear()
  r.textMatchStage.clear()
  r.labelParagraphCache.clear()
  r.textPreparationCache.clear()
  clearPatternTiles(r)
  r.tiledScene.destroy()
  r.wholeScene.pictures.release()
  r.profiler.destroy()
  r.surface.dispose()
}
