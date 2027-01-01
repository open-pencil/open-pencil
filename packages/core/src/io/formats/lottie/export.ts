import { isEqual, omit, uniq } from 'es-toolkit'

import type { Effect, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import {
  drawsStroke,
  transformedRectBounds,
  unionVisualBounds,
  type VisualBounds
} from '@open-pencil/scene-graph/geometry'
import { paintOrder } from '@open-pencil/scene-graph/layout'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import {
  animatedLayer,
  type AnimatedLayer,
  hasMotion,
  keyframeEasing,
  layerMotionAt,
  isTurnMotionField,
  layerTracks,
  motionTarget,
  motionTimeline,
  timelineFrame
} from '@open-pencil/scene-graph/motion'
import { clipsChildren } from '@open-pencil/scene-graph/node-defaults'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { isTilted } from '@open-pencil/scene-graph/transform3d'

import type { SkiaRenderer } from '#core/canvas'
import { followDrawnPath } from '#core/canvas/layer-motion'
import { subtreeVisualBounds } from '#core/canvas/renderer/visual-bounds'
import type { ExportWarning } from '#core/io/types'

import { animateDescription } from './animate'
import {
  clipMasks,
  contentParts,
  imageAssets,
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
  LottieLayer,
  LottieMask,
  LottiePoint,
  LottieTransform
} from './model'
import { isImageFill } from './paints'
import { identityTransform, layerMatrix, layerTurn, lottieTransformOf } from './transform'

/** The frame rate an export writes unless asked for another. */
export const LOTTIE_FRAME_RATE = 60

/** The format version the export follows: Lottie 1.0, as bodymovin numbers it. */
const LOTTIE_VERSION = '5.12.0'

export interface LottieExportOptions {
  /** Frames a second; 60 by default. */
  frameRate?: number
  /**
   * Leave out the layer's own opacity, paints, effects, and tracks, as a page that draws the
   * layer around the animation applies them itself; only what it holds plays.
   */
  contentOnly?: boolean
}

export interface LottieExportResult {
  animation: LottieAnimation
  warnings: ExportWarning[]
}

interface ExportContext extends ContentContext {
  frameRate: number
  /** The timeline's length, in seconds. */
  duration: number
  /** The frame the animation and its layers end before. */
  outPoint: number
  /** How far a precomposition reaches past its layers' boxes, for motion that leaves them. */
  reach: number
  /** The animation's own box, which every precomposition reaches over. */
  viewport: Rect
  assets: LottieAsset[]
  nextAssetId(prefix: string): string
  warnEffect(node: SceneNode, effect: Effect, reason: string): void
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
  const corners = layerTracks(node)
    .map(([address]) => address)
    .filter((address) => CORNER_ADDRESSES.has(address))
  const box = ['RECTANGLE', 'FRAME', 'COMPONENT', 'INSTANCE'].includes(node.type)
  const uniform =
    !node.independentCorners ||
    new Set([
      node.topLeftRadius,
      node.topRightRadius,
      node.bottomLeftRadius,
      node.bottomRightRadius
    ]).size === 1
  const perCorner = corners.some((address) => address !== 'cornerRadius')
  return corners.length > 0 && box && uniform && !perCorner && node.cornerSmoothing === 0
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

/**
 * The visible children of a layer, bottom first, as it paints them. A Boolean operation's
 * operands draw only through its result, as the canvas draws them.
 */
function drawnChildren(graph: SceneGraph, node: SceneNode): SceneNode[] {
  if (node.type === 'BOOLEAN_OPERATION') return []
  return paintOrder(node).flatMap((id) => {
    const child = graph.getNode(id)
    return child?.visible ? [child] : []
  })
}

/**
 * The box a precomposition covers, in the layer's own coordinates: what the layer and its children
 * draw at rest, strokes and shadows included, and the animation's box as the layer sees it at
 * rest, where a child moving away from the others may still show.
 */
function precompBounds(ctx: ExportContext, node: SceneNode, toRoot: Mat3): VisualBounds {
  const drawn = subtreeVisualBounds(ctx.graph, node, Matrix.identity())
  const fromRoot = Matrix.invert(toRoot)
  if (!fromRoot) return drawn
  return unionVisualBounds(drawn, transformedRectBounds(fromRoot, ctx.viewport)) ?? drawn
}

/** Whether a track may change what a layer's stroke at `index` draws, such as its weight. */
function changesStroke(node: SceneNode, index: number): boolean {
  return layerTracks(node).some(([address]) => {
    const target = motionTarget(address)
    if (target?.kind === 'node') return target.field.startsWith('stroke')
    return target?.kind === 'paint' && target.list === 'strokes' && target.index === index
  })
}

function warnUnsupported(ctx: ExportContext, node: SceneNode): void {
  if (node.blendMode !== 'NORMAL' && node.blendMode !== 'PASS_THROUGH')
    ctx.warn(node, 'blend mode', `The ${node.blendMode} blend mode is drawn as normal.`)
  if (node.motionPresets.some((preset) => preset.kind === 'text_stagger'))
    ctx.warn(node, 'text stagger', 'Text staggers are not exported to Lottie yet.')
  const turns = layerTracks(node).some(([address]) => {
    const target = motionTarget(address)
    return target?.kind === 'motion' && isTurnMotionField(target.field)
  })
  if (turns || isTilted(node))
    ctx.warn(node, '3D transform', 'A 3D transform is not exported to Lottie; the layer lies flat.')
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

/**
 * What a moment's shapes and masks follow: its trim and the fields its tracks change, but for
 * opacity and effects, which Lottie keeps on the layer and not in its shapes.
 */
function shapeInputs({ fields, trim }: AnimatedLayer) {
  return { fields: omit(fields, ['opacity', 'effects']), trim }
}

/**
 * How many of the shapes drawn last a moment is checked against. A moment repeats a recent one,
 * as a still stretch or a sample next to it does; one that repeats an older one draws its shapes
 * again, so a long sampled stretch costs no more per moment than a short one.
 */
const RECENT_SHAPES = 8

interface DrawnShapes extends Pick<Description, 'parts' | 'masks'> {
  inputs: ReturnType<typeof shapeInputs>
}

function describeAt(ctx: ExportContext, node: SceneNode, plan: LayerPlan) {
  const drawnShapes: DrawnShapes[] = []
  return (time: number): Description => {
    const values = hasMotion(node) ? layerMotionAt(node, time, ctx.graph) : new Map()
    const layer = animatedLayer(node, values, time)
    const drawn: SceneNode = { ...node, ...layer.fields }
    // A path that changes shape is drawn afresh at each moment.
    followDrawnPath(ctx.r, node, drawn)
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
    // A moment that changes neither the outline nor a paint draws what an earlier one did.
    const inputs = shapeInputs(layer)
    let cached = drawnShapes
      .slice(-RECENT_SHAPES)
      .findLast((shapes) => isEqual(shapes.inputs, inputs))
    if (!cached) {
      // The renderer keeps a layer's paths by its ID, as it draws it at rest: a moment that
      // changes its geometry builds its own, and leaves none of them behind for the canvas.
      ctx.r.nodePaths.invalidate(node.id)
      cached = {
        inputs,
        parts: contentParts(ctx, drawn, layer.trim, plan),
        masks: plan.clips ? clipMasks(ctx, drawn, plan.offset) : []
      }
      ctx.r.nodePaths.invalidate(node.id)
      drawnShapes.push(cached)
      if (drawnShapes.length > RECENT_SHAPES) drawnShapes.shift()
    }
    const effects = lottieEffects(drawn, node)
    for (const { effect, reason } of effects.left) ctx.warnEffect(node, effect, reason)
    return { ks: transform, masks: cached.masks, effects: effects.effects, parts: cached.parts }
  }
}

function baseLayer(ctx: ExportContext, node: SceneNode, ks: LottieTransform) {
  return { ind: 0, nm: node.name, ip: 0, op: ctx.outPoint, st: 0 as const, ks }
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
  parentOffset: LottiePoint = [0, 0],
  toRoot: Mat3 = Matrix.identity()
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
  const drawsImage = [
    node.fills,
    ...(node.type === 'TEXT' ? node.styleRuns.map((run) => run.style.fills ?? []) : [])
  ].some((fills) => fills.some((fill) => fill.visible && isImageFill(fill)))
  const asPrecomp = children.length > 0 || drawsImage
  let offset: LottiePoint = [0, 0]
  let precomp: LayerPlan['precomp'] = null
  if (asPrecomp) {
    // What the layer and its children draw at rest, strokes and shadows included, and the
    // animation's box, where a child that moves away from them may still show.
    // Lottie sizes a composition in whole pixels: the box grows out to the pixels it touches.
    const bounds = precompBounds(ctx, node, toRoot)
    const [left, top] = [Math.floor(bounds.minX), Math.floor(bounds.minY)]
    offset = [ctx.reach - left, ctx.reach - top]
    precomp = {
      w: Math.ceil(bounds.maxX) - left + 2 * ctx.reach,
      h: Math.ceil(bounds.maxY) - top + 2 * ctx.reach
    }
  }
  const plan: LayerPlan = {
    outline: outlineKind(node),
    offset,
    parentOffset,
    precomp,
    clips,
    strokes: node.strokes.map(
      (stroke, index) => drawsStroke(node, stroke) || (stroke.visible && changesStroke(node, index))
    )
  }
  const { description, reshaped } = animateDescription({
    times: motionTimes(node, ctx.duration),
    describe: describeAt(ctx, node, plan),
    easings: stretchEasings(ctx, node),
    frameRate: ctx.frameRate
  })
  if (reshaped)
    ctx.warn(
      node,
      'shape change',
      'Its shapes change structure partway through, which Lottie cannot animate; each holds instead.'
    )
  const base = {
    ...baseLayer(ctx, node, description.ks),
    ...(description.effects.length > 0 && { ef: description.effects })
  }
  if (!precomp) {
    const part = description.parts.at(0)
    return part?.kind === 'shapes' ? [{ ...base, ty: 4, shapes: part.shapes }] : []
  }
  const childLayers = children
    .toReversed()
    .flatMap((child) =>
      nodeLayers(ctx, child, offset, Matrix.multiply(toRoot, getNodeLocalMatrix(child)))
    )
  const ownLayers = contentLayers(ctx, node, description.parts)
  const masked = (layer: LottieLayer): LottieLayer =>
    description.masks.length > 0
      ? { ...layer, hasMask: true, masksProperties: description.masks }
      : layer
  // A stroke drawn at any moment, one that grows from nothing too, stays outside the clip.
  const strokesOutside = clips && plan.strokes.some(Boolean)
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
  // A layer inside a frame plays on that frame's timeline.
  const { duration, loop } = motionTimeline(timelineFrame(graph, source) ?? source)
  // Players stop on the frame before the out point, as After Effects does. A timeline that plays
  // once ends on its last moment, so it runs a frame longer to show it; one that loops starts
  // over where it ends, so the end, which is its start again, is left out.
  // Players count whole frames, so a timeline that ends between two shows its last frame after.
  const outPoint = loop ? duration * frameRate : Math.ceil(duration * frameRate) + 1
  const warnings: ExportWarning[] = []
  const warned = new Set<string>()
  // A layer warns once of each thing left out, however many moments draw it.
  const report = (warning: ExportWarning) => {
    const key = `${warning.nodeId}|${warning.message}`
    if (warned.has(key)) return
    warned.add(key)
    warnings.push(warning)
  }
  const assets: LottieAsset[] = []
  let counter = 0
  const nextAssetId = (prefix: string) => `${prefix}_${counter++}`
  const ctx: ExportContext = {
    r,
    graph,
    frameRate,
    duration,
    outPoint,
    reach: Math.ceil(Math.max(source.width, source.height)),
    viewport: { x: 0, y: 0, width: source.width, height: source.height },
    assets,
    nextAssetId,
    imageAsset: imageAssets(graph, assets, () => nextAssetId('image')),
    warn: (node, feature, message) =>
      report({
        code: 'unsupported-feature',
        feature,
        nodeId: node.id,
        nodeName: node.name,
        message
      }),
    warnEffect: (node, effect, reason) =>
      report({
        code: 'unsupported-effect',
        effect: effect.type,
        nodeId: node.id,
        nodeName: node.name,
        message: `${effect.type} ${reason}.`
      })
  }
  // The exported layer is the animation's frame: at its origin, unturned and unreflected.
  const root: SceneNode = {
    ...source,
    x: 0,
    y: 0,
    rotation: 0,
    skew: 0,
    flipX: false,
    flipY: false,
    visible: true,
    ...(options.contentOnly && {
      opacity: 1,
      fills: [],
      strokes: [],
      effects: [],
      keyframeTracks: {},
      motionPresets: [],
      // The page clips the frame around the animation, as its corners animate too.
      clipsContent: false
    })
  }
  const layers = numbered(nodeLayers(ctx, root))
  return {
    animation: {
      v: LOTTIE_VERSION,
      nm: source.name,
      fr: frameRate,
      ip: 0,
      op: outPoint,
      w: Math.ceil(source.width),
      h: Math.ceil(source.height),
      assets,
      layers
    },
    warnings
  }
}
