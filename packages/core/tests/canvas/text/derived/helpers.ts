import { expectRgbaPixels } from '#core-tests/canvas/helpers'

import type { CanvasKit } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { SkiaRenderer } from '#core/canvas/renderer/skia'
import { renderNodesToImage } from '#core/io/formats/raster/render'

/** An opaque black solid fill list. */
export function blackFills() {
  return [{ type: 'SOLID' as const, color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
}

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

/** The RGBA pixels of a 1× PNG export of `nodeId`, decoded, with the image's width. */
export function exportedPixels(
  ck: CanvasKit,
  renderer: SkiaRenderer,
  graph: SceneGraph,
  pageId: string,
  nodeId: string,
  options: { trimTransparent?: boolean } = {}
): { pixels: Uint8Array; width: number } {
  const png = expectDefined(
    renderNodesToImage(ck, renderer, graph, pageId, [nodeId], {
      scale: 1,
      format: 'PNG',
      ...options
    }),
    'png'
  )
  const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
  try {
    const pixels = expectRgbaPixels(
      image.readPixels(0, 0, {
        alphaType: ck.AlphaType.Unpremul,
        colorType: ck.ColorType.RGBA_8888,
        colorSpace: ck.ColorSpace.SRGB,
        width: image.width(),
        height: image.height()
      })
    )
    return { pixels, width: image.width() }
  } finally {
    image.delete()
  }
}
