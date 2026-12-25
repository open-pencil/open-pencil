import { onTestFinished } from 'bun:test'

import type { Canvas, CanvasKit, TypefaceFontProvider } from '@open-pencil/canvaskit'
import { asDouble } from '@open-pencil/test-support/doubles'

import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { fontManager } from '#core/text/font/manager'
export { asDouble }

export function asCanvas(double: object): Canvas {
  return asDouble<Canvas>(double)
}

export function asCanvasKit(double: object): CanvasKit {
  return asDouble<CanvasKit>(double)
}

export function asRenderer(double: object): SkiaRenderer {
  return asDouble<SkiaRenderer>(double)
}

/**
 * A font provider attached to the shared font manager for the running test, then detached and
 * deleted when the test ends. One left attached becomes the latest provider for `ck` and is
 * handed to later files in the same process instead of their own.
 */
export function attachFontProvider(ck: CanvasKit): TypefaceFontProvider {
  const provider = ck.TypefaceFontProvider.Make()
  fontManager.attachProvider(ck, provider)
  onTestFinished(() => {
    fontManager.detachProvider(provider)
    provider.delete()
  })
  return provider
}
