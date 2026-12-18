import { difference, isEqual, omit, pick, sortBy } from 'es-toolkit'

import type { DesignElement } from '@open-pencil/dom-css'
import { COMPONENT_ATTRIBUTES, type LayerSources } from '@open-pencil/dom-css/scene-graph'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { AUTO_LAYOUT_FIELDS, TEXT_STYLE_FIELDS } from '@open-pencil/scene-graph/fields'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import { layoutSizing } from '@open-pencil/scene-graph/layout'
import { parseVariantName } from '@open-pencil/scene-graph/variant-name'

/**
 * What a layer looks like and how it lays out what it holds, apart from its text and its size,
 * which an instance can override.
 */
const LOOK: readonly (keyof SceneNode)[] = [
  'type',
  // An instance inside is of the component the page names there, however alike another looks.
  'componentId',
  'visible',
  'opacity',
  'fills',
  'strokes',
  'effects',
  'strokeWeight',
  'cornerRadius',
  'topLeftRadius',
  'topRightRadius',
  'bottomRightRadius',
  'bottomLeftRadius',
  'vectorNetwork',
  ...TEXT_STYLE_FIELDS,
  'styleRuns',
  ...difference<keyof SceneNode>(AUTO_LAYOUT_FIELDS, ['primaryAxisSizing', 'counterAxisSizing']),
  'boundVariables'
]

/** The fields of a layer's size, which an instance keeps as the page laid it out. */
const SIZES = ['width', 'height', 'minWidth', 'maxWidth', 'minHeight', 'maxHeight']

/** Where a layer sits in its parent and how it sizes there, which its instance takes over. */
const PLACEMENT = [
  'x',
  'y',
  'width',
  'height',
  'layoutPositioning',
  'layoutGrow',
  'layoutAlignSelf',
  'gridPosition',
  'primaryAxisSizing',
  'counterAxisSizing'
] as const satisfies readonly (keyof SceneNode)[]

/**
 * Whether the page fixes a layer inside an instance at a size other than its component's
 * layer, `main`, gives it. Only an instance has a size of its own (`isInstanceOverrideField`), so
 * such a layer is not one an instance can show; a size its content or layout decides is the
 * component's to decide.
 */
function fixesOwnSize(graph: SceneGraph, layer: SceneNode, main: SceneNode): boolean {
  if (main.type === 'INSTANCE') return false
  const axes = [
    ['HORIZONTAL', 'width'],
    ['VERTICAL', 'height']
  ] as const
  return axes.some(
    ([axis, size]) => layer[size] !== main[size] && layoutSizing(graph, layer, axis) === 'FIXED'
  )
}

/**
 * Whether `layer` draws what the component `main` draws, but for its text and its size: the
 * same layers in the same order, each looking the same, and none inside fixed at a size of its
 * own.
 */
function drawsAs(graph: SceneGraph, layer: SceneNode, main: SceneNode, root = true): boolean {
  // A layer that becomes a component has its strokes' line caps and joins written out, and an
  // instance takes its own size, whatever variable the component's comes from.
  const look = (node: SceneNode) => ({
    ...pick(node, LOOK),
    strokes: node.strokes.map((stroke) => omit(stroke, ['cap', 'join'])),
    boundVariables: omit(node.boundVariables, SIZES)
  })
  // The page's element is a frame where the component is the component itself.
  const same = root
    ? isEqual({ ...look(layer), type: 'COMPONENT' }, look(main))
    : isEqual(look(layer), look(main))
  if (!same || (!root && fixesOwnSize(graph, layer, main))) return false
  const children = graph.getChildren(layer.id)
  const mains = graph.getChildren(main.id)
  return (
    children.length === mains.length &&
    children.every((child, index) => drawsAs(graph, child, mains[index], false))
  )
}

/**
 * Records the size the page gave a layer of an instance where it is its own, a fixed size other
 * than its component's, `main`, and how it sizes, so syncing the component keeps them; a size its
 * content decides stays the component's to decide.
 */
function keepOwnSize(graph: SceneGraph, copy: SceneNode, main: Pick<SceneNode, SizeField>): void {
  const fields: string[] = []
  const axes = [
    ['HORIZONTAL', 'width'],
    ['VERTICAL', 'height']
  ] as const
  for (const [axis, size] of axes) {
    if (copy[size] !== main[size] && layoutSizing(graph, copy, axis) === 'FIXED') fields.push(size)
  }
  for (const sizing of ['primaryAxisSizing', 'counterAxisSizing'] as const) {
    if (copy[sizing] !== main[sizing]) fields.push(sizing)
  }
  if (fields.length > 0) recordInstanceOverride(graph, copy.id, fields)
}

