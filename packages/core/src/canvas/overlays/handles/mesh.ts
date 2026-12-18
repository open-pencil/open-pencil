import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { drawEditHandle, drawEditPoint } from '#core/canvas/overlays/node-edit'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { editedMeshLayout } from '#core/editor/handles/mesh'
import type { MeshEdit } from '#core/editor/types'
import type { RotationPreview } from '#core/geometry'

import { polyline, strokeWithShadow } from './gradient'

/**
 * A mesh gradient's grid, points, and the selected point's handles, for the paint whose picker is
 * open: the grid as a gradient's axis is drawn, the points and handles as vector editing draws
 * them.
 */
export function drawMeshHandles(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  edit: MeshEdit | null | undefined,
  preview?: RotationPreview | null
): void {
  const layout = editedMeshLayout(graph, edit, r, preview)
  if (!layout || !edit) return
  for (const edge of layout.edges) strokeWithShadow(r, canvas, polyline(r, edge, false))
  for (const handle of layout.handles) {
    drawEditHandle(r, canvas, handle.anchor, handle.end, 'idle')
  }
  for (const point of layout.points) {
    drawEditPoint(r, canvas, point.center, point.index === edit.point)
  }
}
