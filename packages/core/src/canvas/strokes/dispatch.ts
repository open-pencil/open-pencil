import type { Canvas, Path } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode, Stroke, VectorNetwork } from '@open-pencil/scene-graph'
import {
  collectArrowEndpoints,
  trimArrowShafts,
  type PlainEndCap
} from '@open-pencil/scene-graph/arrow-caps'
import { strokeSideWeights, vectorStrokeMode } from '@open-pencil/scene-graph/geometry'
import { trimsStrokes, type PathTrim } from '@open-pencil/scene-graph/motion'
import { addStrokeRunToPath, strokeRuns } from '@open-pencil/scene-graph/paths'
import type { Color } from '@open-pencil/scene-graph/primitives'

import { fillGeometryPath } from '#core/canvas/boolean'
import { unitedOutline, unitedPath } from '#core/canvas/paths/union'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import {
  configureStrokePaint,
  drawArrowHeads,
  endCapPath,
  forVisibleStrokes,
  getStrokeCapEntity,
  getStrokeJoinEntity,
  normalizeDashPattern,
  strokeEndCaps,
  trimmedStrokePath,
  withStrokeDash
} from '#core/canvas/strokes/draw'
import { drawIndividualSideStrokes } from '#core/canvas/strokes/sides'
import { savedGlyphsAtDrawnBaselines } from '#core/canvas/text/derived'
import { vectorNetworkToCenterlinePath, vectorNetworkToPath } from '#core/vector'
import { isOpenVectorNetwork } from '#core/vector/connectivity'

import { drawLineStroke } from './line'
import { drawOutlinedDashes } from './outlined-dashes'
import { regionStrokeOutline } from './regions'
import { drawDashedRectStroke, strokeDashesByOutline } from './sides'

/** A stroke whose ends may each take a cap of their own, over a line that then stops flat. */
type CappedStroke = Stroke & { endCaps?: readonly PlainEndCap[] }

function withEndCaps(node: SceneNode, network: VectorNetwork | null, stroke: Stroke): CappedStroke {
  const endCaps = network && strokeEndCaps(network, stroke, node.strokeCap)
  return endCaps ? { ...stroke, cap: 'NONE', endCaps } : stroke
}

/** `outlines` joined with the stroke's end caps, so a translucent stroke shows no seam there. */
function joinEndCaps(r: SkiaRenderer, outlines: Path[], stroke: CappedStroke): Path[] {
  if (!stroke.endCaps?.length) return outlines
  const pieces = [...outlines, ...stroke.endCaps.map((cap) => endCapPath(r, cap, stroke.weight))]
  const joined = unitedPath(r, pieces)
  if (!joined) return pieces
  for (const piece of pieces) piece.delete()
  return [joined]
}

function drawVectorStrokeGeometry(
  r: SkiaRenderer,
  canvas: Canvas,
  sg: Path[],
  sc: Color,
  opacity: number
): void {
  r.fillPaint.setColorComponents(sc.r, sc.g, sc.b, sc.a)
  r.fillPaint.setAlphaf(opacity)
  for (const p of sg) canvas.drawPath(p, r.fillPaint)
}

export function vectorStrokePaths(r: SkiaRenderer, node: SceneNode): Path[] | null {
  if (!node.vectorNetwork) return null
  const cached = r.nodePaths.vectorStroke.get(node.id)
  if (cached) return cached

  // A path per run, so the corners inside a run join and only its open ends take caps.
  const { segments, vertices } = node.vectorNetwork
  const paths = strokeRuns(segments).map((run) => {
    const path = new r.ck.PathBuilder()
    addStrokeRunToPath(path, run, segments, vertices)
    return path.detachAndDelete()
  })

  if (paths.length === 0) return null
  r.nodePaths.store(r.nodePaths.vectorStroke, node.id, paths)
  return paths
}

/**
 * Stroke outlines are cached under `<nodeId>|…`, which `NodePathCaches.invalidate` removes. The
 * ends' own caps need no part: they follow the vector network, whose change clears the cache.
 */
