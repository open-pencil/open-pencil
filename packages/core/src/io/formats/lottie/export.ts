import { omit, uniq } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import { drawsStroke, transformedRectBounds } from '@open-pencil/scene-graph/geometry'
import { paintOrder } from '@open-pencil/scene-graph/layout'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import {
  animatedLayer,
  hasMotion,
  keyframeEasing,
  layerMotionAt,
  layerTracks,
  motionTarget,
  motionTimeline
} from '@open-pencil/scene-graph/motion'
import { clipsChildren } from '@open-pencil/scene-graph/node-defaults'

import type { SkiaRenderer } from '#core/canvas'
import type { ExportWarning } from '#core/io/types'

import { animateDescription } from './animate'
import {
  clipMasks,
  contentParts,
  imageAssetOf,
  type ContentContext,
  type ContentPart,
  type ContentPlan,
  type OutlineKind
} from './content'
import { lottieEffects } from './effects'
import type {
  LottieAnimation,
  LottieAsset,
  LottieEffect,
  LottieImageAsset,
  LottieLayer,
  LottieMask,
  LottiePoint,
  LottieTransform
} from './model'
import { layerMatrix, layerTurn, lottieTransformOf } from './transform'

/** The frame rate an export writes unless asked for another. */
export const LOTTIE_FRAME_RATE = 60

/** The format version the export follows: Lottie 1.0, as bodymovin numbers it. */
const LOTTIE_VERSION = '5.12.0'

export interface LottieExportOptions {
  /** Frames a second; 60 by default. */
  frameRate?: number
}

export interface LottieExportResult {
  animation: LottieAnimation
  warnings: ExportWarning[]
}

interface ExportContext extends ContentContext {
  frameRate: number
  duration: number
  /** How far a precomposition reaches past its layers' boxes, for motion that leaves them. */
  reach: number
  assets: LottieAsset[]
  warnings: ExportWarning[]
  nextAssetId(prefix: string): string
}

/** A layer at a moment: where it is drawn, the masks it clips its children by, and what it draws. */
interface Description {
  ks: LottieTransform
  masks: LottieMask[]
  effects: LottieEffect[]
  parts: ContentPart[]
}

const CORNER_ADDRESSES = new Set([
  'cornerRadius',
  'topLeftRadius',
  'topRightRadius',
  'bottomLeftRadius',
  'bottomRightRadius'
])

/**
 * Lottie's rectangle eases a corner radius, which paths cannot once a corner starts or stops being
 * round: a box whose corners animate alike, without smoothing, is written as one.
 */
function outlineKind(node: SceneNode): OutlineKind {
  const animatesCorners = layerTracks(node).some(([address]) => CORNER_ADDRESSES.has(address))
  const box = ['RECTANGLE', 'FRAME', 'COMPONENT', 'INSTANCE'].includes(node.type)
  const uniform =
    !node.independentCorners ||
    new Set([
      node.topLeftRadius,
      node.topRightRadius,
      node.bottomLeftRadius,
      node.bottomRightRadius
    ]).size === 1
  const perCorner = layerTracks(node).some(
    ([address]) => CORNER_ADDRESSES.has(address) && address !== 'cornerRadius'
  )
  return animatesCorners && box && uniform && !perCorner && node.cornerSmoothing === 0
    ? 'rect'
    : 'paths'
}

/** The moments a layer's motion changes course at: the timeline's ends and its keyframes. */
function motionTimes(node: SceneNode, duration: number): number[] {
  if (!hasMotion(node)) return [0]
  const times = layerTracks(node).flatMap(([, track]) => track.keyframes.map((key) => key.time))
  return uniq([0, duration, ...times.filter((time) => time > 0 && time < duration)]).sort(
    (a, b) => a - b
  )
}

/** The visible children of a layer, bottom first, as it paints them. */
function drawnChildren(graph: SceneGraph, node: SceneNode): SceneNode[] {
  return paintOrder(node).flatMap((id) => {
    const child = graph.getNode(id)
    return child?.visible ? [child] : []
  })
}

/** The box a layer and everything under it covers at rest, in its own coordinates. */
function subtreeBounds(graph: SceneGraph, node: SceneNode, matrix: Mat3 = Matrix.identity()) {
  let { minX, minY, maxX, maxY } = transformedRectBounds(matrix, {
    x: 0,
    y: 0,
    width: node.width,
    height: node.height
  })
  for (const child of drawnChildren(graph, node)) {
    const bounds = subtreeBounds(graph, child, Matrix.multiply(matrix, getNodeLocalMatrix(child)))
    minX = Math.min(minX, bounds.minX)
    minY = Math.min(minY, bounds.minY)
    maxX = Math.max(maxX, bounds.maxX)
    maxY = Math.max(maxY, bounds.maxY)
  }
  return { minX, minY, maxX, maxY }
}

