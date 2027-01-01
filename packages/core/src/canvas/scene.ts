import type { Canvas } from '@open-pencil/canvaskit'
import { type SceneNode, type SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix, isTransformed } from '@open-pencil/scene-graph/coordinate'
import { intersectVisualBounds, type VisualBounds } from '@open-pencil/scene-graph/geometry'
import { paintOrder } from '@open-pencil/scene-graph/layout'
import { asMaskShape, isVisibleMask } from '@open-pencil/scene-graph/masks'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { clipsChildren, isLayerContainer } from '@open-pencil/scene-graph/node-defaults'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { isTilted, layerTilt, type LayerTilt } from '@open-pencil/scene-graph/transform3d'

import { nodeOrientationMatrix, projectedNode } from '#core/geometry'
import { drawnLayerBlurReach, mapVisualBounds } from '#core/geometry/render-bounds'
import { fontManager } from '#core/text/font/manager'

import { needsIsolatedBlendLayer, setPaintBlendMode } from './blend/modes'
import { withNodeLayer } from './blend/node-layer'
import { beginLayerBlur, blurredContent, endLayerBlur, layerBlurFilter } from './blur/layer'
import { renderBooleanOperation } from './boolean'
import { renderLeafWithEffects } from './effects'
import { drawVectorMultiStyleFills, paintFills } from './fills/paint'
import { drawLayerAt } from './images/sampling'
import type { ExportPicture } from './images/state'
import {
  applyLayerMotion,
  drawnNode,
  heldBackByMotion,
  holdsMovingLayer,
  layerMotionOffset,
  layerMotionMatrix,
  turnsOrScales,
  withStrokeTrim
} from './layer-motion'
import { drawLottieFrame } from './lottie/frames'
import { renderMaskedChildIds } from './masks'
import { withNoiseEffects } from './noise/render'
import { drawShapeThroughNodePicture } from './renderer/node-pictures'
import type { SkiaRenderer, RenderOverlays } from './renderer/skia'
import {
  mapLayerBounds,
  subtreeVisualRectInParent,
  visibleLayerBlur
} from './renderer/visual-bounds'
import { drawShaderEffectFrame } from './shader-effect'
import { isolatesInnerShadows, renderLayerShadows } from './shadows/render'
import {
  isPathTextWithStrokeGeometry,
  paintNodeStrokes,
  vectorStrokePaths
} from './strokes/dispatch'
import { forVisibleStrokes } from './strokes/draw'
import { drawReflowedPathTextSilhouettes, isReflowedPathText } from './text/derived'
import {
  drawTextEmoji,
  drawTextOwnPaints,
  hasOverflowPathTextPaint,
  renderText
} from './text/draw/text'
import { stickyPlaceholderNode } from './text/placeholder'
import { withTextStagger } from './text/stagger'
import { beginTexture, endTexture, visibleTexture } from './texture/render'

/** Draws each visible fill a layer has, its shader and blend mode set, with `draw`. */
export function drawVisibleFills(
  r: SkiaRenderer,
  node: SceneNode,
  graph: SceneGraph,
  draw: (fill: Fill) => void
): void {
  paintFills(r, node.fills, node, graph, draw)
}

/**
 * The frame a node's children are placed in, composed on the way down: null while every ancestor
 * is an unrotated, unflipped translation, which `absX`/`absY` carry more cheaply; from the first
 * transformed layer on, its world matrix, so no node below it walks to the root to find its own.
 */
function childFrame(
  frame: Mat3 | null,
  node: SceneNode,
  parentAbsX: number,
  parentAbsY: number,
  preview?: RenderOverlays['rotationPreview']
): Mat3 | null {
  const projected = projectedNode(node, preview)
  if (frame) return Matrix.multiply(frame, getNodeLocalMatrix(projected))
  if (!isTransformed(projected)) return null
  return Matrix.multiply(Matrix.translated(parentAbsX, parentAbsY), getNodeLocalMatrix(projected))
}

/**
 * The frame a layer's children are placed in as a presentation or a playing timeline draws them:
 * moved, turned and scaled with the layer, so they are culled where they land. A layer that is only
 * moved and has no transform of its own or above it keeps the cheaper `absX`/`absY` placement.
 */
