import type { Fill, SceneNode, Stroke, VectorNetwork } from '@open-pencil/scene-graph'
import { nodeHasRadius, nodeHasSmoothCorners } from '@open-pencil/scene-graph/corners'
import { drawsStroke } from '@open-pencil/scene-graph/geometry'
import { isDrawnPaint } from '@open-pencil/scene-graph/paints'
import { looseSegments, regionSVGPaths } from '@open-pencil/scene-graph/vector-network'
import { appendAll } from '@open-pencil/std/arrays'

import { dashCycle } from '#core/canvas/strokes/draw'
import { lineStrokePath } from '#core/canvas/strokes/line'
import { fittedDashPattern } from '#core/canvas/strokes/sides'
import {
  arrowHeadElements,
  endCapElements,
  openPathElements,
  vectorArrowHeads,
  withFlatEnds
} from '#core/io/formats/svg/arrows'
import { booleanOutlines } from '#core/io/formats/svg/boolean/outline'
import type { SVGExportContext } from '#core/io/formats/svg/defs'
import { svg, svgElement, type SVGNode } from '#core/io/formats/svg/node'
import {
  arcPath,
  boxOutlinePath,
  makePolygonPoints,
  round,
  roundedPolygonPath
} from '#core/io/formats/svg/paths'
import { fillOutlines, outlineElements } from '#core/io/formats/svg/regions'
import { savedVectorStroke } from '#core/io/formats/svg/strokes'

import { shapeWithTextElements } from './with-text'

/**
 * A vector network's paths: its regions as they are traced, and its open segments as the canvas
 * strokes them, rounded and pulled back under their heads.
 */
function networkElements(
  node: SceneNode,
  network: VectorNetwork,
  common: Record<string, string | number | undefined>,
  ctx: SVGExportContext
): SVGNode[] {
  const regions = regionSVGPaths(network).flatMap((d, index) =>
    d
      ? [
          svg('path', {
            d,
            'fill-rule': network.regions[index].windingRule === 'EVENODD' ? 'evenodd' : undefined,
            ...common
          })
        ]
      : []
  )
  if (looseSegments(network).length === 0) return regions
  return [...regions, ...openPathElements(node, network, common, ctx, looseSegments)]
}

type SVGAttrs = Record<string, string | number | undefined>

/** Whether a vector's stroke, with nothing filled beneath it, has caps or heads of its own. */
function joinsEnds(node: SceneNode, attrs: SVGAttrs, strokeAttrs: SVGAttrs, ctx: SVGExportContext) {
  const network = node.vectorNetwork
  if (!network || ctx.centredStrokes || node.strokeGeometry.length > 0) return false
  if (network.regions.length > 0 || (attrs.fill !== undefined && attrs.fill !== 'none'))
    return false
  return (
    endCapElements(node, strokeAttrs, ctx).length > 0 ||
    vectorArrowHeads(node, network, strokeAttrs).length > 0
  )
}

export function vectorShapeElements(
  node: SceneNode,
  attrs: SVGAttrs,
  strokeAttrs: SVGAttrs,
  ctx: SVGExportContext,
  fallbackFills?: Fill[]
): SVGNode[] {
  // A translucent line with caps or heads of its own is drawn opaque in a translucent group, so
  // they paint as one shape, as Figma's outline does, and do not darken where they overlap.
  const opacity = strokeAttrs['stroke-opacity']
  if (opacity !== undefined && joinsEnds(node, attrs, strokeAttrs, ctx)) {
    const opaque = { 'stroke-opacity': undefined }
    const inner = vectorElements(
      node,
      { ...attrs, ...opaque },
      { ...strokeAttrs, ...opaque },
      ctx,
      fallbackFills
    )
    return [svgElement('g', { opacity }, inner)]
  }
  return vectorElements(node, attrs, strokeAttrs, ctx, fallbackFills)
}

function vectorElements(
  node: SceneNode,
  attrs: SVGAttrs,
  strokeAttrs: SVGAttrs,
  ctx: SVGExportContext,
  fallbackFills?: Fill[]
): SVGNode[] {
  const elements: SVGNode[] = []
  const filled = fillOutlines(node)
  // Saved stroke geometry draws the stroke below, filled; stroking the fill too would paint it twice.
  const stroked =
    !ctx.centredStrokes &&
    node.strokeGeometry.length > 0 &&
    !!strokeAttrs.stroke &&
    strokeAttrs.stroke !== 'none'
  const network = node.vectorNetwork
  // Saved stroke geometry already holds its caps.
  const common = stroked ? attrs : withFlatEnds(node, attrs, ctx)
  const outline = stroked ? { ...common, stroke: 'none' } : common
  appendAll(elements, outlineElements(node, filled?.outlines ?? [], outline, ctx, fallbackFills))
  if (network && !filled) appendAll(elements, networkElements(node, network, common, ctx))
  // Traced regions leave the open segments, which the canvas strokes, to add here.
  else if (network && filled?.traced && looseSegments(network).length > 0)
    appendAll(elements, openPathElements(node, network, common, ctx, looseSegments))
  if (stroked) {
    appendAll(elements, savedVectorStroke(node, filled?.outlines, strokeAttrs, ctx))
  }
  if (!stroked) appendAll(elements, endCapElements(node, strokeAttrs, ctx))
  if (network && !ctx.centredStrokes)
    appendAll(elements, vectorArrowHeads(node, network, strokeAttrs))
  return elements.length > 0 || network
    ? elements
    : [svg('rect', { width: round(node.width), height: round(node.height), ...common })]
}

