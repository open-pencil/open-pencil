import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneNode } from '@open-pencil/scene-graph'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'

import { setPaintBlendMode } from '#core/canvas/blend/modes'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'

/** Draws the picture an export has of a layer, placed on the page, if it has one. */
export function drawExportPicture(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  parentWorld: () => Mat3
): boolean {
  const picture = r.images.exporting?.target?.pictures?.get(node.id)
  if (!picture) return false
  const fromPage = Matrix.invert(parentWorld())
  if (!fromPage) return true
  const { image, bounds } = picture
  canvas.save()
  canvas.concat(fromPage)
  r.opacityPaint.setAlphaf(1)
  setPaintBlendMode(r, r.opacityPaint, node.blendMode)
  canvas.drawImageRectOptions(
    image,
    r.ck.LTRBRect(0, 0, image.width(), image.height()),
    r.ck.LTRBRect(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY),
    r.ck.FilterMode.Linear,
    r.ck.MipmapMode.None,
    r.opacityPaint
  )
  r.opacityPaint.setBlendMode(r.ck.BlendMode.SrcOver)
  canvas.restore()
  return true
}
