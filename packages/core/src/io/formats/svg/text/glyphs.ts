import type { DerivedTextGlyph, Fill, SceneNode } from '@open-pencil/scene-graph'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { isDrawnPaint } from '@open-pencil/scene-graph/paints'

import { hasRotatedDerivedGlyphs, styledSavedGlyphs } from '#core/canvas/text/derived'
import { dotCentres, WAVE_STROKE, wavePoints } from '#core/canvas/text/draw/decorations'
import type { SVGExportContext } from '#core/io/formats/svg/defs'
import { svg, type SVGNode } from '#core/io/formats/svg/node'
import { geometryBlobToSVGPath, round } from '#core/io/formats/svg/paths'
import {
  hasDecoration,
  savedDecoratedGlyphs,
  textDecorationRects,
  type TextDecorationRect
} from '#core/text/decorations'

import { rangeFillAttrs, type SVGAttrs } from './export'

/** From a glyph's em square, with y up, to its layer, as the canvas places it. */
function glyphMatrix(glyph: DerivedTextGlyph, y: number): Mat3 {
  return Matrix.multiply(
    Matrix.translated(glyph.x, y),
    Matrix.scaled(glyph.scaleX ?? 1, glyph.scaleY ?? 1),
    Matrix.rotated(-(glyph.rotation ?? 0)),
    Matrix.scaled(glyph.fontSize, -glyph.fontSize)
  )
}

/** Emoji among the saved glyphs, whose outlines are placeholders, as the reader's own emoji. */
function emojiElements(node: SceneNode): SVGNode[] {
  return (node.derivedTextGlyphs ?? []).flatMap((glyph) =>
    glyph.emojiCodePoints
      ? svg(
          'text',
          { x: round(glyph.x), y: round(glyph.y), 'font-size': round(glyph.fontSize) },
          glyph.emojiCodePoints.map((code) => String.fromCodePoint(code)).join('')
        )
      : []
  )
}

/** A line under or through text, drawn as the canvas draws its style. */
function decorationElement(rect: TextDecorationRect, paint: SVGAttrs): SVGNode {
  const { x, y, width, height } = rect
  if (rect.style === 'DOTTED') {
    const r = round(height / 2)
    const dots = dotCentres(rect).map((cx) =>
      svg('circle', { cx: round(cx), cy: round(y + height / 2), r })
    )
    return svg('g', paint, ...dots)
  }
  if (rect.style === 'WAVY') {
    return svg('polyline', {
      points: wavePoints(rect)
        .map((point) => `${round(point.x)},${round(point.y)}`)
        .join(' '),
      fill: 'none',
      stroke: paint.fill,
      'stroke-opacity': paint['fill-opacity'],
      'stroke-width': round(height * WAVE_STROKE)
    })
  }
  return svg('rect', {
    x: round(x),
    y: round(y),
    width: round(width),
    height: round(height),
    ...paint
  })
}

/**
 * A text as the outlines its document saved, for where its font is missing or cannot be loaded:
 * each fill over the last, glyphs of one style run in one path, with its decorations and emoji.
 */
export function savedGlyphElements(node: SceneNode, ctx: SVGExportContext): SVGNode[] {
  const outlines = new Map<readonly Fill[], string[]>()
  for (const { glyph, y, run } of styledSavedGlyphs(node)) {
    const fills = run?.style.fills ?? node.fills
    const parts = outlines.get(fills) ?? []
    parts.push(geometryBlobToSVGPath(glyph.commandsBlob, 2, glyphMatrix(glyph, y)))
    outlines.set(fills, parts)
  }
  const painted = (fills: readonly Fill[], draw: (paint: SVGAttrs) => SVGNode) =>
    fills.filter(isDrawnPaint).map((fill) => draw(rangeFillAttrs([fill], node, ctx, undefined)))

  const glyphs = [...outlines].flatMap(([fills, parts]) => {
    const d = parts.join('')
    return d ? painted(fills, (paint) => svg('path', { d, ...paint })) : []
  })
  // Decorations follow horizontal lines; path text has none.
  const decorations =
    hasDecoration(node) && !hasRotatedDerivedGlyphs(node)
      ? textDecorationRects(node, savedDecoratedGlyphs(node.derivedTextGlyphs ?? []))
      : []
  return [
    ...glyphs,
    ...decorations.flatMap((decoration) =>
      painted(decoration.fills, (paint) => decorationElement(decoration, paint))
    ),
    ...emojiElements(node)
  ]
}
