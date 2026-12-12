import { clamp } from 'es-toolkit'

import type { Path } from '@open-pencil/canvaskit'
import type { Fill, SceneGraph, SceneNode, Stroke } from '@open-pencil/scene-graph'
import { nodeCornerRadii } from '@open-pencil/scene-graph/corners'
import { drawsStroke } from '@open-pencil/scene-graph/geometry'
import {
  drawnImageHash,
  imageDataURL,
  imageFillMatrix,
  imageSize
} from '@open-pencil/scene-graph/images'
import Matrix from '@open-pencil/scene-graph/matrix'
import { trimsStrokes, type PathTrim } from '@open-pencil/scene-graph/motion'

import type { SkiaRenderer } from '#core/canvas'
import { baseShapePath } from '#core/canvas/boolean'
import { fillGeometryPaths, strokeBand, strokeSource } from '#core/canvas/paths/saved-geometry'
import { isOpenVector } from '#core/vector/connectivity'

import { pathToLottie } from './bezier'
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
  lottieStroke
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
}

const WHITE_FILL: LottieShape = { ty: 'fl', c: { a: 0, k: [1, 1, 1] }, o: { a: 0, k: 100 }, r: 1 }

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
  plan: ContentPlan
): { shapes: LottieShape[]; rule: LottieFillRule } {
  const { r } = ctx
  const band = strokeBand(r, ctx.graph, node, stroke)
  if (!band || stroke.align === 'CENTER') return contours(ctx, [band], plan.offset)
  const outline = baseShapePath(r, node)
  if (!outline) return contours(ctx, [band], plan.offset)
  const op = stroke.align === 'INSIDE' ? r.ck.PathOp.Intersect : r.ck.PathOp.Difference
  const clipped = r.ck.Path.MakeFromOp(band, outline, op)
  band.delete()
  outline.delete()
  return contours(ctx, [clipped], plan.offset)
}

function strokeGroup(
  ctx: ContentContext,
  node: SceneNode,
  stroke: Stroke,
  trim: PathTrim | undefined,
  plan: ContentPlan
): LottieShape | null {
  const trimmed = drawsTrim(node, trim)
  const centred =
    trimmed || (!node.independentStrokeWeights && (stroke.align === 'CENTER' || isOpenPath(node)))
  if (centred) {
    const paint = lottieStroke(stroke, node, plan.offset)
    if (!paint) return null
    const it = [...strokeOutline(ctx, node, plan), paint]
    if (trimmed) it.push(trimShape(trim))
    return { ty: 'gr', nm: 'Stroke', it: [...it, identityShapeTransform()] }
  }
  const { shapes, rule } = strokeBandShapes(ctx, node, stroke, plan)
  const paint = lottieFill(stroke, node, rule, plan.offset)
  if (!paint || shapes.length === 0) return null
  return { ty: 'gr', nm: 'Stroke', it: [...shapes, paint, identityShapeTransform()] }
}

function imagePart(
  ctx: ContentContext,
  node: SceneNode,
  fill: Fill,
  outline: LottieShape[],
  plan: ContentPlan
): ImagePart | null {
  const hash = drawnImageHash(fill)
  const asset = hash ? ctx.imageAsset(hash) : null
  if (!asset) return null
  if (fill.imageScaleMode === 'TILE')
    ctx.warn(node, 'image tile', 'A tiled image is drawn once, at its tile size.')
  const placement = Matrix.multiply(
    Matrix.translated(plan.offset[0], plan.offset[1]),
    imageFillMatrix(fill, node, asset.w, asset.h)
  )
  const { transform, sheared } = lottieTransformOf(placement, { x: 0, y: 0 }, 0, fill.opacity)
  if (sheared) ctx.warn(node, 'image crop', 'A sheared image crop is drawn without its shear.')
  const matte: LottieShape[] = [
    { ty: 'gr', nm: 'Outline', it: [...outline, WHITE_FILL, identityShapeTransform()] }
  ]
  return { kind: 'image', refId: asset.id, ks: transform, matte }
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
  for (const stroke of node.strokes.toReversed()) {
    if (!drawsStroke(node, stroke)) continue
    if (!lottiePaintKind(stroke)) {
      ctx.warn(node, `${stroke.type} stroke`, `A ${stroke.type} stroke is left out.`)
      continue
    }
    if (!lottieDrawsCap(node, stroke))
      ctx.warn(node, 'arrowhead', 'Arrowheads are left out; the line is drawn without them.')
    const group = strokeGroup(ctx, node, stroke, trim, plan)
    if (group) shapes.push(group)
  }
  let outline: { shapes: LottieShape[]; rule: LottieFillRule } | null = null
  const outlineOf = () => (outline ??= fillOutline(ctx, node, plan))
  for (const fill of node.fills.toReversed()) {
    if (!fill.visible) continue
    if (isImageFill(fill)) {
      const image = imagePart(ctx, node, fill, structuredClone(outlineOf().shapes), plan)
      if (!image) continue
      flush()
      parts.push(image)
      continue
    }
    const { shapes: path, rule } = outlineOf()
    const paint = lottieFill(fill, node, rule, plan.offset)
    if (!paint) {
      ctx.warn(node, `${fill.type} fill`, `A ${fill.type} fill is left out.`)
      continue
    }
    if (path.length === 0) continue
    shapes.push({
      ty: 'gr',
      nm: 'Fill',
      it: [...structuredClone(path), paint, identityShapeTransform()]
    })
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