function strokeOutlineKey(
  node: SceneNode,
  stroke: CappedStroke,
  source: 'runs' | 'regions' | 'closed' | 'open' | 'trimmed' | 'united' | 'united-sided'
): string {
  const cap = stroke.cap ?? node.strokeCap
  const join = stroke.join ?? node.strokeJoin
  return [node.id, source, stroke.weight, cap, join, node.strokeMiterLimit].join('|')
}

function drawVectorPathStrokes(
  r: SkiaRenderer,
  canvas: Canvas,
  vectorPaths: Path[],
  stroke: CappedStroke,
  sc: Color,
  miterLimit: number,
  outlineCacheKey?: string
): void {
  const dash = normalizeDashPattern(stroke.dashPattern)
  if (dash.length > 0) {
    r.strokePaint.setColorComponents(sc.r, sc.g, sc.b, sc.a)
    r.strokePaint.setAlphaf(stroke.opacity)
    r.strokePaint.setStrokeWidth(stroke.weight)
    r.strokePaint.setStrokeCap(getStrokeCapEntity(r, stroke.cap ?? 'NONE'))
    r.strokePaint.setStrokeJoin(getStrokeJoinEntity(r, stroke.join ?? 'MITER'))
    r.strokePaint.setStrokeMiter(miterLimit)
    withStrokeDash(r, dash, 0, () => {
      for (const vp of vectorPaths) canvas.drawPath(vp, r.strokePaint)
    })
    if (!stroke.endCaps) return
    r.fillPaint.setColorComponents(sc.r, sc.g, sc.b, sc.a)
    r.fillPaint.setAlphaf(stroke.opacity)
    for (const cap of stroke.endCaps) {
      const path = endCapPath(r, cap, stroke.weight)
      canvas.drawPath(path, r.fillPaint)
      path.delete()
    }
    return
  }
  const strokeOpts = {
    width: stroke.weight,
    miter_limit: miterLimit,
    cap: getStrokeCapEntity(r, stroke.cap ?? 'NONE'),
    join: getStrokeJoinEntity(r, stroke.join ?? 'MITER')
  }
  r.fillPaint.setColorComponents(sc.r, sc.g, sc.b, sc.a)
  r.fillPaint.setAlphaf(stroke.opacity)

  const cached = outlineCacheKey ? r.nodePaths.strokeOutline.get(outlineCacheKey) : undefined
  if (cached) {
    for (const outline of cached) canvas.drawPath(outline, r.fillPaint)
    return
  }
  const lines: Path[] = []
  for (const vp of vectorPaths) {
    const outline = vp.makeStroked(strokeOpts)
    if (outline) lines.push(outline)
  }
  const outlines = joinEndCaps(r, lines, stroke)
  for (const outline of outlines) canvas.drawPath(outline, r.fillPaint)
  // Drawing copies the outline, so one without a cache key is done with here.
  if (outlineCacheKey) r.nodePaths.store(r.nodePaths.strokeOutline, outlineCacheKey, outlines)
  else for (const outline of outlines) outline.delete()
}

/**
 * Draws a dashed stroke on a rectangle, frame, section, or component set with Figma's dash
 * layout, and returns false when the stroke has no dashes or has round or square dash ends on
 * sides of their own weights, which that layout does not cover.
 */
export function drawFigmaDashes(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  stroke: SceneNode['strokes'][0]
): boolean {
  const dash = normalizeDashPattern(stroke.dashPattern)
  if (dash.length === 0) return false
  if (strokeDashesByOutline(node, stroke)) {
    drawDashedRectStroke(r, canvas, node, stroke, strokeSideWeights(node, stroke), dash)
  } else if (node.independentStrokeWeights) {
    return false
  } else {
    drawOutlinedDashes(r, canvas, node, stroke, dash)
  }
  return true
}

function drawRegularStroke(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  stroke: SceneNode['strokes'][0],
  sc: Color
): void {
  configureStrokePaint(r, node, stroke, sc)
  withStrokeDash(r, normalizeDashPattern(stroke.dashPattern), 0, () => {
    if (node.independentStrokeWeights && r.isRectangularType(node.type)) {
      drawIndividualSideStrokes(r, canvas, node, stroke)
    } else if (!r.isRectangularType(node.type) || !drawFigmaDashes(r, canvas, node, stroke)) {
      r.drawStrokeWithAlign(canvas, node, stroke.align)
    }
  })
}

