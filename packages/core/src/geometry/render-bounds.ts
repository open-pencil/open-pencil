import { compact } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { blurReach, shadowReach, widestBlurRadius } from '@open-pencil/scene-graph/blur'
import { getNodeLocalMatrix, getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import {
  geometryBlobBounds,
  rectToVisualBounds,
  shadowSpreadOf,
  intersectVisualBounds,
  strokeOverflow,
  drawsStrokeSides,
  strokeSideReach,
  type SideWeights,
  textDecorationOverflow,
  transformedRectBounds,
  unionVisualBounds,
  visualBoundsToRect,
  type VisualBounds
} from '@open-pencil/scene-graph/geometry'
import { isVisibleMask, maskRuns } from '@open-pencil/scene-graph/masks'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { clipsChildren } from '@open-pencil/scene-graph/node-defaults'
import { paintShows } from '@open-pencil/scene-graph/paints'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { textLinesReach } from '@open-pencil/scene-graph/text'
import { getDrawnWorldMatrix, isAffine, layerTilt } from '@open-pencil/scene-graph/transform3d'
import { maxOf, minOf } from '@open-pencil/std/arrays'

import { mayHoldEmoji } from '#core/text/emoji'
import { measureTextInk } from '#core/text/ink'

import { projectedNode } from './scene'
import type { RotationPreview } from './types'

/**
 * How far effects grow what a node draws: `figma` as Figma's render bounds and exports take them,
 * a shadow by its radius and spread and a blur by its radius; `drawn` as far as drawing them
 * reaches, which a canvas must hold so it clips none of a blur.
 */
export type EffectReach = 'figma' | 'drawn'

export function isFiniteVisualBounds(bounds: VisualBounds): boolean {
  return (
    Number.isFinite(bounds.minX) &&
    Number.isFinite(bounds.minY) &&
    Number.isFinite(bounds.maxX) &&
    Number.isFinite(bounds.maxY)
  )
}

function finiteOrNull(bounds: VisualBounds | null): VisualBounds | null {
  return bounds && isFiniteVisualBounds(bounds) ? bounds : null
}

/**
 * What a subtree draws in each node's own axes, already measured: a walk with `drawn` reach takes
 * a child's from here, or measures it once and keeps it, and maps it into its parent's axes. A
 * turned child inside a turned parent so takes the box around a box, larger than it draws but
 * never smaller.
 */
export interface MeasuredSubtrees {
  get(node: SceneNode): VisualBounds | null | undefined
  set(node: SceneNode, bounds: VisualBounds | null): void
}

/**
 * How a mask run counts with `figma` reach: by its `masks`, each whole, while only groups hold it
 * up to the layer being measured; by the `ink` of what it masks, held to the masks, once a frame,
 * component or instance holds it (Figma desktop, live).
 */
type MaskRunCount = 'masks' | 'ink'

interface RenderBoundsOptions {
  reach: EffectReach
  preview?: RotationPreview | null
  measured?: MeasuredSubtrees
  maskRuns?: MaskRunCount
  /**
   * Whether 3D transforms count: they do in what the canvas and an export draw, and not in Figma's
   * render bounds, which leave them out.
   */
  tilted: boolean
}

const PAINTING_CONTAINERS = new Set([
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'SECTION',
  'SLIDE'
])

/**
 * The axis-aligned box around `bounds` once `matrix` maps it: under perspective around the part in
 * front of the viewer, without finite edges when none is.
 */
export function mapVisualBounds(matrix: Mat3, bounds: VisualBounds): VisualBounds {
  if (!isAffine(matrix)) return transformedRectBounds(matrix, visualBoundsToRect(bounds))
  const points = Matrix.mapPoints(matrix, [
    bounds.minX,
    bounds.minY,
    bounds.maxX,
    bounds.minY,
    bounds.maxX,
    bounds.maxY,
    bounds.minX,
    bounds.maxY
  ])
  const xs = [points[0], points[2], points[4], points[6]]
  const ys = [points[1], points[3], points[5], points[7]]
  return {
    minX: minOf(xs),
    minY: minOf(ys),
    maxX: maxOf(xs),
    maxY: maxOf(ys)
  }
}

function grown(bounds: VisualBounds, by: number): VisualBounds {
  return {
    minX: bounds.minX - by,
    minY: bounds.minY - by,
    maxX: bounds.maxX + by,
    maxY: bounds.maxY + by
  }
}

/** `bounds` grown by a reach of its own on each side: top, right, bottom, left. */
function grownBySides(bounds: VisualBounds, [top, right, bottom, left]: SideWeights): VisualBounds {
  return {
    minX: bounds.minX - left,
    minY: bounds.minY - top,
    maxX: bounds.maxX + right,
    maxY: bounds.maxY + bottom
  }
}

/**
 * Whether a node paints anything of its own, as Figma's render bounds count it: a text paints
 * with a visible fill or stroke, or an emoji, which draws apart from its fills. A container's box
 * counts whether it paints or not (`withBox`), but only its paint casts its effects.
 */
function paints(node: SceneNode): boolean {
  if (node.type === 'GROUP') return false
  const painted = node.fills.some(paintShows) || node.strokes.some(paintShows)
  if (node.type === 'TEXT') return node.text.length > 0 && (painted || mayHoldEmoji(node.text))
  // A vector without a path draws nothing, whatever its paints.
  if (
    node.type === 'VECTOR' &&
    !node.vectorNetwork?.vertices.length &&
    node.fillGeometry.length === 0 &&
    node.strokeGeometry.length === 0
  ) {
    return false
  }
  return painted || node.fillGeometry.length > 0 || node.strokeGeometry.length > 0
}

/**
 * What a node draws before strokes and effects, in its own axes: a text's glyphs where their ink
 * is known (`measureTextInk`), and its box otherwise, with the lines and decoration a fixed-size
 * box lets run past it. `null` for a text that draws no glyph.
 */
function ownShape(node: SceneNode): VisualBounds | null {
  const ink = measureTextInk(node)
  if (ink !== undefined) return ink
  const lines = textLinesReach(node)
  return {
    minX: 0,
    minY: lines.minY,
    maxX: node.width,
    maxY: lines.maxY + textDecorationOverflow(node)
  }
}

/**
 * How many times past its own reach a text's stroke can run: at a letter's sharp corners, which it
 * miters up to its limit, and at the corners of square dash ends on slanted edges. 1 for other
 * layers, whose reach already counts their corners.
 */
export function textCornerReach(node: SceneNode): number {
  if (node.type !== 'TEXT') return 1
  let reach = 1
  for (const stroke of node.strokes) {
    if ((stroke.join ?? node.strokeJoin) === 'MITER') {
      reach = Math.max(reach, node.strokeMiterLimit)
    }
    const dashed = stroke.dashPattern?.some((length) => length > 0)
    if (dashed && (stroke.cap ?? node.strokeCap) === 'SQUARE') reach = Math.max(reach, Math.SQRT2)
  }
  return reach
}

/**
 * What a node paints itself, in its own axes: its shape grown by its strokes, with its path
 * geometry, before its effects. With `figma` reach, `null` for a node that paints nothing of its
 * own, as Figma counts it; with `drawn` reach every layer's box counts.
 */
function ownPaint(node: SceneNode, reach: EffectReach): VisualBounds | null {
  if (reach === 'figma' && !paints(node)) return null
  const shape = ownShape(node)
  if (!shape) return null
  const overflow = strokeOverflow(node.strokes, node.strokeCap, node.vectorNetwork, node)
  const stroke = reach === 'drawn' ? overflow * textCornerReach(node) : overflow
  const drawn = drawsStrokeSides(node)
    ? grownBySides(shape, strokeSideReach(node))
    : grown(shape, stroke)
  const outside = node.strokes.some((stroke) => stroke.visible && stroke.align !== 'INSIDE')
  const geometry = geometryBlobBounds([
    ...node.fillGeometry,
    ...(outside ? node.strokeGeometry : [])
  ])
  if (!geometry) return drawn
  const paths = rectToVisualBounds(geometry)
  return unionVisualBounds(drawn, strokedWithoutSavedPaths(node, paths, stroke, reach)) ?? drawn
}

/**
 * A node's fill paths as the canvas draws them: without saved stroke paths it strokes the paths
 * of its vector network, which run where its fill paths do, so they grow by the stroke.
 */
function strokedWithoutSavedPaths(
  node: SceneNode,
  paths: VisualBounds,
  stroke: number,
  reach: EffectReach
): VisualBounds {
  return reach === 'drawn' && node.strokeGeometry.length === 0 ? grown(paths, stroke) : paths
}

/**
 * `bounds`, in a frame `matrix` maps a node's axes into, swept by the box `reach` spans in those
 * axes: where content moved by any offset inside it lands.
 */
function swept(bounds: VisualBounds, matrix: Mat3, reach: VisualBounds): VisualBounds {
  const linear = [matrix[0], matrix[1], 0, matrix[3], matrix[4], 0, 0, 0, 1]
  const by = mapVisualBounds(linear, reach)
  return {
    minX: bounds.minX + by.minX,
    minY: bounds.minY + by.minY,
    maxX: bounds.maxX + by.maxX,
    maxY: bounds.maxY + by.maxY
  }
}

/** A drop shadow of `content`: moved by its `offset` and grown by `by` on every side. */
function shadowOf(content: VisualBounds, matrix: Mat3, offset: Vector, by: number): VisualBounds {
  return swept(content, matrix, {
    minX: offset.x - by,
    minY: offset.y - by,
    maxX: offset.x + by,
    maxY: offset.y + by
  })
}

/**
 * What a node's effects make of `content`, everything it and its children draw, in the frame
 * `matrix` maps its axes into. With `figma` reach, a drop shadow is the content moved by its
 * offset and grown by its radius and spread, and a layer blur grows it by its radius (Figma
 * desktop 126); with `drawn` reach the content grows as far as drawing the effects reaches.
 */
function withEffects(
  node: SceneNode,
  content: VisualBounds,
  matrix: Mat3,
  reach: EffectReach
): VisualBounds {
  if (reach === 'drawn') {
    return withDrawnEffects(node, content, matrix)
  }
  let bounds = content
  for (const effect of node.effects) {
    if (!effect.visible) continue
    if (effect.type === 'DROP_SHADOW') {
      const by = effect.radius + shadowSpreadOf(node, effect)
      const shadow = shadowOf(content, matrix, effect.offset, by)
      bounds = unionVisualBounds(bounds, shadow) ?? bounds
    } else if (effect.type === 'LAYER_BLUR' || effect.type === 'FOREGROUND_BLUR') {
      const by = widestBlurRadius(effect)
      bounds = swept(bounds, matrix, { minX: -by, minY: -by, maxX: by, maxY: by })
    }
  }
  const by = textureReach(node)
  return by > 0 ? swept(bounds, matrix, { minX: -by, minY: -by, maxX: by, maxY: by }) : bounds
}

/**
 * How far a texture moves the layer's edges out: its radius, unless it is clipped to the layer's
 * shape. Figma's exports count it (an unclipped texture of radius 4 grows a 100 px layer's
 * export to 108 px, Figma desktop 126).
 */
export function textureReach(node: SceneNode): number {
  let reach = 0
  for (const effect of node.effects) {
    if (effect.visible && effect.type === 'TEXTURE' && effect.texture?.clipToShape === false) {
      reach = Math.max(reach, effect.radius)
    }
  }
  return reach
}

/**
 * `withEffects` as far as the canvas draws them: each drop shadow is the content moved by its
 * offset and grown to where its ink fades (`shadowReach`), and a layer blur, which blurs the
 * shadows too, grows all of it to where its kernel ends (`blurReach`).
 */
function withDrawnEffects(node: SceneNode, content: VisualBounds, matrix: Mat3): VisualBounds {
  const blur = drawnLayerBlurReach(node) + textureReach(node)
  return swept(withDrawnShadows(node, content, matrix), matrix, {
    minX: -blur,
    minY: -blur,
    maxX: blur,
    maxY: blur
  })
}

/** `content` with each drop shadow moved by its offset and grown to where its ink fades. */
function withDrawnShadows(node: SceneNode, content: VisualBounds, matrix: Mat3): VisualBounds {
  let bounds = content
  for (const effect of node.effects) {
    if (effect.visible && effect.type === 'DROP_SHADOW') {
      const by = shadowReach(effect.radius, effect.color.a) + shadowSpreadOf(node, effect)
      bounds = unionVisualBounds(bounds, shadowOf(content, matrix, effect.offset, by)) ?? bounds
    }
  }
  return bounds
}

/** How far past what a node draws its layer blur leaves ink, as `drawn` reach takes it. */
export function drawnLayerBlurReach(node: SceneNode): number {
  let reach = 0
  for (const effect of node.effects) {
    if (effect.visible && (effect.type === 'LAYER_BLUR' || effect.type === 'FOREGROUND_BLUR')) {
      reach = Math.max(reach, blurReach(widestBlurRadius(effect)))
    }
  }
  return reach
}

/**
 * What a node paints itself, in its own axes, as far as the canvas draws it: with its drop
 * shadows when `withShadows`, and without its layer blur, which blurs it in a layer of its own.
 */
export function localPaintBounds(node: SceneNode, withShadows: boolean): VisualBounds | null {
  const own = ownPaint(node, 'drawn')
  return own && (withShadows ? withDrawnShadows(node, own, Matrix.identity()) : own)
}

/**
 * What a node draws itself, in its own axes before position, rotation, and flips, its effects
 * included and its children not.
 */
export function localRenderBounds(node: SceneNode, reach: EffectReach): VisualBounds | null {
  const own = ownPaint(node, reach)
  return own && withEffects(node, own, Matrix.identity(), reach)
}

/** Whether a node draws at all: shown, and, as Figma counts it, not fully transparent. */
function draws(node: SceneNode, reach: EffectReach): boolean {
  return node.visible && (reach === 'drawn' || node.opacity > 0)
}

const POINT: VisualBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 }

