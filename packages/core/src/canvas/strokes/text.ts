import type { Canvas, Paint, Path } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode, Stroke } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { textVerticalOffset } from '@open-pencil/scene-graph/text'

import { ResourceCache } from '#core/cache/resource'
import { strokeBand } from '#core/canvas/paths/saved-geometry'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import {
  configureStrokePaint,
  normalizeDashPattern,
  setStrokeBlendMode,
  withStrokeDash
} from '#core/canvas/strokes/draw'
import { hasRotatedDerivedGlyphs, placedSavedGlyphs } from '#core/canvas/text/derived'
import { addDecorationOutline, laidOutDecoratedGlyphs } from '#core/canvas/text/draw/decorations'
import { drawsSaved } from '#core/canvas/text/draw/text'
import { drawnBaseline } from '#core/canvas/text/layout/lines'
import { appendOutlineCommand } from '#core/canvas/text/outlines/commands'
import { PARAGRAPH_INPUT_KEYS } from '#core/canvas/text/paragraph/inputs'
import { laidOutGlyphs, type LaidOutGlyph } from '#core/canvas/text/placed'
import { shownText } from '#core/text/case'
import { characterFamily } from '#core/text/character/face'
import {
  hasDecoration,
  savedTextDecorationRects,
  textDecorationRects,
  type TextDecorationRect
} from '#core/text/decorations'
import { EMOJI_METRICS_FAMILY } from '#core/text/emoji'
import type { OutlineCommand } from '#core/text/font/glyphs'
import { COMBINING_KEYCAP, keycapFrame } from '#core/text/keycap'

/** Points of text stroke outlines a renderer keeps, about 16 MB of CanvasKit heap. */
const MAX_TEXT_STROKE_POINTS = 1_000_000
const MAX_TEXT_STROKES = 8192

/**
 * A text's stroke: `band` runs along the outlines of what the text draws, and `glyphs`, those
 * outlines, keep it to its side, inside or outside them; a centred stroke needs none.
 */
export interface TextStrokeOutline {
  band: Path
  glyphs: Path | null
}

/**
 * A stroke with outlines to follow, or null when there is nothing to stroke. A glyph drawn by a
 * font whose outlines are not known has none, so the stroke is `native`: Skia's own of the text.
 */
type TextStroke = TextStrokeOutline | null | 'native'

interface CachedTextStroke {
  inputs: unknown[]
  stroke: TextStroke
}

function outlineOf(stroke: TextStroke): TextStrokeOutline | null {
  return stroke === 'native' ? null : stroke
}

function strokePoints(stroke: TextStroke): number {
  const outline = outlineOf(stroke)
  return outline ? outline.band.countPoints() + (outline.glyphs?.countPoints() ?? 0) : 0
}

function deleteStroke(stroke: TextStroke): void {
  const outline = outlineOf(stroke)
  outline?.band.delete()
  outline?.glyphs?.delete()
}

export type TextStrokeCache = ResourceCache<string, CachedTextStroke>

export function createTextStrokeCache(): TextStrokeCache {
  return new ResourceCache({
    maxEntries: MAX_TEXT_STROKES,
    maxWeight: MAX_TEXT_STROKE_POINTS,
    weight: ({ stroke }) => strokePoints(stroke),
    dispose: ({ stroke }) => deleteStroke(stroke)
  })
}

/** One outline a text draws, at `x`, `y`; those with the same `shape` are the same outline. */
interface TextPiece {
  shape: string
  x: number
  y: number
  outline: () => Path
}

/** A number for each object, so equal ones make equal keys. */
function objectNumbers(): (value: object) => number {
  const numbers = new Map<object, number>()
  return (value) => {
    const number = numbers.get(value) ?? numbers.size
    numbers.set(value, number)
    return number
  }
}

function decorationPieces(r: SkiaRenderer, rects: readonly TextDecorationRect[]): TextPiece[] {
  return rects.map((rect, index) => ({
    shape: `decoration|${index}`,
    x: 0,
    y: 0,
    outline: () => {
      const builder = new r.ck.PathBuilder()
      addDecorationOutline(r.ck, builder, rect)
      return builder.detachAndDelete()
    }
  }))
}

/** The saved glyphs a text draws, emoji aside, with its underlines and strikethroughs. */
function savedPieces(r: SkiaRenderer, node: SceneNode): TextPiece[] {
  const numberOf = objectNumbers()
  const pieces = placedSavedGlyphs(r, node).map(({ glyph, y, outline }) => {
    const { commandsBlob, fontSize, scaleX, scaleY, rotation } = glyph
    const shape = [numberOf(commandsBlob), fontSize, scaleX, scaleY, rotation].join('|')
    return { shape, x: glyph.x, y, outline }
  })
  if (!node.derivedTextGlyphs || hasRotatedDerivedGlyphs(node) || !hasDecoration(node)) {
    return pieces
  }
  const rects = savedTextDecorationRects(
    r.textCaches.derivedDecorations,
    node,
    node.derivedTextGlyphs,
    r.fontGeneration
  )
  return [...pieces, ...decorationPieces(r, rects)]
}

