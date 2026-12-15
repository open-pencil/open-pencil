import { FLAGS, isFlag } from '#dom-css/behaviours/args'
import { elementPath, layerKind } from '#dom-css/behaviours/states/layers'
import type { StateElement, StateNode } from '#dom-css/behaviours/states/types'
import type { DesignStyleDeclaration } from '#dom-css/types'
import { compact, uniq } from 'es-toolkit/array'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  behaviourOwner,
  behaviourProperties,
  findLayerByPath
} from '@open-pencil/scene-graph/behaviours'
import { findComponentPropertyTargets } from '@open-pencil/scene-graph/components'
import { isIconModified, isNamedIcon, readIcon } from '@open-pencil/scene-graph/icons'
import { instanceMainComponent } from '@open-pencil/scene-graph/instances'
import { appendAll } from '@open-pencil/std/arrays'

import { drawsAsMain } from './drawn'
import type { ComponentModel, ComponentNode } from './model'

/** A prop a reference sets on the component it uses: a variant or text value, or a flag. */
export interface ReferenceProp {
  name: string
  value: string | boolean
}

/**
 * Another generated component used where the design places an instance of it, with the values
 * the instance shows. Its own layers are the component's, so they are not drawn here.
 */
export interface ComponentReference {
  type: 'reference'
  /** The layer it draws, which code links back to. */
  layerId?: string
  /** The component's identifier and file name. */
  component: string
  /** The class the parent's state styles place it by. */
  className: string
  props: ReferenceProp[]
  /** The two-way value the instance is drawn with, when it is on. */
  model: string | null
  /** The behaviour part it is, such as the button an overlay's trigger goes on. */
  part?: string
  /** What it passes for each instance-swap property it swaps: the swapped-in layers. */
  swaps?: SwapContent<ComponentNode>[]
}

/** The content a reference passes for one instance-swap property, as the layers draw it. */
export interface SwapContent<Node> {
  /** The component's prop for the property. */
  name: string
  content: Node[]
}

/** An icon from a set, drawn by the framework's Iconify component. */
export interface IconReference {
  type: 'icon'
  /** The layer it draws, which code links back to. */
  layerId?: string
  /** `prefix:name`. */
  icon: string
  className: string
}

/**
 * How a parent places a layer, as opposed to how the layer looks. A component used in place of
 * a layer keeps its own look and state styles; the parent only places it.
 */
const PLACEMENT =
  /^(position|inset|left|top|right|bottom|(min-|max-)?(width|height)|margin(-.+)?|flex(-(grow|shrink|basis))?|align-self|justify-self|order|grid-(area|column|row)(-.+)?|transform(-origin)?|rotate|translate|scale|z-index)$/

/** Whether a declaration places a layer rather than drawing it. */
export const isPlacement = (property: string) => PLACEMENT.test(property)

/** Whether a declaration hides or shows a layer by state, which the parent decides too. */
const isVisibility = (property: string, value: string) =>
  property === 'display' && (value === 'none' || value === 'revert')

/** Keeps only where the parent places a layer, and whether a state shows it. */
export function placementOnly(element: StateElement): void {
  const placement = (style: DesignStyleDeclaration): DesignStyleDeclaration =>
    Object.fromEntries(
      Object.entries(style).filter(
        ([property, value]) => isPlacement(property) || isVisibility(property, value)
      )
    )
  element.base = placement(element.base)
  element.rules = element.rules
    .map((rule) => ({ ...rule, style: placement(rule.style) }))
    .filter((rule) => !isEmptyObject(rule.style))
}

/** Generated components by the id of the set they come from, which instances refer to. */
export type ComponentReferences = ReadonlyMap<string, ComponentModel>

/** The set a component belongs to, or the component itself when it stands alone. */
export function ownerId(graph: SceneGraph, component: SceneNode): string {
  const parent = component.parentId ? graph.getNode(component.parentId) : undefined
  return parent?.type === 'COMPONENT_SET' ? parent.id : component.id
}

/**
 * The words an instance shows for a text property: an assignment that overrides the default,
 * else what its bound text layer reads, which a direct edit changes, else the assignment.
 */
export function shownText(
  graph: SceneGraph,
  instance: SceneNode,
  propertyId: string
): string | undefined {
  const assigned = instance.componentPropertyAssignments[propertyId]
  const main = instanceMainComponent(graph, instance)
  const owner = main && behaviourOwner(graph, main)
  const definition = owner?.componentPropertyDefinitions.find((item) => item.id === propertyId)
  if (typeof assigned === 'string' && assigned !== definition?.defaultValue) return assigned
  const target = findComponentPropertyTargets(graph, instance, propertyId).find(
    (item) => item.field === 'TEXT' && item.node.type === 'TEXT'
  )
  return target?.node.text ?? (typeof assigned === 'string' ? assigned : undefined)
}

