import { fromUint8Array } from 'js-base64'

import type { Canvas, Paint, Path } from '@open-pencil/canvaskit'
import type {
  ColorProfile,
  Fill,
  DerivedTextGlyph,
  SceneNode,
  Stroke
} from '@open-pencil/scene-graph'
import { normalizeColor, toExtendedSRGB } from '@open-pencil/scene-graph/color'
import { isGradientFill } from '@open-pencil/scene-graph/gradient'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Color } from '@open-pencil/scene-graph/primitives'
import {
  hasTextList,
  styleRunAt,
  textListItems,
  textParagraphRanges,
  type TextParagraphRange
} from '@open-pencil/scene-graph/text'

import type { ResourceCache } from '#core/cache/resource'
import { createPathCache } from '#core/canvas/paths/cache'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { drawTextDecorations } from '#core/canvas/text/draw/decorations'
import type { StyleRun } from '#core/text/character/face'
import { hasDecoration, savedTextDecorationRects } from '#core/text/decorations'
import { geometryBlobToPath } from '#core/vector'

const MAX_GLYPH_SILHOUETTES = 512
/** Saved glyphs a renderer keeps decoded: every text on a page of saved text redraws at once. */
const MAX_DERIVED_GLYPH_PATHS = 16384

/** Decoded saved glyph outlines, by the glyph's command bytes, which a node keeps until it changes. */
export function createDerivedGlyphPathCache(): ResourceCache<Uint8Array, Path> {
  return createPathCache({ maxEntries: MAX_DERIVED_GLYPH_PATHS })
}

/** A saved glyph's outline, decoded once and borrowed from the renderer's cache. */
function derivedGlyphPath(r: SkiaRenderer, blob: Uint8Array): Path {
  const cached = r.textCaches.derivedGlyphPaths.get(blob)
  if (cached) return cached
  const path = geometryBlobToPath(r.ck, blob, 'NONZERO')
  r.textCaches.derivedGlyphPaths.set(blob, path)
  return path
}

export function createGlyphSilhouetteCache(): ResourceCache<string, Path> {
  return createPathCache({ maxEntries: MAX_GLYPH_SILHOUETTES })
}

export function snapDerivedGlyphBaseline(y: number): number {
  return Math.round(y)
}

/**
 * Path-text glyphs carry non-zero Figma `Glyph.rotation` (radians). Used to
 * disable axis-aligned assumptions (baseline snap, underline decorations).
 */
export function hasRotatedDerivedGlyphs(node: Pick<SceneNode, 'derivedTextGlyphs'>): boolean {
  return node.derivedTextGlyphs?.some((glyph) => (glyph.rotation ?? 0) !== 0) === true
}

/**
 * Where a text's saved glyphs put their baselines: on a whole pixel along straight lines. On a
 * curve, snapping would step the letters and part them from the text's saved stroke outlines.
 */
export function savedGlyphBaselines(
  node: Pick<SceneNode, 'derivedTextGlyphs'>
): (glyph: DerivedTextGlyph) => number {
  if (hasRotatedDerivedGlyphs(node)) return (glyph) => glyph.y
  return (glyph) => snapDerivedGlyphBaseline(glyph.y)
}

/**
 * Resize-reflowed TEXT_PATH node: glyphs were re-laid along the path and the
 * baked node-level strokeGeometry was cleared — strokes must be re-derived
 * per glyph (see drawReflowedPathTextSilhouettes).
 */
export function isReflowedPathText(node: SceneNode): boolean {
  return (
    node.type === 'TEXT' &&
    (node.derivedTextGlyphs?.length ?? 0) > 0 &&
    node.textPathBox !== null &&
    node.strokeGeometry.length === 0 &&
    node.textPathData !== null
  )
}

interface GlyphSilhouette {
  path: Path
  cached: boolean
}

/**
 * Silhouette = glyph outline dilated by the stroke weight, unioned with the
 * glyph itself (font units, so one cache entry serves every placement).
 * Cached paths are never deleted — the cache is content-keyed and bounded by
 * the number of distinct glyph outlines.
 *
 * ponytail: approximates every stroke.align as OUTSIDE (full-weight band
 * outside the glyph, backfilled by the union). Matches the baked path-text
 * stroke pipeline, which is OUTSIDE-oriented too, so it's consistent — but
 * CENTER sits too far out and INSIDE shows a band the fill should cover. Full
 * parity means per-align geometry (+ align in the cache key); deferred as the
 * reflow fallback only fires on resized stroked path text.
 */
