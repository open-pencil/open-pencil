import type { SceneNode, Stroke, VectorNetwork } from '@open-pencil/scene-graph'
import {
  computeAccurateBounds,
  drawsStroke,
  pointBounds,
  vectorStrokeMode
} from '@open-pencil/scene-graph/geometry'
import { containsByWinding, shapeOutline } from '@open-pencil/scene-graph/outline'
import { isDrawnPaint } from '@open-pencil/scene-graph/paints'
import { svgPathSink } from '@open-pencil/scene-graph/paths'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import { indexedFillTest, regionBorders } from '#core/canvas/strokes/regions'
import { isOpenVector } from '#core/vector/connectivity'

import { booleanOutlines } from './boolean/outline'
import { nextDefId, strokeReach, svgStrokeAttrs } from './defs'
import type { SVGExportContext } from './defs'
import { svg, svgElement, type SVGNode } from './node'
import {
  boxOutlinePath,
  geometryBlobToSVGPath,
  nodeOutlinePath,
  round,
  shapeWithTextOutlinePath
} from './paths'
import { outlineClips, type FillOutline } from './regions'

type Attrs = Record<string, string | number | undefined>

/** How far a flattened curve may stray from the curve when telling whether a region fills a gap. */
const FLATTENING = 0.05

/** The band a text's stroke fills, and the glyphs an inside or outside stroke keeps to a side of. */
export interface SVGTextStroke {
  band: FillOutline[]
  /** The box around the band, in the layer's own axes. */
  bounds: Rect
  glyphs: FillOutline[] | null
}

/** Where the canvas draws a text's stroke, or null for one drawn from its saved geometry. */
export type SVGTextStrokes = (node: SceneNode, stroke: Stroke) => SVGTextStroke | null

/**
 * The closed outline an aligned stroke follows, as path data in the layer's box: a FigJam shape's,
 * an ellipse, polygon or star, a boolean's result, or a box with its corners for any other layer. Null for lines
 * and arcs, whose strokes the canvas centres on their paths, and for vectors, whose regions
 * `sidedRegionStroke` strokes.
 */
function closedOutlinePath(node: SceneNode, ctx: SVGExportContext): string | null {
  switch (node.type) {
    case 'LINE':
    case 'VECTOR':
      return null
    case 'BOOLEAN_OPERATION':
      return (
        booleanOutlines(node, ctx)
          ?.map(({ d }) => d)
          .join('') ?? null
      )
    case 'SHAPE_WITH_TEXT':
      return shapeWithTextOutlinePath(node)
    case 'ELLIPSE':
      return node.arcData ? null : nodeOutlinePath(node)
    case 'POLYGON':
    case 'STAR':
      return nodeOutlinePath(node)
    default:
      return boxOutlinePath(node)
  }
}

/** The stroke an aligned stroke paints, when it is inside or outside a closed outline. */
export function alignedStroke(
  node: SceneNode,
  stroke: Stroke | undefined,
  ctx: SVGExportContext
): Stroke | null {
  if (!stroke || stroke.align === 'CENTER') return null
  return closedOutlinePath(node, ctx) === null ? null : stroke
}

/**
 * A mask that keeps what lies in `region` outside `outlines`. Cutting by even-odd would reopen
 * what an outline fills by nonzero winding, so a mask cuts.
 */
function outsideMask(id: string, region: Rect, outlines: readonly FillOutline[]): SVGNode {
  return svgElement('mask', { id, maskUnits: 'userSpaceOnUse', ...region }, [
    svg('rect', { ...region, fill: '#fff' }),
    ...outlines.map(({ d, windingRule }) =>
      svg('path', {
        d,
        fill: '#000',
        'fill-rule': windingRule === 'EVENODD' ? 'evenodd' : undefined
      })
    )
  ])
}

/**
 * A stroke inside or outside the layer's outline, as the canvas draws it: centred at twice its
 * weight and clipped to the outline, or to everything around it.
 */
export function alignedStrokeElement(
  node: SceneNode,
  stroke: Stroke,
  strokeAttrs: Attrs,
  ctx: SVGExportContext
): SVGNode[] {
  const outline = closedOutlinePath(node, ctx)
  if (!outline) return []
  const clipId = nextDefId(ctx, 'clip')
  const combined = booleanOutlines(node, ctx)
  let keptBy = 'clip-path'
  if (stroke.align === 'INSIDE') {
    const clips = combined ? outlineClips(combined) : [svg('path', { d: outline })]
    ctx.defs.push(svgElement('clipPath', { id: clipId }, clips))
  } else {
    // A box wide enough for the stroke, its mitred tips included, with the outline cut out of it.
    const margin = strokeReach(stroke, node)
    const left = round(-margin)
    const top = round(-margin)
    const right = round(node.width + margin)
    const bottom = round(node.height + margin)
    const around = `M${left} ${top}H${right}V${bottom}H${left}Z`
    if (combined) {
      keptBy = 'mask'
      ctx.defs.push(
        outsideMask(
          clipId,
          { x: left, y: top, width: right - left, height: bottom - top },
          combined
        )
      )
    } else {
      ctx.defs.push(
        svg(
          'clipPath',
          { id: clipId },
          svg('path', { d: around + outline, 'clip-rule': 'evenodd' })
        )
      )
    }
  }
  return [
    svg('path', {
      d: outline,
      fill: 'none',
      ...strokeAttrs,
      'stroke-width': round(stroke.weight * 2),
      [keptBy]: `url(#${clipId})`
    })
  ]
}

