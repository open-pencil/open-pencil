import type { SaveLayerFlag } from '@open-pencil/canvaskit'

import type { SkiaRenderer } from './skia'

// Skia's CPU raster rounds an 8-bit layer each time it draws it back, so nested fades drift darker.
export function precisionLayerFlags(
  r: Pick<SkiaRenderer, 'ck' | 'halfFloatLayers'>
): SaveLayerFlag {
  return r.halfFloatLayers ? r.ck.SaveLayerF16ColorType : 0
}

// Only layers go half-float: Skia blurs a half-float surface differently, so background blur would drift.
export function withHalfFloatLayers<T>(r: Pick<SkiaRenderer, 'halfFloatLayers'>, draw: () => T): T {
  const previous = r.halfFloatLayers
  r.halfFloatLayers = true
  try {
    return draw()
  } finally {
    r.halfFloatLayers = previous
  }
}
