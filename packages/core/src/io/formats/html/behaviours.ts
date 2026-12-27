import { groupBy, isEqual } from 'es-toolkit'
import * as v from 'valibot'

import {
  bindPart,
  createScope,
  finishBehaviour,
  rekaRole,
  type RekaScope
} from '@open-pencil/design-jsx'
import type { DesignElement } from '@open-pencil/dom-css'
import { COMPONENT_ATTRIBUTES, type LayerSources } from '@open-pencil/dom-css/scene-graph'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  behaviourContract,
  behaviourOwner,
  behaviourSpecSchema,
  readListingPart,
  withListingPart
} from '@open-pencil/scene-graph/behaviours'
import { slotOwner } from '@open-pencil/scene-graph/slots'

/** `data-op-behaviour`: a behaviour spec without its kind, which the root's mark gives. */
const markedSpecSchema = v.pipe(v.string(), v.parseJson(), v.omit(behaviourSpecSchema, ['kind']))

type Spec = v.InferOutput<typeof markedSpecSchema>

/** A control the page marks: the Reka namespace of its root, what it binds, and its parts. */
interface MarkedControl {
  namespace: string
  scope: RekaScope
  spec: Spec
  /** The instances that are its items, when it is a group, such as a radio group's radios. */
  items: SceneNode[]
}

/**
 * The controls the page marks, by the component or set that keeps each behaviour, and the
 * components whose roots it marks without opting them in with `data-op-behaviour`, whose marks
 * only name what they are.
 */
interface MarkedControls {
  controls: Map<string, MarkedControl>
  passive: Set<string>
}

/** Each layer the page marks with a Reka element, once: a text layer shares its box's element. */
function rekaMarked(graph: SceneGraph, sources: LayerSources) {
  const found: { node: SceneNode; element: DesignElement; type: string }[] = []
  for (const [nodeId, element] of sources) {
    const type = element.attrs[COMPONENT_ATTRIBUTES.reka]?.trim()
    const node = type ? graph.getNode(nodeId) : undefined
    const parent = node?.parentId ? sources.get(node.parentId) : undefined
    if (type && node && parent !== element) found.push({ node, element, type })
  }
  return found
}

function readSpec(type: string, written: string): Spec {
  const parsed = v.safeParse(markedSpecSchema, written)
  if (!parsed.success)
    throw new Error(`The behaviour of <${type}> is not a behaviour: ${v.summarize(parsed.issues)}`)
  return parsed.output
}

function namespaceOf(type: string): string {
  return type.slice(0, type.indexOf('.'))
}

type Marked = ReturnType<typeof rekaMarked>[number]

/** Whether an element is marked as an instance, which the instance it becomes replaces. */
function isInstance(element: DesignElement | undefined): boolean {
  if (!element) return false
  const { attrs } = element
  return (
    Object.hasOwn(attrs, COMPONENT_ATTRIBUTES.instance) &&
    !Object.hasOwn(attrs, COMPONENT_ATTRIBUTES.component)
  )
}

/** Whether a layer is, or is inside, one the page marks as an instance. */
function insideInstance(graph: SceneGraph, sources: LayerSources, node: SceneNode): boolean {
  for (let layer: SceneNode | undefined = node; layer;) {
    if (isInstance(sources.get(layer.id))) return true
    layer = layer.parentId ? graph.getNode(layer.parentId) : undefined
  }
  return false
}

/**
 * Refuses a set some of whose variants mark the control's root and some not, or some opt it in
 * with a behaviour and some not; a set marked as the root itself holds no root marks below it.
 */
function requireEveryVariant(graph: SceneGraph, { controls, passive }: MarkedControls) {
  const roots = new Map<string, number>()
  return {
    count(owner: SceneNode, node: SceneNode) {
      if (node !== owner) roots.set(owner.id, (roots.get(owner.id) ?? 0) + 1)
    },
    check() {
      for (const [ownerId, count] of roots) {
        const owner = graph.getNode(ownerId)
        const both = controls.has(ownerId) && passive.has(ownerId)
        if (owner && (both || count !== graph.getChildren(ownerId).length))
          throw new Error(`The variants of ${owner.name} mark different controls or bindings`)
      }
    }
  }
}

