import type { Canvas, Paint, Shader } from '@open-pencil/canvaskit'
import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { patternTileLayout, type PatternTileLayout } from '@open-pencil/scene-graph/paints'

import { grainCellsPerUnit } from '#core/canvas/dither/render'
import { markShaded } from '#core/canvas/fills/shaded'
import { drawingPictureRasterizedByExport } from '#core/canvas/images/exporting'
import { drawLaidOutByShader } from '#core/canvas/images/sampling'
import { withWorldViewport } from '#core/canvas/renderer/picture'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'

import { patternTileKey, patternTilesOf, type PatternTiles } from './tiles'

const UNBOUNDED_VIEWPORT = { minX: -1e9, minY: -1e9, maxX: 1e9, maxY: 1e9 }

/** The id Figma saves for a pattern with no source layer: `-1:-1` as unsigned GUID parts. */
const NO_PATTERN_SOURCE = '4294967295:4294967295'

/** Figma draws a pattern with no source as grey squares on a grid, one at the layer's center. */
const PLACEHOLDER_PITCH = 24
const PLACEHOLDER_SQUARE = 4
const PLACEHOLDER_GREY = 235 / 255

export type DrawSourceFills = (
  r: SkiaRenderer,
  canvas: Canvas,
  source: SceneNode,
  graph: SceneGraph
) => void

function hasVisibleOwnFill(source: SceneNode): boolean {
  return (
    source.fills.some((fill) => fill.visible) ||
    (source.vectorNetwork?.regions.some((region) => region.fills?.some((fill) => fill.visible)) ??
      false)
  )
}

function drawsAsLayer(source: SceneNode): boolean {
  return source.visible && !source.internalOnly && !source.isMask
}

function drawSourceLayer(r: SkiaRenderer, canvas: Canvas, source: SceneNode, graph: SceneGraph) {
  canvas.translate(-source.x, -source.y)
  withWorldViewport(r, UNBOUNDED_VIEWPORT, () => r.renderNode(canvas, graph, source.id, {}))
}

function recordPatternTile(
  r: SkiaRenderer,
  source: SceneNode,
  graph: SceneGraph,
  layout: PatternTileLayout,
  drawSourceFills: DrawSourceFills
): Shader {
  const tile = r.ck.LTRBRect(0, 0, layout.rect.width, layout.rect.height)
  const recorder = new r.ck.PictureRecorder()
  // Pattern tiles draw into their own picture, independent of any enclosing backdrop-free layer.
  const backdropDepth = r.backdropFreeLayers.length
  r.backdropFreeLayers.push(false)
  try {
    const canvas = recorder.beginRecording(tile)
    drawingPictureRasterizedByExport(r.images, canvas, () => {
      for (const position of layout.positions) {
        canvas.save()
        canvas.translate(position.x, position.y)
        canvas.scale(layout.scale, layout.scale)
        if (drawsAsLayer(source)) {
          drawSourceLayer(r, canvas, source, graph)
        } else {
          drawSourceFills(r, canvas, source, graph)
        }
        canvas.restore()
      }
    })
    const picture = recorder.finishRecordingAsPicture()
    const shader = picture.makeShader(
      r.ck.TileMode.Repeat,
      r.ck.TileMode.Repeat,
      r.ck.FilterMode.Linear,
      undefined,
      tile
    )
    picture.delete()
    return shader
  } finally {
    r.backdropFreeLayers.length = backdropDepth
    recorder.delete()
  }
}

function canDrawSource(tiles: PatternTiles, source: SceneNode): boolean {
  if (source.width <= 0 || source.height <= 0 || tiles.sourcesInProgress.has(source.id)) {
    return false
  }
  return drawsAsLayer(source) || hasVisibleOwnFill(source)
}

function recordWithoutReentry(
  r: SkiaRenderer,
  tiles: PatternTiles,
  source: SceneNode,
  fill: Fill,
  graph: SceneGraph,
  drawSourceFills: DrawSourceFills
): Shader {
  tiles.sourcesInProgress.add(source.id)
  try {
    const layout = patternTileLayout(source, fill)
    return drawLaidOutByShader(r, () =>
      recordPatternTile(r, source, graph, layout, drawSourceFills)
    )
  } finally {
    tiles.sourcesInProgress.delete(source.id)
  }
}

