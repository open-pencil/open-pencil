import type { Canvas, ImageFilter } from '@open-pencil/canvaskit'
import type { BlendMode, Effect, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { blurSigma, drawnBlurRadius, blurReach } from '@open-pencil/scene-graph/blur'
import {
  computeAccurateBounds,
  rectToVisualBounds,
  shadowSpreadOf,
  unionVisualBounds,
  visualBoundsToRect,
  type VisualBounds
} from '@open-pencil/scene-graph/geometry'
import Matrix from '@open-pencil/scene-graph/matrix'
import { isLayerContainer } from '@open-pencil/scene-graph/node-defaults'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { regionFills } from '@open-pencil/scene-graph/vector-network'
import { maxOf } from '@open-pencil/std/arrays'

import {
  needsIsolatedBlendLayer,
  restoreBlendedLayer,
  saveBlendedLayer,
  setPaintBlendMode
} from '#core/canvas/blend/modes'
import { makeBooleanOperationPath } from '#core/canvas/boolean'
import { dithers, makeDropShadow } from '#core/canvas/dither/render'
import { renderGlassLight, renderGlassRefraction } from '#core/canvas/glass/render'
import { resetEffectLayerPaint } from '#core/canvas/renderer/paints'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { nodeOrientationMatrix } from '#core/geometry'
import { localPaintBounds } from '#core/geometry/render-bounds'
import {
  fillsCastShadow,
  fillsShowBackgroundBlur,
  shadowSpread,
  showsBackgroundBlur
} from '#core/geometry/shadows'

import {
  castsFromOwnShape,
  castsOwnShapeDropShadow,
  clipOutShapeKnockout,
  drawOutlineDropShadow,
  drawRingDropShadow,
  drawShapeDropShadow,
  drawShapeInnerShadow,
  regularStrokeOutline,
  strokeGrowsOutline
} from './shape'
import {
  drawSilhouette,
  paintsCastShadow,
  paintsOverKnockout,
  shadowIncludesChildren,
  silhouetteBounds,
  separateShadowChildren
} from './silhouette'
/**
 * `behind` draws drop shadows, background blur, and glass refraction, `inner` inner shadows and
 * glass light over fills. Noise wraps the whole content instead (`withNoiseEffects`).
 */
export type EffectPass = 'behind' | 'inner'

function shadowLayerBounds(
  r: SkiaRenderer,
  graph: SceneGraph,
  node: SceneNode,
  effect: Effect,
  spread: number,
  includeChildren: boolean
): Float32Array {
  const box = silhouetteBounds(graph, node, includeChildren) ?? nodeBox(node)
  return castShadowBounds(r, box, effect, Math.abs(spread))
}

function nodeBox(node: SceneNode): Rect {
  return { x: 0, y: 0, width: node.width, height: node.height }
}

function networkBounds(node: SceneNode): VisualBounds | null {
  if (!node.vectorNetwork) {
    return null
  }
  return rectToVisualBounds(computeAccurateBounds(node.vectorNetwork))
}

function paintedBox(node: SceneNode): Rect {
  const painted = unionVisualBounds(localPaintBounds(node, false), networkBounds(node))
  return painted ? visualBoundsToRect(painted) : nodeBox(node)
}

function castShadowBounds(
  r: SkiaRenderer,
  box: Rect,
  effect: Effect,
  growth: number
): Float32Array {
  const offset = effect.offset
  const padding = drawnBlurRadius(effect.radius) * 2 + growth
  return r.ck.LTRBRect(
    box.x + Math.min(0, offset.x) - padding,
    box.y + Math.min(0, offset.y) - padding,
    box.x + box.width + Math.max(0, offset.x) + padding,
    box.y + box.height + Math.max(0, offset.y) + padding
  )
}

/** Grows or shrinks a silhouette by the spread, square as Figma spreads a rectangle. */
function spreadFilter(r: SkiaRenderer, spread: number): ImageFilter | null {
  if (spread > 0) return r.ck.ImageFilter.MakeDilate(spread, spread, null)
  if (spread < 0) return r.ck.ImageFilter.MakeErode(-spread, -spread, null)
  return null
}

function clipGrainToCastShadow(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  effect: Effect,
  growth: number
): void {
  if (!dithers(r)) {
    return
  }
  const bounds = castShadowBounds(r, paintedBox(node), effect, growth)
  canvas.clipRect(bounds, r.ck.ClipOp.Intersect, false)
}

/** Draws a shadow cast by whatever `draw` paints: its alpha is the outline, offset and blurred. */
function drawSilhouetteDropShadow(
  r: SkiaRenderer,
  canvas: Canvas,
  effect: Effect,
  spread: number,
  bounds: Float32Array,
  blendMode: BlendMode | undefined,
  draw: () => void
): void {
  const ck = r.ck
  const color = r.renderColor(effect.color)
  const sigma = blurSigma(effect.radius)
  const morphology = spreadFilter(r, spread)
  const filter = morphology
    ? makeDropShadow(r, effect.offset, sigma, color, morphology)
    : r.getCachedDropShadow(effect.offset, sigma, color)
  // The layer copies the paint, so the shared one is reset at once for whatever draws inside.
  const paint = r.effectLayerPaint
  paint.setImageFilter(filter)
  saveBlendedLayer(r, canvas, paint, blendMode, bounds)
  paint.setImageFilter(null)
  paint.setBlendMode(ck.BlendMode.SrcOver)
  try {
    draw()
  } finally {
    restoreBlendedLayer(canvas)
    if (morphology) {
      filter?.delete()
      morphology.delete()
    }
  }
}

function drawKnockout(r: SkiaRenderer, canvas: Canvas, bounds: Float32Array, draw: () => void) {
  const paint = r.effectLayerPaint
  paint.setBlendMode(r.ck.BlendMode.DstOut)
  canvas.saveLayer(paint, bounds)
  paint.setBlendMode(r.ck.BlendMode.SrcOver)
  try {
    draw()
  } finally {
    canvas.restore()
  }
}

/**
 * Draws a shadow cast by the node's own outline without a layer, when that outline is a shape
 * grown by its stroke; false when the node needs its silhouette drawn instead.
 */
function drawOwnShapeDropShadow(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  effect: Effect,
  spread: number,
  blendMode: BlendMode | undefined,
  knockout: boolean
): boolean {
  const outline = regularStrokeOutline(node, spread)
  if (!outline && !castsFromOwnShape(node)) return false
  const castsFill = fillsCastShadow(node)
  const strokeReach = outline ? maxOf(outline.outset) : 0
  canvas.save()
  try {
    clipGrainToCastShadow(r, canvas, node, effect, strokeReach + Math.abs(spread))
    if (knockout) clipOutShapeKnockout(r, canvas, node, outline)
    if (castsFill && outline && strokeGrowsOutline(outline)) {
      drawOutlineDropShadow(r, canvas, node, effect, outline, spread, blendMode)
    } else if (castsFill) {
      drawShapeDropShadow(r, canvas, node, effect, spread, blendMode)
    } else if (outline) {
      drawRingDropShadow(r, canvas, node, effect, outline, spread, blendMode)
    }
  } finally {
    canvas.restore()
  }
  return true
}

/**
 * How far apart a container's children must be for their shadows to reach neither each other nor
 * another child: the blur's reach from both, any spread, and the offset.
 */
function shadowGap(effect: Effect, spread: number): number {
  const reach = blurReach(effect.radius) + Math.abs(spread)
  return 2 * reach + Math.hypot(effect.offset.x, effect.offset.y)
}

/**
 * Draws a shadow cast by `child`, in its parent's coordinates. The parent's effect is drawn in the
 * child's own space, so its offset is turned back by the child's rotation and flips; blur and
 * spread are the same in every direction.
 */
function withChildCoordinates<T>(
  canvas: Canvas,
  child: SceneNode,
  effect: Effect,
  draw: (local: Effect) => T
): T {
  const orientation = nodeOrientationMatrix(child)
  const inverse = Matrix.invert(orientation) ?? Matrix.identity()
  const origin = Matrix.mapPoint(inverse, { x: 0, y: 0 })
  const offset = Matrix.mapPoint(inverse, effect.offset)
  canvas.save()
  try {
    canvas.translate(child.x, child.y)
    canvas.concat(orientation)
    return draw({ ...effect, offset: { x: offset.x - origin.x, y: offset.y - origin.y } })
  } finally {
    canvas.restore()
  }
}

/**
 * Draws one drop or inner shadow of `node`. The layer's own rule decides whether it spreads at all:
 * Figma draws no spread on an unclipped or unfilled frame, or a group, even where a child takes
 * the shadow (live).
 */
function renderShadow(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  effect: Effect,
  includeChildren: boolean
): void {
  if (!includeChildren && !paintsCastShadow(node)) return
  const spread = shadowSpread(node, effect)
  if (effect.type === 'DROP_SHADOW')
    renderDropShadow(r, canvas, graph, node, effect, spread, includeChildren)
  else renderInnerShadow(r, canvas, graph, node, effect, spread, includeChildren)
}

function renderDropShadow(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  effect: Effect,
  spread: number,
  includeChildren: boolean
): void {
  const blendMode = effect.blendMode
  const knockout =
    effect.showShadowBehindNode === false && !paintsOverKnockout(graph, node, includeChildren)
  const children = includeChildren
    ? separateShadowChildren(graph, node, shadowGap(effect, spread))
    : null
  if (children?.every((child) => castsOwnShapeDropShadow(child, spread))) {
    for (const child of children) {
      withChildCoordinates(canvas, child, effect, (local) =>
        drawOwnShapeDropShadow(r, canvas, child, local, spread, blendMode, knockout)
      )
    }
    return
  }
  if (
    !includeChildren &&
    drawOwnShapeDropShadow(r, canvas, node, effect, spread, blendMode, knockout)
  ) {
    return
  }

  const bounds = shadowLayerBounds(r, graph, node, effect, spread, includeChildren)
  if (knockout) {
    saveBlendedLayer(r, canvas, r.effectLayerPaint, blendMode, bounds)
    setPaintBlendMode(r, r.effectLayerPaint, 'NORMAL')
  }
  try {
    drawSilhouetteDropShadow(
      r,
      canvas,
      effect,
      spread,
      bounds,
      knockout ? 'NORMAL' : blendMode,
      () => drawSilhouette(r, canvas, graph, node, 'cast', includeChildren)
    )
    if (knockout) {
      drawKnockout(r, canvas, bounds, () =>
        drawSilhouette(r, canvas, graph, node, 'knockout', includeChildren)
      )
    }
  } finally {
    if (knockout) {
      restoreBlendedLayer(canvas)
    }
    resetEffectLayerPaint(r)
  }
}

/** Draws an inner shadow inside whatever `draw` paints, cut from an offset, blurred inverse of it. */
function drawSilhouetteInnerShadow(
  r: SkiaRenderer,
  canvas: Canvas,
  effect: Effect,
  spread: number,
  bounds: Float32Array,
  draw: () => void
): void {
  const ck = r.ck

  resetEffectLayerPaint(r)
  let restoreCount = 0
  let tintFilter: ReturnType<typeof ck.ColorFilter.MakeBlend> | null = null
  let solidBlackFilter: ReturnType<typeof ck.ColorFilter.MakeBlend> | null = null
  // The hole the silhouette cuts shrinks by the spread, as a shape's own inner shadow does.
  const morphology = spreadFilter(r, -spread)

  try {
    saveBlendedLayer(r, canvas, r.effectLayerPaint, effect.blendMode, bounds)
    restoreCount += 2
    r.effectLayerPaint.setBlendMode(ck.BlendMode.SrcOver)
    draw()

    r.effectLayerPaint.setBlendMode(ck.BlendMode.SrcIn)
    const tint = r.renderColor(effect.color)
    tintFilter = ck.ColorFilter.MakeBlend(
      ck.Color4f(tint.r, tint.g, tint.b, tint.a),
      ck.BlendMode.SrcIn
    )
    r.effectLayerPaint.setColorFilter(tintFilter)
    canvas.saveLayer(r.effectLayerPaint, bounds)
    restoreCount++

    canvas.save()
    restoreCount++
    canvas.translate(effect.offset.x, effect.offset.y)

    // The inverse is drawn in offset coordinates, so it covers `bounds` once shifted back.
    const { x: dx, y: dy } = effect.offset
    const inverse = ck.LTRBRect(bounds[0] - dx, bounds[1] - dy, bounds[2] - dx, bounds[3] - dy)
    r.effectLayerPaint.setBlendMode(ck.BlendMode.SrcOver)
    r.effectLayerPaint.setColorFilter(null)
    r.effectLayerPaint.setImageFilter(r.getCachedDecalBlur(blurSigma(effect.radius)))
    canvas.saveLayer(r.effectLayerPaint, inverse)
    restoreCount++

    r.auxFill.setColorComponents(0, 0, 0, 1)
    canvas.drawRect(inverse, r.auxFill)

    r.effectLayerPaint.setImageFilter(null)
    r.effectLayerPaint.setBlendMode(ck.BlendMode.DstOut)
    solidBlackFilter = ck.ColorFilter.MakeBlend(ck.Color4f(0, 0, 0, 1), ck.BlendMode.SrcIn)
    r.effectLayerPaint.setColorFilter(solidBlackFilter)
    r.effectLayerPaint.setImageFilter(morphology)
    canvas.saveLayer(r.effectLayerPaint, bounds)
    r.effectLayerPaint.setImageFilter(null)
    restoreCount++
    draw()
  } finally {
    while (restoreCount > 0) {
      canvas.restore()
      restoreCount--
    }
    r.effectLayerPaint.setColorFilter(null)
    if (solidBlackFilter) solidBlackFilter.delete()
    morphology?.delete()
    if (tintFilter) tintFilter.delete()
    resetEffectLayerPaint(r)
  }
}

function renderInnerShadow(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  effect: Effect,
  spread: number,
  includeChildren: boolean
): void {
  const children = includeChildren
    ? separateShadowChildren(graph, node, shadowGap(effect, 0))
    : null
  if (children?.every(castsFromOwnShape)) {
    for (const child of children) {
      withChildCoordinates(canvas, child, effect, (local) =>
        drawShapeInnerShadow(r, canvas, child, local, shadowSpreadOf(child, { spread }))
      )
    }
    return
  }
  if (!includeChildren && castsFromOwnShape(node)) {
    drawShapeInnerShadow(r, canvas, node, effect, spread, isolatesInnerShadows(node))
    return
  }
  const bounds = shadowLayerBounds(r, graph, node, effect, 0, includeChildren)
  drawSilhouetteInnerShadow(r, canvas, effect, spread, bounds, () =>
    drawSilhouette(r, canvas, graph, node, 'cast', includeChildren)
  )
}

/**
 * Whether a shape draws its fills and inner shadows in a layer of their own. There each shadow
 * replaces the fill under it before taking the shape's outline, so the antialiased edge applies
 * once, as in Figma, rather than letting the fill show through. Blended fills and shadows mix with
 * what lies under the shape, so they keep drawing in place, and so does glass, whose light reads
 * what lies under the shape through its fills.
 */
export function isolatesInnerShadows(node: SceneNode): boolean {
  if (isLayerContainer(node) || !castsFromOwnShape(node)) return false
  if (node.effects.some((effect) => effect.visible && effect.type === 'GLASS')) return false
  const shadows = node.effects.filter((effect) => effect.visible && effect.type === 'INNER_SHADOW')
  return (
    shadows.length > 0 &&
    shadows.every((effect) => !needsIsolatedBlendLayer(effect.blendMode)) &&
    [...node.fills, ...regionFills(node.vectorNetwork)].every(
      (fill) => !fill.visible || !needsIsolatedBlendLayer(fill.blendMode)
    )
  )
}

/**
 * Blurs what lies behind the layer where its fills paint, as Figma does: a filled shape over its
 * whole outline, text under its glyphs, and an unfilled frame or group under its children's fills,
 * within its own outline.
 */
function renderBackgroundBlur(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  effect: Effect
): void {
  if (!showsBackgroundBlur(graph, node)) return
  if (node.type === 'TEXT' || !fillsShowBackgroundBlur(node)) {
    r.applyClippedBlur(canvas, node, effect, null, () =>
      drawSilhouette(r, canvas, graph, node, 'backdrop', true)
    )
    return
  }
  const shape = node.type === 'BOOLEAN_OPERATION' ? makeBooleanOperationPath(r, node, graph) : null
  r.applyClippedBlur(canvas, node, effect, shape)
  shape?.delete()
}

/**
 * Draws a shape's own effects. Frames, groups, and other containers take their shadows from
 * `renderLayerShadows` instead, because Figma casts them from the children as well.
 */
export function renderEffects(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  graph: SceneGraph,
  pass: EffectPass
): void {
  const ownShadows = !isLayerContainer(node)
  for (const effect of node.effects) {
    if (!effect.visible) continue

    if (pass === 'behind' && effect.type === 'DROP_SHADOW' && ownShadows) {
      renderShadow(r, canvas, graph, node, effect, false)
    }

    if (pass === 'behind' && effect.type === 'BACKGROUND_BLUR') {
      renderBackgroundBlur(r, canvas, graph, node, effect)
    }

    if (effect.type === 'GLASS') {
      const shape =
        node.type === 'BOOLEAN_OPERATION' ? makeBooleanOperationPath(r, node, graph) : null
      if (pass === 'behind') renderGlassRefraction(r, canvas, node, effect, shape)
      else renderGlassLight(r, canvas, node, effect, shape)
      shape?.delete()
    }

    if (pass === 'inner' && effect.type === 'INNER_SHADOW' && ownShadows) {
      renderShadow(r, canvas, graph, node, effect, false)
    }
  }
}

/**
 * Draws a container's drop shadows before it (`behind`) and its inner shadows over its fills,
 * strokes, and children (`front`), cast from the children too unless its own fill covers them.
 */
export function renderLayerShadows(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  pass: 'behind' | 'front'
): void {
  if (!isLayerContainer(node)) return
  const type = pass === 'behind' ? 'DROP_SHADOW' : 'INNER_SHADOW'
  const effects = node.effects.filter((effect) => effect.visible && effect.type === type)
  if (effects.length === 0) return
  const includeChildren = shadowIncludesChildren(graph, node)
  for (const effect of effects) renderShadow(r, canvas, graph, node, effect, includeChildren)
}
