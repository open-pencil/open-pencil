import { isEqual } from 'es-toolkit/predicate'

import type { ColorProfile, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readIcon } from '@open-pencil/scene-graph/icons'
import { paintOrder } from '@open-pencil/scene-graph/layout'
import { trimsPath } from '@open-pencil/scene-graph/motion'
import { sharesSpace } from '@open-pencil/scene-graph/transform3d'
import { appendAll } from '@open-pencil/std/arrays'

import { DesignTokens, type CSSModes } from '../tokens/references'
import type { DesignDocument, DesignElement, DesignNode, DesignStyleDeclaration } from '../types'
import { addBoxSizing, addCornerRadii, addLayoutChild, layerBox } from './box'
import {
  cssFontFamily,
  letterSpacingRoomCSS,
  letterSpacingToCSS,
  lineHeightToCSS,
  literalFieldCSS,
  sumLengths,
  textEffectsToCSS
} from './css'
import { alignToCSS, justifyContentToCSS } from './flex'
import { addGridContainer } from './grid'
import { attrsForNode, tagNameForNode } from './layer-element'
import {
  addLottieLayerStyle,
  containsLottie,
  LOTTIE_SCRIPT,
  lottieCanvas,
  type LottieFileSource
} from './lottie'
import { inMasks, type MaskImageRenderer, maskRoles } from './masks'
import {
  animatableDrawing,
  animateElement,
  BUILD_SCRIPT,
  DRAWING_PAINT_RULES,
  drawingPaints,
  motionProjection,
  type DrawingPaintValues,
  type MotionProjection
} from './motion'
import { addBackground, addImageStyle, addStrokeAndEffects, type FieldCSS } from './paint-style'
import { croppedPicture, cropsPicture } from './picture'
import { boxPlacement } from './position'
import { addShaderLayerStyle, layerShader, withShaderEffectFrame } from './shaders'
import {
  blendsShadowsWithPage,
  carrierTracking,
  carryBlendedShadows,
  childBackdrops,
  pageBackdrop,
  paintAboveShadowCarriers,
  type HasBackdrop,
  type CarrierTracking
} from './shadows'
import {
  addFlexGap,
  addPadding,
  addWrappedLines,
  flowDirection,
  flowPaintOrder,
  paddingExtra,
  stacksFirstOnTop
} from './spacing'
import {
  addTextBox,
  addTextCase,
  addTextLines,
  insideRightToLeftFrame,
  textColor,
  textElementContent,
  uniformLetterSpacing
} from './text'
import { addScene, asDrawn } from './turn'

/**
 * Draws a vector-shaped layer as an inline `<svg>` element sized to the layer, from the
 * engine's own SVG export. dom-css cannot depend on that engine, so it comes in as an option.
 * Given `paints`, it writes them wherever it draws the layer's solid fill or stroke and their
 * opacity, so the drawing's paint can animate; a renderer that leaves them out draws still paint.
 */
export type VectorElementRenderer = (
  graph: SceneGraph,
  node: SceneNode,
  paints?: DrawingPaintValues
) => DesignElement | null

/**
 * Draws a text layer as an `<svg>` sized to it when its characters cannot be set on the page, as
 * when its font is missing and its document saved the glyphs' outlines; null to set them.
 */
export type TextElementRenderer = (graph: SceneGraph, node: SceneNode) => DesignElement | null

