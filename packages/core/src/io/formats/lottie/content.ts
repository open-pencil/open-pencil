import { clamp } from 'es-toolkit'

import type { Path } from '@open-pencil/canvaskit'
import type { Fill, SceneGraph, SceneNode, Stroke } from '@open-pencil/scene-graph'
import { nodeCornerRadii } from '@open-pencil/scene-graph/corners'
import { drawsStroke, drawsStrokeSides } from '@open-pencil/scene-graph/geometry'
import {
  drawnImageHash,
  imageDataURL,
  imageFillMatrix,
  imageSize
} from '@open-pencil/scene-graph/images'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { trimsStrokes, type PathTrim } from '@open-pencil/scene-graph/motion'
import { appendAll } from '@open-pencil/std/arrays'

import type { SkiaRenderer } from '#core/canvas'
import { baseShapePath } from '#core/canvas/boolean'
import { hasImageAdjustments } from '#core/canvas/images/adjustments'
import { fillGeometryPaths, strokeBand, strokeSource } from '#core/canvas/paths/saved-geometry'
import { unitedPath } from '#core/canvas/paths/union'
import { textOutlinePieces } from '#core/canvas/text/outlines/glyphs'
import { vectorNetworkToPath } from '#core/vector'
import { isOpenVector } from '#core/vector/connectivity'

import { pathToLottie, transformedBezier } from './bezier'
import type {
  LottieAsset,
  LottieBezier,
  LottieFillRule,
  LottieImageAsset,
  LottieMask,
  LottiePoint,
  LottieShape,
  LottieTransform
} from './model'
import {
  identityShapeTransform,
  isImageFill,
  lottieDrawsCap,
  lottieFill,
  lottiePaintKind,
  lottieStroke,
  radialFrame,
  stretchesCircle
} from './paints'
import { lottieTransformOf } from './transform'

/** Shapes drawn together in one shape layer, top first. */
export interface ShapesPart {
  kind: 'shapes'
  shapes: LottieShape[]
}

/** An image fill: the picture placed in the layer's box, showing through its outline. */
export interface ImagePart {
  kind: 'image'
  refId: string
  ks: LottieTransform
  matte: LottieShape[]
}

/** What a layer draws of its own, top first, as Lottie layers draw it. */
export type ContentPart = ShapesPart | ImagePart

/** What drawing content may need from the export: the renderer, images, and somewhere to warn. */
export interface ContentContext {
  r: SkiaRenderer
  graph: SceneGraph
  /** The asset an image becomes, made once per image, or null for one the document lacks. */
  imageAsset(hash: string): LottieImageAsset | null
  warn(node: SceneNode, feature: string, message: string): void
}

/** How a layer's outline is written: as Lottie's rectangle, which eases its corners, or as paths. */
export type OutlineKind = 'rect' | 'paths'

/** The fixed choices a layer's content is drawn with, made once for its whole timeline. */
export interface ContentPlan {
  outline: OutlineKind
  /** Where the layer's own box starts in the space it is drawn in, such as a precomposition's. */
  offset: LottiePoint
  /**
   * Which of the layer's strokes it draws at some moment, by index. Each keeps its group over the
   * whole timeline, drawing nothing at a moment it does not, so the layer's shapes keep one
   * structure as Lottie animates them.
   */
  strokes: readonly boolean[]
}

/** An opaque white fill, which a matte shows its picture through. */
const whiteFill = (rule: LottieFillRule): LottieShape => ({
  ty: 'fl',
  c: { a: 0, k: [1, 1, 1] },
  o: { a: 0, k: 100 },
  r: rule
})

/** Lottie contours for `paths`, which it deletes, and the fill rule of the first. */
function contours(
  ctx: ContentContext,
  paths: (Path | null)[],
  offset: LottiePoint
): { shapes: LottieShape[]; rule: LottieFillRule } {
  const { ck } = ctx.r
  let rule: LottieFillRule = 1
  const shapes: LottieShape[] = []
  for (const [index, path] of paths.entries()) {
    if (!path) continue
    if (index === 0 && path.getFillType().value === ck.FillType.EvenOdd.value) rule = 2
    for (const bezier of pathToLottie(ck, path, offset))
      shapes.push({ ty: 'sh', ks: { a: 0, k: bezier } })
    path.delete()
  }
  return { shapes, rule }
}

function rectOutline(node: SceneNode, offset: LottiePoint): LottieShape {
  const [radius] = nodeCornerRadii(node)
  return {
    ty: 'rc',
    p: { a: 0, k: [node.width / 2 + offset[0], node.height / 2 + offset[1]] },
    s: { a: 0, k: [node.width, node.height] },
    r: { a: 0, k: radius }
  }
}

