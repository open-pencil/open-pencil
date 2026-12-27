import { compact } from 'es-toolkit/array'

import type { Fill, SceneNode } from '@open-pencil/scene-graph'
import { svgMatrix } from '@open-pencil/scene-graph/css'
import { isDrawnPaint } from '@open-pencil/scene-graph/paints'

import {
  glyphLayerMatrix,
  glyphPenMatrix,
  hasRotatedDerivedGlyphs,
  savedGlyphBaselines,
  styledSavedGlyphs
} from '#core/canvas/text/derived'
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

/** Emoji among the saved glyphs, whose outlines are placeholders, as the reader's own emoji. */
function emojiElements(node: SceneNode): SVGNode[] {
  const baselineOf = savedGlyphBaselines(node)
  return (node.derivedTextGlyphs ?? []).flatMap((glyph) =>
    glyph.emojiCodePoints
      ? svg(
          'text',
          {
            transform: svgMatrix(glyphPenMatrix(glyph, baselineOf(glyph)), 2),
            'font-size': round(glyph.fontSize)
          },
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
 * with its decorations and emoji. Glyphs that overlap paint as on the canvas: each is a path of its
 * own, in the order the text saved them, and the layer's fills go one over another across the
 * glyphs that take them, while a glyph its style run colours takes its fills in its own turn.
 */
export function savedGlyphElements(node: SceneNode, ctx: SVGExportContext): SVGNode[] {
  const outlines: { fills: readonly Fill[]; parts: string[] }[] = []
  for (const { glyph, y, run } of styledSavedGlyphs(node)) {
    const outline = geometryBlobToSVGPath(glyph.commandsBlob, 2, glyphLayerMatrix(glyph, y))
    const last = outlines.at(-1)
    if (!run?.style.fills && last?.fills === node.fills) last.parts.push(outline)
    else outlines.push({ fills: run?.style.fills ?? node.fills, parts: [outline] })
  }
  const painted = (fills: readonly Fill[], draw: (paint: SVGAttrs) => SVGNode) =>
    fills.filter(isDrawnPaint).map((fill) => draw(rangeFillAttrs([fill], node, ctx, undefined)))

  const glyphs = outlines.flatMap(({ fills, parts }) => {
    const paths = compact(parts).map((d) => svg('path', { d }))
    return paths.length > 0 ? painted(fills, (paint) => svg('g', paint, ...paths)) : []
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
