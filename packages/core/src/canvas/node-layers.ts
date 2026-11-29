import type { Canvas } from '@open-pencil/canvaskit'

import { restoreBlendedLayer } from './blend/modes'
import type { SkiaRenderer } from './renderer/skia'

/**
 * Closes what `renderNode` opened to draw a layer: its blur and its opacity or blend layers, and
 * its own save, leaving the shared paints as it found them.
 */
export function closeNodeLayers(
  r: SkiaRenderer,
  canvas: Canvas,
  needsNodeLayer: boolean,
  layerBlur: unknown
): void {
  if (layerBlur) {
    canvas.restore()
    // Exit guard: ensure shared paint is in clean state
    r.effectLayerPaint.setImageFilter(null)
    r.effectLayerPaint.setColorFilter(null)
    r.effectLayerPaint.setBlendMode(r.ck.BlendMode.SrcOver)
  }
  if (needsNodeLayer) {
    restoreBlendedLayer(canvas)
    r.opacityPaint.setAlphaf(1)
    r.opacityPaint.setBlendMode(r.ck.BlendMode.SrcOver)
  }
  canvas.restore()
}