function getGlyphSilhouette(
  r: SkiaRenderer,
  glyph: DerivedTextGlyph,
  stroke: Stroke
): GlyphSilhouette {
  const blob = glyph.commandsBlob
  const relativeWeight = stroke.weight / glyph.fontSize
  const key = `${fromUint8Array(blob)}:${relativeWeight.toFixed(5)}`
  const cached = r.textCaches.glyphSilhouettes.peek(key)
  if (cached) return { path: cached, cached: true }

  const base = geometryBlobToPath(r.ck, blob, 'NONZERO')
  const outline = base.copy()
  // Round join/cap: miter spikes on glyph cusps (e.g. 'A' apex) shoot far
  // outside the letterform. Width doubles because half the band is swallowed
  // by the union with the glyph body (OUTSIDE-stroke look).
  const stroked = outline.makeStroked({
    width: relativeWeight * 2,
    join: r.ck.StrokeJoin.Round,
    cap: r.ck.StrokeCap.Round
  })
  const merged = stroked ? r.ck.Path.MakeFromOp(stroked, base, r.ck.PathOp.Union) : null
  if (!merged) {
    // Degenerate outline — draw the bare glyph, uncached so callers free it.
    outline.delete()
    stroked?.delete()
    return { path: base, cached: false }
  }
  base.delete()
  stroked?.delete()
  outline.delete()
  // Preserve reset-at-capacity for stroke-weight sweeps; the cache owns path disposal.
  if (r.textCaches.glyphSilhouettes.size >= MAX_GLYPH_SILHOUETTES)
    r.textCaches.glyphSilhouettes.clear()
  r.textCaches.glyphSilhouettes.set(key, merged)
  return { path: merged, cached: true }
}

/**
 * Push a glyph's on-path transform: baseline → non-uniform scale → rotate →
 * font-units→px (Y-flipped). The fill and silhouette passes share it so they
 * stay registered; see drawDerivedText for the order rationale.
 */
/** Moves to a saved glyph's pen position, in pixels: its baseline, resize scale, and rotation. */
export function applyGlyphTransform(canvas: Canvas, glyph: DerivedTextGlyph, glyphY: number): void {
  canvas.translate(glyph.x, glyphY)
  const scaleX = glyph.scaleX ?? 1
  const scaleY = glyph.scaleY ?? 1
  if (scaleX !== 1 || scaleY !== 1) canvas.scale(scaleX, scaleY)
  const rotation = glyph.rotation ?? 0
  if (rotation !== 0) canvas.rotate((-rotation * 180) / Math.PI, 0, 0)
}

function applyGlyphEmTransform(canvas: Canvas, glyph: DerivedTextGlyph, glyphY: number): void {
  applyGlyphTransform(canvas, glyph, glyphY)
  canvas.scale(glyph.fontSize, -glyph.fontSize)
}

/** From a saved glyph's pen position, in pixels, to its layer, as `applyGlyphTransform` moves. */
export function glyphPenMatrix(glyph: DerivedTextGlyph, glyphY: number): Mat3 {
  return Matrix.multiply(
    Matrix.translated(glyph.x, glyphY),
    Matrix.scaled(glyph.scaleX ?? 1, glyph.scaleY ?? 1),
    Matrix.rotated(-(glyph.rotation ?? 0))
  )
}

/** From a saved glyph's em square, with y up, to its layer, its baseline at `glyphY`. */
export function glyphLayerMatrix(glyph: DerivedTextGlyph, glyphY: number): Mat3 {
  return Matrix.multiply(
    glyphPenMatrix(glyph, glyphY),
    Matrix.scaled(glyph.fontSize, -glyph.fontSize)
  )
}

function layerSpaceGlyphPath(
  r: SkiaRenderer,
  path: Path,
  glyph: DerivedTextGlyph,
  glyphY: number
): Path {
  const builder = new r.ck.PathBuilder()
  builder.addPath(path, glyphLayerMatrix(glyph, glyphY))
  return builder.detachAndDelete()
}

/** A saved glyph's outline about its pen position, and where the fill draws that position. */
export interface PlacedSavedGlyph {
  glyph: DerivedTextGlyph
  y: number
  outline: () => Path
}

/** The saved glyphs a text draws, emoji aside, on the baselines `drawDerivedText` draws them on. */
export function placedSavedGlyphs(r: SkiaRenderer, node: SceneNode): PlacedSavedGlyph[] {
  const baselineOf = savedGlyphBaselines(node)
  const glyphs = node.derivedTextGlyphs?.filter((glyph) => !glyph.emojiCodePoints) ?? []
  return glyphs.map((glyph) => ({
    glyph,
    y: baselineOf(glyph),
    outline: () =>
      layerSpaceGlyphPath(r, derivedGlyphPath(r, glyph.commandsBlob), { ...glyph, x: 0 }, 0)
  }))
}