export function strokeGeometryElements(
  node: SceneNode,
  strokeAttrs: Attrs,
  attrs: Attrs = {}
): SVGNode[] {
  return node.strokeGeometry.flatMap(({ commandsBlob, windingRule }) => {
    const d = geometryBlobToSVGPath(commandsBlob)
    return d ? [strokeOutlineElement({ d, windingRule }, strokeAttrs, attrs)] : []
  })
}

/**
 * A vector's saved stroke, kept on the side of its outline the stroke aligns to: the outline Figma
 * saves for a stroke inside or outside a shape is that of one centred on it at twice the weight.
 * An open path has no sides.
 */
export function savedVectorStroke(
  node: SceneNode,
  outlines: readonly FillOutline[] | undefined,
  strokeAttrs: Attrs,
  ctx: SVGExportContext
): SVGNode[] {
  const stroke = node.strokes.find((paint) => isDrawnPaint(paint) && drawsStroke(node, paint))
  const sided = node.type === 'VECTOR' && stroke?.align !== 'CENTER' && !isOpenVector(node)
  if (!sided || !stroke || !outlines?.length) return strokeGeometryElements(node, strokeAttrs)
  const box = { x: 0, y: 0, width: node.width, height: node.height }
  return strokeGeometryElements(
    node,
    strokeAttrs,
    vectorStrokeSide(node, box, stroke, outlines, ctx)
  )
}

/** The clip or mask that keeps a vector's stroke on its side of `outlines`, which `box` holds. */
function vectorStrokeSide(
  node: SceneNode,
  box: Rect,
  stroke: Stroke,
  outlines: readonly FillOutline[],
  ctx: SVGExportContext
): Attrs {
  return keptToSide(stroke, strokedBox(node, box, stroke), outlines, ctx)
}

/** `box` with room for what `stroke` paints past it. */
function strokedBox(node: SceneNode, box: Rect, stroke: Stroke): Rect {
  const margin = strokeReach(stroke, node)
  return {
    x: box.x - margin,
    y: box.y - margin,
    width: box.width + margin * 2,
    height: box.height + margin * 2
  }
}

/** `bounds` grown to whole units, as a mask's region. */
function maskRegion(bounds: Rect): Rect {
  const x = Math.floor(bounds.x)
  const y = Math.floor(bounds.y)
  return {
    x,
    y,
    width: Math.ceil(bounds.x + bounds.width) - x,
    height: Math.ceil(bounds.y + bounds.height) - y
  }
}

/** The path data of a stroke beside a vector's regions, by how many times its weight it draws. */
function borderPaths(
  node: SceneNode,
  network: VectorNetwork,
  outlines: readonly FillOutline[]
): { d: string; widths: number }[] {
  // One region's outline keeps its rounded corners.
  if (network.regions.length === 1) return [{ d: outlines.map(({ d }) => d).join(''), widths: 2 }]
  const areas = (shapeOutline(node, FLATTENING)?.areas ?? []).flatMap((area) => {
    const box = pointBounds(area.contours.flat())
    return box ? [{ ...area, bounds: Float32Array.of(box.minX, box.minY, box.maxX, box.maxY) }] : []
  })
  const isFilled = indexedFillTest(
    areas.map(({ bounds }) => bounds),
    (index, x, y) => containsByWinding(areas[index].contours, areas[index].windingRule, { x, y })
  )
  return regionBorders(network, true, isFilled).map(({ widths, trace }) => {
    const parts: string[] = []
    trace(svgPathSink(parts, round))
    return { d: parts.join(''), widths }
  })
}

/**
 * The stroke inside or outside a vector's regions, drawn from its path as the canvas draws it:
 * centred on their borders at twice its weight and kept to its side, with a border that regions
 * share at the stroke's own weight. Null for a stroke the canvas centres or the vector has saved.
 */