function drawNodeStroke(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  stroke: CappedStroke,
  sc: Color,
  sg: Path[] | null,
  vectorPaths: Path[] | null,
  strokeRunPaths: Path[] | null
): void {
  if (strokeRunPaths) {
    const outlineKey = strokeOutlineKey(node, stroke, 'runs')
    drawVectorPathStrokes(r, canvas, strokeRunPaths, stroke, sc, node.strokeMiterLimit, outlineKey)
    return
  }
  if (!sg) {
    if (vectorPaths) drawAlignedVectorPathStrokes(r, canvas, node, vectorPaths, stroke, sc)
    else drawRegularStroke(r, canvas, node, stroke, sc)
    return
  }
  if (node.type === 'VECTOR' && stroke.align !== 'CENTER') {
    drawFillSideStrokeGeometry(r, canvas, node, stroke, sc, sg)
    return
  }
  const sidedTextStroke =
    node.type === 'TEXT' && stroke.align !== 'CENTER' && !isPathTextWithStrokeGeometry(node)
      ? glyphSideStrokeGeometry(r, node, stroke.align, sg)
      : null
  if (sidedTextStroke) {
    drawVectorStrokeGeometry(r, canvas, sidedTextStroke, sc, stroke.opacity)
    return
  }
  if (stroke.align !== 'INSIDE') {
    if (node.type === 'VECTOR' || node.type === 'TEXT') {
      drawVectorStrokeGeometry(r, canvas, sg, sc, stroke.opacity)
    } else drawRegularStroke(r, canvas, node, stroke, sc)
    return
  }

  canvas.save()
  r.clipNodeShape(canvas, node)
  drawVectorStrokeGeometry(r, canvas, sg, sc, stroke.opacity)
  canvas.restore()
}

export function isPathTextWithStrokeGeometry(node: SceneNode): boolean {
  return (
    node.type === 'TEXT' &&
    node.textPathData !== null &&
    (node.derivedTextGlyphs?.length ?? 0) > 0 &&
    node.strokeGeometry.length > 0
  )
}

/**
 * Strokes the part of a path a timeline keeps, from the path itself: the outlines saved or
 * cached for the whole stroke do not trim. An open path's stroke is centred whatever its
 * alignment, as Figma draws it.
 */
function paintTrimmedStrokes(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  graph: SceneGraph,
  trim: PathTrim
): void {
  const path = trimmedStrokePath(r, node, trim)
  if (!path) return
  try {
    // A stroke without its own cap or join takes the layer's, as the untrimmed stroke does.
    forVisibleStrokes(r, node, graph, (stroke, color) =>
      drawVectorPathStrokes(
        r,
        canvas,
        [path],
        { ...stroke, cap: stroke.cap ?? node.strokeCap, join: stroke.join ?? node.strokeJoin },
        color,
        node.strokeMiterLimit
      )
    )
  } finally {
    path.delete()
  }
}

/**
 * Draws arrow-cap heads for a stroke on a vector's open path ends. Runs after the shaft
 * regardless of which branch painted it, so heads survive fills, non-center alignment, corner
 * radii, and dashed shafts.
 */
function drawNodeArrowHeads(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  stroke: SceneNode['strokes'][0],
  color: Color
): void {
  if (node.type !== 'VECTOR' || !node.vectorNetwork) return
  const endpoints = collectArrowEndpoints(node.vectorNetwork, stroke.cap ?? node.strokeCap)
  if (endpoints.length > 0) {
    drawArrowHeads(r, canvas, endpoints, stroke.weight, color, stroke.opacity)
  }
}

