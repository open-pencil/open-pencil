import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { parseColor } from '@open-pencil/scene-graph/color'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { SHADER_HANDLE, shaderHandleLayout } from '#core/editor/handles/shader'
import type { ShaderEdit } from '#core/editor/types'
import type { RotationPreview } from '#core/geometry'

import { drawDot, polyline, strokeWithShadow } from './gradient'

/** A point an item of a list places, shown in the item's colour inside a white ring. */
function drawColorDot(r: SkiaRenderer, canvas: Canvas, point: Vector, color: string) {
  drawDot(r, canvas, point)
  const { r: red, g, b, a } = parseColor(color)
  const paint = r.auxFill
  paint.setColorComponents(red, g, b, a)
  canvas.drawCircle(point.x, point.y, SHADER_HANDLE.dotRadius - 1.5, paint)
  paint.setColorComponents(1, 1, 1, 1)
}

/**
 * The handles of the shader component whose settings are open: a dot on each point it places,
 * coloured for an item with a colour, and a line from a shape's centre to each of its sides and
 * to the dot that turns it.
 */
export function drawShaderHandles(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  edit: ShaderEdit | null | undefined,
  preview?: RotationPreview | null
): void {
  const layout = shaderHandleLayout(graph, edit, r, preview)
  for (const handle of layout) {
    if (handle.centerScreen)
      strokeWithShadow(r, canvas, polyline(r, [handle.centerScreen, handle.screen], false))
  }
  for (const handle of layout) {
    if (handle.kind === 'point' && handle.color)
      drawColorDot(r, canvas, handle.screen, handle.color)
    else drawDot(r, canvas, handle.screen)
  }
}