/** The region a node's layers can lie in and still cast a shadow or blur into `clip`. */
function castingInto(
  node: SceneNode,
  clip: VisualBounds,
  matrix: Mat3,
  reach: EffectReach
): VisualBounds {
  const spread = withEffects(node, POINT, matrix, reach)
  return {
    minX: clip.minX - spread.maxX,
    minY: clip.minY - spread.maxY,
    maxX: clip.maxX - spread.minX,
    maxY: clip.maxY - spread.minY
  }
}

function clipped(bounds: VisualBounds | null, clip: VisualBounds | null): VisualBounds | null {
  return bounds && clip ? intersectVisualBounds(bounds, clip) : bounds
}

/** Whether a mask's effects can draw past what it draws without them, which `figma` reach trims. */
function reachesPast(node: SceneNode, reach: EffectReach): boolean {
  return reach !== 'drawn' && node.effects.some((effect) => effect.visible)
}

/** What a mask run draws, gathered from its masks and what they mask. */
type MaskRunDrawn = {
  /** What the masks draw, their effects included: nothing in the run reaches past it. */
  masks: VisualBounds | null
  /** The masks without their effects. */
  bare: VisualBounds | null
  /** What the masked layers draw, before the masks hold it. */
  masked: VisualBounds | null
}

/**
 * Bounds of a mask run. Counted by its `masks`, Figma takes each mask whole, even transparent or
 * with nothing to mask, its effects only as far as its own box and the masked layers reach, and
 * the masked layers only inside the masks; counted by its `ink`, only what the masked layers draw
 * inside the masks and their effects (Figma desktop, live). `drawn` reach keeps the masks'
 * effects whole, as the canvas draws them.
 */