export interface SceneGraphToDesignOptions {
  rootId?: string
  includeSourceIds?: boolean
  /** Write variable-bound values as `var(--name)` where CSS resolves them as drawn. Default true. */
  tokens?: boolean
  /** Vector, boolean, star, polygon, and icon layers as inline SVG; without it they project as boxes. */
  vectorElement?: VectorElementRenderer
  /** The image masks hide their siblings with; without it masks project as the layers they are. */
  maskImage?: MaskImageRenderer
  /** Text drawn from outlines; without it every text is set in the page's fonts. */
  textElement?: TextElementRenderer
  /** The Lottie file each layer marked as an animation plays; without it they project as layers. */
  lottieFile?: LottieFileSource
  /** Match the canvas to the pixel, as preview does, rather than write the CSS one would by hand. */
  canvasMetrics?: CanvasMetrics
  /** Hidden layers to project as shown, such as the tab panels a component reveals itself. */
  shown?: ReadonlySet<string>
  /** Whether roots keep their place in their parents; false for roots a host places, as islands. */
  placeRoots?: boolean
  blendedShadows?: 'carriers' | 'inline'
  ownStackingContexts?: ReadonlySet<string>
  plainShadowLayers?: ReadonlySet<string>
}

/** What the canvas measures and CSS would work out differently. */
export interface CanvasMetrics {
  /** The line height of text with an automatic one, in pixels, when it has one for every line. */
  autoLineHeight: (node: SceneNode) => number | undefined
  /** The family the canvas sets text in when its own is missing. */
  substituteFamily?: string
}

/** Layers whose shape only paths describe, which CSS boxes cannot draw. */
const VECTOR_SHAPES = new Set<SceneNode['type']>(['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON'])

const px = (value: number) => `${value}px`

function nodeChildren(graph: SceneGraph, node: SceneNode): SceneNode[] {
  return node.childIds
    .map((id) => graph.getNode(id))
    .filter((child): child is SceneNode => child !== undefined)
}

function styleFromSceneNode(
  graph: SceneGraph,
  node: SceneNode,
  parent: SceneNode | undefined,
  css: FieldCSS,
  profile: ColorProfile,
  metrics: CanvasMetrics | undefined,
  withoutCarriedShadows = false
): DesignStyleDeclaration {
  const style = layerBox(graph, node, parent, css, metrics !== undefined)
  addBackground(style, graph, node, css, profile)
  addImageStyle(style, node)
  const image = tagNameForNode(node) === 'img' || cropsPicture(node)
  const strokeShadows = addStrokeAndEffects(style, graph, node, css, profile, {
    preview: metrics !== undefined,
    image,
    withoutCarriedShadows
  })
  if (node.opacity < 1) style.opacity = css('opacity', String(node.opacity))
  addCornerRadii(style, node, css)
  if (node.clipsContent) style.overflow = 'hidden'

  addLayoutChild(style, graph, node, parent)
  addScene(style, node)
  // CSS inherits direction, so a left-to-right frame in a right-to-left one says so.
  if (node.layoutDirection === 'RTL') style.direction = 'rtl'
  else if (node.layoutDirection === 'LTR' && parent && flowDirection(graph, parent) === 'RTL')
    style.direction = 'ltr'

  const extra = paddingExtra(graph, node, metrics !== undefined, strokeShadows)
  if (node.layoutMode === 'GRID') {
    addGridContainer(style, node, css)
    addPadding(style, graph, node, css, metrics !== undefined, extra)
  } else if (node.layoutMode !== 'NONE') {
    style.display = 'flex'
    // Row is the flexbox default.
    if (node.layoutMode === 'VERTICAL') style['flex-direction'] = 'column'
    const justifyContent = justifyContentToCSS(node.primaryAxisAlign)
    const alignItems = alignToCSS(node.counterAxisAlign)
    if (justifyContent) style['justify-content'] = justifyContent
    if (alignItems) style['align-items'] = alignItems
    if (node.layoutWrap === 'WRAP') style['flex-wrap'] = 'wrap'
    addWrappedLines(style, node)
    addFlexGap(style, node, css)
    addPadding(style, graph, node, css, metrics !== undefined, extra)
  }

  if (stacksFirstOnTop(graph, node) && !sharesSpace(node)) style.isolation = 'isolate'

  addBoxSizing(style)
  return style
}

