import { compact } from 'es-toolkit'

import {
  axisLengths,
  getNodeLocalMatrix,
  getNodeRotationOrigin,
  localTransformFromWorld,
  skewMatrix
} from '@open-pencil/scene-graph/coordinate'
import { CSS_BLEND_MODE, svgMatrix } from '@open-pencil/scene-graph/css'
import {
  drawsStroke,
  transformedRectBounds,
  visualBoundsToRect
} from '@open-pencil/scene-graph/geometry'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'

import { isPathTextWithStrokeGeometry } from '#core/canvas/strokes/dispatch'
import { exportBounds } from '#core/io/formats/raster'

import {
  nextDefId,
  drawnFills,
  resolveFill,
  paintFillOpacity,
  svgStrokeAttrs,
  withDrawnStrokes,
  type GradientBox,
  type SVGExportContext,
  type SVGPaintValues
} from './defs'
import { layerEffects, withLayerEffects, type ExportEffectWarning } from './effects'
import { round } from './paths'

export { geometryBlobToSVGPath, nodeOutlinePath, type OutlineNode } from './paths'

import type { ColorProfile, Fill, SceneGraph, SceneNode, Stroke } from '@open-pencil/scene-graph'
import { paintOrder } from '@open-pencil/scene-graph/layout'
import { clipsChildren } from '@open-pencil/scene-graph/node-defaults'
import { isDrawnPaint } from '@open-pencil/scene-graph/paints'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { drawnPlace, inItsSpace, layerTilt } from '@open-pencil/scene-graph/transform3d'
import { hasRegionFills } from '@open-pencil/scene-graph/vector-network'
import { appendAll } from '@open-pencil/std/arrays'

import { booleanOutlines, type SVGBooleanOutlines } from './boolean/outline'
import { renderMaskedChildren, renderMasks } from './masks'
import { svg, svgElement, renderSVGNode } from './node'
import type { SVGNode } from './node'
import { layerPicture, ownTilt, pageToParent, svgTilt, type SVGLayerPictures } from './perspective'
import { boxOutlineElement, nodeShapeElements, vectorShapeElements } from './shape/elements'
import { shapeWithTextDetailElements } from './shape/with-text'
import {
  alignedStroke,
  alignedStrokeElement,
  textStrokeElements,
  type SVGTextStrokes
} from './strokes'
import { renderTextNode } from './text/export'
import { savedGlyphElements } from './text/glyphs'
import type { SVGTextLayout } from './text/lines'

// --- Main recursive renderer ---

/** The fields of a layer placed by something other than itself. */
const UPRIGHT = { x: 0, y: 0, rotation: 0, skew: 0, flipX: false, flipY: false }

/** A layer's matrix, its offset to the hundredth of a pixel as every other place is. */
const layerMatrix = (matrix: Mat3) => svgMatrix(matrix, 2)

function buildTransformAttr(node: SceneNode, tilt: Mat3 | null): string | undefined {
  const transforms: string[] = []
  if (tilt) transforms.push(layerMatrix(tilt))
  if (node.x !== 0 || node.y !== 0) transforms.push(`translate(${round(node.x)}, ${round(node.y)})`)
  if (node.flipX || node.flipY) {
    const tx = node.flipX ? node.width : 0
    const ty = node.flipY ? node.height : 0
    const sx = node.flipX ? -1 : 1
    const sy = node.flipY ? -1 : 1
    transforms.push(`translate(${round(tx)}, ${round(ty)}) scale(${sx}, ${sy})`)
  }
  if (node.rotation !== 0) {
    const pivot = getNodeRotationOrigin(node)
    transforms.push(`rotate(${round(node.rotation)}, ${round(pivot.x)}, ${round(pivot.y)})`)
  }
  if (node.skew !== 0) {
    transforms.push(layerMatrix(skewMatrix(node.skew, getNodeRotationOrigin(node))))
  }
  return transforms.length > 0 ? transforms.join(' ') : undefined
}

function buildGroupAttrs(
  node: SceneNode,
  tilt: Mat3 | null,
  ctx: SVGExportContext
): { attrs: Record<string, string | number | undefined>; clipId?: string } {
  const attrs: Record<string, string | number | undefined> = {}

  const transform = buildTransformAttr(node, tilt)
  if (transform) attrs.transform = transform

  if (node.opacity < 1) attrs.opacity = round(node.opacity)

  const blend = CSS_BLEND_MODE[node.blendMode]
  if (blend && blend !== 'normal' && node.blendMode !== 'PASS_THROUGH') {
    attrs.style = `mix-blend-mode: ${blend}`
  }

  let clipId: string | undefined
  if (clipsChildren(node) && node.childIds.length > 0) {
    clipId = nextDefId(ctx, 'clip')
    ctx.defs.push(svg('clipPath', { id: clipId }, boxOutlineElement(node, {})))
  }

  return { attrs, clipId }
}