/** The outline a layer fills, as Lottie shapes, and its fill rule. */
function fillOutline(ctx: ContentContext, node: SceneNode, plan: ContentPlan) {
  if (plan.outline === 'rect') return { shapes: [rectOutline(node, plan.offset)], rule: 1 as const }
  return contours(ctx, fillGeometryPaths(ctx.r, ctx.graph, node), plan.offset)
}

/** The path a centred stroke follows, as Lottie shapes. */
function strokeOutline(ctx: ContentContext, node: SceneNode, plan: ContentPlan): LottieShape[] {
  if (plan.outline === 'rect') return [rectOutline(node, plan.offset)]
  return contours(ctx, [strokeSource(ctx.r, ctx.graph, node)], plan.offset).shapes
}

/** Whether a layer is a line or an open path, which strokes centre on whatever their alignment. */
const isOpenPath = (node: SceneNode) => node.type === 'LINE' || isOpenVector(node)

/**
 * Only lines and paths draw a trim, as the canvas does. A trim that keeps the whole path stays a
 * trim here, which draws it whole, so a layer's shapes keep one structure over its timeline.
 */
const drawsTrim = (node: SceneNode, trim: PathTrim | undefined): trim is PathTrim =>
  trim !== undefined && trimsStrokes(node)

/**
 * A trim as Lottie draws it: from 0 for its length, turned to start where Figma's does, so a
 * start past the end wraps round as Figma's does.
 */
function trimShape(trim: PathTrim): LottieShape {
  const start = clamp(trim.start, 0, 1)
  const end = clamp(trim.end, 0, 1)
  const length = start <= end ? end - start : 1 - start + end
  return {
    ty: 'tm',
    s: { a: 0, k: 0 },
    e: { a: 0, k: length * 100 },
    o: { a: 0, k: start * 360 },
    m: 2
  }
}

/**
 * The band a stroke inside or outside the outline paints, as a fill: twice its weight, centred,
 * and kept within the outline or outside it, as the canvas clips it.
 */
function strokeBandShapes(
  ctx: ContentContext,
  node: SceneNode,
  stroke: Stroke,
  plan: ContentPlan,
  closed?: Path
): { shapes: LottieShape[]; rule: LottieFillRule } {
  const { r } = ctx
  const band = closed
    ? strokeBand(r, ctx.graph, node, stroke, closed)
    : strokeBand(r, ctx.graph, node, stroke)
  if (!band || stroke.align === 'CENTER') return contours(ctx, [band], plan.offset)
  const outline = baseShapePath(r, node)
  if (!outline) return contours(ctx, [band], plan.offset)
  const op = stroke.align === 'INSIDE' ? r.ck.PathOp.Intersect : r.ck.PathOp.Difference
  const clipped = r.ck.Path.MakeFromOp(band, outline, op)
  band.delete()
  outline.delete()
  return contours(ctx, [clipped], plan.offset)
}

/**
 * A vector's closed regions, united, and the open path of its loose segments, when it has both:
 * an inside or outside stroke takes a side of the regions, and strokes loose segments centred,
 * which enclose nothing to take a side of, as the canvas strokes them.
 */
function looseSegments(ctx: ContentContext, node: SceneNode): { closed: Path; open: Path } | null {
  const network = node.type === 'VECTOR' ? node.vectorNetwork : null
  if (!network || network.regions.length === 0) return null
  // `vectorNetworkToPath` lists a path for each region, then one for the open segments.
  const paths = vectorNetworkToPath(ctx.r.ck, network, node.cornerRadius)
  const open = paths.at(network.regions.length) ?? null
  const closed = open ? unitedPath(ctx.r, paths.slice(0, network.regions.length)) : null
  for (const path of paths) if (path !== open) path.delete()
  if (open && closed) return { closed, open }
  open?.delete()
  closed?.delete()
  return null
}

function strokeGroup(
  ctx: ContentContext,
  node: SceneNode,
  stroke: Stroke,
  trim: PathTrim | undefined,
  plan: ContentPlan
): LottieShape[] {
  const trimmed = drawsTrim(node, trim)
  // A vector keeps one weight, whatever its side weights say, as the canvas draws it.
  const centred =
    trimmed || (!drawsStrokeSides(node) && (stroke.align === 'CENTER' || isOpenPath(node)))
  // A moment that draws no stroke keeps its group, painting nothing.
  const drawn = drawsStroke(node, stroke) ? stroke : { ...stroke, opacity: 0 }
  const centredGroup = (shapes: LottieShape[], extra: LottieShape[] = []): LottieShape[] => {
    const paint = lottieStroke(drawn, node, plan.offset)
    if (!paint) return []
    return [{ ty: 'gr', nm: 'Stroke', it: [...shapes, paint, ...extra, identityShapeTransform()] }]
  }
  if (centred) {
    return centredGroup(strokeOutline(ctx, node, plan), trimmed ? [trimShape(trim)] : [])
  }
  const loose = looseSegments(ctx, node)
  const { shapes, rule } = strokeBandShapes(ctx, node, stroke, plan, loose?.closed)
  const paint = lottieFill(drawn, node, rule, plan.offset)
  const band: LottieShape[] =
    paint && shapes.length > 0
      ? [{ ty: 'gr', nm: 'Stroke', it: [...shapes, paint, identityShapeTransform()] }]
      : []
  if (!loose) return band
  return [...band, ...centredGroup(contours(ctx, [loose.open], plan.offset).shapes)]
}

