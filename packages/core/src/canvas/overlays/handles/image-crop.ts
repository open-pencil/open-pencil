import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { applyImageFill } from '#core/canvas/fills/paint'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { HANDLE_HALF_SIZE } from '#core/constants'
import {
  editedImageCrop,
  editedImageCropLayoutWithGeometry
} from '#core/editor/handles/image-crop'
import type { ImageCropEdit } from '#core/editor/types'
import {
  imageCropCorners,
  type ImageCropLayout,
  type RotationPreview,
  type SceneGeometry
} from '#core/geometry'

import { polyline, strokeWithShadow } from './gradient'

const SOURCE_PREVIEW_OPACITY = 0.35

function drawHandle(r: SkiaRenderer, canvas: Canvas, point: Vector) {
  const rect = r.ck.LTRBRect(
    point.x - HANDLE_HALF_SIZE,
    point.y - HANDLE_HALF_SIZE,
    point.x + HANDLE_HALF_SIZE,
    point.y + HANDLE_HALF_SIZE
  )
  r.auxFill.setShader(null)
  r.auxFill.setMaskFilter(null)
  r.auxFill.setAlphaf(1)
  r.auxFill.setColor(r.ck.WHITE)
  canvas.drawRect(rect, r.auxFill)
  canvas.drawRect(rect, r.selectionPaint)
}

function drawCropChrome(r: SkiaRenderer, canvas: Canvas, layout: ImageCropLayout) {
  strokeWithShadow(r, canvas, polyline(r, layout.image, true))
  strokeWithShadow(r, canvas, polyline(r, layout.viewport, true))
  canvas.drawLine(
    layout.image[1].x,
    layout.image[1].y,
    layout.rotation.x,
    layout.rotation.y,
    r.selectionPaint
  )
  for (const handle of layout.handles) drawHandle(r, canvas, handle.point)
  drawHandle(r, canvas, layout.rotation)
}

function drawSourceOutsideViewport(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  edit: ImageCropEdit,
  edited: NonNullable<ReturnType<typeof editedImageCrop>>,
  geometry: SceneGeometry
) {
  const paint = r.auxFill
  const source = polyline(
    r,
    imageCropCorners(edited.transform, edited.node.width, edited.node.height),
    true
  )
  canvas.save()
  try {
    canvas.concat(geometry.screenMatrix(edited.node, r))
    const stroke = edit.paint === 'strokes' ? edited.node.strokes[edit.index] : undefined
    if (!applyImageFill(r, edited.paint, edited.node, graph, paint, stroke)) return
    paint.setAlphaf(edited.paint.opacity * SOURCE_PREVIEW_OPACITY)
    canvas.save()
    try {
      canvas.clipRect(
        r.ck.LTRBRect(0, 0, edited.node.width, edited.node.height),
        r.ck.ClipOp.Difference,
        true
      )
      canvas.drawPath(source, paint)
    } finally {
      canvas.restore()
    }
  } finally {
    paint.setShader(null)
    paint.setAlphaf(1)
    source.delete()
    canvas.restore()
  }
}

/** The uncropped source and screen-sized manipulation chrome for one valid Crop image paint. */
export function drawImageCropHandles(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  edit: ImageCropEdit | null | undefined,
  preview?: RotationPreview | null
): void {
  const edited = editedImageCrop(graph, edit)
  const geometry = r.sceneGeometry(graph, preview)
  const layout = editedImageCropLayoutWithGeometry(graph, edit, r, geometry)
  if (!edited || !edit || !layout) return
  drawSourceOutsideViewport(r, canvas, graph, edit, edited, geometry)
  drawCropChrome(r, canvas, layout)
}