function hasPathLevelFills(node: SceneNode): boolean {
  return node.type === 'VECTOR' && hasRegionFills(node.vectorNetwork)
}

function buildShapeChildren(
  node: SceneNode,
  visibleFills: Fill[],
  fillAttr: string | null,
  fillOpacity: number | string | undefined,
  strokeAttrs: Record<string, string | number | undefined>,
  visibleStrokes: Stroke[],
  ctx: SVGExportContext
): SVGNode[] {
  const aligned = hasPathLevelFills(node) ? null : alignedStroke(node, visibleStrokes[0], ctx)
  if (!aligned) {
    return fillAndStrokeElements(
      node,
      visibleFills,
      fillAttr,
      fillOpacity,
      strokeAttrs,
      visibleStrokes.length,
      ctx
    )
  }
  // The fill goes as it is, and the stroke over it inside or outside the outline.
  return [
    ...fillAndStrokeElements(node, visibleFills, fillAttr, fillOpacity, {}, 0, ctx),
    ...alignedStrokeElement(node, aligned, strokeAttrs, ctx),
    ...(node.type === 'SHAPE_WITH_TEXT' ? shapeWithTextDetailElements(node, strokeAttrs, ctx) : [])
  ]
}

function fillAndStrokeElements(
  node: SceneNode,
  visibleFills: Fill[],
  fillAttr: string | null,
  fillOpacity: number | string | undefined,
  strokeAttrs: Record<string, string | number | undefined>,
  visibleStrokeCount: number,
  ctx: SVGExportContext
): SVGNode[] {
  if (hasPathLevelFills(node)) {
    return vectorShapeElements(
      node,
      { fill: fillAttr ?? 'none', 'fill-opacity': fillOpacity, ...strokeAttrs },
      strokeAttrs,
      ctx,
      visibleFills
    )
  }

  // A shape painted once per fill SVG can draw; with none, it draws below as one without fills.
  const drawn = visibleFills.length > 1 ? drawnFills(visibleFills, node, ctx) : []
  if (drawn.length > 0) {
    return drawn.flatMap(({ paint, opacity }, index) =>
      nodeShapeElements(node, paint, opacity, index === drawn.length - 1 ? strokeAttrs : {}, ctx)
    )
  }

  const hasFillOrStroke = fillAttr || visibleStrokeCount > 0
  if (hasFillOrStroke && !isGroupLike(node)) {
    return nodeShapeElements(node, fillAttr, fillOpacity, strokeAttrs, ctx)
  }

  return []
}

/** The paint CSS `color` sets, for a tinted icon path. */
const CURRENT_COLOR = 'currentColor'

/** A paint's SVG color and the `fill-opacity` beside it, unless the color carries it. */
function exportedFill(
  fill: Fill | undefined,
  node: SceneNode,
  ctx: SVGExportContext,
  box?: GradientBox
): { color: string | null; opacity: number | undefined } {
  const color = fill ? resolveFill(fill, node, ctx, box) : null
  if (!fill || color === null) {
    return { color: null, opacity: undefined }
  }
  return { color, opacity: paintFillOpacity(fill, ctx.colors) }
}

function renderNode(node: SceneNode, ctx: SVGExportContext): SVGNode | null {
  return node.visible ? named(node, ctx, () => drawNode(node, ctx)) : null
}

/** What `draw` draws for a layer, with the layer's name as its id where the export writes them. */
function named(node: SceneNode, ctx: SVGExportContext, draw: () => SVGNode | null): SVGNode | null {
  // A layer without a name has nothing to be found by.
  if (!ctx.layerIds || !node.name) return draw()
  // Parents take their names before their children, so a repeated name counts in layer order.
  const id = layerId(node.name, ctx.layerIds)
  const drawn = draw()
  if (!drawn) return null
  // A layer drawn as its only child's element keeps that child's id and gets its own group.
  if ('id' in drawn.attrs) return svg('g', { id }, drawn)
  return { ...drawn, attrs: { id, ...drawn.attrs } }
}

/**
 * A layer's name as an element id, numbered from `_2` when an earlier layer has it, as Figma does,
 * and past any id already given out.
 */
