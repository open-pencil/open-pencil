import type { CanvasKit } from '@open-pencil/canvaskit'
import { expectDefined } from '@open-pencil/test-support/assert'

import { SkiaRenderer } from '#core/canvas/renderer/skia'

/**
 * A renderer whose fonts are exhausted, so text with saved glyphs draws them: baked glyphs only
 * paint once font resolution is exhausted (see renderText's readiness gate).
 */
export function derivedGlyphRenderer(ck: CanvasKit) {
  const surface = expectDefined(ck.MakeSurface(1, 1), 'surface')
  const renderer = new SkiaRenderer(ck, surface)
  renderer.nodeFontReadiness = () => 'exhausted'
  return { surface, renderer }
}
