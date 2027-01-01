import type { Canvas, Color, Paint, PathEffect } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { ResourceCache } from '#core/cache/resource'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { strokeNodeShape } from '#core/canvas/strokes/draw'
import { SECTION_HOVER_STROKE_WIDTH } from '#core/constants'
import { viewportMatrix, type RotationPreview, type SceneGeometry } from '#core/geometry'

/** Dashes drawn each frame, by their on and off lengths at the zoom they were made for. */
const MAX_CACHED_DASHES = 32

export type DashEffectCache = ResourceCache<string, PathEffect>

export function createDashEffectCache(): DashEffectCache {
  return new ResourceCache({ maxEntries: MAX_CACHED_DASHES, dispose: (effect) => effect.delete() })
}

/** A dash of `on` and `off` lengths, kept between frames; the paint it goes on borrows it. */
export function dashEffect(r: SkiaRenderer, on: number, off: number, phase = 0): PathEffect {
  const key = `${on},${off},${phase}`
  const cached = r.dashEffects.get(key)
  if (cached) return cached
  const effect = r.ck.PathEffect.MakeDash([on, off], phase)
  r.dashEffects.set(key, effect)
  return effect
}

/** An outline sized in screen pixels, so it looks the same at every zoom. */
export interface ScreenStroke {
  color: Color
  /** Line width in screen pixels; one by default. */
  width?: number
  /** Dash and gap lengths in screen pixels; a solid line without. */
  dash?: readonly [dash: number, gap: number]
}

/**
 * Draw with the shared stroke paint set to `stroke` at the live zoom. Editor chrome draws this
 * way, every frame, in the overlay pass: the scene is cached and scaled while navigating, so
 * anything sized by the zoom must not be drawn there. The paint is reset afterwards, since it is
 * shared; the dash comes from the renderer's cache, so a frame makes none.
 */
export function withScreenStroke(
  r: SkiaRenderer,
  stroke: ScreenStroke,
  draw: (paint: Paint) => void
): void {
  const dash = stroke.dash ? dashEffect(r, stroke.dash[0] / r.zoom, stroke.dash[1] / r.zoom) : null
  r.auxStroke.setStrokeWidth((stroke.width ?? 1) / r.zoom)
  r.auxStroke.setColor(stroke.color)
  if (dash) r.auxStroke.setPathEffect(dash)
  try {
    draw(r.auxStroke)
  } finally {
    if (dash) r.auxStroke.setPathEffect(null)
  }
}

/** Draw in `node`'s own coordinates, placed where it is on screen. */
export function inNodeSpace(
  r: SkiaRenderer,
  canvas: Canvas,
  geometry: SceneGeometry,
  node: SceneNode,
  draw: () => void
): void {
  canvas.save()
  try {
    canvas.concat(geometry.screenMatrix(node, r))
    draw()
  } finally {
    canvas.restore()
  }
}

/**
 * Outlines a tilted layer's corners as they are drawn, `width` screen pixels wide all round, which
 * drawing in the layer's own axes would thin where it leans away. False for a layer that is flat.
 */
export function outlineTilted(
  r: SkiaRenderer,
  canvas: Canvas,
  geometry: SceneGeometry,
  node: SceneNode,
  paint: Paint
): boolean {
  if (!geometry.isTilted(node)) return false
  const corners = geometry.drawnCorners(node)
  if (corners.length === 0) return true
  const builder = new r.ck.PathBuilder()
  builder.addPolygon(
    corners.flatMap(({ x, y }) => [x, y]),
    true
  )
  const path = builder.detachAndDelete()
  canvas.save()
  canvas.concat(viewportMatrix(r))
  canvas.drawPath(path, paint)
  canvas.restore()
  path.delete()
  return true
}

/** Outline the bounds of the layer `nodeId`, if it exists, with `stroke`. */
export function outlineNode(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  nodeId: string | null | undefined,
  stroke: ScreenStroke,
  preview?: RotationPreview | null
): void {
  const node = nodeId ? graph.getNode(nodeId) : undefined
  if (!node) return
  const geometry = r.sceneGeometry(graph, preview)
  // The box the layer is drawn as, an open timeline's size included.
  const drawn = geometry.node(node)
  withScreenStroke(r, stroke, (paint) => {
    if (outlineTilted(r, canvas, geometry, node, paint)) return
    inNodeSpace(r, canvas, geometry, node, () =>
      canvas.drawRect(r.ltrb(0, 0, drawn.width, drawn.height), paint)
    )
  })
}

/** Outlines the hovered layer in its outline colour, a section with its heavier stroke. */
export function outlineHoveredNode(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  preview?: RotationPreview | null
): void {
  r.auxStroke.setStrokeWidth((node.type === 'SECTION' ? SECTION_HOVER_STROKE_WIDTH : 1) / r.zoom)
  r.auxStroke.setColor(r.outlineColor(node, graph))
  r.auxStroke.setPathEffect(null)
  const geometry = r.sceneGeometry(graph, preview)
  if (outlineTilted(r, canvas, geometry, node, r.auxStroke)) return
  canvas.save()
  canvas.concat(geometry.screenMatrix(node, r))
  // The shape the layer is drawn as, an open timeline's size and corners included.
  strokeNodeShape(r, canvas, geometry.node(node), r.auxStroke)
  canvas.restore()
}