function animatedChildFrame(
  frame: Mat3 | null,
  node: SceneNode,
  parentAbsX: number,
  parentAbsY: number,
  overlays: RenderOverlays
): Mat3 | null {
  const motion = layerMotionMatrix(node, overlays)
  const projected = projectedNode(node, overlays.rotationPreview)
  if (!motion || (!frame && !isTransformed(projected) && !turnsOrScales(node, overlays)))
    return childFrame(frame, node, parentAbsX, parentAbsY, overlays.rotationPreview)
  return Matrix.multiply(
    frame ?? Matrix.translated(parentAbsX, parentAbsY),
    Matrix.translated(projected.x, projected.y),
    motion,
    getNodeLocalMatrix(projected, { x: 0, y: 0 })
  )
}

/** The node's world matrix from its frame, or from its absolute position when it has none. */
function worldMatrixIn(
  frame: Mat3 | null,
  node: SceneNode,
  parentAbsX: number,
  parentAbsY: number,
  preview?: RenderOverlays['rotationPreview']
): Mat3 {
  return (
    childFrame(frame, node, parentAbsX, parentAbsY, preview) ??
    Matrix.translated(parentAbsX + node.x, parentAbsY + node.y)
  )
}

/**
 * How a layer's 3D transform changes where it is drawn, over where a timeline or a turn being
 * previewed has it; null for a layer without one.
 */
function drawnTilt(graph: SceneGraph, node: SceneNode, overlays: RenderOverlays): LayerTilt | null {
  if (!isTilted(node)) return null
  const projected = projectedNode(node, overlays.rotationPreview)
  const motion = layerMotionMatrix(node, overlays)
  if (!motion) return layerTilt(graph, projected)
  const corner = Matrix.translated(projected.x, projected.y)
  const orientation = nodeOrientationMatrix(projected)
  return layerTilt(graph, projected, Matrix.multiply(corner, motion, orientation))
}

/** The frame a tilted layer is placed in: its parent's, tilted with it, which all it draws follows. */
function tiltedFrame(
  tilt: LayerTilt | null,
  frame: Mat3 | null,
  parentAbsX: number,
  parentAbsY: number
): Mat3 | null {
  if (!tilt) return frame
  return Matrix.multiply(frame ?? Matrix.translated(parentAbsX, parentAbsY), tilt.matrix)
}

/** Draws the picture an export has of a layer, placed on the page, in its parent's axes. */
function drawExportPicture(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  { image, bounds }: ExportPicture,
  parentWorld: Mat3
): void {
  const fromPage = Matrix.invert(parentWorld)
  if (!fromPage) return
  canvas.save()
  canvas.concat(fromPage)
  r.opacityPaint.setAlphaf(1)
  setPaintBlendMode(r, r.opacityPaint, node.blendMode)
  canvas.drawImageRectOptions(
    image,
    r.ck.LTRBRect(0, 0, image.width(), image.height()),
    r.ck.LTRBRect(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY),
    r.ck.FilterMode.Linear,
    r.ck.MipmapMode.None,
    r.opacityPaint
  )
  r.opacityPaint.setBlendMode(r.ck.BlendMode.SrcOver)
  canvas.restore()
}

/** A frame moved as far as a presentation or a playing timeline moves the layer in it. */
function movedFrame(frame: Mat3 | null, { x, y }: Vector): Mat3 | null {
  return frame && (x !== 0 || y !== 0) ? Matrix.multiply(frame, Matrix.translated(x, y)) : frame
}

/**
 * Whether nothing a node and its subtree draw reaches the viewport: their rendered bounds
 * (`RenderedBoundsCache`), strokes, shadows, and blurs included, placed where the node lands.
 * Text set on a path draws its glyphs along the path, which those bounds do not follow.
 */