function styleFromTextNode(
  graph: SceneGraph,
  node: SceneNode,
  parent: SceneNode | undefined,
  css: FieldCSS,
  profile: ColorProfile,
  metrics: CanvasMetrics | undefined,
  inheritsRightToLeft: boolean
): DesignStyleDeclaration {
  const style = layerBox(graph, node, parent, css, metrics !== undefined)
  addLayoutChild(style, graph, node, parent)
  addTextBox(style, node, parent, inheritsRightToLeft)
  style.color = textColor(node, css, profile)
  style['font-family'] = cssFontFamily(node.fontFamily, metrics?.substituteFamily)
  style['font-size'] = css('fontSize', px(node.fontSize))
  style['font-weight'] = String(node.fontWeight)
  if (node.italic) style['font-style'] = 'italic'
  if (node.lineHeight !== null) {
    style['line-height'] = css('lineHeight', lineHeightToCSS(node.lineHeight))
  } else {
    const auto = metrics?.autoLineHeight(node)
    if (auto !== undefined) style['line-height'] = px(auto)
  }
  const spacing = css('letterSpacing', letterSpacingToCSS(node.letterSpacing))
  if (node.letterSpacing.value !== 0) style['letter-spacing'] = spacing
  // The spacing after a line's last letter needs room only when one spacing ends every line.
  const ending = uniformLetterSpacing(node)
  if (ending && ending.value !== 0) {
    const written = isEqual(ending, node.letterSpacing) ? spacing : letterSpacingToCSS(ending)
    // The room's margin joins a negative gap's overlap on the same side.
    const overlap = Object.hasOwn(style, 'margin-right') ? style['margin-right'] : undefined
    Object.assign(style, letterSpacingRoomCSS(ending, written, style))
    if (overlap !== undefined) style['margin-right'] = sumLengths(overlap, style['margin-right'])
  }
  if (node.opacity < 1) style.opacity = css('opacity', String(node.opacity))
  Object.assign(style, textEffectsToCSS(node.effects, css, profile))
  if (node.textDecoration !== 'NONE') {
    style['text-decoration-line'] =
      node.textDecoration === 'UNDERLINE' ? 'underline' : 'line-through'
  }
  addTextCase(style, node)
  addTextLines(style, node)
  return style
}

interface ProjectionContext {
  graph: SceneGraph
  includeSourceIds: boolean
  tokens: DesignTokens | undefined
  vectorElement: VectorElementRenderer | undefined
  maskImage: MaskImageRenderer | undefined
  textElement: TextElementRenderer | undefined
  lottieFile: LottieFileSource | undefined
  canvasMetrics: CanvasMetrics | undefined
  shown: ReadonlySet<string> | undefined
  placeRoots: boolean
  motion: MotionProjection
  keepsShadowsInline: (node: SceneNode) => boolean
  ownStackingContexts: ReadonlySet<string>
  carriers: CarrierTracking
}

/**
 * A vector layer as the renderer's `<svg>`, placed where the layer's box would be: its
 * position, size, opacity, and transform stay, and its paint is the SVG's, not the box's.
 */
function vectorDesignNode(
  context: ProjectionContext,
  node: SceneNode,
  attrs: Record<string, string>,
  style: DesignStyleDeclaration
): DesignElement | null {
  const drawn = context.vectorElement?.(context.graph, node, drawingPaints(node))
  if (!drawn) return null
  return {
    ...drawn,
    attrs: { ...drawn.attrs, ...attrs },
    inlineStyle: { ...drawn.inlineStyle, ...boxPlacement(style) },
    sourceSceneNodeId: node.id,
    sourceSceneNode: node
  }
}

/** Registers the drawing paint properties with the document, once, when a drawing animates them. */
function registerDrawingPaint(motion: MotionProjection) {
  if (!motion.keyframes.includes(DRAWING_PAINT_RULES[0]))
    appendAll(motion.keyframes, DRAWING_PAINT_RULES)
}