function setShaderOn(r: SkiaRenderer, paints: readonly Paint[], shader: Shader): void {
  for (const paint of paints) {
    paint.setShader(shader)
    markShaded(r, paint)
  }
}

function placeholderShader(r: SkiaRenderer, node: SceneNode): Shader {
  const tile = r.ck.LTRBRect(0, 0, PLACEHOLDER_PITCH, PLACEHOLDER_PITCH)
  const recorder = new r.ck.PictureRecorder()
  const paint = new r.ck.Paint()
  try {
    const canvas = recorder.beginRecording(tile)
    paint.setColorComponents(PLACEHOLDER_GREY, PLACEHOLDER_GREY, PLACEHOLDER_GREY, 1)
    const start = (PLACEHOLDER_PITCH - PLACEHOLDER_SQUARE) / 2
    const end = start + PLACEHOLDER_SQUARE
    canvas.drawRect(r.ck.LTRBRect(start, start, end, end), paint)
    const picture = recorder.finishRecordingAsPicture()
    const origin = (size: number) => size / 2 - PLACEHOLDER_PITCH / 2
    const shader = picture.makeShader(
      r.ck.TileMode.Repeat,
      r.ck.TileMode.Repeat,
      r.ck.FilterMode.Linear,
      r.ck.Matrix.translated(origin(node.width), origin(node.height)),
      tile
    )
    picture.delete()
    return shader
  } finally {
    paint.delete()
    recorder.delete()
  }
}

/** A pattern whose source is not in the document draws Figma's placeholder grid. */
function drawPlaceholder(r: SkiaRenderer, paints: readonly Paint[], node: SceneNode): true {
  const shader = placeholderShader(r, node)
  setShaderOn(r, paints, shader)
  shader.delete()
  return true
}

/**
 * Sets Figma's placeholder grid on `paint` when `fill`'s pattern has no source in the document,
 * for a paint of its own, which does not tile a source (`makeFillPaint`).
 */
export function applyPatternPlaceholder(
  r: SkiaRenderer,
  fill: Fill,
  node: SceneNode,
  graph: SceneGraph,
  paint: Paint
): boolean {
  const sourceId = fill.sourceNodeId
  if (sourceId && sourceId !== NO_PATTERN_SOURCE) {
    if (sourceId === node.id || sourceId === node.source.id) return false
    const tiles = patternTilesOf(r)
    tiles.prepare(graph, r.fontGeneration)
    if (!tiles.unresolvedSources.has(sourceId) && tiles.resolveSource(graph, sourceId)) return false
    tiles.addTarget(sourceId, node.id)
  }
  return drawPlaceholder(r, [paint], node)
}

export function applyPatternFill(
  r: SkiaRenderer,
  fill: Fill,
  node: SceneNode,
  graph: SceneGraph,
  drawSourceFills: DrawSourceFills,
  paints: readonly Paint[] = [r.fillPaint]
): boolean {
  const sourceId = fill.sourceNodeId
  if (!sourceId || sourceId === NO_PATTERN_SOURCE) return drawPlaceholder(r, paints, node)
  if (sourceId === node.id || sourceId === node.source.id) return false
  const tiles = patternTilesOf(r)
  tiles.prepare(graph, r.fontGeneration)
  if (tiles.unresolvedSources.has(sourceId)) {
    tiles.addTarget(sourceId, node.id)
    return drawPlaceholder(r, paints, node)
  }
  const key = patternTileKey(sourceId, fill, grainCellsPerUnit(r))
  const nested = tiles.sourcesInProgress.size > 0
  const cached = nested ? undefined : tiles.shaders.get(key)
  if (cached) {
    tiles.addTarget(cached.sourceId, node.id)
    setShaderOn(r, paints, cached.shader)
    return true
  }
  const source = tiles.resolveSource(graph, sourceId)
  if (!source) {
    tiles.addTarget(sourceId, node.id)
    return drawPlaceholder(r, paints, node)
  }
  tiles.addTarget(source.id, node.id)
  if (!canDrawSource(tiles, source)) {
    return false
  }
  const dependsOnRenderState = nested || r.viewportImageRendering
  const shader = recordWithoutReentry(r, tiles, source, fill, graph, drawSourceFills)
  setShaderOn(r, paints, shader)
  if (dependsOnRenderState || !tiles.shaders.set(key, { shader, sourceId: source.id })) {
    shader.delete()
  }
  return true
}
