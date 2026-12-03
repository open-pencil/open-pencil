import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneNode } from '@open-pencil/scene-graph'
import { blurSigma } from '@open-pencil/scene-graph/blur'
import { type VisualBounds } from '@open-pencil/scene-graph/geometry'
import {
  combinedPieceMotion,
  STAGGER_PIECE_REST,
  staggerClips,
  staggerGrouping,
  staggerOrigin,
  staggerPieceAt,
  staggerPieces,
  staggerSteps,
  type MotionPreset,
  type StaggerGrouping,
  type StaggerPieceMotion
} from '@open-pencil/scene-graph/motion'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { textVerticalOffset } from '@open-pencil/scene-graph/text'

import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import type { RenderOverlays } from '#core/canvas/renderer/types'
import { shownText } from '#core/text/case'

import { buildParagraph } from './layout/build'
import { laidOutGlyphs } from './placed'
import { withPreparedText } from './preparation'

/** Past any text's edge, so a piece at the end of a line keeps the ink that overhangs it. */
const FAR = 1e5

/**
 * A line of laid-out text: its top and bottom, and the band of the text it owns, from halfway to
 * the line above to halfway to the line below, the first and last open.
 */
interface LineBand {
  top: number
  bottom: number
  above: number
  below: number
}

/**
 * A piece of laid-out text: the bands its glyphs stand in on each line, which it is drawn
 * inside, and its box: its glyphs' ink across and its lines' height, which it turns about.
 */
interface TextPiece {
  rects: VisualBounds[]
  box: VisualBounds
  /** Its number in its grouping, which skips a piece that draws nothing, such as an empty line. */
  id: number
  /** The first character it draws, which places it in a coarser piece. */
  firstCharacter: number
  line: number
}

/** What each grouping holds, finest first, so the finest of several staggers is drawn. */
const FINENESS: readonly StaggerGrouping[] = [
  'CHARACTER',
  'CHARACTER_NO_WHITESPACE',
  'WORD',
  'LINE',
  'PARAGRAPH'
]

interface PlacedGlyph {
  x: number
  advance: number
  /** Where it draws ink across, or its advance for a glyph without ink, such as a space. */
  inkLeft: number
  inkRight: number
  line: number
  character: number | undefined
}

/** The glyphs of a text as it is drawn, with the line each stands on, and its lines. */
function placedGlyphs(
  r: SkiaRenderer,
  node: SceneNode
): { glyphs: PlacedGlyph[]; bands: LineBand[] } | null {
  return withPreparedText(
    r,
    node,
    'stagger',
    () => buildParagraph(r, node, undefined, { halfLeading: true }),
    ({ paragraph }) => {
      const offsetY = textVerticalOffset(node, paragraph.getHeight())
      const laidOut = laidOutGlyphs(node, paragraph, shownText(node), offsetY)
      const metrics = paragraph.getLineMetrics()
      if (!laidOut || metrics.length === 0) return null
      const baselines = metrics.map((line) => line.baseline + offsetY)
      const lineAt = (y: number) => {
        let nearest = 0
        for (const [index, baseline] of baselines.entries())
          if (Math.abs(baseline - y) < Math.abs(baselines[nearest] - y)) nearest = index
        return nearest
      }
      const edges = metrics.map((line, index) => ({
        top: baselines[index] - line.ascent,
        bottom: baselines[index] + line.descent
      }))
      const bands = edges.map((edge, index) => ({
        ...edge,
        above: index === 0 ? -FAR : (edges[index - 1].bottom + edge.top) / 2,
        below: index === edges.length - 1 ? FAR : (edge.bottom + edges[index + 1].top) / 2
      }))
      const glyphs = laidOut.map((glyph) => {
        const ink = glyph.source?.extents(glyph.id, glyph.fontSize)
        return {
          x: glyph.x,
          advance: glyph.advance,
          inkLeft: ink ? glyph.x + ink.minX : Math.min(glyph.x, glyph.x + glyph.advance),
          inkRight: ink ? glyph.x + ink.maxX : Math.max(glyph.x, glyph.x + glyph.advance),
          line: lineAt(glyph.y),
          character: glyph.firstCharacter
        }
      })
      return { glyphs, bands }
    }
  )
}

/**
 * The pieces a text stagger moving `grouping` draws, in order: each glyph goes to the piece of
 * the character it draws, a list marker to the piece after it, and a truncation's ellipsis to
 * the piece before it. A piece's box on a line spans its glyphs' advances and the line's band,
 * and the first and last piece on each line reach past the text's sides.
 */