/**
 * Paint per-glyph stroke silhouettes under a reflowed path-text node.
 * Transform chain mirrors drawDerivedText exactly so silhouettes and
 * fills stay registered.
 */
export function drawReflowedPathTextSilhouettes(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  stroke: Stroke,
  color: Color
): void {
  const glyphs = node.derivedTextGlyphs
  if (!glyphs?.length || stroke.weight <= 0) return

  const baselineOf = savedGlyphBaselines(node)
  const paint = new r.ck.Paint()
  paint.setAntiAlias(true)
  paint.setStyle(r.ck.PaintStyle.Fill)
  paint.setColorComponents(color.r, color.g, color.b, color.a)
  paint.setAlphaf(stroke.opacity)
  try {
    for (const glyph of glyphs) {
      if (glyph.fontSize <= 0 || glyph.emojiCodePoints) continue
      const silhouette = getGlyphSilhouette(r, glyph, stroke)
      canvas.save()
      applyGlyphEmTransform(canvas, glyph, baselineOf(glyph))
      canvas.drawPath(silhouette.path, paint)
      canvas.restore()
      if (!silhouette.cached) silhouette.path.delete()
    }
  } finally {
    paint.delete()
  }
}

/**
 * Paint Figma-baked glyph outlines (missing-font / path-text fidelity path).
 *
 * Transform order is intentional and matched against real TEXT_PATH fixtures
 * (e.g. DomeSticker circular lettering):
 *
 *   1. translate(x, y)     — baseline on the path (already resize-scaled)
 *   2. scale(scaleX,Y)     — non-uniform resize (must be *outside* rotation;
 *                            S and R do not commute — see resize scaleX/Y)
 *   3. rotate(-θ°)         — negate: CanvasKit degrees + following Y-flip;
 *                            positive Figma radians would otherwise misalign
 *                            black fills vs white strokeGeometry
 *   4. scale(fontSize,-fs) — font units → px; Y flip (font space is up-positive)
 */