function layerId(name: string, ids: NonNullable<SVGExportContext['layerIds']>): string {
  let count = ids.names.get(name) ?? 0
  let id: string
  do {
    count += 1
    id = count === 1 ? name : `${name}_${count}`
  } while (ids.taken.has(id))
  ids.names.set(name, count)
  ids.taken.add(id)
  return id
}

function textElements(node: SceneNode, visibleStrokes: Stroke[], ctx: SVGExportContext): SVGNode[] {
  // A text's gradient spans its layer, as the canvas draws it, not just its characters' box.
  const drawnFill = node.fills.find(isDrawnPaint)
  const fill = exportedFill(drawnFill, node, ctx, 'layer')
  const text = ctx.savedGlyphs?.(node)
    ? savedGlyphElements(node, ctx)
    : [renderTextNode(node, drawnFill ? fill.color : 'none', ctx, fill.opacity)]
  const strokes = textStrokeElements(node, visibleStrokes, ctx)
  return isPathTextWithStrokeGeometry(node) ? [...strokes, ...text] : [...text, ...strokes]
}

/** A layer's stroke attributes, tinted or written as the context's values for a solid paint. */
function strokePaint(
  attrs: Record<string, string | number | undefined>,
  stroke: Stroke | undefined,
  tint: readonly ('fill' | 'stroke')[],
  paints: SVGPaintValues | undefined
): Record<string, string | number | undefined> {
  if (!attrs.stroke) return attrs
  if (tint.includes('stroke')) return { ...attrs, stroke: CURRENT_COLOR }
  if (stroke?.type !== 'SOLID' || paints?.stroke === undefined) return attrs
  return { ...attrs, stroke: paints.stroke, 'stroke-opacity': paints['stroke-opacity'] }
}

/**
 * A layer's own fill and its first stroke as SVG attributes: tinted to `currentColor` where the
 * context tints them, or written as the values it gives for a solid paint (`ctx.paints`).
 */
function layerPaint(
  node: SceneNode,
  visibleFills: Fill[],
  visibleStrokes: Stroke[],
  ctx: SVGExportContext
): {
  fillAttr: string | null
  fillOpacity: number | string | undefined
  strokeAttrs: Record<string, string | number | undefined>
} {
  const tint = ctx.tint?.(node) ?? []
  const paints = ctx.paints?.(node)
  const ownFill = visibleFills.length > 0 && !hasPathLevelFills(node) ? visibleFills[0] : undefined
  const fill = exportedFill(ownFill, node, ctx)
  const ownStrokes = svgStrokeAttrs(visibleStrokes, node, ctx)
  const strokeAttrs = strokePaint(ownStrokes, visibleStrokes[0], tint, paints)
  if (fill.color === null || !ownFill) {
    return { fillAttr: fill.color, fillOpacity: fill.opacity, strokeAttrs }
  }
  // `currentColor` has no alpha. Display P3 normally bakes solid opacity into the color, which a
  // tint throws away, so a tinted solid keeps `fill-opacity` in every color space.
  if (tint.includes('fill')) {
    const fillOpacity = paintFillOpacity(ownFill, ctx.colors, true)
    return { fillAttr: CURRENT_COLOR, fillOpacity, strokeAttrs }
  }
  if (ownFill.type === 'SOLID' && paints?.fill !== undefined) {
    return { fillAttr: paints.fill, fillOpacity: paints['fill-opacity'], strokeAttrs }
  }
  return { fillAttr: fill.color, fillOpacity: fill.opacity, strokeAttrs }
}

function drawNode(source: SceneNode, ctx: SVGExportContext): SVGNode | null {
  const layer = inItsSpace(source)
  const tilt = ownTilt(layer, getNodeLocalMatrix(layer), ctx)
  if (tilt?.kind === 'hidden') return null
  if (tilt?.kind === 'picture') {
    const fromPage = pageToParent(layer, ctx)
    return fromPage && layerPicture(layer, fromPage, ctx)
  }
  const node = withDrawnStrokes(layer, ctx.graph)
  const effects = layerEffects(node, ctx)
  const { attrs: groupAttrs, clipId } = buildGroupAttrs(node, tilt?.matrix ?? null, ctx)

  const visibleStrokes = node.strokes.filter(
    (stroke) => isDrawnPaint(stroke) && drawsStroke(node, stroke)
  )

  if (node.type === 'TEXT') {
    const drawn = textElements(node, visibleStrokes, ctx)
    return svgElement('g', groupAttrs, withLayerEffects(drawn, effects, groupAttrs))
  }

  const visibleFills = node.fills.filter((f) => f.visible)
  const { fillAttr, fillOpacity, strokeAttrs } = layerPaint(node, visibleFills, visibleStrokes, ctx)

  const children: (SVGNode | null)[] = buildShapeChildren(
    node,
    visibleFills,
    fillAttr,
    fillOpacity,
    strokeAttrs,
    visibleStrokes,
    ctx
  )

  // A boolean operation draws its combined shape, not its operands.
  const childNodes = booleanOutlines(node, ctx)
    ? []
    : paintOrder(node).flatMap((id) => ctx.graph.getNode(id) ?? [])
  const childContent = renderMaskedChildren(childNodes, ctx, renderNode)

  if (clipId && childContent.length > 0) {
    children.push(svgElement('g', { 'clip-path': `url(#${clipId})` }, childContent))
  } else {
    appendAll(children, childContent)
  }

  const validChildren = withLayerEffects(compact(children), effects, groupAttrs)

  if (validChildren.length === 0 && Object.keys(groupAttrs).length === 0) {
    return null
  }

  if (validChildren.length === 1 && Object.keys(groupAttrs).length === 0) {
    return validChildren[0]
  }

  return svgElement('g', groupAttrs, validChildren)
}