export function paintNodeStrokes(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  graph: SceneGraph,
  sg: Path[] | null,
  vectorPaths: Path[] | null,
  vectorStroke: Path[] | null
): void {
  // A trim that keeps the whole path draws it as untrimmed, arrowheads and all.
  const trim = r.strokeTrim
  if (trim && (trim.start > 0 || trim.end < 1) && trimsStrokes(node)) {
    paintTrimmedStrokes(r, canvas, node, graph, trim)
    return
  }
  forVisibleStrokes(r, node, graph, (stroke, color) => {
    if (node.type === 'LINE') {
      drawLineStroke(r, canvas, node, stroke, color)
      return
    }
    const network = node.type === 'VECTOR' ? node.vectorNetwork : null
    const mode = network ? vectorStrokeMode(node, network, stroke, node.strokeCap) : 'outline'
    const capped = withEndCaps(node, network, stroke)
    if (network && mode === 'dashed') {
      const key = `${node.id}|centerline|${node.cornerRadius}`
      let centerline = r.nodePaths.strokeOutline.get(key)
      if (!centerline) {
        centerline = [vectorNetworkToCenterlinePath(r.ck, network, node.cornerRadius)]
        r.nodePaths.store(r.nodePaths.strokeOutline, key, centerline)
      }
      drawVectorPathStrokes(r, canvas, centerline, capped, color, node.strokeMiterLimit)
      drawNodeArrowHeads(r, canvas, node, stroke, color)
      return
    }
    if (network && mode === 'trimmed') {
      const cap = stroke.cap ?? node.strokeCap
      // The line stops short of a triangle or equilateral head, so it is stroked from its own
      // pulled-back copy rather than the cached paths; saved stroke geometry is already trimmed.
      const key = `${node.id}|trimmed|${cap}|${stroke.weight}|${node.cornerRadius}`
      let paths = r.nodePaths.strokeOutline.get(key)
      if (!paths) {
        paths = vectorNetworkToPath(
          r.ck,
          trimArrowShafts(network, cap, stroke.weight),
          node.cornerRadius
        )
        r.nodePaths.store(r.nodePaths.strokeOutline, key, paths)
      }
      drawVectorPathStrokes(
        r,
        canvas,
        paths,
        capped,
        color,
        node.strokeMiterLimit,
        strokeOutlineKey(node, capped, 'trimmed')
      )
      drawNodeArrowHeads(r, canvas, node, stroke, color)
      return
    }
    const strokeRunPaths = mode === 'runs' ? vectorStroke : null
    drawNodeStroke(r, canvas, node, capped, color, sg, vectorPaths, strokeRunPaths)
    drawNodeArrowHeads(r, canvas, node, stroke, color)
  })
}

/**
 * Strokes a vector's paths on the side its alignment takes, as a shape's stroke is: a centred
 * stroke twice as wide, kept inside its closed regions for `INSIDE` and outside them for
 * `OUTSIDE`. Open segments enclose nothing to take a side of, so they stroke centred.
 */
function drawAlignedVectorPathStrokes(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  vectorPaths: Path[],
  stroke: CappedStroke,
  sc: Color
): void {
  const miter = node.strokeMiterLimit
  if (node.vectorNetwork && node.vectorNetwork.regions.length > 1) {
    drawUnitedRegionStrokes(r, canvas, node, node.vectorNetwork, vectorPaths, stroke, sc)
    return
  }
  // `vectorNetworkToPath` lists a path for each region, then one for the open segments.
  const regions = node.vectorNetwork?.regions.length ?? 0
  const closed = vectorPaths.slice(0, regions)
  const inside = stroke.align === 'INSIDE' && closed.length > 0 ? unitedPath(r, closed) : null
  const sided = clipToStrokeSide(r, canvas, closed, stroke.align, inside)
  inside?.delete()
  if (!sided) {
    const outlineKey = strokeOutlineKey(node, stroke, 'regions')
    drawVectorPathStrokes(r, canvas, vectorPaths, stroke, sc, miter, outlineKey)
    return
  }
  const doubled: CappedStroke = { ...stroke, weight: stroke.weight * 2, endCaps: undefined }
  drawVectorPathStrokes(
    r,
    canvas,
    closed,
    doubled,
    sc,
    miter,
    strokeOutlineKey(node, doubled, 'closed')
  )
  canvas.restore()
  const open = vectorPaths.slice(regions)
  if (open.length > 0)
    drawVectorPathStrokes(
      r,
      canvas,
      open,
      stroke,
      sc,
      miter,
      strokeOutlineKey(node, stroke, 'open')
    )
}