function commandsPath(r: SkiaRenderer, commands: readonly OutlineCommand[]): Path {
  const builder = new r.ck.PathBuilder()
  for (const command of commands) appendOutlineCommand(builder, command, 0, 0)
  return builder.detachAndDelete()
}

/** Whether a glyph draws something its `source`, the font it is thought to come from, does not. */
function drawnByUnknownFont(glyph: LaidOutGlyph, text: string): boolean {
  if (glyph.source && !glyph.substituted) return false
  return glyph.firstCharacter === undefined || /\S/.test(text[glyph.firstCharacter])
}

/**
 * The glyphs of a text laid out in its fonts, on the whole pixels its baselines are drawn on, with
 * its keycap frames, underlines, and strikethroughs; null when a glyph's outline is not known.
 */
function laidOutPieces(r: SkiaRenderer, node: SceneNode): TextPiece[] | null {
  const text = shownText(node)
  const layout = r.buildParagraph(node, undefined, { halfLeading: true })
  try {
    const glyphs = laidOutGlyphs(node, layout, text, textVerticalOffset(node, layout.getHeight()))
    if (!glyphs) return null
    const numberOf = objectNumbers()
    const pieces: TextPiece[] = []
    for (const glyph of glyphs) {
      const { source, id, fontSize, firstCharacter: character } = glyph
      const family = character === undefined ? null : characterFamily(node, text, character)
      if (family === EMOJI_METRICS_FAMILY) continue
      const place = { x: glyph.x, y: drawnBaseline(glyph.y) + glyph.markShift }
      if (character !== undefined && text[character] === COMBINING_KEYCAP) {
        const outline = () => commandsPath(r, keycapFrame(fontSize))
        pieces.push({ shape: `keycap|${fontSize}`, ...place, outline })
        continue
      }
      if (drawnByUnknownFont(glyph, text)) return null
      if (!source) continue
      const outline = () => commandsPath(r, source.outline(id, fontSize) ?? [])
      pieces.push({ shape: `${numberOf(source)}|${id}|${fontSize}`, ...place, outline })
    }
    if (!hasDecoration(node)) return pieces
    const rects = textDecorationRects(node, laidOutDecoratedGlyphs(glyphs))
    return [...pieces, ...decorationPieces(r, rects)]
  } finally {
    layout.delete()
  }
}

/** One outline and the band a stroke makes along it, overlaps within the outline merged first. */
function strokedPiece(
  r: SkiaRenderer,
  graph: SceneGraph,
  node: SceneNode,
  stroke: Stroke,
  glyph: Path
): { glyph: Path; band: Path | null } {
  // A variable font's glyphs are drawn from parts that overlap, whose hidden edges take no stroke.
  const merged = r.ck.Path.MakeFromOp(glyph, glyph, r.ck.PathOp.Union)
  return { glyph, band: strokeBand(r, graph, node, stroke, merged ?? glyph.copy()) }
}

/**
 * The stroke's band along every piece. Each shape is stroked once and repeated where it is drawn:
 * path operations over a whole text would take seconds for a few thousand characters.
 */
function buildTextStroke(
  r: SkiaRenderer,
  graph: SceneGraph,
  node: SceneNode,
  stroke: Stroke,
  saved: boolean
): TextStroke {
  if (!saved && (!r.fontsLoaded || !r.fontProvider)) return null
  const pieces = saved ? savedPieces(r, node) : laidOutPieces(r, node)
  if (!pieces) return 'native'
  const shapes = new Map<string, ReturnType<typeof strokedPiece>>()
  const bands = new r.ck.PathBuilder()
  const glyphs = new r.ck.PathBuilder()
  for (const { shape, x, y, outline } of pieces) {
    let stroked = shapes.get(shape)
    if (!stroked) {
      stroked = strokedPiece(r, graph, node, stroke, outline())
      shapes.set(shape, stroked)
    }
    const place = r.ck.Matrix.translated(x, y)
    if (stroked.band) bands.addPath(stroked.band, place)
    glyphs.addPath(stroked.glyph, place)
  }
  for (const { glyph, band } of shapes.values()) {
    glyph.delete()
    band?.delete()
  }
  const drawn = { band: bands.detachAndDelete(), glyphs: glyphs.detachAndDelete() }
  if (drawn.band.isEmpty()) {
    deleteStroke(drawn)
    return null
  }
  if (stroke.align !== 'CENTER') return drawn
  drawn.glyphs.delete()
  return { band: drawn.band, glyphs: null }
}

/**
 * A text's stroke, borrowed from the renderer's cache: along the outlines of what the text draws,
 * its underlines and strikethroughs included, on the side the stroke's alignment takes, as Figma
 * strokes text whatever its box (Figma desktop 126). The stroke a file saved is not read, since it
 * keeps the letters, weight, and font it was saved with.
 */