export function sidedRegionStroke(
  node: SceneNode,
  outlines: readonly FillOutline[],
  strokeAttrs: Attrs,
  ctx: SVGExportContext
): SVGNode[] | null {
  const network = node.type === 'VECTOR' ? node.vectorNetwork : null
  if (!network?.regions.length || outlines.length === 0) return null
  if (ctx.centredStrokes || node.strokeGeometry.length > 0) return null
  if (!strokeAttrs.stroke || strokeAttrs.stroke === 'none') return null
  const stroke = node.strokes.find((paint) => isDrawnPaint(paint) && drawsStroke(node, paint))
  if (!stroke || stroke.align === 'CENTER') return null
  if (vectorStrokeMode(node, network, stroke, node.strokeCap) !== 'outline') return null

  // The path, not the layer's box, which an edit of the path may leave behind.
  const box = computeAccurateBounds(network)
  const side = vectorStrokeSide(node, box, stroke, outlines, ctx)
  const line = { fill: 'none', ...strokeAttrs, 'stroke-linecap': undefined }
  const borders = borderPaths(node, network, outlines).map(({ d, widths }) => ({
    d,
    ...line,
    'stroke-width': round(stroke.weight * widths)
  }))
  if (borders.length === 1) return [svg('path', { ...borders[0], ...side })]
  // The borders overlap, and a translucent stroke paints there only once: a solid as opaque lines
  // in a translucent group, and a paint with transparency of its own through a mask of the lines.
  const opacity = strokeAttrs['stroke-opacity']
  if (stroke.type === 'SOLID' && stroke.color.a === 1) {
    const lines = borders.map((border) => svg('path', { ...border, 'stroke-opacity': undefined }))
    return [svgElement('g', { opacity, ...side }, lines)]
  }
  const region = maskRegion(strokedBox(node, box, stroke))
  const id = nextDefId(ctx, 'mask')
  const lines = borders.map((border) =>
    svg('path', { ...border, stroke: '#fff', 'stroke-opacity': undefined })
  )
  ctx.defs.push(svgElement('mask', { id, maskUnits: 'userSpaceOnUse', ...region }, lines))
  const paint = { fill: strokeAttrs.stroke, 'fill-opacity': opacity, mask: `url(#${id})` }
  return [svgElement('g', side, [svg('rect', { ...region, ...paint })])]
}

/** A stroke's outline, filled with the stroke's paint. */
function strokeOutlineElement(
  { d, windingRule }: FillOutline,
  strokeAttrs: Attrs,
  attrs: Attrs = {}
): SVGNode {
  return svg('path', {
    d,
    fill: strokeAttrs.stroke,
    'fill-opacity': strokeAttrs['stroke-opacity'],
    'fill-rule': windingRule === 'EVENODD' ? 'evenodd' : undefined,
    stroke: 'none',
    ...attrs
  })
}

/** The clip or mask that keeps a stroke inside or outside the outlines it follows. */
function keptToSide(
  stroke: Stroke,
  bounds: Rect,
  outlines: readonly FillOutline[],
  ctx: SVGExportContext
): Attrs {
  if (stroke.align === 'INSIDE') {
    const clipId = nextDefId(ctx, 'clip')
    ctx.defs.push(svgElement('clipPath', { id: clipId }, outlineClips(outlines)))
    return { 'clip-path': `url(#${clipId})` }
  }
  const maskId = nextDefId(ctx, 'mask')
  ctx.defs.push(outsideMask(maskId, maskRegion(bounds), outlines))
  return { mask: `url(#${maskId})` }
}

/** Each stroke of a text where the canvas draws it, or null when the canvas outlines none. */
function outlinedTextStrokes(
  node: SceneNode,
  visibleStrokes: Stroke[],
  ctx: SVGExportContext
): SVGNode[] | null {
  const elements: SVGNode[] = []
  for (const stroke of visibleStrokes) {
    const outline = ctx.textStrokes?.(node, stroke)
    if (!outline) return null
    const strokeAttrs = svgStrokeAttrs([stroke], node, ctx)
    if (!strokeAttrs.stroke) continue
    const side = outline.glyphs ? keptToSide(stroke, outline.bounds, outline.glyphs, ctx) : {}
    for (const band of outline.band) elements.push(strokeOutlineElement(band, strokeAttrs, side))
  }
  return elements
}

export function textStrokeElements(
  node: SceneNode,
  visibleStrokes: Stroke[],
  ctx: SVGExportContext
): SVGNode[] {
  const outlined = outlinedTextStrokes(node, visibleStrokes, ctx)
  if (outlined) return outlined
  if (node.strokeGeometry.length === 0) {
    return []
  }
  const strokeAttrs = svgStrokeAttrs(visibleStrokes, node, ctx)
  if (!strokeAttrs.stroke) {
    return []
  }
  const clippedToTextBox = visibleStrokes[0].align === 'INSIDE'
  if (!clippedToTextBox) {
    return strokeGeometryElements(node, strokeAttrs)
  }
  const clipId = nextDefId(ctx, 'clip')
  ctx.defs.push(svg('clipPath', { id: clipId }, svg('path', { d: boxOutlinePath(node) })))
  return strokeGeometryElements(node, strokeAttrs, { 'clip-path': `url(#${clipId})` })
}
