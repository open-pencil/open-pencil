import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { getCachedMaskBlur } from '#core/canvas/effects'
import { applyImageFill } from '#core/canvas/fills/paint'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { HANDLE_HALF_SIZE } from '#core/constants'
import { editedImageCrop, editedImageCropLayoutWithGeometry } from '#core/editor/handles/image-crop'
import type { ImageCropEdit } from '#core/editor/types'
import {
  imageCropCorners,
  type ImageCropLayout,
  type RotationPreview,
  type SceneGeometry
} from '#core/geometry'

import { polyline, strokeWithShadow } from './gradient'

const SOURCE_PREVIEW_OPACITY = 0.35
const SIDE_HANDLE_LENGTH = 12
const SIDE_HANDLE_WIDTH = 4
const CORNER_HANDLE_LENGTH = 9
const CORNER_HANDLE_WIDTH = 3
/** A side too short to fit a bar between its corners' brackets shows none. */
const MIN_BARRED_SIDE = 2 * CORNER_HANDLE_LENGTH + 2 * SIDE_HANDLE_LENGTH

function drawSquareHandle(r: SkiaRenderer, canvas: Canvas, point: Vector) {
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

function unit(from: Vector, to: Vector): Vector {
  const x = to.x - from.x
  const y = to.y - from.y
  const length = Math.hypot(x, y)
  return length > 0 ? { x: x / length, y: y / length } : { x: 1, y: 0 }
}

/** The bar in the middle of one side of the layer, from corner `from` to corner `to`. */
function drawSideHandle(r: SkiaRenderer, canvas: Canvas, from: Vector, to: Vector) {
  if (Math.hypot(to.x - from.x, to.y - from.y) < MIN_BARRED_SIDE) return
  const along = unit(from, to)
  const axes = { along, across: { x: -along.y, y: along.x } }
  const point = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }
  const halfLength = SIDE_HANDLE_LENGTH / 2
  const halfWidth = SIDE_HANDLE_WIDTH / 2
  const corners = [
    {
      x: point.x - axes.along.x * halfLength - axes.across.x * halfWidth,
      y: point.y - axes.along.y * halfLength - axes.across.y * halfWidth
    },
    {
      x: point.x + axes.along.x * halfLength - axes.across.x * halfWidth,
      y: point.y + axes.along.y * halfLength - axes.across.y * halfWidth
    },
    {
      x: point.x + axes.along.x * halfLength + axes.across.x * halfWidth,
      y: point.y + axes.along.y * halfLength + axes.across.y * halfWidth
    },
    {
      x: point.x - axes.along.x * halfLength + axes.across.x * halfWidth,
      y: point.y - axes.along.y * halfLength + axes.across.y * halfWidth
    }
  ]
  const path = polyline(r, corners, true)
  r.auxFill.setShader(null)
  r.auxFill.setMaskFilter(null)
  r.auxFill.setAlphaf(1)
  r.auxFill.setColor(r.ck.WHITE)
  canvas.drawPath(path, r.auxFill)
  canvas.drawPath(path, r.selectionPaint)
  path.delete()
}

/** The bracket on one corner of the layer, along the sides to the corners beside it. */
function drawCornerHandle(
  r: SkiaRenderer,
  canvas: Canvas,
  point: Vector,
  beside: readonly [Vector, Vector]
) {
  const axes = beside.map((corner) => unit(point, corner))
  const path = polyline(
    r,
    [
      {
        x: point.x + axes[0].x * CORNER_HANDLE_LENGTH,
        y: point.y + axes[0].y * CORNER_HANDLE_LENGTH
      },
      point,
      {
        x: point.x + axes[1].x * CORNER_HANDLE_LENGTH,
        y: point.y + axes[1].y * CORNER_HANDLE_LENGTH
      }
    ],
    false
  )
  const paint = r.auxStroke
  paint.setPathEffect(null)
  paint.setStrokeWidth(CORNER_HANDLE_WIDTH + 1)
  paint.setMaskFilter(getCachedMaskBlur(r, 1))
  paint.setColorComponents(0, 0, 0, 0.35)
  canvas.drawPath(path, paint)
  paint.setMaskFilter(null)
  paint.setStrokeWidth(CORNER_HANDLE_WIDTH)
  paint.setColorComponents(1, 1, 1, 1)
  canvas.drawPath(path, paint)
  path.delete()
}

/** The picture's outline and rotation handle, and the layer's handles, which crop the picture. */
function drawCropChrome(r: SkiaRenderer, canvas: Canvas, layout: ImageCropLayout) {
  const { image, viewport, rotation } = layout
  strokeWithShadow(r, canvas, polyline(r, image, true))
  strokeWithShadow(r, canvas, polyline(r, viewport, true))
  canvas.drawLine(image[1].x, image[1].y, rotation.x, rotation.y, r.selectionPaint)
  for (const [index, corner] of viewport.entries()) {
    const next = viewport[(index + 1) % viewport.length]
    drawSideHandle(r, canvas, corner, next)
    drawCornerHandle(r, canvas, corner, [next, viewport[(index + 3) % viewport.length]])
  }
  drawSquareHandle(r, canvas, rotation)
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