function textStroke(
  r: SkiaRenderer,
  graph: SceneGraph,
  node: SceneNode,
  stroke: Stroke
): TextStroke {
  if (!node.text) return null
  const saved = drawsSaved(r, node)
  const { align, weight } = stroke
  const cap = stroke.cap ?? node.strokeCap
  const join = stroke.join ?? node.strokeJoin
  const dash = stroke.dashPattern?.join(',') ?? ''
  const key = `${node.id}|${align}|${weight}|${cap}|${join}|${node.strokeMiterLimit}|${dash}`
  const inputs = [
    saved,
    r.fontGeneration,
    node.derivedTextGlyphs,
    node.textAlignVertical,
    ...PARAGRAPH_INPUT_KEYS.map((input) => node[input])
  ]
  const cache = r.textCaches.strokes
  const cached = cache.get(key)
  if (cached?.inputs.every((value, index) => value === inputs[index])) return cached.stroke
  const built = buildTextStroke(r, graph, node, stroke, saved)
  if (cache.set(key, { inputs, stroke: built })) return built
  // A text too long to keep the outlines of has nobody to free them after drawing.
  deleteStroke(built)
  cache.set(key, { inputs, stroke: 'native' })
  return 'native'
}

/** The outline of a text's stroke, or null when nothing is stroked or its fonts give none. */
export function textStrokeOutline(
  r: SkiaRenderer,
  graph: SceneGraph,
  node: SceneNode,
  stroke: Stroke
): TextStrokeOutline | null {
  return outlineOf(textStroke(r, graph, node, stroke))
}

/** Draws the text's glyphs and decorations in `paint`, its ranges' own colours aside. */
function drawTextIn(r: SkiaRenderer, canvas: Canvas, node: SceneNode, paint: Paint): void {
  const layout = r.buildParagraph(node, undefined, {
    halfLeading: true,
    foregroundPaint: paint,
    rangePaint: () => paint
  })
  const decorations = new r.ck.PathBuilder()
  try {
    const y = textVerticalOffset(node, layout.getHeight())
    layout.draw(canvas, 0, y)
    if (hasDecoration(node)) {
      const glyphs = laidOutGlyphs(node, layout, shownText(node), y) ?? []
      for (const rect of textDecorationRects(node, laidOutDecoratedGlyphs(glyphs))) {
        addDecorationOutline(r.ck, decorations, rect)
      }
    }
  } finally {
    layout.delete()
    const path = decorations.detachAndDelete()
    canvas.drawPath(path, paint)
    path.delete()
  }
}

/**
 * Has Skia stroke the glyphs it drew, whose outlines are not known, opaque in a layer of their own
 * so neighbours' strokes do not add up, with the side the stroke leaves cleared by the glyphs.
 */
function drawNativeTextStroke(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  stroke: Stroke,
  color: Color
): void {
  const layer = r.strokePaint.copy()
  layer.setShader(null)
  layer.setAlphaf(stroke.opacity * color.a)
  configureStrokePaint(r, node, stroke, { ...color, a: 1 })
  r.strokePaint.setAlphaf(1)
  setStrokeBlendMode(r, 'NORMAL')
  const centred = stroke.align === 'CENTER'
  if (!centred) r.strokePaint.setStrokeWidth(stroke.weight * 2)
  const glyphs = new r.ck.Paint()
  const side = new r.ck.Paint()
  side.setBlendMode(stroke.align === 'OUTSIDE' ? r.ck.BlendMode.DstOut : r.ck.BlendMode.DstIn)
  canvas.saveLayer(layer)
  try {
    withStrokeDash(r, normalizeDashPattern(stroke.dashPattern), 0, () =>
      drawTextIn(r, canvas, node, r.strokePaint)
    )
    if (!centred) {
      glyphs.setAntiAlias(true)
      canvas.saveLayer(side)
      drawTextIn(r, canvas, node, glyphs)
      canvas.restore()
    }
  } finally {
    canvas.restore()
    for (const paint of [layer, glyphs, side]) paint.delete()
  }
}

/** Draws a text's stroke in the paint `forVisibleStrokes` set up for it. */
export function drawTextStroke(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  stroke: Stroke,
  color: Color
): void {
  const drawn = textStroke(r, graph, node, stroke)
  if (drawn === 'native') {
    drawNativeTextStroke(r, canvas, node, stroke, color)
    return
  }
  if (!drawn) return
  r.fillPaint.setColorComponents(color.r, color.g, color.b, color.a)
  r.fillPaint.setAlphaf(stroke.opacity)
  canvas.save()
  if (drawn.glyphs) {
    const { Difference, Intersect } = r.ck.ClipOp
    canvas.clipPath(drawn.glyphs, stroke.align === 'OUTSIDE' ? Difference : Intersect, true)
  }
  canvas.drawPath(drawn.band, r.fillPaint)
  canvas.restore()
}