function sceneNodeToDesignNode(
  context: ProjectionContext,
  layerNode: SceneNode,
  inherited: CSSModes,
  root: boolean,
  backdrop: HasBackdrop
): DesignNode | null {
  const node = asDrawn(context.graph, layerNode)
  if ((!node.visible && !context.shown?.has(node.id)) || node.internalOnly) return null
  const layer = layerDesignNode(context, node, inherited, root, backdrop)
  return withShaderEffectFrame(context.graph, node, layer)
}

/**
 * The layers inside `node`, each over the backdrop of those under it; for a layer marked as a
 * Lottie animation, the canvas a player draws them on in their place.
 */
function layerChildren(
  context: ProjectionContext,
  node: SceneNode,
  modes: CSSModes,
  backdrop: HasBackdrop
): DesignNode[] {
  const lottie = node.type === 'CANVAS' ? undefined : context.lottieFile?.(context.graph, node)
  if (lottie !== undefined) return [lottieCanvas(node, lottie)]
  const backdrops = childBackdrops(
    context.motion,
    node,
    backdrop,
    context.ownStackingContexts.has(node.id)
  )
  const painted = paintOrder(node).flatMap((id) => context.graph.getNode(id) ?? [])
  const roles = maskRoles(painted)
  const order = flowPaintOrder(context.graph, node)
  return nodeChildren(context.graph, node).flatMap((child, index) => {
    const project = (over: HasBackdrop) => sceneNodeToDesignNode(context, child, modes, false, over)
    const projected = inMasks(context, child, roles.get(child.id), node, backdrops(index), project)
    order(child, projected)
    return projected ?? []
  })
}

/**
 * A text the engine draws from outlines: named by its characters, and placed as the text is, at
 * the size the outlines were laid out in.
 */
function drawnTextNode(
  context: ProjectionContext,
  node: SceneNode,
  parent: SceneNode | undefined,
  attrs: Record<string, string>,
  css: FieldCSS
): DesignElement | null {
  const drawn = context.textElement?.(context.graph, node)
  if (!drawn) return null
  const styleOf = (layer: SceneNode, fieldCSS: FieldCSS) => {
    const style = layerBox(
      context.graph,
      layer,
      parent,
      fieldCSS,
      context.canvasMetrics !== undefined
    )
    addLayoutChild(style, context.graph, layer, parent)
    if (layer.opacity < 1) style.opacity = fieldCSS('opacity', String(layer.opacity))
    return { ...drawn.inlineStyle, display: 'block', ...style }
  }
  return animateElement(
    context.motion,
    node,
    {
      ...drawn,
      attrs: { ...drawn.attrs, ...attrs, role: 'img', 'aria-label': node.text },
      inlineStyle: styleOf(node, css),
      sourceSceneNodeId: node.id,
      sourceSceneNode: node
    },
    (layer) => styleOf(layer, literalFieldCSS)
  )
}

/** A text layer as its element, or as the outlines its document saved where they show instead. */
function textDesignNode(
  context: ProjectionContext,
  node: SceneNode,
  parent: SceneNode | undefined,
  attrs: Record<string, string>,
  css: FieldCSS
): DesignElement {
  const { graph, canvasMetrics: metrics } = context
  const profile = graph.documentColorSpace
  const drawn = drawnTextNode(context, node, parent, attrs, css)
  if (drawn) return drawn
  const rtl = insideRightToLeftFrame(graph, node)
  const textStyle = (layer: SceneNode, fieldCSS: FieldCSS) =>
    textElementContent(
      layer,
      styleFromTextNode(graph, layer, parent, fieldCSS, profile, metrics, rtl),
      { profile, substituteFamily: metrics?.substituteFamily }
    )
  const content = textStyle(node, css)
  return animateElement(
    context.motion,
    node,
    {
      type: 'element',
      tagName: content.tagName,
      attrs,
      inlineStyle: content.style,
      sourceSceneNodeId: node.id,
      sourceSceneNode: node,
      children: content.children
    },
    (layer) => textStyle(layer, literalFieldCSS).style
  )
}