function isCulled(
  r: SkiaRenderer,
  graph: SceneGraph,
  node: SceneNode,
  absX: number,
  absY: number,
  frame: Mat3 | null,
  preview?: RenderOverlays['rotationPreview']
): boolean {
  if (hasOverflowPathTextPaint(node)) return false
  const own = r.renderedBounds.ownAxes(graph, node, preview)
  const bounds =
    frame || isTransformed(projectedNode(node, preview))
      ? mapLayerBounds(worldMatrixIn(frame, node, absX - node.x, absY - node.y, preview), own)
      : {
          minX: absX + own.minX,
          minY: absY + own.minY,
          maxX: absX + own.maxX,
          maxY: absY + own.maxY
        }
  const vp = r.worldViewport
  return (
    bounds.minX > vp.x + vp.w ||
    bounds.minY > vp.y + vp.h ||
    bounds.maxX < vp.x ||
    bounds.maxY < vp.y
  )
}

function applyNodeTransforms(canvas: Canvas, node: SceneNode, overlays: RenderOverlays): void {
  // Most layers are neither rotated nor flipped: their orientation is the identity, not a call.
  if (!isTransformed(projectedNode(node, overlays.rotationPreview))) return
  canvas.concat(nodeOrientationMatrix(node, overlays.rotationPreview))
}
function renderNodeContent(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  overlays: RenderOverlays
): void {
  if (node.type === 'SECTION') {
    r.renderSection(canvas, node, graph)
  } else if (node.type === 'COMPONENT_SET' && !overlays.playing) {
    // A previewing canvas draws a set as a plain frame.
    r.renderComponentSet(canvas, node, graph)
  } else if (node.type === 'BOOLEAN_OPERATION') {
    renderBooleanOperation(r, canvas, node, graph)
  } else {
    r.renderShape(canvas, node, graph)
  }
}

function renderMaskNodeContent(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  overlays: RenderOverlays,
  absX: number,
  absY: number,
  parentFrame: Mat3 | null
): void {
  // A mask whose fonts are still prepared masks nothing in yet, so what it masks stays hidden too.
  if (fontManager.isNodeBlocked(graph, node.id)) return
  const tilt = drawnTilt(graph, node, overlays)
  if (tilt && !tilt.shows) return
  const frame = tiltedFrame(tilt, parentFrame, absX, absY)
  canvas.save()
  if (tilt) canvas.concat(tilt.matrix)
  canvas.translate(node.x, node.y)
  // As in Figma, a mask's opacity and layer blur reach what it masks; its blend mode does not.
  const opacity = applyLayerMotion(canvas, node, overlays) // as a presentation moves and fades it
  const blur = visibleLayerBlur(node)
  const layered = opacity < 1 || blur !== undefined
  if (layered) {
    const world = () => worldMatrixIn(frame, node, absX, absY, overlays.rotationPreview)
    r.opacityPaint.setAlphaf(opacity)
    r.opacityPaint.setBlendMode(r.ck.BlendMode.SrcOver)
    const content = blurredContent(graph, node, overlays)
    r.opacityPaint.setImageFilter(blur ? layerBlurFilter(r, node, blur, overlays, content) : null)
    canvas.saveLayer(r.opacityPaint, nodeLayerBounds(r, graph, node, world, overlays))
    r.opacityPaint.setImageFilter(null)
  }
  applyNodeTransforms(canvas, node, overlays)
  // A mask's strokes trim and its text's pieces move as they do where it is drawn.
  withStrokeTrim(r, node, overlays, () =>
    withTextStagger(r, canvas, node, overlays, () =>
      renderNodeContent(r, canvas, graph, asMaskShape(node), {})
    )
  )
  // A group or frame used as a mask masks with what its layers draw, as in Figma.
  renderChildren(
    r,
    canvas,
    graph,
    node,
    overlays,
    absX + node.x,
    absY + node.y,
    animatedChildFrame(frame, node, absX, absY, overlays)
  )
  if (layered) canvas.restore()
  canvas.restore()
}