/** The controls the marked roots of components make, as `MarkedControls` says. */
function markedControls(graph: SceneGraph, marked: readonly Marked[]): MarkedControls {
  const controls = new Map<string, MarkedControl>()
  const passive = new Set<string>()
  const variants = requireEveryVariant(graph, { controls, passive })
  for (const { node, element, type } of marked) {
    const role = rekaRole(type)
    if (!role) throw new Error(`<${type}> is no Reka UI element`)
    // An element marked as an instance becomes one, an item of the group it is in.
    if (role.role !== 'root' || isInstance(element)) continue
    const owner = behaviourOwner(graph, node)
    if (!owner) throw new Error(`<${type}> must be marked as a component too`)
    variants.count(owner, node)
    if (!Object.hasOwn(element.attrs, COMPONENT_ATTRIBUTES.behaviour)) {
      passive.add(owner.id)
      continue
    }
    const spec = readSpec(type, element.attrs[COMPONENT_ATTRIBUTES.behaviour])
    const known = controls.get(owner.id)
    if (known && (known.scope.kind !== role.kind || !isEqual(known.spec, spec))) {
      throw new Error(`The variants of ${owner.name} mark different controls or bindings`)
    }
    if (known) continue
    controls.set(owner.id, {
      namespace: namespaceOf(type),
      scope: createScope(role.kind, owner.id),
      spec,
      items: []
    })
  }
  variants.check()
  return { controls, passive }
}

/**
 * The control a marked layer is inside, which must be one of `type`'s namespace; none when the
 * page marks that component's root without opting it in.
 */
function controlOf(
  graph: SceneGraph,
  { controls, passive }: MarkedControls,
  node: SceneNode,
  type: string
): MarkedControl | undefined {
  const owner = slotOwner(graph, node)
  if (owner && passive.has(owner.id)) return undefined
  const control = owner ? controls.get(owner.id) : undefined
  if (!control || control.namespace !== namespaceOf(type)) {
    throw new Error(`<${type}> must be inside a component marked ${namespaceOf(type)}.Root`)
  }
  return control
}

/** The part of a group control that holds its items, such as a radio group's radios. */
function itemsPart(control: MarkedControl): string | undefined {
  return behaviourContract(control.scope.kind).parts.find((part) => part.items)?.id
}

/**
 * Collects each instance of a control as an item of the group control it is in, one whose items
 * are of its namespace, such as a radio in a radio group; an instance anywhere else, such as a
 * switch on the page or in a card, is just an instance.
 */
function collectItem(graph: SceneGraph, { controls }: MarkedControls, { node, type }: Marked) {
  if (node.type !== 'INSTANCE' || rekaRole(type)?.role !== 'root') return
  const owner = slotOwner(graph, node)
  const control = owner ? controls.get(owner.id) : undefined
  if (control?.namespace === namespaceOf(type) && itemsPart(control)) control.items.push(node)
}

/** Whether a layer is the slot that draws `part` of its control already, as a tab list is. */
function holdsPart(control: MarkedControl, layer: SceneNode | undefined, part: string): boolean {
  const id = control.scope.slots.get(part)
  return (
    id !== undefined &&
    layer?.componentPropertyReferences.some(
      ({ propertyId, field }) => field === 'SLOT_CONTENT' && propertyId === id
    ) === true
  )
}