function warnUnsupported(ctx: ExportContext, node: SceneNode): void {
  for (const { effect, reason } of lottieEffects(node).left) {
    ctx.warnings.push({
      code: 'unsupported-effect',
      effect: effect.type,
      nodeId: node.id,
      nodeName: node.name,
      message: `${effect.type} ${reason}.`
    })
  }
  if (node.blendMode !== 'NORMAL' && node.blendMode !== 'PASS_THROUGH')
    ctx.warn(node, 'blend mode', `The ${node.blendMode} blend mode is drawn as normal.`)
  if (node.motionPresets.some((preset) => preset.kind === 'text_stagger'))
    ctx.warn(node, 'text stagger', 'Text staggers are not exported to Lottie yet.')
}

/** The easings of the keyframes a stretch ends at, which may draw the motion through it. */
function stretchEasings(ctx: ExportContext, node: SceneNode) {
  const tracks = layerTracks(node)
  return (_from: number, to: number) =>
    tracks.flatMap(([address, track]) =>
      motionTarget(address)
        ? track.keyframes
            .filter((key) => key.time === to)
            .map((key) => keyframeEasing(ctx.graph, node.id, key))
        : []
    )
}

interface LayerPlan extends ContentPlan {
  /** Where the parent's own box starts in the composition the layer is drawn in. */
  parentOffset: LottiePoint
  /** The precomposition's size when the layer is one, else null. */
  precomp: { w: number; h: number } | null
  clips: boolean
}

function describeAt(ctx: ExportContext, node: SceneNode, plan: LayerPlan) {
  const geometry = new Map<string, ContentPart[]>()
  return (time: number): Description => {
    const values = hasMotion(node) ? layerMotionAt(node, time, ctx.graph) : new Map()
    const layer = animatedLayer(node, values, time)
    const drawn: SceneNode = { ...node, ...layer.fields }
    const [ox, oy] = plan.offset
    const [px, py] = plan.parentOffset
    const matrix = Matrix.multiply(
      Matrix.translated(px, py),
      layerMatrix(drawn, layer.transform),
      Matrix.translated(-ox, -oy)
    )
    const anchor = { x: drawn.width / 2 + ox, y: drawn.height / 2 + oy }
    const { transform, sheared } = lottieTransformOf(
      matrix,
      anchor,
      layerTurn(drawn, layer.transform),
      drawn.opacity
    )
    if (sheared)
      ctx.warn(node, 'shear', 'A turned layer scaled along other axes is drawn without its shear.')
    // A moment that changes neither the outline nor a paint draws what the last such one did.
    const key = JSON.stringify([omit(layer.fields, ['effects', 'opacity']), layer.trim])
    let parts = geometry.get(key)
    if (!parts) {
      parts = contentParts(ctx, drawn, layer.trim, plan)
      geometry.set(key, parts)
    }
    return {
      ks: transform,
      masks: plan.clips ? clipMasks(ctx, drawn, plan.offset) : [],
      effects: lottieEffects(drawn).effects,
      parts
    }
  }
}

function baseLayer(ctx: ExportContext, node: SceneNode, ks: LottieTransform) {
  return { ind: 0, nm: node.name, ip: 0, op: ctx.duration * ctx.frameRate, st: 0 as const, ks }
}

/** A transform that leaves a layer where its precomposition put it. */
function identityTransform(): LottieTransform {
  return {
    a: { a: 0, k: [0, 0] },
    p: { a: 0, k: [0, 0] },
    s: { a: 0, k: [100, 100] },
    r: { a: 0, k: 0 },
    o: { a: 0, k: 100 }
  }
}

/** The layers a layer's own content draws as, top first, in its own space. */
function contentLayers(ctx: ExportContext, node: SceneNode, parts: ContentPart[]): LottieLayer[] {
  return parts.flatMap((part): LottieLayer[] => {
    if (part.kind === 'shapes')
      return [{ ...baseLayer(ctx, node, identityTransform()), ty: 4, shapes: part.shapes }]
    return [
      { ...baseLayer(ctx, node, identityTransform()), ty: 4, td: 1, shapes: part.matte },
      { ...baseLayer(ctx, node, part.ks), ty: 2, tt: 1, refId: part.refId }
    ]
  })
}

/** Numbers each layer of a composition from 1, top first, as Lottie names layers. */
function numbered(layers: LottieLayer[]): LottieLayer[] {
  return layers.map((layer, index) => ({ ...layer, ind: index + 1 }))
}

function precompAsset(ctx: ExportContext, node: SceneNode, layers: LottieLayer[]): string {
  const id = ctx.nextAssetId('comp')
  ctx.assets.push({ id, nm: node.name, layers: numbered(layers) })
  return id
}

/**
 * The layers a scene layer becomes in its parent's composition, top first: one shape layer for a
 * layer that draws only shapes, or a precomposition holding its children over what it draws
 * itself, so its opacity applies to them together and its clip shows them through its outline.
 * A precomposition reaches past every box under it so motion out of them is not cut off; a clip
 * that leaves strokes outside it nests its children one level further, under the strokes.
 */