function layerDesignNode(
  context: ProjectionContext,
  node: SceneNode,
  inherited: CSSModes,
  root: boolean,
  backdrop: HasBackdrop
): DesignNode | null {
  const { graph, includeSourceIds, tokens, canvasMetrics: metrics } = context
  // A root its host places is projected alone, as a page's top-level layer is.
  const placed = (!root || context.placeRoots) && node.parentId
  const parent = placed ? graph.getNode(placed) : undefined
  const entered = tokens?.enter(node, inherited, root)
  const modes = entered?.modes ?? inherited
  const attrs = {
    ...attrsForNode(graph, node, includeSourceIds),
    ...entered?.attrs
  }
  const css: FieldCSS = (field, literal, layer = node) =>
    tokens?.reference(layer, field, modes) ?? literal
  const profile = graph.documentColorSpace

  if (node.type === 'TEXT') return textDesignNode(context, node, parent, attrs, css)

  const carriesBlendedShadows =
    !context.keepsShadowsInline(node) &&
    blendsShadowsWithPage(context.motion, node, tagNameForNode(node), backdrop)
  const layerStyle = (layer: SceneNode, fieldCSS: FieldCSS) =>
    styleFromSceneNode(graph, layer, parent, fieldCSS, profile, metrics, carriesBlendedShadows)
  const animated = (element: DesignElement) =>
    animateElement(context.motion, node, element, (layer) => layerStyle(layer, literalFieldCSS))

  // An icon is one drawing, however many paths it has.
  // A line its timeline trims is drawn too, for its stroke's dashes to trim.
  if (VECTOR_SHAPES.has(node.type) || readIcon(node) || (node.type === 'LINE' && trimsPath(node))) {
    const vector = vectorDesignNode(context, node, attrs, layerStyle(node, css))
    if (vector) {
      // The drawing paints the layer, not its box, as the still drawing's style says.
      const ready = animatableDrawing(
        node,
        vector,
        (layer) => boxPlacement(layerStyle(layer, literalFieldCSS)),
        profile
      )
      if (ready.shows.paints) registerDrawingPaint(context.motion)
      return animateElement(context.motion, node, ready.drawing, ready.styleOf, ready.shows)
    }
  }

  const children = layerChildren(context, node, modes, backdrop)

  if (node.type === 'CANVAS') {
    const page: DesignElement = {
      type: 'element',
      tagName: 'main',
      attrs,
      sourceSceneNodeId: node.id,
      sourceSceneNode: node,
      children
    }
    return context.carriers.paintAbove(page, children, false)
  }

  const style = layerStyle(node, css)
  const shader = layerShader(graph, node)
  if (shader) addShaderLayerStyle(style)
  addLottieLayerStyle(style, node, parent, children)
  const shadowCarriers = carriesBlendedShadows
    ? carryBlendedShadows(context.motion, node, style, css, {
        profile,
        preview: metrics !== undefined
      })
    : []
  const content = [...croppedPicture(graph, node, style), ...children]
  const element = animated({
    type: 'element',
    tagName: tagNameForNode(node),
    attrs,
    inlineStyle: style,
    sourceSceneNodeId: node.id,
    sourceSceneNode: node,
    children: carriesBlendedShadows ? [...shadowCarriers, ...content] : content,
    shader
  })
  return context.carriers.paintAbove(element, children, carriesBlendedShadows)
}

function projectionContext(
  graph: SceneGraph,
  {
    includeSourceIds = true,
    tokens = true,
    placeRoots = true,
    blendedShadows = 'carriers',
    ownStackingContexts = new Set(),
    ...rest
  }: SceneGraphToDesignOptions,
  roots: readonly string[]
): ProjectionContext {
  const { vectorElement, maskImage, textElement, lottieFile, canvasMetrics, shown } = rest
  const plainShadows = new Set([...ownStackingContexts, ...(rest.plainShadowLayers ?? [])])
  const designTokens = tokens ? new DesignTokens(graph) : undefined
  return {
    graph,
    includeSourceIds,
    tokens: designTokens,
    vectorElement,
    maskImage,
    textElement,
    lottieFile,
    canvasMetrics,
    shown,
    placeRoots,
    keepsShadowsInline: (node) => blendedShadows === 'inline' || plainShadows.has(node.id),
    ownStackingContexts,
    carriers: carrierTracking(),
    motion: motionProjection(graph, roots)
  }
}