function isGroupLike(node: SceneNode): boolean {
  return node.type === 'GROUP'
}

// --- Public API ---

export interface SVGExportOptions {
  /** Include XML declaration (default: true) */
  xmlDeclaration?: boolean
  /** The profile the SVG writes colors in; the document's own unless given. */
  colorSpace?: ColorProfile
  /** Receives each effect the export leaves out because SVG cannot draw it, such as glass. */
  onWarning?: (warning: ExportEffectWarning) => void
  /**
   * Line breaks of text nodes as the editor laid them out, wraps included. Without them, only
   * explicit newlines start a new baseline, which renderers that do not wrap SVG text keep.
   */
  textLayout?: SVGTextLayout
  /** Combined shapes of boolean operations. Without them, saved fill geometry stands in. */
  booleanOutlines?: SVGBooleanOutlines
  /** Draws layers seen in perspective. Without it, they are drawn as nearly as SVG can. */
  layerPictures?: SVGLayerPictures
  /** Outlines of text strokes. Without them, the stroke geometry a file saved stands in. */
  textStrokes?: SVGTextStrokes
  /** Each layer's name as its element's `id`, as Figma's "Include id attribute" writes it. */
  layerIds?: boolean
  /** Size the drawing to the layers' boxes rather than to everything they draw. */
  useAbsoluteBounds?: boolean
}

/**
 * A layer drawn where the page draws it, 3D transforms included, without the layers around it, in
 * a drawing that starts at `origin`.
 */
function renderOnPage(layer: SceneNode, origin: Mat3, ctx: SVGExportContext): SVGNode | null {
  const centre = { x: layer.width / 2, y: layer.height / 2 }
  const tilt = svgTilt(layer, drawnPlace(ctx.graph, layer), centre, ctx)
  if (tilt.kind === 'hidden') return null
  if (tilt.kind === 'transform') {
    return renderPlaced({ ...layer, transform3d: null }, tilt.matrix, origin, ctx)
  }
  const fromPage = Matrix.invert(origin)
  return fromPage && named(layer, ctx, () => layerPicture(inItsSpace(layer), fromPage, ctx))
}

/** A layer drawn at `world`, without the layers around it, in a drawing that starts at `origin`. */
function renderPlaced(
  node: SceneNode,
  world: Mat3,
  origin: Mat3,
  ctx: SVGExportContext
): SVGNode | null {
  const lengths = axisLengths(world, origin)
  if (!lengths || (lengths.x === 1 && lengths.y === 1)) {
    return renderNode({ ...node, ...localTransformFromWorld(node, world, origin) }, ctx)
  }
  // A skewed frame around the layer stretches it, which only the whole matrix holds.
  const rendered = renderNode({ ...node, ...UPRIGHT }, ctx)
  const inverse = Matrix.invert(origin)
  if (!rendered || !inverse) return rendered
  return svg('g', { transform: layerMatrix(Matrix.multiply(inverse, world)) }, rendered)
}

