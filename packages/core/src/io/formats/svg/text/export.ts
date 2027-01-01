import type { CharacterStyleOverride, Fill, SceneNode } from '@open-pencil/scene-graph'
import { isDrawnPaint } from '@open-pencil/scene-graph/paints'
import { textLengthPixels } from '@open-pencil/scene-graph/text'
import { resolveNodeTextDirection } from '@open-pencil/scene-graph/text/direction'

import { formatColor, resolveFill, type SVGExportContext } from '#core/io/formats/svg/defs'
import { svg, type SVGNode } from '#core/io/formats/svg/node'
import { round } from '#core/io/formats/svg/paths'
import {
  explicitNewlineLines,
  laidOutTextSpans,
  textStyleSpans,
  type SpanAttrs,
  type SVGFallbackFace
} from '#core/io/formats/svg/text/lines'
import { shownText } from '#core/text/case'

export type SVGAttrs = Record<string, string | number | undefined>

/**
 * A range's own fills, which replace the layer's: the first it draws, as the layer's own fill is
 * written, a gradient or an image on the layer's box as the canvas draws it, and none at all when
 * they are empty, hidden, or only shaders.
 */
export function rangeFillAttrs(
  fills: readonly Fill[],
  node: SceneNode,
  ctx: SVGExportContext,
  parentFillOpacity: number | undefined
): SVGAttrs {
  const fill = fills.find(isDrawnPaint)
  if (!fill) return { fill: 'none' }
  // `fill-opacity` inherits, so an opaque run has to cover a translucent parent.
  const cover = parentFillOpacity !== undefined ? 1 : undefined
  if (fill.type !== 'SOLID') {
    // A paint with nothing to draw, such as an image the file does not hold, draws nothing, as on
    // the canvas, rather than letting the layer's fill through.
    const paint = resolveFill(fill, node, ctx, 'layer')
    if (!paint) return { fill: 'none' }
    const opacity = round(fill.opacity)
    return { fill: paint, 'fill-opacity': opacity < 1 ? opacity : cover }
  }
  // Paragraphs and saved glyphs draw a run at color.a * opacity. Shapes paint opacity alone.
  const alpha = round(fill.color.a * fill.opacity)
  if (ctx.colors.to === 'display-p3') {
    return {
      fill: formatColor({ ...fill.color, a: 1 }, alpha, ctx.colors),
      'fill-opacity': cover
    }
  }
  return {
    fill: formatColor(fill.color, 1, ctx.colors),
    'fill-opacity': alpha < 1 ? alpha : cover
  }
}

function styleOverrideToTspanAttrs(
  style: CharacterStyleOverride,
  ctx: SVGExportContext,
  parentFillOpacity: number | undefined,
  node: SceneNode
): SVGAttrs {
  const attrs: Record<string, string | number | undefined> = {}
  if (style.fontFamily) attrs['font-family'] = style.fontFamily
  if (style.fontSize) attrs['font-size'] = style.fontSize
  if (style.fontWeight) attrs['font-weight'] = style.fontWeight
  if (style.italic !== undefined) attrs['font-style'] = style.italic ? 'italic' : 'normal'
  // A run's own spacing is written even at zero, or it would inherit the layer's. A percent the
  // run inherits follows its own font size, so a larger or smaller run writes it again.
  const inherited =
    style.fontSize !== undefined &&
    node.letterSpacing.unit === 'PERCENT' &&
    node.letterSpacing.value !== 0
      ? node.letterSpacing
      : undefined
  const spacing = style.letterSpacing ?? inherited
  if (spacing) {
    attrs['letter-spacing'] = round(textLengthPixels(spacing, style.fontSize ?? node.fontSize))
  }
  if (style.textDecoration === 'UNDERLINE') attrs['text-decoration'] = 'underline'
  if (style.textDecoration === 'STRIKETHROUGH') attrs['text-decoration'] = 'line-through'
  if (style.fills) Object.assign(attrs, rangeFillAttrs(style.fills, node, ctx, parentFillOpacity))
  return attrs
}

/** The family of the fallback face that draws a span's characters, if any. */
function spanFontAttrs(fallback: SVGFallbackFace | undefined): Record<string, string> {
  return fallback ? { 'font-family': fallback.family } : {}
}

/**
 * The side of the box a line of unmeasured text stands against: alignment names a side whatever
 * the direction, as Figma aligns, and justified text, a single line here, starts where it reads
 * from.
 */