/** The layout a container takes from the root whose items it holds, as the root laid them out. */
function laidOutAs(root: SceneNode): Partial<SceneNode> {
  const own: Partial<SceneNode> = { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG', fills: [] }
  // A grid keeps its tracks, and its items the cells they are in.
  if (root.layoutMode === 'GRID') {
    return {
      ...own,
      layoutMode: 'GRID',
      gridTemplateColumns: structuredClone(root.gridTemplateColumns),
      gridTemplateRows: structuredClone(root.gridTemplateRows),
      gridColumnGap: root.gridColumnGap,
      gridRowGap: root.gridRowGap
    }
  }
  return {
    ...own,
    layoutMode: root.layoutMode === 'NONE' ? 'VERTICAL' : root.layoutMode,
    itemSpacing: root.itemSpacing,
    primaryAxisAlign: root.primaryAxisAlign,
    counterAxisAlign: root.counterAxisAlign
  }
}

/** Wraps items that sit side by side in a frame of their own, where they were, as their slot. */
function holdSideBySide(
  graph: SceneGraph,
  control: MarkedControl,
  part: string,
  items: readonly SceneNode[]
): void {
  const [first] = items
  const parent = first.parentId ? graph.getNode(first.parentId) : undefined
  if (!parent) return
  const index = parent.childIds.indexOf(first.id)
  const container = graph.createNode('FRAME', parent.id, {
    ...laidOutAs(parent),
    name: part.charAt(0).toUpperCase() + part.slice(1),
    x: first.x,
    y: first.y
  })
  graph.insertChildAt(container.id, parent.id, index)
  for (const item of items) graph.reparentNode(item.id, container.id)
  bindPart(graph, control.scope, container, part)
}

/**
 * Gives a group control's items the slot its contract holds them in: in each variant, a frame of
 * their own in their parent, where they were, laid out as the parent laid them out, as Design JSX
 * wraps a group's items written directly under its root.
 */
function holdItems(graph: SceneGraph, control: MarkedControl): void {
  const part = itemsPart(control)
  if (part) holdInSlot(graph, control, part, control.items, 'items')
}

/**
 * Holds layers of a control that sit side by side, in each variant, in the slot that draws
 * `part`: a frame of their own where they were, unless the page marked the one they are in as
 * that part, as a tab list holds its tabs.
 */
function holdInSlot(
  graph: SceneGraph,
  control: MarkedControl,
  part: string,
  layers: readonly SceneNode[],
  what: string
): void {
  const byVariant = groupBy(layers, (layer) => slotOwnerVariant(graph, layer) ?? '')
  for (const held of Object.values(byVariant)) {
    const parents = new Set(held.map((layer) => layer.parentId))
    if (parents.size > 1) {
      throw new Error(`The ${what} of a ${control.scope.kind} must be side by side in it`)
    }
    const [parentId] = parents
    if (holdsPart(control, parentId ? graph.getNode(parentId) : undefined, part)) continue
    holdSideBySide(graph, control, part, held)
  }
}

/** A component, or the variants of a set. */
function variantsOf(graph: SceneGraph, ownerId: string): string[] {
  const owner = graph.getNode(ownerId)
  if (owner?.type !== 'COMPONENT_SET') return [ownerId]
  return graph.getChildren(ownerId).map(({ id }) => id)
}

/** The component a layer is inside, a set's variant for one in a set. */
function slotOwnerVariant(graph: SceneGraph, node: SceneNode): string | undefined {
  for (let layer = node.parentId ? graph.getNode(node.parentId) : undefined; layer;) {
    if (layer.type === 'COMPONENT') return layer.id
    layer = layer.parentId ? graph.getNode(layer.parentId) : undefined
  }
  return undefined
}

/** The part a Reka element type names: `Thumb` for `Switch.Thumb`. */
const partName = (type: string) => type.slice(type.indexOf('.') + 1)

/** Makes a marked part the slot that draws it in its control, named after it. */
function bindMarkedPart(
  graph: SceneGraph,
  sources: LayerSources,
  marks: MarkedControls,
  { node, type }: Marked
): void {
  const role = rekaRole(type)
  if (role?.role === 'root' || role?.role === 'repeat') return
  // A part of an element the page marks as an instance is the instance's component's.
  if (insideInstance(graph, sources, node)) return
  const control = controlOf(graph, marks, node, type)
  if (!control) return
  // A menu's group, label, or separator is marked on its layer, a box or the text it reads.
  if (role?.role === 'listing') {
    graph.updateNode(node.id, {
      name: partName(type),
      pluginData: withListingPart(node, role.part)
    })
    return
  }
  if (role?.role !== 'part') throw new Error(`<${type}> is not read from HTML yet`)
  if (node.type !== 'FRAME') throw new Error(`<${type}> needs an element with a box`)
  graph.updateNode(node.id, { name: partName(type) })
  bindPart(graph, control.scope, node, role.part)
}

/** Whether a layer is in a group of a menu's or a select's listing, as its items may be. */
function inListingGroup(graph: SceneGraph, node: SceneNode): boolean {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  return !!parent && readListingPart(parent) === 'group'
}

/**
 * Holds each control's repeated parts, such as a tab's panels, in the slot of the part that
 * repeats them, once the parts are bound: a trigger the page puts in its tab list is in it
 * already, and panels written side by side under the root get a frame of their own. A menu's or
 * a select's labels, separators, and groups go with its items, in the page's order.
 */
function holdRepeatedParts(
  graph: SceneGraph,
  sources: LayerSources,
  marks: MarkedControls,
  marked: readonly Marked[]
): void {
  const repeated = new Map<MarkedControl, Map<string, SceneNode[]>>()
  for (const { node, type } of marked) {
    const role = rekaRole(type)
    const listed = role?.role === 'repeat' || role?.role === 'listing'
    if (!listed || insideInstance(graph, sources, node)) continue
    const control = controlOf(graph, marks, node, type)
    if (!control) continue
    // A repeated part is a box; a menu's label, separator, or group, which `bindMarkedPart`
    // named and marked, may be the text it reads.
    if (role.role === 'repeat') {
      if (node.type !== 'FRAME') throw new Error(`<${type}> needs an element with a box`)
      graph.updateNode(node.id, { name: partName(type) })
    }
    // A layer in a menu's group stays in it; the group is among the slot's items.
    if (inListingGroup(graph, node)) continue
    const byPart = repeated.get(control) ?? new Map<string, SceneNode[]>()
    byPart.set(role.container, [...(byPart.get(role.container) ?? []), node])
    repeated.set(control, byPart)
  }
  for (const [control, byPart] of repeated) {
    for (const [part, layers] of byPart) holdInSlot(graph, control, part, layers, part)
  }
}

/**
 * Makes the components the page marks with a Reka UI root and opts in with `data-op-behaviour`
 * behave as that control, as Design JSX does for its Reka elements: the root's component, or the
 * set its variants are in, keeps the behaviour, and each box marked as a part of it becomes the
 * slot that draws that part, named after it. Every variant of a set must mark the same control
 * with the same bindings. `createInstances` makes the page's instances once the parts they copy
 * are bound; an instance of a control marked inside a group control, such as a radio in a radio
 * group, is then one of the group's items.
 */
export function applyMarkedBehaviours(
  graph: SceneGraph,
  sources: LayerSources,
  createInstances: () => void
): void {
  const components = rekaMarked(graph, sources)
  const marks = markedControls(graph, components)
  for (const each of components) bindMarkedPart(graph, sources, marks, each)
  holdRepeatedParts(graph, sources, marks, components)
  createInstances()
  for (const each of rekaMarked(graph, sources)) collectItem(graph, marks, each)
  for (const control of marks.controls.values()) holdItems(graph, control)
  // The page's instances of a group were made before its items were held, so they take it now.
  const groups = [...marks.controls.values()].filter(({ items }) => items.length > 0)
  graph.syncInstancesTogether(groups.flatMap(({ scope }) => variantsOf(graph, scope.ownerId)))
  for (const { scope, spec } of marks.controls.values()) {
    finishBehaviour(graph, scope, { ...spec, kind: scope.kind })
  }
}