type SizeField = 'width' | 'height' | 'primaryAxisSizing' | 'counterAxisSizing'

/**
 * Gives each layer of the instance what the page's layer had there: its text, as an override,
 * and where the page laid it out and how it sizes, which its text and the instance's size decide,
 * keeping a size of its own as `keepOwnSize` does.
 */
function takeOver(graph: SceneGraph, layer: SceneNode, copy: SceneNode): void {
  if (copy.type === 'TEXT' && copy.text !== layer.text) {
    graph.updateNode(copy.id, { text: layer.text })
    recordInstanceOverride(graph, copy.id, ['text'])
  }
  const children = graph.getChildren(layer.id)
  graph.getChildren(copy.id).forEach((child, index) => {
    const own = children.at(index)
    if (!own) return
    const main = pick(child, ['width', 'height', 'primaryAxisSizing', 'counterAxisSizing'])
    graph.updateNode(child.id, pick(own, PLACEMENT))
    keepOwnSize(graph, child, main)
    takeOver(graph, own, child)
  })
}

/** The components and sets of a graph, by name; the first of a name, in the order drawn. */
function componentsByName(graph: SceneGraph): Map<string, SceneNode> {
  const named = new Map<string, SceneNode>()
  for (const node of graph.getAllNodes()) {
    const isComponent = node.type === 'COMPONENT_SET' || node.type === 'COMPONENT'
    if (isComponent && !named.has(node.name)) named.set(node.name, node)
  }
  return named
}

/** How many layers a layer is inside. */
function depthOf(graph: SceneGraph, nodeId: string): number {
  let depth = 0
  for (let node = graph.getNode(nodeId); node?.parentId; node = graph.getNode(node.parentId))
    depth++
  return depth
}

/** Whether a page marks an element as an instance, rather than as a component. */
function isInstanceMark(element: DesignElement): boolean {
  const marks = element.attrs
  return (
    Object.hasOwn(marks, COMPONENT_ATTRIBUTES.instance) &&
    !Object.hasOwn(marks, COMPONENT_ATTRIBUTES.component)
  )
}

/** The main component an element names: a component, or the variant of a set its values pick. */
function namedComponent(
  graph: SceneGraph,
  components: ReadonlyMap<string, SceneNode>,
  element: DesignElement
): SceneNode | undefined {
  const name = element.attrs[COMPONENT_ATTRIBUTES.instance].trim()
  const owner = components.get(name)
  if (!owner) throw new Error(`The page marks an instance of ${name}, which it marks no component`)
  if (owner.type === 'COMPONENT') return owner
  const values = parseVariantName(element.attrs[COMPONENT_ATTRIBUTES.variant] ?? '')
  return graph
    .getChildren(owner.id)
    .find((variant) => isEqual(variant.componentPropertyValues, values))
}

/**
 * Makes each layer the page marks as an instance of one of its components an instance of it,
 * where the layer draws what that component, or the variant of a set its `variant` mark picks,
 * draws but for its text and size: the instance takes the layer's place and size, and its text
 * as overrides. A layer that draws something else, such as a button with an icon its variant
 * lacks, or that names a variant the set does not have, stays the layers it is.
 */
export function createMarkedInstances(graph: SceneGraph, sources: LayerSources): void {
  const components = componentsByName(graph)
  // An element the page makes a component is that component, not an instance of another. Each
  // mark names its component before any instance is made, as one may replace the marks inside it.
  const marked = Array.from(sources)
    .filter(([, element]) => isInstanceMark(element))
    .map(([nodeId, element]) => ({
      nodeId,
      element,
      main: namedComponent(graph, components, element),
      depth: depthOf(graph, nodeId)
    }))
  // The innermost first, so an outer instance holds instances where its component does, as a
  // radio group's radios are.
  for (const { nodeId, element, main } of sortBy(marked, [({ depth }) => -depth])) {
    // An instance an outer one replaced is gone with it; a text layer shares its box's element.
    const layer = graph.getNode(nodeId)
    const parent = layer?.parentId ? graph.getNode(layer.parentId) : undefined
    if (!layer || !parent || sources.get(parent.id) === element) continue
    if (!main || !drawsAs(graph, layer, main)) continue
    const instance = graph.createInstance(main.id, parent.id, pick(layer, PLACEMENT))
    if (!instance) continue
    graph.insertChildAt(instance.id, parent.id, parent.childIds.indexOf(layer.id))
    takeOver(graph, layer, instance)
    keepOwnSize(graph, instance, main)
    graph.deleteNode(layer.id)
    // The instance is the element's layer now, which later steps, such as behaviours, read.
    sources.delete(layer.id)
    sources.set(instance.id, element)
  }
}
