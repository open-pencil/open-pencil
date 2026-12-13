import { isEqual } from 'es-toolkit/predicate'

import type { ColorProfile, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readIcon } from '@open-pencil/scene-graph/icons'
import { heldHugAxes, layoutSizingInParent } from '@open-pencil/scene-graph/layout'
import { trimsPath } from '@open-pencil/scene-graph/motion'

import { DesignTokens, type CSSModes } from '../tokens/references'
import type { DesignDocument, DesignElement, DesignNode, DesignStyleDeclaration } from '../types'
import {
  letterSpacingRoomCSS,
  letterSpacingToCSS,
  lineHeightToCSS,
  literalFieldCSS,
  sumLengths,
  textEffectsToCSS
} from './css'
import { alignToCSS, justifyContentToCSS } from './flex'
import { addGridContainer, addGridPlacement } from './grid'
import { attrsForNode, tagNameForNode } from './layer-element'
import {
  animatableDrawing,
  animateElement,
  BUILD_SCRIPT,
  motionProjection,
  type MotionProjection
} from './motion'
import { addBackground, addImageStyle, addStrokeAndEffects, type FieldCSS } from './paint-style'
import { addPositioning, boxPlacement, cappedStretch, constraintSizes, placement } from './position'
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
  addOverlapMargin,
  addPadding,
  addWrappedLines,
  flowDirection,
  paddingExtra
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

/**
 * Draws a vector-shaped layer as an inline `<svg>` element sized to the layer, from the
 * engine's own SVG export. dom-css cannot depend on that engine, so it comes in as an option.
 */
export type VectorElementRenderer = (graph: SceneGraph, node: SceneNode) => DesignElement | null

export interface SceneGraphToDesignOptions {
  rootId?: string
  includeSourceIds?: boolean
  /** Write variable-bound values as `var(--name)` where CSS resolves them as drawn. Default true. */
  tokens?: boolean
  /** Vector, boolean, star, polygon, and icon layers as inline SVG; without it they project as boxes. */
  vectorElement?: VectorElementRenderer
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
}