function renderChildIds(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  childIds: readonly string[],
  overlays: RenderOverlays,
  absX: number,
  absY: number,
  frame: Mat3 | null
): void {
  renderMaskedChildIds(
    r,
    canvas,
    childIds,
    (childId) => {
      const child = graph.getNode(childId)
      return child && isVisibleMask(child) ? child.maskType : null
    },
    (childId) => r.renderNode(canvas, graph, childId, overlays, absX, absY, frame),
    (childId) => {
      const child = graph.getNode(childId)
      if (child)
        renderMaskNodeContent(
          r,
          canvas,
          graph,
          drawnNode(r, child, overlays),
          overlays,
          absX,
          absY,
          frame
        )
    },
    // A playing timeline may move the mask or what it masks past their stored bounds.
    overlays.motion?.size || overlays.layerMotion?.size
      ? undefined
      : (childId) => {
          const child = graph.getNode(childId)
          return child
            ? subtreeVisualRectInParent(r.renderedBounds, graph, child, overlays.rotationPreview)
            : null
        }
  )
}

function renderChildren(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  overlays: RenderOverlays,
  absX: number,
  absY: number,
  frame: Mat3 | null
): void {
  if (node.type === 'BOOLEAN_OPERATION') return
  // A Lottie frame still as imported is drawn as its file, its layers kept for editing.
  const draw = () => {
    if (!drawLottieFrame(r, canvas, graph, node, overlays.moments))
      renderChildIds(r, canvas, graph, paintOrder(node), overlays, absX, absY, frame)
  }
  if (clipsChildren(node) && node.childIds.length > 0) {
    canvas.save()
    r.clipNodeShape(canvas, node)
    draw()
    canvas.restore()
  } else {
    draw()
  }
}
export function renderNodeSelf(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  nodeId: string,
  overlays: RenderOverlays = {}
): void {
  const node = graph.getNode(nodeId)
  if (
    !node ||
    node.internalOnly ||
    !node.visible ||
    node.isMask ||
    fontManager.isNodeBlocked(graph, nodeId)
  ) {
    return
  }
  const tilt = drawnTilt(graph, node, overlays)
  if (tilt && !tilt.shows) return
  canvas.save()
  if (tilt) canvas.concat(tilt.matrix)
  canvas.translate(node.x, node.y)
  applyNodeTransforms(canvas, node, overlays)
  renderNodeContent(r, canvas, graph, node, overlays)
  canvas.restore()
}

/**
 * The viewport in the axes a node's layers open in, `world` without its `orientation`, grown by
 * `padding` so ink blurred in from past it stays.
 */
function viewportLayerBounds(
  r: SkiaRenderer,
  world: Mat3,
  orientation: Mat3,
  padding: number
): VisualBounds | null {
  const inverseOrientation = Matrix.invert(orientation)
  const layerWorld = inverseOrientation ? Matrix.multiply(world, inverseOrientation) : world
  const inverse = Matrix.invert(layerWorld)
  if (!inverse) return null
  const viewport = r.worldViewport
  const bounds = mapVisualBounds(inverse, {
    minX: viewport.x,
    minY: viewport.y,
    maxX: viewport.x + viewport.w,
    maxY: viewport.y + viewport.h
  })
  return {
    minX: bounds.minX - padding,
    minY: bounds.minY - padding,
    maxX: bounds.maxX + padding,
    maxY: bounds.maxY + padding
  }
}

const NOTHING: VisualBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 }

/**
 * The bounds every layer a node opens shares: what its subtree puts on screen, cut to the
 * viewport when the renderer bounds layers to it. The layers open after the node's x/y
 * translation and before its rotation and flips, so the subtree is measured through its
 * orientation matrix, and the viewport through the world matrix without it. A subtree a
 * playing timeline moves may draw past where it rests, so only the viewport bounds it, if
 * anything.
 */
function nodeLayerBounds(
  r: SkiaRenderer,
  graph: SceneGraph,
  node: SceneNode,
  world: () => Mat3,
  overlays: RenderOverlays
): Float32Array | null {
  const preview = overlays.rotationPreview
  const orientation = nodeOrientationMatrix(node, preview)
  const moving = turnsOrScales(node, overlays) || holdsMovingLayer(graph, node, overlays)
  const subtree = moving
    ? null
    : mapLayerBounds(orientation, r.renderedBounds.ownAxes(graph, node, preview))
  const viewport = r.boundEffectLayersToViewport
    ? viewportLayerBounds(r, world(), orientation, drawnLayerBlurReach(node))
    : null
  const bounds =
    viewport && subtree
      ? (intersectVisualBounds(viewport, subtree) ?? NOTHING)
      : (viewport ?? subtree)
  return bounds && r.ck.LTRBRect(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY)
}