function maskRunBounds(run: MaskRunDrawn, options: RenderBoundsOptions): VisualBounds | null {
  if (options.reach === 'drawn' || !run.masks) return run.masks
  if (options.maskRuns === 'ink') {
    return run.masked && intersectVisualBounds(run.masks, run.masked)
  }
  const extent = unionVisualBounds(run.bare, run.masked)
  return extent && intersectVisualBounds(run.masks, extent)
}

/**
 * What a node's children draw, held to `clip`. Masks act on their siblings in runs (`maskRuns`),
 * as the canvas draws them, and the siblings they mask draw only inside them (`maskRunBounds`).
 */
function drawnChildren(
  graph: SceneGraph,
  node: SceneNode,
  matrix: Mat3,
  clip: VisualBounds | null,
  options: RenderBoundsOptions
): VisualBounds | null {
  const children = compact(node.childIds.map((childId) => graph.getNode(childId)))
  const childMatrix = (child: SceneNode) => {
    const projected = projectedNode(child, options.preview)
    const local = getNodeLocalMatrix(projected)
    const tilt = options.tilted ? layerTilt(graph, projected, local) : null
    return tilt ? Matrix.multiply(matrix, tilt.matrix, local) : Matrix.multiply(matrix, local)
  }
  const drawnChild = (child: SceneNode) =>
    childSubtree(graph, child, childMatrix(child), clip, options)
  const drawnBetween = (from: number, to: number, into: VisualBounds | null) => {
    let bounds = into
    for (let index = from; index < to; index++) {
      const child = children[index]
      if (draws(child, options.reach)) bounds = unionVisualBounds(bounds, drawnChild(child))
    }
    return bounds
  }
  let content: VisualBounds | null = null
  let next = 0
  for (const run of maskRuns(children, isVisibleMask)) {
    content = drawnBetween(next, run.start, content)
    next = run.end
    const drawn: MaskRunDrawn = { masks: null, bare: null, masked: null }
    for (const mask of children.slice(run.start, run.maskedStart)) {
      const whole = drawnChild(mask)
      drawn.masks = unionVisualBounds(drawn.masks, whole)
      drawn.bare = unionVisualBounds(
        drawn.bare,
        reachesPast(mask, options.reach)
          ? drawnSubtree(graph, { ...mask, effects: [] }, childMatrix(mask), clip, options)
          : whole
      )
    }
    drawn.masked = drawnBetween(run.maskedStart, run.end, null)
    content = unionVisualBounds(content, maskRunBounds(drawn, options))
  }
  return drawnBetween(next, children.length, content)
}

