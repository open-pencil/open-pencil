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
  type ImageCropHandle,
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

function sideAxes(handle: ImageCropHandle, image: ImageCropLayout['image']) {
  switch (handle) {
    case 'north':
      return { along: unit(image[0], image[1]), across: unit(image[0], image[3]) }
    case 'east':
      return { along: unit(image[1], image[2]), across: unit(image[1], image[0]) }
    case 'south':
      return { along: unit(image[3], image[2]), across: unit(image[3], image[0]) }
    case 'west':
      return { along: unit(image[0], image[3]), across: unit(image[0], image[1]) }
    default:
      return null
  }
}

function cornerAxes(handle: ImageCropHandle, image: ImageCropLayout['image']) {
  function bend(first: Vector, toward: Vector) {
    let second = { x: -first.y, y: first.x }
    if (second.x * toward.x + second.y * toward.y < 0) second = { x: -second.x, y: -second.y }
    return [first, second] as const
  }

  switch (handle) {
    case 'north-west':
      return bend(unit(image[0], image[1]), unit(image[0], image[3]))
    case 'north-east':
      return bend(unit(image[1], image[0]), unit(image[1], image[2]))
    case 'south-east':
      return bend(unit(image[2], image[3]), unit(image[2], image[1]))
    case 'south-west':
      return bend(unit(image[3], image[2]), unit(image[3], image[0]))
    default:
      return null
  }
}

function drawSideHandle(
  r: SkiaRenderer,
  canvas: Canvas,
  layout: ImageCropLayout,
  handle: ImageCropLayout['handles'][number]
) {
  const axes = sideAxes(handle.handle, layout.image)
  if (!axes) return
  const { point } = handle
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

function drawCornerHandle(
  r: SkiaRenderer,
  canvas: Canvas,
  layout: ImageCropLayout,
  handle: ImageCropLayout['handles'][number]
) {
  const axes = cornerAxes(handle.handle, layout.image)
  if (!axes) return
  const { point } = handle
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
  for (const handle of layout.handles) {
    if (sideAxes(handle.handle, layout.image)) drawSideHandle(r, canvas, layout, handle)
    else drawCornerHandle(r, canvas, layout, handle)
  }
  drawSquareHandle(r, canvas, layout.rotation)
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