function nodeLayers(
  ctx: ExportContext,
  node: SceneNode,
  parentOffset: LottiePoint = [0, 0]
): LottieLayer[] {
  if (!node.visible) return []
  if (node.isMask) {
    ctx.warn(node, 'mask', 'Masks are not exported to Lottie yet; the mask layer is left out.')
    return []
  }
  warnUnsupported(ctx, node)
  const children = drawnChildren(ctx.graph, node)
  const clips = clipsChildren(node) && children.length > 0
  // An image is a layer of its own beside the shapes, so a layer with one needs a composition.
  const drawsImage = node.fills.some(
    (fill) => fill.visible && (fill.type === 'IMAGE' || fill.type === 'VIDEO')
  )
  const asPrecomp = children.length > 0 || drawsImage
  let offset: LottiePoint = [0, 0]
  let precomp: LayerPlan['precomp'] = null
  if (asPrecomp) {
    const bounds = subtreeBounds(ctx.graph, node)
    offset = [ctx.reach - bounds.minX, ctx.reach - bounds.minY]
    precomp = {
      w: bounds.maxX - bounds.minX + 2 * ctx.reach,
      h: bounds.maxY - bounds.minY + 2 * ctx.reach
    }
  }
  const plan: LayerPlan = { outline: outlineKind(node), offset, parentOffset, precomp, clips }
  const description = animateDescription({
    times: motionTimes(node, ctx.duration),
    describe: describeAt(ctx, node, plan),
    easings: stretchEasings(ctx, node),
    frameRate: ctx.frameRate
  })
  const base = {
    ...baseLayer(ctx, node, description.ks),
    ...(description.effects.length > 0 && { ef: description.effects })
  }
  if (!precomp) {
    const part = description.parts.at(0)
    return part?.kind === 'shapes' ? [{ ...base, ty: 4, shapes: part.shapes }] : []
  }
  const childLayers = children.toReversed().flatMap((child) => nodeLayers(ctx, child, offset))
  const ownLayers = contentLayers(ctx, node, description.parts)
  const masked = (layer: LottieLayer): LottieLayer =>
    description.masks.length > 0
      ? { ...layer, hasMask: true, masksProperties: description.masks }
      : layer
  const strokesOutside = clips && node.strokes.some((stroke) => drawsStroke(node, stroke))
  if (!strokesOutside) {
    const refId = precompAsset(ctx, node, [...childLayers, ...ownLayers])
    return [masked({ ...base, ty: 0, refId, ...precomp })]
  }
  const inner = precompAsset(ctx, node, childLayers)
  const clip = masked({
    ...baseLayer(ctx, node, identityTransform()),
    ty: 0,
    refId: inner,
    ...precomp
  })
  const refId = precompAsset(ctx, node, [clip, ...ownLayers])
  return [{ ...base, ty: 0, refId, ...precomp }]
}

/**
 * A layer and everything under it as a Lottie animation the size of its box, over its timeline:
 * each scene layer a Lottie layer moving as it does, its paths, paints, strokes and trims as
 * Lottie shapes, text as outlines, and images embedded. The layer sits at the animation's
 * origin, unturned. What Lottie cannot draw is left out and reported.
 */
export function renderNodeToLottie(
  r: SkiaRenderer,
  graph: SceneGraph,
  nodeId: string,
  options: LottieExportOptions = {}
): LottieExportResult | null {
  const source = graph.getNode(nodeId)
  if (!source) return null
  const frameRate = options.frameRate ?? LOTTIE_FRAME_RATE
  const { duration } = motionTimeline(source)
  const warnings: ExportWarning[] = []
  const warned = new Set<string>()
  const assets: LottieAsset[] = []
  const images = new Map<string, LottieImageAsset | null>()
  let counter = 0
  const ctx: ExportContext = {
    r,
    graph,
    frameRate,
    duration,
    reach: Math.max(source.width, source.height),
    assets,
    warnings,
    nextAssetId: (prefix) => `${prefix}_${counter++}`,
    imageAsset(hash) {
      if (images.has(hash)) return images.get(hash) ?? null
      const bytes = graph.images.get(hash)
      const asset = bytes ? imageAssetOf(`image_${counter++}`, bytes) : null
      images.set(hash, asset)
      if (asset) assets.push(asset)
      return asset
    },
    warn(node, feature, message) {
      const key = `${node.id}|${feature}`
      if (warned.has(key)) return
      warned.add(key)
      warnings.push({
        code: 'unsupported-feature',
        feature,
        nodeId: node.id,
        nodeName: node.name,
        message
      })
    }
  }
  // The exported layer is the animation's frame: at its origin, unturned and unreflected.
  const root: SceneNode = {
    ...source,
    x: 0,
    y: 0,
    rotation: 0,
    flipX: false,
    flipY: false,
    visible: true
  }
  const layers = numbered(nodeLayers(ctx, root))
  return {
    animation: {
      v: LOTTIE_VERSION,
      nm: source.name,
      fr: frameRate,
      ip: 0,
      op: duration * frameRate,
      w: source.width,
      h: source.height,
      assets,
      layers
    },
    warnings
  }
}