/**
 * Whether the canvas draws a node itself: not hidden, a mask, blocked on fonts, drawn live by
 * node-edit mode, left to a live island while the canvas previews, or not yet on its slide.
 */
function drawsNode(graph: SceneGraph, node: SceneNode, overlays: RenderOverlays): boolean {
  if (
    node.internalOnly ||
    !node.visible ||
    node.isMask ||
    fontManager.isNodeBlocked(graph, node.id)
  )
    return false
  return (
    overlays.nodeEditState?.nodeId !== node.id &&
    !overlays.playIslands?.has(node.id) &&
    !heldBackByMotion(node, overlays)
  )
}

/**
 * Draws a layer and its subtree. `parentFrame` is the world matrix of the nearest transformed ancestor,
 * or null when `parentAbsX`/`parentAbsY` place the layer; a chunk recorded in world space passes
 * its parent's transform.
 */
export function renderNode(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  nodeId: string,
  overlays: RenderOverlays,
  parentAbsX = 0,
  parentAbsY = 0,
  parentFrame: Mat3 | null = null
): void {
  const found = graph.getNode(nodeId)
  if (!found || !drawsNode(graph, found, overlays)) return
  const node = drawnNode(
    r,
    stickyPlaceholderNode(graph, found, r.stickyPlaceholder) ?? found,
    overlays
  )
  const tilt = drawnTilt(graph, node, overlays)
  if (tilt && !tilt.shows) return
  const picture = r.images.exporting?.target?.pictures?.get(node.id)
  if (picture) {
    const parentWorld = parentFrame ?? Matrix.translated(parentAbsX, parentAbsY)
    drawExportPicture(r, canvas, node, picture, parentWorld)
    return
  }
  const frame = tiltedFrame(tilt, parentFrame, parentAbsX, parentAbsY)
  r.drawCounts.nodes++
  const moved = layerMotionOffset(node, overlays) // culled and placed where a presentation draws it
  const absX = parentAbsX + node.x + moved.x
  const absY = parentAbsY + node.y + moved.y

  // A layer a timeline turns or scales may reach past its box, and one holding a layer a timeline
  // moves may reach past its stored subtree, so neither is culled by them.
  if (
    !turnsOrScales(node, overlays) &&
    !holdsMovingLayer(graph, node, overlays) &&
    isCulled(r, graph, node, absX, absY, movedFrame(frame, moved), overlays.rotationPreview)
  ) {
    r.drawCounts.culled++
    return
  }

  const entrySaves = canvas.save()
  try {
    if (tilt) canvas.concat(tilt.matrix)
    canvas.translate(node.x, node.y)
    const opacity = applyLayerMotion(canvas, node, overlays)
    const needsNodeLayer = opacity < 1 || needsIsolatedBlendLayer(node.blendMode)
    const layerBlur = visibleLayerBlur(node)
    const layerBounds =
      needsNodeLayer || layerBlur
        ? nodeLayerBounds(
            r,
            graph,
            node,
            () => worldMatrixIn(frame, node, parentAbsX, parentAbsY, overlays.rotationPreview),
            overlays
          )
        : null
    const drawLayer = () => {
      if (layerBlur) {
        beginLayerBlur(r, canvas, graph, node, overlays, layerBlur, layerBounds)
      }
      try {
        applyNodeTransforms(canvas, node, overlays)
        renderLayerShadows(r, canvas, graph, node, 'behind')
        // A Shader effect's frame stands in for the layer, with its shadows still behind it.
        if (drawShaderEffectFrame(r, canvas, graph, node)) return
        // A frame or group's texture roughens what it and its children draw, not its shadows, and
        // its noise grains the roughened result and its inner shadows, as in Figma. A shape does
        // both itself.
        const container = isLayerContainer(node)
        const texture = container ? visibleTexture(node) : undefined
        const drawnFrame = animatedChildFrame(frame, node, parentAbsX, parentAbsY, overlays)
        const drawContent = () => {
          const textureSaves = texture ? beginTexture(r, canvas, node, texture) : 0
          try {
            drawLayerAt(r, node, drawnFrame, () =>
              withStrokeTrim(r, node, overlays, () =>
                withTextStagger(r, canvas, node, overlays, () =>
                  renderNodeContent(r, canvas, graph, node, overlays)
                )
              )
            )
            renderChildren(r, canvas, graph, node, overlays, absX, absY, drawnFrame)
          } finally {
            endTexture(canvas, textureSaves)
          }
          renderLayerShadows(r, canvas, graph, node, 'front')
        }
        if (container) {
          withNoiseEffects(r, canvas, node, graph, drawContent)
        } else {
          drawContent()
        }
      } finally {
        if (layerBlur) {
          endLayerBlur(r, canvas)
        }
      }
    }
    if (needsNodeLayer) {
      withNodeLayer(r, canvas, graph, node, opacity, layerBounds, drawLayer)
    } else {
      drawLayer()
    }
  } finally {
    canvas.restoreToCount(entrySaves)
  }
}