/** A line's dashes stretched along it as the canvas lays them, half a dash at each end. */
function lineDashAttrs(stroke: Stroke | undefined, length: number) {
  const fitted = fittedDashPattern(length, dashCycle(stroke?.dashPattern))
  if (!fitted) return {}
  return {
    'stroke-dasharray': fitted.intervals.map((size) => round(size)).join(' '),
    'stroke-dashoffset': round(fitted.offset)
  }
}

export function nodeShapeElements(
  node: SceneNode,
  fillAttr: string | null,
  fillOpacity: number | string | undefined,
  strokeAttrs: Record<string, string | number | undefined>,
  ctx: SVGExportContext
): SVGNode[] {
  const common: Record<string, string | number | undefined> = {
    fill: fillAttr ?? 'none',
    'fill-opacity': fillOpacity,
    ...strokeAttrs
  }

  switch (node.type) {
    case 'ELLIPSE': {
      // Saved geometry first, as the canvas and hit testing draw an ellipse.
      if (node.fillGeometry.length > 0) return vectorShapeElements(node, common, strokeAttrs, ctx)
      if (node.arcData) {
        return [svg('path', { d: arcPath(node), ...common })]
      }
      return [
        svg('ellipse', {
          cx: round(node.width / 2),
          cy: round(node.height / 2),
          rx: round(node.width / 2),
          ry: round(node.height / 2),
          ...common
        })
      ]
    }

    case 'LINE': {
      // A trimmed line is stroked along its whole length, as the canvas trims it.
      if (ctx.centredStrokes) {
        const stroke = node.strokes.find(isDrawnPaint)
        return [
          svg('line', {
            x1: 0,
            y1: 0,
            x2: round(node.width),
            y2: round(node.height),
            fill: 'none',
            ...strokeAttrs,
            ...lineDashAttrs(stroke, Math.hypot(node.width, node.height))
          })
        ]
      }
      // Where the canvas strokes it: to one side of the line, with its caps inside its length.
      const stroke = node.strokes.find(
        (stroke) => isDrawnPaint(stroke) && drawsStroke(node, stroke)
      )
      const {
        network,
        from: start,
        to: end
      } = lineStrokePath(node, stroke?.weight ?? 0, stroke?.cap ?? node.strokeCap)
      return [
        svg('line', {
          x1: round(start.x),
          y1: round(start.y),
          x2: round(end.x),
          y2: round(end.y),
          fill: 'none',
          ...strokeAttrs,
          ...lineDashAttrs(stroke, Math.hypot(end.x - start.x, end.y - start.y))
        }),
        ...arrowHeadElements(node, network, stroke, strokeAttrs)
      ]
    }

    case 'STAR':
    case 'POLYGON':
      return node.cornerRadius > 0
        ? [svg('path', { d: roundedPolygonPath(node), ...common })]
        : [svg('polygon', { points: makePolygonPoints(node), ...common })]

    case 'VECTOR':
      return vectorShapeElements(node, common, strokeAttrs, ctx)

    case 'SHAPE_WITH_TEXT':
      return shapeWithTextElements(node, common, strokeAttrs, ctx)

    case 'BOOLEAN_OPERATION': {
      const outlines = booleanOutlines(node, ctx)
      return outlines
        ? outlineElements(node, outlines, common, ctx, undefined)
        : [boxOutlineElement(node, common)]
    }

    default:
      return [boxOutlineElement(node, common)]
  }
}

/**
 * A box layer's outline as one element: a rect, a rect with `rx`/`ry` for one radius, or the
 * shared box path for independent or smoothed corners, so fills and clips follow the same edge.
 */
export function boxOutlineElement(
  node: SceneNode,
  attrs: Record<string, string | number | undefined>
): SVGNode {
  const width = round(node.width)
  const height = round(node.height)
  if (!nodeHasRadius(node)) return svg('rect', { width, height, ...attrs })
  if (node.independentCorners || nodeHasSmoothCorners(node)) {
    return svg('path', { d: boxOutlinePath(node), ...attrs })
  }
  // SVG clamps rx and ry to their own sides; the canvas keeps a too-large radius circular.
  const radius = round(Math.min(node.cornerRadius, node.width / 2, node.height / 2))
  return svg('rect', { width, height, rx: radius, ry: radius, ...attrs })
}