function textSide(node: SceneNode, direction: 'LTR' | 'RTL'): 'left' | 'center' | 'right' {
  switch (node.textAlignHorizontal) {
    case 'CENTER':
      return 'center'
    case 'RIGHT':
      return 'right'
    case 'JUSTIFIED':
      return direction === 'RTL' ? 'right' : 'left'
    default:
      return 'left'
  }
}

/** The anchor that puts the text against its side: an anchor's start is where the text reads from. */
function textAnchorForNode(
  node: SceneNode,
  direction: 'LTR' | 'RTL'
): 'middle' | 'end' | undefined {
  const side = textSide(node, direction)
  if (side === 'center') return 'middle'
  const startSide = direction === 'RTL' ? 'right' : 'left'
  return side === startSide ? undefined : 'end'
}

function textXForNode(node: SceneNode, direction: 'LTR' | 'RTL'): number {
  const side = textSide(node, direction)
  if (side === 'center') return round(node.width / 2)
  return side === 'right' ? round(node.width) : 0
}

/** Text with no measured layout: explicit newlines on their own baselines, otherwise one line. */
function renderUnmeasuredText(
  node: SceneNode,
  attrs: Record<string, string | number | undefined>,
  spanAttrs: SpanAttrs,
  direction: 'LTR' | 'RTL',
  decoration: string | undefined
): SVGNode {
  const x = textXForNode(node, direction)
  const y = node.fontSize || 14
  // No measured wraps: an explicit newline still starts a line, on the same anchor as one line.
  const newlineLines = explicitNewlineLines(node, x, y)
  if (newlineLines) {
    return svg(
      'text',
      { ...attrs, 'xml:space': 'preserve' },
      ...laidOutTextSpans(node, newlineLines, spanAttrs, decoration)
    )
  }

  if (node.styleRuns.length > 0) {
    return svg(
      'text',
      { x, y, ...attrs, 'xml:space': 'preserve' },
      ...textStyleSpans(node, spanAttrs, decoration)
    )
  }

  return svg('text', { x, y, ...attrs }, shownText(node))
}

export function renderTextNode(
  node: SceneNode,
  fillAttr: string | null,
  ctx: SVGExportContext,
  fillOpacity?: number
): SVGNode {
  const { textLayout } = ctx
  const direction = resolveNodeTextDirection(node)
  const lines = textLayout ? textLayout(node) : null
  const laidOut = lines && lines.length > 0 ? lines : null

  let textDecoration: 'underline' | 'line-through' | undefined
  if (node.textDecoration === 'UNDERLINE') textDecoration = 'underline'
  else if (node.textDecoration === 'STRIKETHROUGH') textDecoration = 'line-through'
  // A tspan cannot cancel a line drawn by its parent, so only the spans that keep it draw it.
  const spanDecoration = node.styleRuns.some(({ style }) => style.textDecoration !== undefined)
    ? textDecoration
    : undefined
  const letterSpacing = textLengthPixels(node.letterSpacing, node.fontSize)

  const attrs: Record<string, string | number | undefined> = {
    'font-family': node.fontFamily || undefined,
    'font-size': node.fontSize || undefined,
    'font-weight': node.fontWeight !== 400 ? node.fontWeight : undefined,
    'font-style': node.italic ? 'italic' : undefined,
    fill: fillAttr ?? undefined,
    'fill-opacity': fillOpacity,
    // Laid-out spans each start at their own left edge, so they take no direction or anchor.
    direction: direction === 'RTL' && !laidOut ? 'rtl' : undefined,
    'text-anchor': laidOut ? undefined : textAnchorForNode(node, direction),
    'text-decoration': spanDecoration ? undefined : textDecoration,
    'letter-spacing': letterSpacing ? round(letterSpacing) : undefined
  }
  const spanAttrs = (style: CharacterStyleOverride, fallback?: SVGFallbackFace) => ({
    ...styleOverrideToTspanAttrs(style, ctx, fillOpacity, node),
    ...spanFontAttrs(fallback)
  })

  if (laidOut) {
    // Laid-out spans sit where the editor draws them, which keeps every space it draws.
    return svg(
      'text',
      { ...attrs, 'xml:space': 'preserve' },
      ...laidOutTextSpans(node, laidOut, spanAttrs, spanDecoration)
    )
  }

  return renderUnmeasuredText(node, attrs, spanAttrs, direction, spanDecoration)
}