/** Layers whose shape only paths describe, which CSS boxes cannot draw. */
const VECTOR_SHAPES = new Set<SceneNode['type']>(['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'POLYGON'])

const px = (value: number) => `${value}px`

function nodeChildren(graph: SceneGraph, node: SceneNode): SceneNode[] {
  return node.childIds
    .map((id) => graph.getNode(id))
    .filter((child): child is SceneNode => child !== undefined)
}

/** Whether a layer sizes itself to its content along an axis, so CSS should too. */
function hugs(node: SceneNode, axis: 'width' | 'height'): boolean {
  if (node.type === 'TEXT')
    return (
      node.textAutoResize === 'WIDTH_AND_HEIGHT' ||
      (axis === 'height' && node.textAutoResize === 'HEIGHT')
    )
  if (node.layoutMode !== 'HORIZONTAL' && node.layoutMode !== 'VERTICAL') return false
  const primary = (node.layoutMode === 'HORIZONTAL') === (axis === 'width')
  return (primary ? node.primaryAxisSizing : node.counterAxisSizing) === 'HUG'
}

/**
 * A layer's size: fixed on the axes the design fixes, and left to the content where the layer
 * hugs it (an auto layout frame set to Hug, or auto-sizing text), so the page grows with it.
 */
function addSize(
  style: DesignStyleDeclaration,
  graph: SceneGraph,
  node: SceneNode,
  parent: SceneNode | undefined,
  css: FieldCSS,
  preview: boolean
): void {
  const placed = placement(node, parent)
  // A frame with nothing to hug keeps its size, as on the canvas.
  const held = heldHugAxes(graph, node)
  const sized = (axis: 'width' | 'height') =>
    node[axis] > 0 &&
    (!hugs(node, axis) || held.includes(axis)) &&
    !stretches(node, parent, axis) &&
    !(placed && constraintSizes(node, placed.parent, axis, preview))
  if (sized('width')) style.width = css('width', px(node.width))
  if (sized('height')) style.height = css('height', px(node.height))
}

/**
 * Whether a layer fills an axis by stretching, which a fixed CSS size would prevent: across a
 * flex parent, or either axis of a grid cell. Along a flex parent, fill is `flex-grow`, and the
 * size stays as its basis.
 */
function stretches(
  node: SceneNode,
  parent: SceneNode | undefined,
  axis: 'width' | 'height'
): boolean {
  const sizing = layoutSizingInParent(parent, node, axis === 'width' ? 'HORIZONTAL' : 'VERTICAL')
  if (sizing !== 'FILL' || !parent) return false
  if (parent.layoutMode === 'GRID') return true
  const mainAxis = parent.layoutMode === 'HORIZONTAL' ? 'width' : 'height'
  return axis !== mainAxis
}

function addSizeConstraints(style: DesignStyleDeclaration, node: SceneNode, css: FieldCSS): void {
  if (node.minWidth !== null) style['min-width'] = css('minWidth', px(node.minWidth))
  if (node.maxWidth !== null) style['max-width'] = css('maxWidth', px(node.maxWidth))
  if (node.minHeight !== null) style['min-height'] = css('minHeight', px(node.minHeight))
  if (node.maxHeight !== null) style['max-height'] = css('maxHeight', px(node.maxHeight))
}

function addCornerRadii(style: DesignStyleDeclaration, node: SceneNode, css: FieldCSS): void {
  if (node.type === 'ELLIPSE') {
    style['border-radius'] = '50%'
    return
  }
  if (node.independentCorners) {
    const corners = [
      ['border-top-left-radius', 'topLeftRadius', node.topLeftRadius],
      ['border-top-right-radius', 'topRightRadius', node.topRightRadius],
      ['border-bottom-right-radius', 'bottomRightRadius', node.bottomRightRadius],
      ['border-bottom-left-radius', 'bottomLeftRadius', node.bottomLeftRadius]
    ] as const
    for (const [property, field, radius] of corners)
      if (radius > 0) style[property] = css(field, px(radius))
    return
  }

  if (node.cornerRadius > 0) style['border-radius'] = css('cornerRadius', px(node.cornerRadius))
}

/** Whether something other than its children may set the height of a column. */
function heightIsLimited(column: SceneNode): boolean {
  return (
    column.primaryAxisSizing !== 'HUG' ||
    column.maxHeight !== null ||
    column.layoutGrow > 0 ||
    column.layoutAlignSelf === 'STRETCH' ||
    column.verticalConstraint === 'STRETCH' ||
    column.verticalConstraint === 'SCALE'
  )
}

/**
 * Whether flexbox could shrink a layer where auto layout lets it overflow: auto layout shrinks
 * only layers that fill. A column as tall as its children never runs out of height, so they need
 * no say.
 */
function keepsSize(node: SceneNode, parent: SceneNode): boolean {
  if (node.layoutPositioning === 'ABSOLUTE' || node.layoutGrow > 0) return false
  if (parent.layoutMode === 'HORIZONTAL') return true
  return parent.layoutMode === 'VERTICAL' && heightIsLimited(parent)
}

/** Styles a node takes from its parent's layout, where it aligns in it, and its own rotation. */
function addLayoutChild(
  style: DesignStyleDeclaration,
  graph: SceneGraph,
  node: SceneNode,
  parent: SceneNode | undefined
): void {
  // A text layer stretches across its flow as a frame does.
  const capped = cappedStretch(node, parent)
  const alignSelf = alignToCSS(node.layoutAlignSelf)
  if (capped) style[capped] = '100%'
  else if (alignSelf) style['align-self'] = alignSelf
  if (parent?.layoutMode === 'GRID') addGridPlacement(style, node)
  else if (parent && parent.layoutMode !== 'NONE' && node.layoutGrow > 0) style['flex-grow'] = '1'
  addOverlapMargin(style, graph, node, parent)
  if (parent && keepsSize(node, parent)) style['flex-shrink'] = '0'
  if (node.rotation !== 0) style.transform = `rotate(${node.rotation}deg)`
}

const SIZE_PROPERTIES = ['width', 'height', 'min-width', 'max-width', 'min-height', 'max-height']

/**
 * A layer's size includes its padding and stroke, as auto layout measures it. CSS sizes the
 * content box unless told otherwise, so a sized box with padding or a border says so.
 */
function addBoxSizing(style: DesignStyleDeclaration): void {
  const sized = SIZE_PROPERTIES.some((property) => Object.hasOwn(style, property))
  const boxed = Object.keys(style).some(
    (property) =>
      property.startsWith('padding') ||
      (property.startsWith('border') && !property.endsWith('radius'))
  )
  if (sized && boxed) style['box-sizing'] = 'border-box'
}

/** A layer's size, its limits, and where it is placed: what every layer's style starts from. */
function layerBox(
  graph: SceneGraph,
  node: SceneNode,
  parent: SceneNode | undefined,
  css: FieldCSS,
  preview: boolean
): DesignStyleDeclaration {
  const style: DesignStyleDeclaration = {}
  addSize(style, graph, node, parent, css, preview)
  addPositioning(style, graph, node, parent, preview)
  addSizeConstraints(style, node, css)
  return style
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
  addBackground(style, node, css, profile)
  addImageStyle(style, node)
  const image = tagNameForNode(node) === 'img'
  const strokeShadows = addStrokeAndEffects(style, graph, node, css, profile, {
    preview: metrics !== undefined,
    image,
    withoutCarriedShadows
  })
  if (node.opacity < 1) style.opacity = css('opacity', String(node.opacity))
  addCornerRadii(style, node, css)
  if (node.clipsContent) style.overflow = 'hidden'

  addLayoutChild(style, graph, node, parent)
  // CSS inherits direction, so a left-to-right frame in a right-to-left one says so.
  if (node.layoutDirection === 'RTL') style.direction = 'rtl'
  else if (node.layoutDirection === 'LTR' && parent && flowDirection(graph, parent) === 'RTL')
    style.direction = 'ltr'

  const extra = paddingExtra(graph, node, metrics !== undefined, strokeShadows)
  if (node.layoutMode === 'GRID') {
    addGridContainer(style, node, css)
    addPadding(style, node, css, extra)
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
    addPadding(style, node, css, extra)
  }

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
  style['font-family'] = node.fontFamily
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
  const drawn = context.vectorElement?.(context.graph, node)
  if (!drawn) return null
  return {
    ...drawn,
    attrs: { ...drawn.attrs, ...attrs },
    inlineStyle: { ...drawn.inlineStyle, ...boxPlacement(style) },
    sourceSceneNodeId: node.id,
    sourceSceneNode: node
  }
}

function sceneNodeToDesignNode(
  context: ProjectionContext,
  node: SceneNode,
  inherited: CSSModes,
  root: boolean,
  backdrop: HasBackdrop
): DesignNode | null {
  if ((!node.visible && !context.shown?.has(node.id)) || node.internalOnly) return null
  const layer = layerDesignNode(context, node, inherited, root, backdrop)
  return withShaderEffectFrame(context.graph, node, layer)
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
  const css: FieldCSS = (field, literal) => tokens?.reference(node, field, modes) ?? literal
  const profile = graph.documentColorSpace

  if (node.type === 'TEXT') {
    const rtl = insideRightToLeftFrame(graph, node)
    const textStyle = (layer: SceneNode, fieldCSS: FieldCSS) =>
      textElementContent(
        layer,
        styleFromTextNode(graph, layer, parent, fieldCSS, profile, metrics, rtl),
        profile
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
      return animateElement(context.motion, node, ready.drawing, ready.styleOf, ready.shows)
    }
  }

  const backdrops = childBackdrops(
    context.motion,
    node,
    backdrop,
    context.ownStackingContexts.has(node.id)
  )
  const children = nodeChildren(graph, node)
    .map((child, index) => sceneNodeToDesignNode(context, child, modes, false, backdrops(index)))
    .filter((child): child is DesignNode => child !== null)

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
  const shadowCarriers = carriesBlendedShadows
    ? carryBlendedShadows(context.motion, node, style, css, {
        profile,
        preview: metrics !== undefined
      })
    : []
  const element = animated({
    type: 'element',
    tagName: tagNameForNode(node),
    attrs,
    inlineStyle: style,
    sourceSceneNodeId: node.id,
    sourceSceneNode: node,
    children: carriesBlendedShadows ? [...shadowCarriers, ...children] : children,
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
  const { vectorElement, canvasMetrics, shown } = rest
  const plainShadows = new Set([...ownStackingContexts, ...(rest.plainShadowLayers ?? [])])
  const designTokens = tokens ? new DesignTokens(graph) : undefined
  return {
    graph,
    includeSourceIds,
    tokens: designTokens,
    vectorElement,
    canvasMetrics,
    shown,
    placeRoots,
    keepsShadowsInline: (node) => blendedShadows === 'inline' || plainShadows.has(node.id),
    ownStackingContexts,
    carriers: carrierTracking(),
    motion: motionProjection(graph, roots)
  }
}

/** A projected document: its layers, and the `@keyframes` their motion names. */
function projectedDocument(context: ProjectionContext, children: DesignNode[]): DesignDocument {
  const { keyframes, clicks } = context.motion
  return {
    type: 'document',
    sourceGraph: context.graph,
    tokens: context.tokens,
    children,
    ...(keyframes.length > 0 && { keyframes }),
    ...(clicks && { scripts: [BUILD_SCRIPT] })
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
  const modes = context.tokens?.defaultModes() ?? new Map<string, string>()
  const children = layers
    .map((child) => sceneNodeToDesignNode(context, child, modes, true, pageBackdrop))
    .filter((child): child is DesignNode => child !== null)
  paintAboveShadowCarriers(children, false, context.carriers.holdsCarrier)
  return projectedDocument(context, children)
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
  const modes = context.tokens?.defaultModes() ?? new Map<string, string>()
  const children = nodeIds.flatMap((id) => {
    const node = graph.getNode(id)
    const projected = node ? sceneNodeToDesignNode(context, node, modes, true, pageBackdrop) : null
    return projected ? [projected] : []
  })
  paintAboveShadowCarriers(children, false, context.carriers.holdsCarrier)
  return projectedDocument(context, children)
}

export type { SceneGraphToDesignOptions as ToDesignDocumentOptions }