/**
 * What a node and its descendants draw, in the frame `matrix` maps the node's axes into, held to
 * `clip`; `null` when nothing does. A node's effects act on everything it draws, its children's
 * included, as Figma casts a group's shadow from its layers. A container that clips its content
 * holds its children to its box; with `drawn` reach its box, counted for every layer, already
 * holds them. A node with effects lets in the layers whose shadow or blur can still land inside
 * `clip`.
 */
function drawnSubtree(
  graph: SceneGraph,
  node: SceneNode,
  matrix: Mat3,
  clip: VisualBounds | null,
  options: RenderBoundsOptions
): VisualBounds | null {
  // Effects reach the same way everywhere only in the layer's own axes, not under perspective.
  if (!isAffine(matrix)) {
    const flat = drawnSubtree(graph, node, Matrix.identity(), null, options)
    return finiteOrNull(clipped(flat && mapVisualBounds(matrix, flat), clip))
  }
  const { reach } = options
  const own = ownPaint(node, reach)
  let content = finiteOrNull(own && mapVisualBounds(matrix, own))
  if (!(reach === 'drawn' && clipsChildren(node))) {
    const box = clipsChildren(node)
      ? mapVisualBounds(matrix, { minX: 0, minY: 0, maxX: node.width, maxY: node.height })
      : null
    const outerClip =
      clip && node.effects.length > 0 ? castingInto(node, clip, matrix, reach) : clip
    const childClip = box && outerClip ? intersectVisualBounds(box, outerClip) : (box ?? outerClip)
    if (!(box && !childClip)) {
      const childOptions =
        node.type === 'GROUP' || options.maskRuns === 'ink'
          ? options
          : { ...options, maskRuns: 'ink' as const }
      content = unionVisualBounds(
        content,
        drawnChildren(graph, node, matrix, childClip, childOptions)
      )
    }
  }
  const drawn = content && withEffects(node, content, matrix, reach)
  return finiteOrNull(clipped(withBox(node, drawn, matrix, reach), clip))
}