/** The paragraph holding text index `index`, found by bisection: saved glyphs can be many. */
function rangeIndexAt(ranges: readonly TextParagraphRange[], index: number): number {
  let lo = 0
  let hi = ranges.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (ranges[mid].start <= index) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * The character whose style each saved list marker takes: the first of its list, as Figma
 * draws markers. Figma saves a marker, with no character of its own, before its item's glyphs.
 */
function markerStyleCharacters(node: SceneNode): Map<number, number> {
  const characters = new Map<number, number>()
  if (!hasTextList(node)) return characters
  const ranges = textParagraphRanges(node.text)
  const listStarts = new Map(
    textListItems(node.text, node.textParagraphs).map((item) => [
      item.paragraph,
      ranges[item.groupStart].start
    ])
  )
  let markers: number[] = []
  for (const [index, glyph] of (node.derivedTextGlyphs ?? []).entries()) {
    if (glyph.firstCharacter === undefined) {
      markers.push(index)
      continue
    }
    const start = listStarts.get(rangeIndexAt(ranges, glyph.firstCharacter))
    if (start !== undefined) for (const marker of markers) characters.set(marker, start)
    markers = []
  }
  return characters
}

/** A saved glyph as every renderer of the text draws it. */
export interface StyledSavedGlyph {
  glyph: DerivedTextGlyph
  /** Its baseline: on a whole pixel, but where the text follows a curve. */
  y: number
  /** The style run it is drawn in; undefined for the layer's own style. */
  run: StyleRun | undefined
}

/** The outlines a text's saved glyphs draw, bottom to top. Emoji are drawn apart from them. */
export function styledSavedGlyphs(node: SceneNode): StyledSavedGlyph[] {
  const baselineOf = savedGlyphBaselines(node)
  const styled = savedTextEligibility(node)
  const markerCharacters = markerStyleCharacters(node)
  return (node.derivedTextGlyphs ?? []).flatMap((glyph, index) => {
    // An emoji's outline is a placeholder square; its image is drawn apart from the fills.
    if (glyph.emojiCodePoints) return []
    const character = glyph.firstCharacter ?? markerCharacters.get(index)
    return {
      glyph,
      y: baselineOf(glyph),
      run: styled && character !== undefined ? styleRunAt(node.styleRuns, character) : undefined
    }
  })
}

function savedTextEligibility(node: SceneNode): boolean {
  // Glyphs without a character are list markers in a list, and unknown text otherwise.
  const charactersKnown = hasTextList(node)
    ? !!node.derivedTextGlyphs?.some((glyph) => glyph.firstCharacter !== undefined)
    : !!node.derivedTextGlyphs?.every((glyph) => glyph.firstCharacter !== undefined)
  return (
    node.styleRuns.length === 0 ||
    (node.fills.filter((paint) => paint.visible).length === 1 &&
      charactersKnown &&
      node.styleRuns.every(
        (run) =>
          !run.style.fills ||
          run.style.fills.every(
            (paint) => paint.type === 'SOLID' && (!paint.blendMode || paint.blendMode === 'NORMAL')
          )
      ))
  )
}

/** Solid and gradient fills paint saved glyph outlines as they paint shapes; images do not. */
function paintsSavedGlyphs(fill: Fill): boolean {
  return fill.type === 'SOLID' || isGradientFill(fill.type)
}

export function canDrawSavedText(node: SceneNode, fill?: Fill): boolean {
  if (fill && !paintsSavedGlyphs(fill)) return false
  return savedTextEligibility(node)
}

/**
 * Whether the text is drawn from its saved glyphs whatever fills it has: every visible fill
 * draws them, or it has none. The emoji among them are then drawn once, apart from the fills.
 */
export function drawsSavedText(node: SceneNode): boolean {
  return (
    (node.derivedTextGlyphs?.length ?? 0) > 0 &&
    node.fills.every((fill) => !fill.visible || paintsSavedGlyphs(fill)) &&
    savedTextEligibility(node)
  )
}

/**
 * The paints of each style run's solid fills, copied from the layer's fill paint once per run
 * and shared by the run's glyphs; a text of many runs still makes one paint per fill.
 */
class StyleRunPaints {
  private readonly byRun = new Map<StyleRun, Paint[]>()

  constructor(
    private readonly base: Paint,
    private readonly space: ColorProfile
  ) {}

  for(run: StyleRun, fills: readonly Fill[]): Paint[] {
    let paints = this.byRun.get(run)
    if (paints) return paints
    paints = []
    for (const fill of fills) {
      if (!fill.visible || fill.type !== 'SOLID') continue
      const paint = this.base.copy()
      const color = toExtendedSRGB(normalizeColor(fill.color), this.space)
      paint.setColorComponents(color.r, color.g, color.b, color.a * fill.opacity)
      paints.push(paint)
    }
    this.byRun.set(run, paints)
    return paints
  }

  delete(): void {
    for (const paints of this.byRun.values()) for (const paint of paints) paint.delete()
    this.byRun.clear()
  }
}

/** One glyph's outline in its style run's solid fills, or in the layer's fill paint. */
function drawGlyphOutline(
  r: SkiaRenderer,
  canvas: Canvas,
  path: Path,
  runPaints: StyleRunPaints,
  run: StyleRun | undefined
): void {
  const fills = run?.style.fills
  if (!run || !fills) {
    canvas.drawPath(path, r.fillPaint)
    return
  }
  for (const paint of runPaints.for(run, fills)) canvas.drawPath(path, paint)
}

export function drawDerivedText(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  fill?: Fill
): boolean {
  if (!node.derivedTextGlyphs?.length) return false

  // A gradient spans the layer, so its glyphs are moved into layer space rather than drawn
  // under an em-scaled canvas that would stretch the gradient by the font size.
  const paintsLayerSpace = fill !== undefined && fill.type !== 'SOLID'
  const runPaints = new StyleRunPaints(r.fillPaint, r.documentColorSpace)
  try {
    for (const { glyph, y, run } of styledSavedGlyphs(node)) {
      const emPath = derivedGlyphPath(r, glyph.commandsBlob)
      const path = paintsLayerSpace ? layerSpaceGlyphPath(r, emPath, glyph, y) : emPath
      canvas.save()
      if (!paintsLayerSpace) applyGlyphEmTransform(canvas, glyph, y)
      drawGlyphOutline(r, canvas, path, runPaints, run)
      if (path !== emPath) path.delete()
      canvas.restore()
    }
  } finally {
    runPaints.delete()
  }

  // Decorations follow horizontal lines; path text has none.
  if (!hasRotatedDerivedGlyphs(node) && hasDecoration(node)) {
    const glyphs = node.derivedTextGlyphs
    const rects = savedTextDecorationRects(
      r.textCaches.derivedDecorations,
      node,
      glyphs,
      r.fontGeneration
    )
    drawTextDecorations(r.ck, canvas, rects, r.fillPaint, r.documentColorSpace, node.fills)
  }
  return true
}
