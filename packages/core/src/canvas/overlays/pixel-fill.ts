import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'

import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import type { PixelFillPreview } from '#core/editor/types'
import { createSceneGeometry } from '#core/geometry'

/**
 * The area the paint bucket would fill, over its sprite: each pixel a sharp square, in the fill's
 * color at half its alpha, where the sprite is drawn on the canvas.
 */
export function drawPixelFillPreview(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  preview: PixelFillPreview | null | undefined
): void {
  const node = preview ? graph.getNode(preview.spriteId) : undefined
  if (!preview || !node) return
  const image = r.ck.MakeImage(
    {
      width: preview.width,
      height: preview.height,
      alphaType: r.ck.AlphaType.Unpremul,
      colorType: r.ck.ColorType.RGBA_8888,
      colorSpace: r.ck.ColorSpace.SRGB
    },
    preview.pixels,
    preview.width * 4
  )
  if (!image) return
  const geometry = createSceneGeometry(graph, null, r.chromeMotion)
  canvas.save()
  canvas.translate(r.panX, r.panY)
  canvas.scale(r.zoom, r.zoom)
  canvas.concat(geometry.worldMatrix(node))
  canvas.drawImageRectOptions(
    image,
    r.ck.XYWHRect(0, 0, preview.width, preview.height),
    r.ck.XYWHRect(0, 0, node.width, node.height),
    r.ck.FilterMode.Nearest,
    r.ck.MipmapMode.None,
    null
  )
  canvas.restore()
  image.delete()
}