function drawUnitedRegionStrokes(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  network: VectorNetwork,
  vectorPaths: Path[],
  stroke: SceneNode['strokes'][0],
  sc: Color
): void {
  const regions = network.regions.length
  const closed = vectorPaths.slice(0, regions)
  const inside =
    stroke.align === 'INSIDE' ? unitedOutline(r, `${node.id}|inside-stroke`, closed) : null
  const sided = clipToStrokeSide(r, canvas, closed, stroke.align, inside)
  const key = strokeOutlineKey(node, stroke, sided ? 'united-sided' : 'united')
  let outlines = r.nodePaths.strokeOutline.get(key)
  if (!outlines) {
    const outline = regionStrokeOutline(r, node, network, closed, stroke, sided)
    outlines = outline ? [outline] : []
    r.nodePaths.store(r.nodePaths.strokeOutline, key, outlines)
  }
  r.fillPaint.setColorComponents(sc.r, sc.g, sc.b, sc.a)
  r.fillPaint.setAlphaf(stroke.opacity)
  for (const outline of outlines) {
    canvas.drawPath(outline, r.fillPaint)
  }
  if (sided) {
    canvas.restore()
  }
  const open = vectorPaths.slice(regions)
  if (open.length > 0) {
    drawVectorPathStrokes(
      r,
      canvas,
      open,
      stroke,
      sc,
      node.strokeMiterLimit,
      strokeOutlineKey(node, stroke, 'open')
    )
  }
}

function clipToStrokeSide(
  r: SkiaRenderer,
  canvas: Canvas,
  closed: Path[],
  align: SceneNode['strokes'][0]['align'],
  inside: Path | null
): boolean {
  if (align === 'OUTSIDE' && closed.length > 0) {
    canvas.save()
    for (const path of closed) {
      canvas.clipPath(path, r.ck.ClipOp.Difference, true)
    }
    return true
  }
  if (align !== 'INSIDE' || !inside) {
    return false
  }
  canvas.save()
  canvas.clipPath(inside, r.ck.ClipOp.Intersect, true)
  return true
}

function drawFillSideStrokeGeometry(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  stroke: SceneNode['strokes'][0],
  sc: Color,
  sg: Path[]
): void {
  const fillPaths = r.getFillGeometry(node)
  const sideable = fillPaths && !(node.vectorNetwork && isOpenVectorNetwork(node.vectorNetwork))
  const inside = sideable && stroke.align === 'INSIDE' ? fillGeometryPath(r, node) : null
  const sided = sideable && clipToStrokeSide(r, canvas, fillPaths, stroke.align, inside)
  inside?.delete()
  if (!sided) {
    drawVectorStrokeGeometry(r, canvas, sg, sc, stroke.opacity)
    return
  }
  drawVectorStrokeGeometry(r, canvas, sg, sc, stroke.opacity)
  canvas.restore()
}

// Figma saves a text stroke as a band centred on the glyph outlines whatever its align.
function glyphSideStrokeGeometry(
  r: SkiaRenderer,
  node: SceneNode,
  align: 'INSIDE' | 'OUTSIDE',
  sg: Path[]
): Path[] | null {
  const key = `${node.id}|glyph-side|${align}`
  const cached = r.nodePaths.strokeOutline.get(key)
  if (cached) {
    return cached
  }
  const glyphs = savedGlyphsAtDrawnBaselines(r, node)
  if (!glyphs) {
    return null
  }
  const op = align === 'OUTSIDE' ? r.ck.PathOp.Difference : r.ck.PathOp.Intersect
  const sided = sg.map((band) => r.ck.Path.MakeFromOp(band, glyphs, op))
  glyphs.delete()
  const built = sided.filter((path): path is Path => path !== null)
  if (built.length !== sided.length) {
    for (const path of built) {
      path.delete()
    }
    return null
  }
  r.nodePaths.store(r.nodePaths.strokeOutline, key, built)
  return built
}