/** The effects `renderShape` draws: a container's shadows are drawn around its children instead. */
function shapeEffects(node: SceneNode): SceneNode['effects'] {
  const ownShadows = !isLayerContainer(node)
  return node.effects.filter(
    (effect) =>
      effect.visible &&
      (ownShadows || (effect.type !== 'DROP_SHADOW' && effect.type !== 'INNER_SHADOW'))
  )
}

export function renderShape(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  graph: SceneGraph
): void {
  const effects = shapeEffects(node)
  // A layer drawn as a timeline animates it is a copy with other fields at each moment, which a
  // picture recorded for the layer would not show.
  const standIn = graph.getNode(node.id) !== node
  if (r.viewportImageRendering || effects.length === 0 || standIn) {
    r.renderShapeUncached(canvas, node, graph)
    return
  }

  drawShapeThroughNodePicture(r, canvas, node, (target) =>
    r.renderShapeUncached(target, node, graph)
  )
}

/** Draws a shape with its own effects: Figma puts inner shadows over fills and under strokes. */
export function renderShapeUncached(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  graph: SceneGraph
): void {
  renderLeafWithEffects(r, canvas, node, graph, (inner) =>
    paintShapeContent(r, canvas, node, graph, inner)
  )
}

/** Draws a shape's fills and strokes without its effects; `afterFills` runs between the two. */
export function paintShapeContent(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  graph: SceneGraph,
  afterFills?: () => void
): void {
  const sg = node.strokeGeometry.length > 0 ? r.getStrokeGeometry(node) : null
  const vectorPaths = node.type === 'VECTOR' ? r.getVectorPaths(node) : null
  const vectorStroke = node.type === 'VECTOR' ? vectorStrokePaths(r, node) : null
  const pathTextStrokeFirst = isPathTextWithStrokeGeometry(node)
  const reflowedPathText = isReflowedPathText(node)

  if (pathTextStrokeFirst) {
    paintNodeStrokes(r, canvas, node, graph, sg, vectorPaths, vectorStroke)
  }
  if (reflowedPathText) {
    forVisibleStrokes(r, node, graph, (stroke, color) =>
      drawReflowedPathTextSilhouettes(r, canvas, node, stroke, color)
    )
  }

  const isolated = afterFills !== undefined && isolatesInnerShadows(node)
  if (isolated) canvas.saveLayer()
  if (!drawVectorMultiStyleFills(r, canvas, node, graph)) {
    drawVisibleFills(r, node, graph, (fill) => r.drawNodeFill(canvas, node, fill))
  }
  if (node.type === 'TEXT') {
    drawTextOwnPaints(r, canvas, node, graph)
    drawTextEmoji(r, canvas, node)
  }
  afterFills?.()
  if (isolated) canvas.restore()

  if (!pathTextStrokeFirst && !reflowedPathText) {
    paintNodeStrokes(r, canvas, node, graph, sg, vectorPaths, vectorStroke)
  }
}

export { renderText }
