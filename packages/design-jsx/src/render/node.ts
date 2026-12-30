import { omitBy, range } from 'es-toolkit'
import * as v from 'valibot'

import type { NodeType, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { parseColor } from '@open-pencil/scene-graph/color'
import { parseCSSNumber } from '@open-pencil/scene-graph/css'
import { centerGlyph, iconOptionsSchema, readIconTint } from '@open-pencil/scene-graph/icons'
import { canHoldMainComponents, isComponentOrSet } from '@open-pencil/scene-graph/instances'
import type { Size } from '@open-pencil/scene-graph/primitives'
import { clearSlotContent } from '@open-pencil/scene-graph/slots'

import type { RekaScope } from '../behaviours'
import { renderRekaNode } from '../behaviours/render'
import { CODE_COMPONENT_ELEMENT, drawCodeComponent } from '../code-components'
import { componentIdNamed, renderInstanceNode } from '../components/instances'
import { bindProperties, inferComponentSetProperties } from '../components/properties'
import { instanceSlotFills } from '../components/slots'
import { designJSXPropertyNames } from '../definitions'
import { elementNodeType, elementOwnLayer, type OwnLayerRenderer } from '../elements'
import {
  applySizeOverrides,
  explicitSize,
  layoutLengthProp,
  propsToOverrides,
  shapeOverrides
} from '../overrides'
import { motionOverrides } from '../overrides/motion'
import { placeVectorPaths } from '../overrides/vector'
import type { LayerRefs } from '../refs'
import { readElementProps, readLayerProps, specPropsSchema, type LayerProps } from '../schema'
import type { DesignJSXServices, MarkdownReader, NestedRender } from '../services'
import { SPEC_ELEMENT } from '../specs'
import { isTextContent, TEXT_CONTENT_NAMES, textContentFields } from '../text-content'
import { isTreeNode } from '../tree'
import type { TreeNode } from '../tree'
import { isVariable } from '../variables'
import { requireVariableId, resolveForLayer, variableModes } from '../variables/graph'
import type { RenderOrder } from './order'
import { applyBindings, layerMetadata, preparePropsForRender } from './props'
import { resolvedArtworkShares, sizedToShares } from './shares'
import type { RenderOptions } from './types'

/**
 * An element that draws its own layer. Its props are resolved as any layer's are, so a
 * `designVar()` binds, and its layer props become fields as any layer's do; the element reads the
 * rest itself.
 */
function renderOwnLayerElement(
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string,
  element: OwnLayerRenderer,
  context: RenderContext | undefined
): SceneNode {
  const modes = variableModes(graph, tree.props.mode)
  const nodeType = elementNodeType(tree.type) ?? 'FRAME'
  const bound = bindProperties(
    graph,
    tree.props,
    nodeType,
    parentId,
    componentIdNamed(graph),
    context?.properties
  )
  const { props, bindings } = preparePropsForRender(graph, bound.props, false, { parentId, modes })
  const parentLayout = graph.getNode(parentId)?.layoutMode ?? 'NONE'
  const layer = omitBy(
    {
      ...propsToOverrides(
        readElementProps(element.layer, props),
        false,
        parentLayout,
        graph.documentColorSpace
      ),
      ...layerMetadata(modes, bound.references)
    },
    (value) => value === undefined
  )
  const node = element.render(graph, { ...tree, props }, parentId, layer)
  // `<Span>` and `<Paragraph>` children style the text layer as they style a `<Text>`.
  const textLayer = element.textLayer(graph, node)
  if (textLayer && tree.children.some(isTextContent)) {
    const spanOverrides = (spanProps: Record<string, unknown>) =>
      propsToOverrides(
        preparePropsForRender(graph, spanProps, true, { parentId, modes }).props,
        true,
        'NONE',
        graph.documentColorSpace
      )
    graph.updateNode(textLayer.id, textContentFields(tree, {}, textLayer, spanOverrides))
  }
  try {
    for (const [field, variableId] of Object.entries(bindings)) {
      graph.bindVariable(element.bindingTarget?.(graph, node, field) ?? node.id, field, variableId)
    }
  } catch (error) {
    graph.deleteNode(node.id)
    throw error
  }
  return node
}

/** The side of an `<Icon>` or inline `<svg>` that sets neither `w`, `h`, nor `size`. */
const DEFAULT_ARTWORK_SIZE = 24

/**
 * The box an `<Icon>` or inline `<svg>` is drawn in: its `w` and `h` under either of their names,
 * a side it leaves out following the one it sets, or the square `size` when it sets neither. A
 * side set to 0 stays 0, as the layer's own size does.
 */
function artworkBox(props: Record<string, unknown>): Size {
  const { width, height } = explicitSize(props)
  const square = layoutLengthProp(props.size) ?? DEFAULT_ARTWORK_SIZE
  return { width: width ?? height ?? square, height: height ?? width ?? square }
}

/**
 * An inline `<svg>`'s props with a `width` or `height` written as SVG markup writes it, `"20"` or
 * `"20px"`, as the number of pixels it means. A length that depends on what holds the layer, such
 * as `"100%"`, stays as written and sets no size.
 */
function svgSizeProps(props: Record<string, unknown>): Record<string, unknown> {
  const sized = { ...props }
  for (const key of [...designJSXPropertyNames('w'), ...designJSXPropertyNames('h')]) {
    const value = props[key]
    const pixels = typeof value === 'string' ? parseCSSNumber(value) : null
    if (pixels !== null) sized[key] = pixels
  }
  return sized
}

function applyIconSize(
  props: Record<string, unknown>,
  overrides: Partial<SceneNode>,
  parentLayout: SceneNode['layoutMode'],
  size: number
): void {
  const { w, h } = applySizeOverrides(props, overrides, parentLayout)
  if (typeof w !== 'number') overrides.width = size
  if (typeof h !== 'number') overrides.height = size
}

/**
 * An `<Icon>`, fetched at the size its box gives when it is asked for. Its box is read again once
 * the icon arrives, as a share of the parent may have changed while it loaded, and the glyph is
 * placed in that box, at the shorter side, centered along the other.
 */
async function renderIconNode<Artwork>(
  services: DesignJSXServices<Artwork>,
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string
): Promise<{ node: SceneNode; shares: Partial<SceneNode> }> {
  const { name: iconName, options: written } = readLayerProps(tree.props)
  if (!iconName) throw new Error('<Icon> requires a name prop (e.g. name="lucide:heart")')
  const options = v.safeParse(iconOptionsSchema, written ?? {})
  if (!options.success)
    throw new Error('<Icon> options map option names to numbers or strings (e.g. { wght: 600 })')
  // A box that starts empty asks at the default size: artwork built at nothing cannot scale to
  // the box a share gives it once the parent has room.
  const side = artworkSide(resolvedArtworkShares(graph, tree.props, parentId).props)
  const asked = side > 0 ? side : DEFAULT_ARTWORK_SIZE
  const artwork = await graph.waitOutsideEdit(services.icon(iconName, asked, options.output))
  if (!artwork) throw new Error(`Icon "${iconName}" not found`)
  const { props, shares } = resolvedArtworkShares(graph, tree.props, parentId)
  const size = artworkSide(props)
  const node = placeArtwork(services, graph, artwork, readLayerProps(props), size, parentId)
  centerGlyph(graph, node.id, size)
  return { node: graph.getNode(node.id) ?? node, shares }
}

/** The side of the square an icon fits: its box's shorter one. */
function artworkSide(props: Record<string, unknown>): number {
  const box = artworkBox(readLayerProps(props))
  return Math.min(box.width, box.height)
}

function placeArtwork<Artwork>(
  services: DesignJSXServices<Artwork>,
  graph: SceneGraph,
  artwork: Artwork,
  props: LayerProps,
  size: number,
  parentId: string
): SceneNode {
  const parentLayout = graph.getNode(parentId)?.layoutMode ?? 'NONE'
  const overrides: Partial<SceneNode> = {}
  if (props.label) overrides.name = props.label
  applyIconSize(props, overrides, parentLayout, size)
  const modes = variableModes(graph, props.mode)
  if (modes) overrides.variableModes = modes
  const variableId = isVariable(props.color) ? requireVariableId(graph, props.color) : undefined
  const resolved = variableId && resolveForLayer(graph, variableId, parentId, modes)
  const resolvedColor = typeof resolved === 'object' && 'r' in resolved ? resolved : undefined
  if (isVariable(props.color) && !resolvedColor)
    throw new Error(`Cannot resolve color variable ${props.color.name} for color`)
  const color = resolvedColor
    ? resolvedColor
    : parseColor(
        typeof props.color === 'string' ? props.color : '#000000',
        graph.documentColorSpace
      )
  const node = services.createArtwork(graph, artwork, { parentId, size, color, overrides })
  if (variableId) bindSolidPaints(graph, node, variableId)
  return node
}

/**
 * Bind the solid paints of an artwork's paths that take its color, so they follow the variable it
 * was drawn in. Paints of their own, such as a multicolor icon's or a palette's other colors, keep
 * theirs.
 */
function bindSolidPaints(graph: SceneGraph, node: SceneNode, variableId: string): void {
  const tint = readIconTint(node)
  for (const field of ['fills', 'strokes'] as const) {
    if (!tint.includes(field === 'fills' ? 'fill' : 'stroke')) continue
    node[field].forEach((paint, index) => {
      if (paint.type === 'SOLID') graph.bindVariable(node.id, `${field}/${index}/color`, variableId)
    })
  }
  for (const child of graph.getChildren(node.id)) bindSolidPaints(graph, child, variableId)
}

/**
 * Render an inline <svg> element into vector nodes through the same artwork path as
 * icons. The body may be string children or a `body` prop; parsed shape children work too.
 */
function renderSVGNode<Artwork>(
  services: DesignJSXServices<Artwork>,
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string
): SceneNode {
  const source = svgSizeProps(tree.props)
  const props = readLayerProps(source)
  const body =
    (typeof source.body === 'string' && source.body) ||
    tree.children.filter((c): c is string => typeof c === 'string').join('')
  // The viewBox maps into the layer's own box, which `w` and `h` set apart from the square `size`.
  const box = artworkBox(props)
  // The markup reads its root's attributes as written, such as a quoted `strokeWidth`.
  const elements = tree.children.filter(isTreeNode)
  const artwork = services.svg({ body, elements, props: source }, box)
  if (!artwork) {
    throw new Error('<svg> requires SVG markup, a body prop, or supported SVG shape children')
  }
  return placeArtwork(services, graph, artwork, props, Math.max(box.width, box.height), parentId)
}

function renderSVGArtwork<Artwork>(
  services: DesignJSXServices<Artwork>,
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string
): { node: SceneNode; shares: Partial<SceneNode> } {
  const { props, shares } = resolvedArtworkShares(graph, tree.props, parentId)
  return { node: renderSVGNode(services, graph, { ...tree, props }, parentId), shares }
}

async function renderArtworkNode<Artwork>(
  services: DesignJSXServices<Artwork>,
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string,
  context: RenderContext | undefined
): Promise<SceneNode> {
  const bound = bindProperties(
    graph,
    tree.props,
    'VECTOR',
    parentId,
    componentIdNamed(graph),
    context?.properties
  )
  const { node, shares } =
    tree.type === 'icon'
      ? await renderIconNode(services, graph, { ...tree, props: bound.props }, parentId)
      : renderSVGArtwork(services, graph, { ...tree, props: bound.props }, parentId)
  const metadata: Partial<SceneNode> = {
    ...layerMetadata(undefined, bound.references),
    ...shares
  }
  if (typeof bound.props.visible === 'boolean') metadata.visible = bound.props.visible
  if (Object.keys(metadata).length > 0) graph.updateNode(node.id, metadata)
  return node
}

export interface ElementOverrides {
  overrides: Partial<SceneNode>
  /** Variable IDs by bound field, such as `fills/0/color`. */
  bindings: Record<string, string>
}

/** The fields and variable bindings an element's props set on a `nodeType` node under `parentId`. */
export function elementOverrides(
  graph: SceneGraph,
  nodeType: NodeType,
  tree: TreeNode,
  parentId: string,
  context?: RenderContext,
  markdown?: MarkdownReader
): ElementOverrides {
  const parentLayout = graph.getNode(parentId)?.layoutMode ?? 'NONE'
  const isText = nodeType === 'TEXT'
  const modes = variableModes(graph, tree.props.mode)
  const bound = bindProperties(
    graph,
    tree.props,
    nodeType,
    parentId,
    componentIdNamed(graph),
    context?.properties
  )
  const layer = { parentId, modes }
  const { props, bindings } = preparePropsForRender(graph, bound.props, isText, layer)
  const overrides = {
    ...propsToOverrides(props, isText, parentLayout, graph.documentColorSpace),
    ...shapeOverrides(nodeType, props),
    ...motionOverrides(graph, props),
    ...layerMetadata(modes, bound.references)
  }

  if (isText) {
    // A span's variables give their values; characters keep no bindings of their own.
    const spanOverrides = (spanProps: Record<string, unknown>) =>
      propsToOverrides(
        preparePropsForRender(graph, spanProps, true, layer).props,
        true,
        'NONE',
        graph.documentColorSpace
      )
    Object.assign(overrides, textContentFields(tree, props, overrides, spanOverrides, markdown))
  }
  return { overrides, bindings }
}

/** What one render call shares across its elements: the layers refs marked, and their order. */
export interface RenderContext {
  refs: LayerRefs
  order: RenderOrder
  /** What the render skipped, for the author: reported with the results. */
  warnings: string[]
  /** The layers the render created, which a failed render removes. */
  created: string[]
  /** The component properties the render created, which a failed render removes. */
  properties: string[]
  /** The Markdown of the render's `<Text markdown>` elements, read before it drew. */
  markdown?: MarkdownReader
  /** Renders into the graph within this render, as a `<Spec>`'s instance blocks do. */
  nested: NestedRender
}

/**
 * Render `children` under `parentId`: components before the siblings that name them, then in
 * written order. Returns the rendered layers in written order.
 */
async function renderChildren(
  graph: SceneGraph,
  children: TreeNode[],
  parentId: string,
  context: RenderContext | undefined,
  render: (child: TreeNode) => Promise<SceneNode>
): Promise<SceneNode[]> {
  const start = graph.getChildren(parentId).length
  const order = context?.order.of(children) ?? range(children.length)
  const rendered: SceneNode[] = []
  for (const index of order) rendered[index] = await render(children[index])
  if (order.some((index, position) => index !== position))
    rendered.forEach((child, index) => graph.insertChildAt(child.id, parentId, start + index))
  return rendered
}

/**
 * `<Instance>`: the instance, with the layers written for its slots in place of the component's.
 * A slot that fails to render takes the instance with it, as a failed binding does.
 */
async function renderInstanceElement(
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string,
  context: RenderContext | undefined,
  render: (child: TreeNode, slotId: string) => Promise<SceneNode>
): Promise<SceneNode> {
  const instance = await renderInstanceNode(graph, tree, parentId, context)
  try {
    for (const { slot, content } of instanceSlotFills(graph, instance, tree)) {
      clearSlotContent(graph, slot)
      await renderChildren(graph, content, slot.frame.id, context, (child) =>
        render(child, slot.frame.id)
      )
    }
  } catch (error) {
    graph.deleteNode(instance.id)
    throw error
  }
  return instance
}

export async function renderNode<Artwork>(
  services: DesignJSXServices<Artwork>,
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string,
  onNode?: RenderOptions['onNode'],
  scope?: RekaScope,
  context?: RenderContext
): Promise<SceneNode> {
  const node = await renderNodeContent(services, graph, tree, parentId, onNode, scope, context)
  onNode?.(tree, node)
  return node
}

/**
 * `<Spec>`: the spec with its Markdown, its blocks drawn by the engine's `spec` service, its
 * instance blocks within this render.
 */
async function renderSpecElement<Artwork>(
  services: DesignJSXServices<Artwork>,
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string,
  context?: RenderContext
): Promise<SceneNode> {
  if (!services.spec) throw new Error('<Spec> needs an engine that draws Markdown')
  if (!context) throw new Error('<Spec> renders only within a render')
  const element = elementOwnLayer(SPEC_ELEMENT)
  if (!element) throw new Error('<Spec> is not defined')
  const spec = renderOwnLayerElement(graph, tree, parentId, element, context)
  const { markdown } = readElementProps(specPropsSchema, tree.props)
  try {
    await services.spec(graph, spec.id, markdown ?? '', context.nested)
  } catch (error) {
    // A failed render leaves no layers behind, as one whose binding fails.
    graph.deleteNode(spec.id)
    throw error
  }
  return spec
}

/**
 * `<CodeComponent>`: the code instance with its component, its sublayers drawn by the engine's
 * `codeComponent` service. The layers between its tags are its slot content, each in the slot its
 * `slot` prop names or the default one. Where components cannot run it stays undrawn, to be
 * drawn by an editor that opens the document.
 */
async function renderCodeComponentElement<Artwork>(
  services: DesignJSXServices<Artwork>,
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string,
  context: RenderContext | undefined,
  render: (child: TreeNode, instanceId: string) => Promise<SceneNode>
): Promise<SceneNode> {
  const element = elementOwnLayer(CODE_COMPONENT_ELEMENT)
  if (!element) throw new Error('<CodeComponent> is not defined')
  if (tree.children.some((child) => typeof child === 'string' && child.trim() !== ''))
    throw new Error('<CodeComponent> holds layers, not text: put the text in a <Text>')
  const instance = renderOwnLayerElement(graph, tree, parentId, element, context)
  try {
    const content = tree.children.filter(isTreeNode)
    const layers = await renderChildren(graph, content, instance.id, context, (child) =>
      render(child, instance.id)
    )
    const drawn = await drawCodeComponent(services, graph, instance, content, layers)
    if (!drawn)
      context?.warnings.push(
        `<CodeComponent> "${instance.name}" is not drawn here: components render in the editor, which draws it when the document opens.`
      )
  } catch (error) {
    // A component that fails to compile or mount leaves no layer behind, as a failed binding.
    graph.deleteNode(instance.id)
    throw error
  }
  return instance
}

/**
 * The elements rendered their own way rather than as the layer their definition names, or null
 * for any other element.
 */
function renderOwnElement<Artwork>(
  services: DesignJSXServices<Artwork>,
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string,
  context?: RenderContext,
  onNode?: RenderOptions['onNode']
): Promise<SceneNode> | null {
  switch (tree.type) {
    case 'icon':
    case 'svg':
      return renderArtworkNode(services, graph, tree, parentId, context)
    case 'instance':
      return renderInstanceElement(graph, tree, parentId, context, (child, slotId) =>
        renderNode(services, graph, child, slotId, onNode, undefined, context)
      )
    case SPEC_ELEMENT:
      return renderSpecElement(services, graph, tree, parentId, context)
    case CODE_COMPONENT_ELEMENT:
      return renderCodeComponentElement(
        services,
        graph,
        tree,
        parentId,
        context,
        (child, instanceId) =>
          renderNode(services, graph, child, instanceId, onNode, undefined, context)
      )
    default: {
      const element = elementOwnLayer(tree.type)
      return element
        ? Promise.resolve(renderOwnLayerElement(graph, tree, parentId, element, context))
        : null
    }
  }
}

function createElementLayer(
  graph: SceneGraph,
  type: NodeType,
  parentId: string,
  overrides: Partial<SceneNode>
): SceneNode {
  if (isComponentOrSet({ type }) && !canHoldMainComponents(graph, parentId)) {
    throw new Error(
      'An instance cannot hold a main component: render the component on the page, then an ' +
        '<Instance> of it in the slot'
    )
  }
  return graph.createNode(type, parentId, overrides)
}

async function renderNodeContent<Artwork>(
  services: DesignJSXServices<Artwork>,
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string,
  onNode?: RenderOptions['onNode'],
  scope?: RekaScope,
  context?: RenderContext
): Promise<SceneNode> {
  const own = renderOwnElement(services, graph, tree, parentId, context, onNode)
  if (own) {
    const node = sizedToShares(graph, await own)
    context?.created.push(node.id)
    return node
  }
  const reka = await renderRekaNode(graph, tree, parentId, scope, {
    renderChildren: (children, childParentId, childScope) =>
      renderChildren(graph, children, childParentId, context, (child) =>
        renderNode(services, graph, child, childParentId, onNode, childScope, context)
      ),
    create: (nodeType, element, elementParentId) => {
      const { overrides, bindings } = elementOverrides(
        graph,
        nodeType,
        element,
        elementParentId,
        context,
        context?.markdown
      )
      const created = sizedToShares(
        graph,
        createElementLayer(graph, nodeType, elementParentId, overrides)
      )
      context?.created.push(created.id)
      applyBindings(graph, created.id, bindings)
      placeVectorPaths(graph, created, element.props, (network) => services.vectorBounds(network))
      return created
    },
    instance: async (element, elementParentId) => {
      const instance = await renderInstanceElement(
        graph,
        element,
        elementParentId,
        context,
        (child, slotId) => renderNode(services, graph, child, slotId, onNode, scope, context)
      )
      context?.created.push(instance.id)
      return instance
    },
    finishSet: (setId) => inferComponentSetProperties(graph, setId)
  })
  if (reka) return reka

  if (isTextContent(tree))
    throw new Error(`<${TEXT_CONTENT_NAMES[tree.type]}> must be inside <Text>`)
  const nodeType = elementNodeType(tree.type)
  if (!nodeType) throw new Error(`Unknown element: <${tree.type}>`)

  const { overrides, bindings } = elementOverrides(
    graph,
    nodeType,
    tree,
    parentId,
    context,
    context?.markdown
  )
  const node = sizedToShares(graph, createElementLayer(graph, nodeType, parentId, overrides))
  context?.created.push(node.id)
  applyBindings(graph, node.id, bindings)
  placeVectorPaths(graph, node, tree.props, (network) => services.vectorBounds(network))

  const children = tree.children.filter(
    (child): child is TreeNode =>
      isTreeNode(child) && !(node.type === 'TEXT' && isTextContent(child))
  )
  await renderChildren(graph, children, node.id, context, (child) =>
    renderNode(services, graph, child, node.id, onNode, scope, context)
  )

  if (node.type === 'COMPONENT_SET') inferComponentSetProperties(graph, node.id)

  return node
}