function childSubtree(
  graph: SceneGraph,
  child: SceneNode,
  matrix: Mat3,
  clip: VisualBounds | null,
  options: RenderBoundsOptions
): VisualBounds | null {
  if (options.measured && options.reach === 'drawn' && !clip) {
    return measuredSubtree(graph, child, matrix, options.measured, options)
  }
  return drawnSubtree(graph, child, matrix, clip, options)
}

function measuredSubtree(
  graph: SceneGraph,
  node: SceneNode,
  matrix: Mat3,
  measured: MeasuredSubtrees,
  options: RenderBoundsOptions
): VisualBounds | null {
  let own = measured.get(node)
  if (own === undefined) {
    own = drawnSubtree(graph, node, Matrix.identity(), null, options)
    measured.set(node, own)
  }
  return finiteOrNull(own && mapVisualBounds(matrix, own))
}

/**
 * `bounds` with a container's box, which Figma counts in its render bounds even where it paints
 * nothing, and casts no effect from (Figma desktop 126).
 */
function withBox(
  node: SceneNode,
  bounds: VisualBounds | null,
  matrix: Mat3,
  reach: EffectReach
): VisualBounds | null {
  if (reach === 'drawn' || !PAINTING_CONTAINERS.has(node.type)) return bounds
  const box = mapVisualBounds(matrix, { minX: 0, minY: 0, maxX: node.width, maxY: node.height })
  return unionVisualBounds(bounds, finiteOrNull(box))
}