/**
 * The layers a document holds side by side. Those that share a parent keep the masks among them,
 * as on their page; a layer projected on its own is drawn, a mask too.
 */
function rootDesignNodes(context: ProjectionContext, roots: readonly SceneNode[]): DesignNode[] {
  const modes = context.tokens?.defaultModes() ?? new Map<string, string>()
  const parentId = roots.at(0)?.parentId
  const parent = parentId ? context.graph.getNode(parentId) : undefined
  const siblings = roots.length > 1 && roots.every((root) => root.parentId === parentId)
  const held = new Set(roots.map((root) => root.id))
  const painted = parent && siblings ? paintOrder(parent).filter((id) => held.has(id)) : []
  const roles = maskRoles(painted.flatMap((id) => context.graph.getNode(id) ?? []))
  const children = roots.flatMap(
    (root) =>
      inMasks(context, root, roles.get(root.id), undefined, pageBackdrop, (backdrop) =>
        sceneNodeToDesignNode(context, root, modes, true, backdrop)
      ) ?? []
  )
  paintAboveShadowCarriers(children, false, context.carriers.holdsCarrier)
  return children
}

/** A projected document: its layers, and the `@keyframes` their motion names. */
function projectedDocument(context: ProjectionContext, children: DesignNode[]): DesignDocument {
  const { keyframes, clicks } = context.motion
  const scripts = [
    ...(clicks ? [BUILD_SCRIPT] : []),
    ...(containsLottie(children) ? [LOTTIE_SCRIPT] : [])
  ]
  return {
    type: 'document',
    sourceGraph: context.graph,
    tokens: context.tokens,
    children,
    ...(keyframes.length > 0 && { keyframes }),
    ...(scripts.length > 0 && { scripts })
  }
}

export function sceneGraphToDesignDocument(
  graph: SceneGraph,
  options: SceneGraphToDesignOptions = {}
): DesignDocument {
  const root = graph.getNode(options.rootId ?? graph.rootId)
  const layers = root ? nodeChildren(graph, root) : []
  // The root's children are what the page holds; the root itself is not on it.
  const context = projectionContext(
    graph,
    options,
    layers.map((layer) => layer.id)
  )
  return projectedDocument(context, rootDesignNodes(context, layers))
}

/** Project one node, including its own box, instead of the children of a root. */
export function sceneNodeToDesignDocument(
  graph: SceneGraph,
  nodeId: string,
  options: Omit<SceneGraphToDesignOptions, 'rootId'> = {}
): DesignDocument {
  return sceneNodesToDesignDocument(graph, [nodeId], options)
}

/**
 * Project several nodes, each with its own box, as one document: the tokens any of them
 * references are the document's, so its stylesheet defines them all.
 */
export function sceneNodesToDesignDocument(
  graph: SceneGraph,
  nodeIds: readonly string[],
  options: Omit<SceneGraphToDesignOptions, 'rootId'> = {}
): DesignDocument {
  const context = projectionContext(graph, options, nodeIds)
  const roots = nodeIds.flatMap((id) => graph.getNode(id) ?? [])
  return projectedDocument(context, rootDesignNodes(context, roots))
}

/** What the engine draws for the projection, which dom-css cannot: vectors, masks, Lottie files. */
export type ProjectionServices = Pick<
  SceneGraphToDesignOptions,
  'vectorElement' | 'maskImage' | 'lottieFile'
>

export type { SceneGraphToDesignOptions as ToDesignDocumentOptions }