function imagePart(
  ctx: ContentContext,
  node: SceneNode,
  fill: Fill,
  outline: { shapes: LottieShape[]; rule: LottieFillRule },
  plan: ContentPlan
): ImagePart | null {
  const hash = drawnImageHash(fill)
  const asset = hash ? ctx.imageAsset(hash) : null
  if (!asset) return null
  if (fill.imageScaleMode === 'TILE')
    ctx.warn(node, 'image tile', 'A tiled image is drawn once, at its tile size.')
  if (hasImageAdjustments(fill.filters))
    ctx.warn(node, 'image adjustments', 'An image is drawn without its adjustments.')
  const placement = Matrix.multiply(
    Matrix.translated(plan.offset[0], plan.offset[1]),
    imageFillMatrix(fill, node, asset.w, asset.h)
  )
  const { transform, sheared } = lottieTransformOf(placement, { x: 0, y: 0 }, 0, fill.opacity)
  if (sheared) ctx.warn(node, 'image crop', 'A sheared image crop is drawn without its shear.')
  // The picture shows through the outline as the outline's own paint fills it, holes and all.
  const matte: LottieShape[] = [
    {
      ty: 'gr',
      nm: 'Outline',
      it: [...outline.shapes, whiteFill(outline.rule), identityShapeTransform()]
    }
  ]
  return { kind: 'image', refId: asset.id, ks: transform, matte }
}

const warnCircle = (ctx: ContentContext, node: SceneNode) =>
  ctx.warn(
    node,
    'elliptical gradient',
    'A stretched radial gradient on a stroke or an animated rectangle is drawn as a circle.'
  )

/** Paths mapped into a radial frame, which the group they are in maps back out. */
function inFrame(shapes: LottieShape[], frame: Mat3): LottieShape[] {
  const into = Matrix.invert(frame)
  if (!into) return structuredClone(shapes)
  return shapes.map((shape) =>
    shape.ty === 'sh' && shape.ks.a === 0
      ? { ty: 'sh', ks: { a: 0, k: transformedBezier(shape.ks.k, into) } }
      : structuredClone(shape)
  )
}

/** A group transform drawing what is in it in a radial frame. */
function frameTransform(frame: Mat3): LottieShape {
  const turn = (Math.atan2(frame[3], frame[0]) * 180) / Math.PI
  return { ty: 'tr', ...lottieTransformOf(frame, { x: 0, y: 0 }, turn).transform }
}

const warnDiamond = (ctx: ContentContext, node: SceneNode) =>
  ctx.warn(node, 'diamond gradient', 'A diamond gradient is drawn as the radial one closest to it.')

/** Paths, as Lottie shapes, and the rule they fill by. */
type Outline = { shapes: LottieShape[]; rule: LottieFillRule }

/**
 * The paints a layer fills, each set with the outline it fills: the layer's fills over its outline,
 * and for text whose characters have fills of their own, those fills over just those characters,
 * as the canvas paints them. Outlines are made when first asked for.
 */
function fillSets(
  ctx: ContentContext,
  node: SceneNode,
  plan: ContentPlan
): { fills: readonly Fill[]; outline: () => Outline }[] {
  const own = { fills: node.fills, outline: () => fillOutline(ctx, node, plan) }
  if (node.type !== 'TEXT' || !node.styleRuns.some((run) => run.style.fills)) return [own]
  const pieces = textOutlinePieces(ctx.r, node) ?? []
  // Neighbouring pieces in the same fills share a set, in the order the canvas paints them, so
  // a later glyph that overlaps an earlier one stays over it. Pieces in the layer's own fills
  // come back as that very list.
  const sets: { key: string; fills: readonly Fill[]; paths: Path[] }[] = []
  for (const piece of pieces) {
    const key = piece.fills === node.fills ? '' : JSON.stringify(piece.fills)
    const last = sets.at(-1)
    if (last?.key === key) last.paths.push(piece.path)
    else sets.push({ key, fills: piece.fills, paths: [piece.path] })
  }
  // Every piece's path is turned into contours, and so freed, whether its fills draw or not.
  // Lottie lists shapes top first: the last set painted comes first.
  return sets.toReversed().map(({ fills, paths }) => {
    const outline = contours(ctx, paths, plan.offset)
    return { fills, outline: () => outline }
  })
}