/**
 * What a node and its descendants draw, in the frame `toFrame` maps the node's own axes into;
 * `null` when nothing does (`drawnSubtree`).
 */
export function subtreeRenderBounds(
  graph: SceneGraph,
  node: SceneNode,
  toFrame: Mat3,
  options: Omit<RenderBoundsOptions, 'tilted'>
): VisualBounds | null {
  return drawnSubtree(graph, node, toFrame, null, { ...options, tilted: true })
}

/** The box the node's ancestors clip it to, in page coordinates; `null` when they hide it all. */
function ancestorClip(
  graph: SceneGraph,
  node: SceneNode,
  worldMatrix: typeof getWorldMatrix
): VisualBounds | null | undefined {
  let clip: VisualBounds | null | undefined
  for (let current = node; ;) {
    if (!draws(current, 'figma')) return null
    const parent = current.parentId ? graph.getNode(current.parentId) : undefined
    if (!parent || parent.type === 'CANVAS') return clip
    if (clipsChildren(parent)) {
      const box = mapVisualBounds(worldMatrix(parent, graph), {
        minX: 0,
        minY: 0,
        maxX: parent.width,
        maxY: parent.height
      })
      clip = clip ? intersectVisualBounds(clip, box) : box
      if (!clip) return null
    }
    current = parent
  }
}

function pageRenderBounds(
  graph: SceneGraph,
  node: SceneNode,
  tilted: boolean
): VisualBounds | null {
  const worldMatrix = tilted ? getDrawnWorldMatrix : getWorldMatrix
  const clip = ancestorClip(graph, node, worldMatrix)
  if (clip === null) return null
  const bounds = drawnSubtree(graph, node, worldMatrix(node, graph), clip ?? null, {
    reach: 'figma',
    tilted
  })
  return bounds && bounds.maxX > bounds.minX && bounds.maxY > bounds.minY ? bounds : null
}

/**
 * What a node draws on the page, as Figma's `absoluteRenderBounds` takes it: its subtree's render
 * bounds with `figma` reach, each part held to the boxes of the ancestors that clip it, and 3D
 * transforms left out. `null` when it draws nothing there (Figma desktop 126).
 */
export function absoluteRenderBounds(graph: SceneGraph, node: SceneNode): VisualBounds | null {
  return pageRenderBounds(graph, node, false)
}

/** `absoluteRenderBounds` with 3D transforms, as Figma's exports cover them (live). */
export function exportedRenderBounds(graph: SceneGraph, node: SceneNode): VisualBounds | null {
  return pageRenderBounds(graph, node, true)
}