function textPieces(
  text: string,
  glyphs: readonly PlacedGlyph[],
  bands: readonly LineBand[],
  grouping: StaggerGrouping
): TextPiece[] {
  const { pieceOf } = staggerPieces(text, grouping)
  const own = glyphs.map((glyph) => {
    if (grouping === 'LINE') return glyph.line
    return glyph.character === undefined ? undefined : (pieceOf[glyph.character] ?? 0)
  })
  // A marker goes with the piece after it; an ellipsis, last on its line, with the one before.
  let after: number | undefined
  const pieceOfGlyph = own
    .toReversed()
    .map((piece) => (after = piece ?? after))
    .toReversed()
  let before = 0
  const spans = new Map<number, Map<number, VisualBounds>>()
  const boxes = new Map<number, VisualBounds>()
  const firsts = new Map<number, { character: number; line: number }>()
  for (const [index, glyph] of glyphs.entries()) {
    const piece = pieceOfGlyph[index] ?? before
    before = piece
    const band = bands[glyph.line]
    const lines = spans.get(piece) ?? new Map<number, VisualBounds>()
    const span = lines.get(glyph.line)
    const left = Math.min(glyph.x, glyph.x + glyph.advance)
    const right = Math.max(glyph.x, glyph.x + glyph.advance)
    lines.set(
      glyph.line,
      span
        ? { ...span, minX: Math.min(span.minX, left), maxX: Math.max(span.maxX, right) }
        : { minX: left, maxX: right, minY: band.above, maxY: band.below }
    )
    spans.set(piece, lines)
    const box = boxes.get(piece)
    boxes.set(piece, {
      minX: Math.min(box?.minX ?? Infinity, glyph.inkLeft),
      maxX: Math.max(box?.maxX ?? -Infinity, glyph.inkRight),
      minY: Math.min(box?.minY ?? Infinity, band.top),
      maxY: Math.max(box?.maxY ?? -Infinity, band.bottom)
    })
    if (!firsts.has(piece)) firsts.set(piece, { character: glyph.character ?? 0, line: glyph.line })
  }
  // The pieces at each line's ends keep what overhangs the text's sides.
  const ends = new Map<number, { first: VisualBounds; last: VisualBounds }>()
  for (const lines of spans.values())
    for (const [line, span] of lines) {
      const end = ends.get(line)
      if (!end) ends.set(line, { first: span, last: span })
      else {
        if (span.minX < end.first.minX) end.first = span
        if (span.maxX > end.last.maxX) end.last = span
      }
    }
  return [...spans.entries()]
    .sort(([a], [b]) => a - b)
    .map(([piece, lines]) => {
      const rects = [...lines.entries()].map(([line, span]) => {
        const end = ends.get(line)
        return {
          ...span,
          minX: end?.first === span ? -FAR : span.minX,
          maxX: end?.last === span ? FAR : span.maxX
        }
      })
      const box = boxes.get(piece)
      const first = firsts.get(piece) ?? { character: 0, line: 0 }
      return {
        id: piece,
        rects,
        box: box ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 },
        firstCharacter: first.character,
        line: first.line
      }
    })
}

/** Which piece of `grouping` holds a finer piece, by its first character or its line. */
function holder(text: string, grouping: StaggerGrouping, pieces: readonly TextPiece[]) {
  const { pieceOf } = staggerPieces(text, grouping)
  // Steps and boxes count only the pieces drawn, so a piece's number becomes its place among them.
  const places = new Map(pieces.map((piece, index) => [piece.id, index]))
  return (piece: TextPiece) =>
    places.get(grouping === 'LINE' ? piece.line : (pieceOf[piece.firstCharacter] ?? 0)) ?? 0
}