/** `disabled` and `invalid`, set where the instance shows the state property's value for them. */
function drawnFlags(component: ComponentModel, values: Record<string, string>): ReferenceProp[] {
  const states = component.args.states
  if (!states) return []
  return FLAGS.filter((flag) => {
    const value = states[flag]
    return value !== undefined && values[states.property] === value
  }).map((flag) => ({ name: flag, value: true }))
}

/**
 * What `instance` sets on `component`: the values it is drawn with that differ from defaults,
 * and whether it is drawn on: its model, or for a group's item the value that marks it chosen.
 */
export function referenceValues(
  graph: SceneGraph,
  instance: SceneNode,
  component: ComponentModel
): Pick<ComponentReference, 'props' | 'model'> {
  const values = instanceMainComponent(graph, instance)?.componentPropertyValues ?? {}
  const props: ReferenceProp[] = []
  let model: string | null = null
  for (const [property, arg] of component.args.booleans) {
    if (values[property] !== arg.on) continue
    const on = arg.name === component.model || (component.valueProp && !isFlag(arg.name))
    if (on) model = arg.name
    else props.push({ name: arg.name, value: true })
  }
  // A set may draw a flag both as a boolean and as a state value; the prop is set once.
  const flags = drawnFlags(component, values)
  appendAll(
    props,
    flags.filter((flag) => !props.some((prop) => prop.name === flag.name))
  )
  for (const prop of component.props) {
    const value = values[prop.property]
    if (Object.hasOwn(values, prop.property) && value !== prop.default)
      props.push({ name: prop.name, value })
  }
  for (const text of component.texts) {
    const value = shownText(graph, instance, text.id)
    if (value !== undefined && value !== text.default) props.push({ name: text.name, value })
  }
  for (const prop of component.booleans) {
    const assignments = instance.componentPropertyAssignments
    const value = Object.hasOwn(assignments, prop.id)
      ? assignments[prop.id] === 'true'
      : prop.default
    if (value !== prop.default) props.push({ name: prop.name, value })
  }
  return { props, model }
}

/** A used layer, before the parent's class name for it is known and its content is built. */
export type UsedLayer =
  | (Omit<ComponentReference, 'className' | 'swaps'> & { swaps?: SwapContent<StateNode>[] })
  | Omit<IconReference, 'className'>

/** The layer of `variantId` an element draws, found by the path every variant shares. */
const layerAt = (graph: SceneGraph, variantId: string, element: StateElement) =>
  findLayerByPath(graph, variantId, elementPath(element))

/**
 * The element below `element` that draws the target layer in `variantId`, if any: the one at
 * its path drawn as it is, since layers drawn differently at one path are separate elements.
 */
function elementOf(
  graph: SceneGraph,
  variantId: string,
  element: StateElement,
  target: { layerId: string; kind: string | undefined }
): StateElement | undefined {
  for (const child of element.children) {
    if (child.type !== 'element') continue
    if (child.kind === target.kind && layerAt(graph, variantId, child)?.id === target.layerId)
      return child
    const found = elementOf(graph, variantId, child, target)
    if (found) return found
  }
  return undefined
}

/** The layers `instance` shows for a swap property, each with whether it swaps the component. */
function swapTargets(graph: SceneGraph, instance: SceneNode, propertyId: string) {
  return findComponentPropertyTargets(graph, instance, propertyId)
    .filter((item) => item.field === 'INSTANCE_SWAP' && item.node.type === 'INSTANCE')
    .map((item) => ({
      layerId: item.node.id,
      kind: layerKind(graph, item.node),
      swapped:
        instanceMainComponent(graph, item.node)?.id !==
        instanceMainComponent(graph, item.source)?.id
    }))
}

/**
 * The content an instance passes for each instance-swap property of `owner` that some variant
 * drawing it swaps to another component: the layer each such variant shows for the property,
 * whole, swapped or not, each already shown only in the variants that draw it. Null when a swap
 * has no slot to pass it through, such as one bound to a behaviour's part, or binds several
 * layers, which one value would fill alike, so the instance draws its own layers.
 */