export function renderNodesToSVG(
  graph: SceneGraph,
  _pageId: string,
  nodeIds: string[],
  options: SVGExportOptions = {}
): string | null {
  const bounds = exportBounds(graph, nodeIds, options.useAbsoluteBounds)
  if (!bounds) return null

  const { minX, minY, maxX, maxY } = bounds
  const width = round(maxX - minX)
  const height = round(maxY - minY)

  const ctx: SVGExportContext = {
    defs: [],
    defIdCounter: 0,
    graph,
    colors: {
      from: graph.documentColorSpace,
      to: options.colorSpace ?? graph.documentColorSpace
    },
    onWarning: options.onWarning,
    textLayout: options.textLayout,
    booleanOutlines: options.booleanOutlines,
    textStrokes: options.textStrokes,
    layerPictures: options.layerPictures,
    layerIds: options.layerIds ? { names: new Map(), taken: new Set() } : undefined
  }

  const contentNodes: SVGNode[] = []
  const drawingOrigin = Matrix.translated(minX, minY)

  for (const id of nodeIds) {
    const node = graph.getNode(id)
    if (!node?.visible) continue

    const rendered = renderOnPage(node, drawingOrigin, ctx)
    if (rendered) contentNodes.push(rendered)
  }

  if (contentNodes.length === 0) return null

  const rootChildren: (SVGNode | string)[] = []
  if (ctx.defs.length > 0) {
    rootChildren.push(svgElement('defs', {}, ctx.defs))
  }
  appendAll(rootChildren, contentNodes)

  const root = svgElement(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      'xmlns:xlink': 'http://www.w3.org/1999/xlink',
      width,
      height,
      viewBox: `0 0 ${width} ${height}`
    },
    rootChildren
  )

  const svgStr = renderSVGNode(root)
  const xmlDecl = options.xmlDeclaration !== false ? '<?xml version="1.0" encoding="UTF-8"?>\n' : ''
  return xmlDecl + svgStr
}

/**
 * One layer as an `<svg>` element sized to its box, for inlining in HTML where the box already
 * places, turns, tilts, mirrors, and fades it: the drawing starts at the layer's origin with none of
 * those.
 */
export function renderNodeSVGElement(
  graph: SceneGraph,
  node: SceneNode,
  {
    colorSpace = graph.documentColorSpace,
    ...services
  }: Pick<SVGExportOptions, 'colorSpace'> &
    Pick<
      SVGExportContext,
      'idPrefix' | 'tint' | 'paints' | 'booleanOutlines' | 'centredStrokes' | 'savedGlyphs'
    >
): SVGNode | null {
  const colors = { from: graph.documentColorSpace, to: colorSpace }
  const ctx: SVGExportContext = { defs: [], defIdCounter: 0, graph, colors, ...services }
  const drawn = renderNode({ ...node, ...UPRIGHT, opacity: 1, transform3d: null }, ctx)
  if (!drawn) return null
  // A straight line has no height or width, but its stroke still needs a viewport to draw in.
  const width = Math.max(1, round(node.width))
  const height = Math.max(1, round(node.height))
  return svg(
    'svg',
    { width, height, viewBox: `0 0 ${width} ${height}` },
    ctx.defs.length > 0 ? svgElement('defs', {}, ctx.defs) : null,
    drawn
  )
}

/**
 * What `masks` draw, as the alpha that masks `layer`, a sibling of theirs, in an SVG of its own
 * over the layer's box: `area` is where in the box it goes, before the box is turned, skewed, or
 * mirrored.
 * Masks that draw nothing give an empty drawing, which hides the layer.
 */
export function renderMaskSVG(
  graph: SceneGraph,
  masks: readonly SceneNode[],
  layer: SceneNode,
  services: Pick<SVGExportContext, 'booleanOutlines' | 'savedGlyphs'> = {}
): { svg: string; area: Rect } {
  const colors = { from: graph.documentColorSpace, to: graph.documentColorSpace }
  const ctx: SVGExportContext = { defs: [], defIdCounter: 0, graph, colors, ...services }
  const { elements, bounds } = renderMasks(masks, ctx, renderNode)
  const place = getNodeLocalMatrix(layer)
  const tilt = layerTilt(graph, layer)
  const intoBox = Matrix.invert(tilt ? Matrix.multiply(tilt.matrix, place) : place)
  const drawn =
    bounds && intoBox ? transformedRectBounds(intoBox, visualBoundsToRect(bounds)) : null
  const x = Math.floor(drawn?.minX ?? 0)
  const y = Math.floor(drawn?.minY ?? 0)
  const width = Math.max(1, Math.ceil(drawn?.maxX ?? 0) - x)
  const height = Math.max(1, Math.ceil(drawn?.maxY ?? 0) - y)
  const root = svg(
    'svg',
    { xmlns: 'http://www.w3.org/2000/svg', width, height, viewBox: `${x} ${y} ${width} ${height}` },
    ctx.defs.length > 0 ? svgElement('defs', {}, ctx.defs) : null,
    drawn && intoBox ? svgElement('g', { transform: layerMatrix(intoBox) }, elements) : null
  )
  return { svg: renderSVGNode(root), area: { x, y, width, height } }
}
