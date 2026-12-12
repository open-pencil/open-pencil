import { isEmptyObject, isUndefined, mapValues, omitBy, partition, pick } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { INSTANCE_OVERRIDE_FIELDS } from '@open-pencil/scene-graph/instances'
import { setInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'

import { DESIGN_JSX_SUPPORTED_PROPERTIES, designJSXProp } from '../definitions'
import { explicitSize, propsToOverrides } from '../overrides'
import { isLayerRef, type LayerRefs } from '../refs'
import type { RenderContext } from '../render/node'
import { applyBindings, layerMetadata, preparePropsForRender } from '../render/props'
import type { TreeNode } from '../tree'
import { variableModes } from '../variables/graph'
import { assignComponentProperties, assignNamedProperties } from './assignments'
import {
  bindProperties,
  componentPropNames as namesOnInstance,
  exposeInstance,
  hasVariantValues,
  type ComponentLookup
} from './properties'

function findComponentByName(graph: SceneGraph, name: string): SceneNode | undefined {
  for (const node of graph.getAllNodes()) {
    if (node.type === 'COMPONENT' && node.name === name) return node
  }
  return undefined
}

function findVariantInSet(
  graph: SceneGraph,
  componentSet: SceneNode,
  props: Record<string, unknown>
) {
  // A variant property named like a layer prop, such as `visible`, keeps the prop's meaning;
  // `of` names such a variant itself, as export writes it.
  const variantNames = componentSet.componentPropertyDefinitions
    .filter(
      (definition) =>
        definition.type === 'VARIANT' && !DESIGN_JSX_SUPPORTED_PROPERTIES.has(definition.name)
    )
    .map((definition) => definition.name)
  // A prop set to undefined, as a conditional value can be, picks no variant.
  const requested = mapValues(omitBy(pick(props, variantNames), isUndefined), String)
  const variants = graph.getChildren(componentSet.id).filter((node) => node.type === 'COMPONENT')
  if (isEmptyObject(requested)) return variants.at(0)
  const variant = variants.find((item) => hasVariantValues(item, requested))
  if (!variant)
    throw new Error(
      `${componentSet.name} has no variant ${Object.entries(requested)
        .map(([key, value]) => `${key}=${value}`)
        .join(', ')}`
    )
  return variant
}

/** The component or component set an element names by id or name. */
function namedComponent(
  graph: SceneGraph,
  props: Record<string, unknown>,
  refs?: LayerRefs
): SceneNode | undefined {
  const ref = props.component ?? props.componentId ?? props.of
  if (isLayerRef(ref)) {
    const marked = graph.getNode(refs?.layerOf(ref) ?? '')
    return marked?.type === 'COMPONENT' || marked?.type === 'COMPONENT_SET' ? marked : undefined
  }
  if (typeof ref !== 'string') return undefined

  const byId = graph.getNode(ref)
  if (byId?.type === 'COMPONENT' || byId?.type === 'COMPONENT_SET') return byId

  const byName = findComponentByName(graph, ref)
  if (byName) return byName

  for (const node of graph.getAllNodes()) {
    if (node.type === 'COMPONENT_SET' && node.name === ref) return node
  }
  return undefined
}

function resolveComponent(
  graph: SceneGraph,
  props: Record<string, unknown>,
  refs?: LayerRefs
): SceneNode | undefined {
  const named = namedComponent(graph, props, refs)
  return named?.type === 'COMPONENT_SET' ? findVariantInSet(graph, named, props) : named
}

/**
 * The names an element sets on its component by prop: properties such as `State` or `Title`, and
 * exposed instances. The instance it rendered as, if given, names its component.
 */
export function componentPropNames(
  graph: SceneGraph,
  props: Record<string, unknown>,
  rendered?: SceneNode
): string[] {
  const component =
    rendered?.type === 'INSTANCE'
      ? graph.getNode(rendered.componentId ?? '')
      : resolveComponent(graph, props)
  return component ? namesOnInstance(graph, component) : []
}

/** The sizing an instance's own side asks for: fixed for a number, hug for `hug` or `fill`. */
function authoredSizing(value: unknown, pixels: number | undefined): 'FIXED' | 'HUG' | null {
  if (pixels !== undefined) return 'FIXED'
  return value === 'hug' || value === 'fill' ? 'HUG' : null
}

/**
 * What an instance's own `w` and `h` change from its component, read as any layer's are. A
 * number, `hug`, or `fill` takes the side from the component's share, now and after later syncs;
 * any authored dimension replaces the sizing mode the instance inherits on that axis.
 */
function authoredSizeOverrides(
  props: Record<string, unknown>,
  component: SceneNode,
  overrides: Partial<SceneNode>
): void {
  const size = explicitSize(props)
  const sides = [
    ['w', size.width, 'relativeWidth'],
    ['h', size.height, 'relativeHeight']
  ] as const
  const authored = sides.map(([name, pixels, share]) => {
    const mode = authoredSizing(designJSXProp(props, name), pixels)
    if (mode) overrides[share] = null
    return mode
  })
  // Instances inherit their container layout, but explicitly authored dimensions
  // must also replace the inherited sizing mode on that axis.
  const layout = overrides.layoutMode ?? component.layoutMode
  if (layout === 'NONE') return
  const fields =
    layout === 'HORIZONTAL'
      ? (['primaryAxisSizing', 'counterAxisSizing'] as const)
      : (['counterAxisSizing', 'primaryAxisSizing'] as const)
  fields.forEach((field, index) => {
    const mode = authored[index]
    if (mode) overrides[field] = mode
  })
}

/** The error for an `<Instance>` whose component no name, ID, or ref finds. */
function componentNotFound(props: Record<string, unknown>): Error {
  const ref = props.component ?? props.componentId ?? props.of
  if (isLayerRef(ref)) return new Error('<Instance> ref() marks no component rendered before it')
  const label = typeof ref === 'string' || typeof ref === 'number' ? String(ref) : ''
  return new Error(`<Instance> component not found: ${label}`)
}

export async function renderInstanceNode(
  graph: SceneGraph,
  tree: TreeNode,
  parentId: string,
  context?: RenderContext
): Promise<SceneNode> {
  const parent = graph.getNode(parentId)
  const parentLayout = parent?.layoutMode ?? 'NONE'
  const modes = variableModes(graph, tree.props.mode)
  const lookup = componentIdNamed(graph, context?.refs)
  const bound = bindProperties(graph, tree.props, 'INSTANCE', parentId, lookup, context?.properties)
  const { props, bindings } = preparePropsForRender(graph, bound.props, false, { parentId, modes })
  const component = resolveComponent(graph, props, context?.refs)
  if (!component) throw componentNotFound(props)
  const overrides: Partial<SceneNode> = {
    ...propsToOverrides(props, false, parentLayout, graph.documentColorSpace),
    ...layerMetadata(modes, bound.references)
  }
  authoredSizeOverrides(props, component, overrides)
  const instance = graph.createInstance(component.id, parentId, overrides)
  if (!instance)
    throw new Error(`<Instance> of ${component.name} would put the component inside itself`)
  try {
    for (const [field, value] of Object.entries(overrides)) {
      setInstanceOverride(instance.instanceOverrides, instance.id, instance.id, field, value)
    }
    graph.updateNode(instance.id, { instanceOverrides: instance.instanceOverrides })
    applyBindings(graph, instance.id, bindings)
    applyInstanceOverrides(graph, instance, tree.props.overrides, context?.warnings ?? [])
    assignNamedProperties(graph, instance, props, lookup)
    assignComponentProperties(graph, instance, props.properties, lookup)
    if (props.exposed === true) exposeInstance(graph, instance)
    return instance
  } catch (error) {
    graph.deleteNode(instance.id)
    throw error
  }
}

/**
 * The fields an instance may override in its layers, as Figma allows; where a layer sits, its
 * shape, its place in the tree, and its component follow the component.
 */
const OVERRIDE_FIELDS = new Set<string>(INSTANCE_OVERRIDE_FIELDS)

/** The `overrides` field that swaps a nested instance: `{ 'Icon:component': 'Heart' }`. */
const SWAP_KEY = 'component'

/** What kind of value a field holds, as an override's value must match it. */
function kind(value: unknown): string {
  if (Array.isArray(value)) return 'a list'
  if (value === null) return 'null'
  return typeof value === 'object' ? 'an object' : `a ${typeof value}`
}

/**
 * Whether `value` can take the place of `current`: the same kind, or either is empty. A list's
 * entries can't be empty, and are of the kind the field's own entries are.
 */
function sameKind(current: unknown, value: unknown): boolean {
  if (current === undefined || current === null || value === null) return true
  if (kind(current) !== kind(value)) return false
  if (!Array.isArray(value) || !Array.isArray(current)) return true
  const entry: unknown = current[0]
  return value.every(
    (item: unknown) =>
      item !== null && item !== undefined && (entry === undefined || kind(entry) === kind(item))
  )
}

/**
 * Apply child overrides to a freshly created instance. Keys are
 * `childName:prop` (e.g. 'label:text', 'icon:fills'); the child is resolved by
 * name among the instance's descendants, before any override renames one, and the
 * value is applied to both the child node and the instance's overrides record so
 * component sync keeps it. `childName:component` swaps a nested instance to the component it
 * names, first, so the other keys name the layers the swap brings. A name several descendants
 * share is an error; a key that names no layer, a field an instance cannot override, or a value
 * of another kind is skipped with a warning.
 */
function applyInstanceOverrides(
  graph: SceneGraph,
  instance: SceneNode,
  overridesProp: unknown,
  warnings: string[]
): void {
  if (!overridesProp || typeof overridesProp !== 'object') return
  if (Array.isArray(overridesProp)) return
  const entries = Object.entries(overridesProp)
  if (entries.length === 0) return

  const descendants = (): SceneNode[] => {
    const found: SceneNode[] = []
    const walk = (id: string) => {
      const node = graph.getNode(id)
      if (!node) return
      found.push(node)
      for (const cid of node.childIds) walk(cid)
    }
    for (const cid of instance.childIds) walk(cid)
    return found
  }
  const skip = (key: string, reason: string) => {
    warnings.push(`overrides key "${key}" ${reason}; it is ignored.`)
    return []
  }
  const named = (layers: SceneNode[], key: string, childName: string) => {
    const matches = layers.filter((n) => n.name === childName)
    if (matches.length > 1)
      throw new Error(
        `overrides key ${key} is ambiguous: ${matches.length} layers are named ${childName}`
      )
    return matches.at(0)
  }
  // A layer's name may hold a colon; a field's never does.
  const keyed = entries.flatMap(([key, value]) => {
    const sep = key.lastIndexOf(':')
    if (sep === -1) return skip(key, 'is not layer:field')
    return [{ key, value, childName: key.slice(0, sep), prop: key.slice(sep + 1) }]
  })
  const [swapKeys, fieldKeys] = partition(keyed, (entry) => entry.prop === SWAP_KEY)

  // `Layer:component` swaps a nested instance to the component it names, as Figma's swap does.
  // A swap brings the layers of the component it swaps to, which the other keys then name.
  const before = descendants()
  const swaps = swapKeys.flatMap(({ key, value, childName }) => {
    const child = named(before, key, childName)
    if (child?.type !== 'INSTANCE') return skip(key, `names no nested instance "${childName}"`)
    const component = resolveComponent(graph, { component: value })
    if (!component) return skip(key, 'names no component')
    return [{ child, component }]
  })
  for (const { child, component } of swaps) graph.swapInstanceComponent(child.id, component.id)

  const layers = swaps.length > 0 ? descendants() : before
  const targets = fieldKeys.flatMap(({ key, value, childName, prop }) => {
    if (!OVERRIDE_FIELDS.has(prop))
      return skip(key, `names ${prop}, which an instance cannot override`)
    const child = named(layers, key, childName)
    if (!child) return skip(key, `names no layer "${childName}" in the instance`)
    const current: unknown = child[prop as keyof SceneNode]
    if (!sameKind(current, value))
      return skip(
        key,
        kind(current) === kind(value)
          ? 'holds an empty entry or one of another kind'
          : `takes ${kind(current)}, not ${kind(value)}`
      )
    return [{ child, prop, value }]
  })
  for (const { child, prop, value } of targets) {
    graph.updateNode(child.id, { [prop]: value })
    setInstanceOverride(instance.instanceOverrides, instance.id, child.id, prop, value)
  }
  if (swaps.length > 0 || targets.length > 0) {
    graph.updateNode(instance.id, { instanceOverrides: instance.instanceOverrides })
  }
}

/** The component a swap property's default names, by ID or name, as `<Instance of>` finds it. */
export function componentIdNamed(graph: SceneGraph, refs?: LayerRefs): ComponentLookup {
  return (reference) => resolveComponent(graph, { of: reference }, refs)?.id
}