function swappedContent(
  graph: SceneGraph,
  owner: SceneNode,
  drawn: { variantIds: readonly string[]; element: StateElement },
  component: ComponentModel
): SwapContent<StateNode>[] | null {
  const slots = new Map(component.slots.map((slot) => [slot.id, slot.name]))
  const instances = drawn.variantIds.flatMap((variantId) => {
    const node = layerAt(graph, variantId, drawn.element)
    return node?.type === 'INSTANCE' ? [{ variantId, node }] : []
  })
  const passed: SwapContent<StateNode>[] = []
  for (const definition of behaviourProperties(graph, owner)) {
    if (definition.type !== 'INSTANCE_SWAP') continue
    const targets = instances.map(({ variantId, node }) => ({
      variantId,
      targets: swapTargets(graph, node, definition.id)
    }))
    // Content goes to every layer the property swaps, so one value cannot stand for several.
    if (targets.some((variant) => variant.targets.length > 1)) return null
    const shown = targets.flatMap(({ variantId, targets: found }) =>
      found.map((target) => ({
        ...target,
        element: elementOf(graph, variantId, drawn.element, target)
      }))
    )
    if (!shown.some((target) => target.swapped)) continue
    const name = slots.get(definition.id)
    const content = uniq(compact(shown.map((target) => target.element)))
    if (!name || content.length === 0) return null
    passed.push({ name, content })
  }
  return passed
}

/**
 * What the layer at `element` uses in place of drawing itself, if anything, read from the first
 * variant that draws it as that element: the rest state, or the one that shows it, such as open
 * content.
 */
function usedLayer(
  graph: SceneGraph,
  variantIds: readonly string[],
  element: StateElement,
  references: ComponentReferences
): UsedLayer | null {
  // The variant's layer at that path drawn as this element is: a frame, or that instance or icon.
  const node = variantIds
    .map((variantId) => layerAt(graph, variantId, element))
    .find((found) => found !== undefined && layerKind(graph, found) === element.kind)
  if (!node) return null
  const main = node.type === 'INSTANCE' ? instanceMainComponent(graph, node) : undefined
  // An instance changed beyond its properties draws its own layers, which the component's
  // props could not reproduce.
  const owner = main && graph.getNode(ownerId(graph, main))
  const component =
    main && owner && drawsAsMain(graph, node, main) ? references.get(owner.id) : undefined
  const swaps =
    owner && component ? swappedContent(graph, owner, { variantIds, element }, component) : null
  if (component && swaps) {
    const reference: UsedLayer = {
      type: 'reference',
      component: component.name,
      ...referenceValues(graph, node, component)
    }
    if (swaps.length > 0) reference.swaps = swaps
    return reference
  }
  const icon = readIcon(node)
  return icon && isNamedIcon(icon) && !isIconModified(graph, node)
    ? { type: 'icon', icon: icon.name }
    : null
}

/**
 * The layers of a set's merged markup that are used rather than drawn: instances of other
 * generated components, and icons from a set, read from the variants in order, the rest state
 * first. Their own layers are dropped from the markup and the styles, which belong to the
 * component or the icon.
 */
export function referencedLayers(
  graph: SceneGraph,
  root: StateElement,
  variantIds: readonly string[],
  references: ComponentReferences,
  /** Layers already used otherwise, such as a group's items. */
  taken: ReadonlyMap<StateElement, unknown> = new Map(),
  /** Layers drawn as themselves, such as a behaviour's parts, whose own layers may still be used. */
  own: ReadonlySet<StateElement> = new Set()
): Map<StateElement, UsedLayer> {
  const used = new Map<StateElement, UsedLayer>()
  const visit = (element: StateElement) => {
    for (const child of element.children) {
      if (child.type !== 'element' || taken.has(child)) continue
      const layer = own.has(child) ? null : usedLayer(graph, variantIds, child, references)
      if (!layer) {
        visit(child)
        continue
      }
      used.set(child, layer)
      // What a reference passes stays below it, so its layers keep their classes and styles.
      child.children =
        layer.type === 'reference' ? (layer.swaps ?? []).flatMap((swap) => swap.content) : []
      if (layer.type === 'reference') placementOnly(child)
    }
  }
  visit(root)
  return used
}

/** The components a tree's references draw, swapped-in content included, each as often as used. */
export function referencedComponents(node: ComponentNode): string[] {
  if (node.type === 'reference') {
    const swapped = (node.swaps ?? []).flatMap((swap) => swap.content)
    return [node.component, ...swapped.flatMap(referencedComponents)]
  }
  return node.type === 'element' ? node.children.flatMap(referencedComponents) : []
}