/** How a set of staggers moves each drawn piece at their moment, and where it turns about. */
function pieceMotions(
  node: SceneNode,
  text: string,
  glyphs: readonly PlacedGlyph[],
  bands: readonly LineBand[],
  presets: readonly MotionPreset[],
  time: number
): { piece: TextPiece; motion: StaggerPieceMotion; origin: Vector }[] {
  const drawn = presets
    .map(staggerGrouping)
    .reduce((finest, grouping) =>
      FINENESS.indexOf(grouping) < FINENESS.indexOf(finest) ? grouping : finest
    )
  const pieces = textPieces(text, glyphs, bands, drawn)
  const played = presets.map((preset) => {
    const grouping = staggerGrouping(preset)
    const own = grouping === drawn ? pieces : textPieces(text, glyphs, bands, grouping)
    const { stepOf, steps } = staggerSteps(preset, own.length, node.id)
    const originSpec = staggerOrigin(preset)
    const originPieces = originSpec.grouping
      ? textPieces(text, glyphs, bands, originSpec.grouping)
      : null
    return {
      preset,
      pieceOf: grouping === drawn ? null : holder(text, grouping, own),
      stepOf,
      steps,
      originSpec,
      originPieces,
      originOf: originSpec.grouping ? holder(text, originSpec.grouping, originPieces ?? []) : null
    }
  })
  return pieces.map((piece, index) => {
    let motion = STAGGER_PIECE_REST
    for (const play of played) {
      const own = play.pieceOf ? play.pieceOf(piece) : index
      motion = combinedPieceMotion(
        motion,
        staggerPieceAt(play.preset, play.stepOf[own] ?? 0, play.steps, time)
      )
    }
    const first = played[0]
    const around =
      first.originPieces && first.originOf
        ? (first.originPieces[first.originOf(piece)]?.box ?? piece.box)
        : piece.box
    return {
      piece,
      motion,
      origin: {
        x: around.minX + (around.maxX - around.minX) * first.originSpec.x,
        y: around.minY + (around.maxY - around.minY) * first.originSpec.y
      }
    }
  })
}

const atRest = (motion: StaggerPieceMotion) =>
  motion.x === 0 &&
  motion.y === 0 &&
  motion.rotation === 0 &&
  motion.scale === 1 &&
  motion.opacity === 1 &&
  motion.blur === 0

/**
 * Draws a text's own content as a playing text stagger moves it: once for each of its pieces,
 * moved, turned, scaled, faded and blurred as the piece is at the moment and drawn only inside
 * the piece's boxes. A text with every piece at rest, or whose glyphs are not laid out, is drawn
 * once as it stands.
 */
export function withTextStagger(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  overlays: RenderOverlays,
  draw: () => void
): void {
  const stagger = overlays.motion?.get(node.id)?.stagger
  if (!stagger || node.type !== 'TEXT' || node.textPathData || !node.text) return draw()
  if (!r.fontsLoaded || !r.fontProvider || r.nodeFontReadiness(node) === 'pending') return draw()
  const placed = placedGlyphs(r, node)
  if (!placed) return draw()
  const text = shownText(node)
  const motions = pieceMotions(
    node,
    text,
    placed.glyphs,
    placed.bands,
    stagger.presets,
    stagger.time
  )
  if (motions.every(({ motion }) => atRest(motion))) return draw()
  const clips = stagger.presets.some(staggerClips)
  const paint = new r.ck.Paint()
  try {
    for (const { piece, motion, origin } of motions) {
      if (motion.opacity <= 0 || motion.scale === 0) continue
      const saves = canvas.save()
      try {
        // A clipped piece shows only where it rests, as text sliding out from under a mask.
        if (clips) clipTo(r, canvas, [piece.box])
        canvas.translate(motion.x, motion.y)
        canvas.rotate(motion.rotation, origin.x, origin.y)
        canvas.translate(origin.x, origin.y)
        canvas.scale(motion.scale, motion.scale)
        canvas.translate(-origin.x, -origin.y)
        if (motion.opacity < 1 || motion.blur > 0) {
          paint.setAlphaf(Math.min(motion.opacity, 1))
          const sigma = blurSigma(motion.blur)
          const filter =
            motion.blur > 0
              ? r.ck.ImageFilter.MakeBlur(sigma, sigma, r.ck.TileMode.Decal, null)
              : null
          paint.setImageFilter(filter)
          canvas.saveLayer(paint)
          filter?.delete()
        }
        clipTo(r, canvas, piece.rects)
        draw()
      } finally {
        canvas.restoreToCount(saves)
      }
    }
  } finally {
    paint.delete()
  }
}

/** Draws only inside `rects` from here on. */
function clipTo(r: SkiaRenderer, canvas: Canvas, rects: readonly VisualBounds[]): void {
  const builder = new r.ck.PathBuilder()
  for (const rect of rects)
    builder.addRect(r.ck.LTRBRect(rect.minX, rect.minY, rect.maxX, rect.maxY))
  const path = builder.detachAndDelete()
  try {
    canvas.clipPath(path, r.ck.ClipOp.Intersect, true)
  } finally {
    path.delete()
  }
}