/**
 * A solid or gradient fill over `outline`, as a group. A radial gradient is drawn in the frame
 * its ellipse is a circle of, its outline mapped in; Lottie's rectangle eases its corners only
 * unstretched, so one keeps a circle.
 */
function fillGroup(
  ctx: ContentContext,
  node: SceneNode,
  fill: Fill,
  outline: Outline,
  plan: ContentPlan
): LottieShape | null {
  if (fill.type === 'GRADIENT_DIAMOND') warnDiamond(ctx, node)
  const radial = radialFrame(fill, node, plan.offset)
  const frame = plan.outline === 'paths' ? radial : null
  if (!frame && radial && stretchesCircle(radial)) warnCircle(ctx, node)
  const paint = lottieFill(fill, node, outline.rule, plan.offset, frame !== null)
  if (!paint) {
    ctx.warn(node, `${fill.type} fill`, `A ${fill.type} fill is left out.`)
    return null
  }
  if (outline.shapes.length === 0) return null
  return {
    ty: 'gr',
    nm: 'Fill',
    it: frame
      ? [...inFrame(outline.shapes, frame), paint, frameTransform(frame)]
      : [...structuredClone(outline.shapes), paint, identityShapeTransform()]
  }
}

/**
 * What a layer draws of its own at a moment, top first: its strokes over its fills, each paint a
 * group of its outline and the paint, and each image fill a picture through the outline. A trim
 * draws only on lines and paths, centred, as the canvas draws it.
 */
export function contentParts(
  ctx: ContentContext,
  node: SceneNode,
  trim: PathTrim | undefined,
  plan: ContentPlan
): ContentPart[] {
  const parts: ContentPart[] = []
  let shapes: LottieShape[] = []
  const flush = () => {
    if (shapes.length > 0) parts.push({ kind: 'shapes', shapes })
    shapes = []
  }
  for (const [index, stroke] of [...node.strokes.entries()].toReversed()) {
    if (!plan.strokes[index]) continue
    if (!lottiePaintKind(stroke)) {
      ctx.warn(node, `${stroke.type} stroke`, `A ${stroke.type} stroke is left out.`)
      continue
    }
    if (stroke.type === 'GRADIENT_DIAMOND') warnDiamond(ctx, node)
    const strokeFrame = radialFrame(stroke, node, plan.offset)
    if (strokeFrame && stretchesCircle(strokeFrame)) warnCircle(ctx, node)
    if (!lottieDrawsCap(node, stroke))
      ctx.warn(node, 'arrowhead', 'Arrowheads are left out; the line is drawn without them.')
    appendAll(shapes, strokeGroup(ctx, node, stroke, trim, plan))
  }
  for (const { fills, outline } of fillSets(ctx, node, plan)) {
    let made: Outline | null = null
    const outlineOf = () => (made ??= outline())
    for (const fill of fills.toReversed()) {
      if (!fill.visible) continue
      if (isImageFill(fill)) {
        const image = imagePart(ctx, node, fill, structuredClone(outlineOf()), plan)
        if (!image) continue
        flush()
        parts.push(image)
        continue
      }
      const group = fillGroup(ctx, node, fill, outlineOf(), plan)
      if (group) shapes.push(group)
    }
  }
  flush()
  return parts
}

/** A layer's outline as the masks a precomposition shows its children through. */
export function clipMasks(ctx: ContentContext, node: SceneNode, offset: LottiePoint): LottieMask[] {
  const path = baseShapePath(ctx.r, node)
  if (!path) return []
  const beziers: LottieBezier[] = pathToLottie(ctx.r.ck, path, offset)
  path.delete()
  return beziers.map((bezier) => ({
    mode: 'a',
    inv: false,
    pt: { a: 0, k: bezier },
    o: { a: 0, k: 100 },
    x: { a: 0, k: 0 }
  }))
}

/** An image asset for a picture in the document, with its size and bytes as a data URL. */
function imageAssetOf(id: string, bytes: Uint8Array): LottieImageAsset | null {
  const size = imageSize(bytes)
  if (!size) return null
  return { id, w: size.width, h: size.height, u: '', p: imageDataURL(bytes), e: 1 }
}

/**
 * The asset each of the document's images becomes, made the first time it is drawn and added to
 * `assets`, or null for an image the document lacks or cannot size.
 */
export function imageAssets(
  graph: SceneGraph,
  assets: LottieAsset[],
  nextId: () => string
): ContentContext['imageAsset'] {
  const made = new Map<string, LottieImageAsset | null>()
  return (hash) => {
    if (made.has(hash)) return made.get(hash) ?? null
    const bytes = graph.images.get(hash)
    const asset = bytes ? imageAssetOf(nextId(), bytes) : null
    made.set(hash, asset)
    if (asset) assets.push(asset)
    return asset
  }
}
