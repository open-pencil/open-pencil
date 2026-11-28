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
  behaviourSpecSchema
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
  /** The `data-op-behaviour` text it was given, which every variant must repeat. */
  written: string | undefined
  /** The instances that are its items, when it is a group, such as a radio group's radios. */
  items: SceneNode[]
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

function readSpec(type: string, written: string | undefined): Spec {
  if (written === undefined) return {}
  const parsed = v.safeParse(markedSpecSchema, written)
  if (!parsed.success)
    throw new Error(`The behaviour of <${type}> is not a behaviour: ${v.summarize(parsed.issues)}`)
  return parsed.output
}

function namespaceOf(type: string): string {
  return type.slice(0, type.indexOf('.'))
}

type Marked = ReturnType<typeof rekaMarked>[number]

/** The controls the marked roots make, by the component or set that keeps each behaviour. */
function markedControls(graph: SceneGraph, marked: readonly Marked[]): Map<string, MarkedControl> {
  const controls = new Map<string, MarkedControl>()
  for (const { node, element, type } of marked) {
    const role = rekaRole(type)
    if (!role) throw new Error(`<${type}> is no Reka UI element`)
    // An instance of a control is an item of the group it is in, which the next pass finds.
    if (role.role !== 'root' || node.type === 'INSTANCE') continue
    const owner = behaviourOwner(graph, node)
    if (!owner) throw new Error(`<${type}> must be marked as a component too`)
    const written = element.attrs[COMPONENT_ATTRIBUTES.behaviour]
    const known = controls.get(owner.id)
    if (known && (known.scope.kind !== role.kind || known.written !== written)) {
      throw new Error(`The variants of ${owner.name} mark different controls or bindings`)
    }
    if (known) continue
    controls.set(owner.id, {
      namespace: namespaceOf(type),
      scope: createScope(role.kind, owner.id),
      spec: readSpec(type, written),
      written,
      items: []
    })
  }
  return controls
}

/** The control a marked layer is inside, which must be one of `type`'s namespace. */
function controlOf(
  graph: SceneGraph,
  controls: ReadonlyMap<string, MarkedControl>,
  node: SceneNode,
  type: string
): MarkedControl {
  const owner = slotOwner(graph, node)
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

/** Collects each instance of a control as an item of the group control it is in. */
function collectItem(
  graph: SceneGraph,
  controls: ReadonlyMap<string, MarkedControl>,
  { node, type }: Marked
): void {
  if (node.type !== 'INSTANCE' || rekaRole(type)?.role !== 'root') return
  const control = controlOf(graph, controls, node, type)
  if (!itemsPart(control)) throw new Error(`<${type}> is no item of a group control`)
  control.items.push(node)
}

/** The layout a container takes from the root whose items it holds, stacked as they were. */
function stackedAs(root: SceneNode): Partial<SceneNode> {
  const grid = root.layoutMode === 'GRID'
  return {
    layoutMode: grid || root.layoutMode === 'NONE' ? 'VERTICAL' : root.layoutMode,
    itemSpacing: grid ? root.gridRowGap : root.itemSpacing,
    primaryAxisAlign: grid ? 'MIN' : root.primaryAxisAlign,
    counterAxisAlign: grid ? 'MIN' : root.counterAxisAlign,
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG',
    fills: []
  }
}

/**
 * Gives a group control's items the slot its contract holds them in: a frame of their own in
 * their parent, where they were, laid out as the parent stacked them, as Design JSX wraps a
 * group's items written directly under its root.
 */
function holdItems(graph: SceneGraph, control: MarkedControl): void {
  const part = itemsPart(control)
  const first = control.items.at(0)
  const parentId = first?.parentId
  if (!part || !first || !parentId || control.scope.slots.has(part)) return
  if (control.items.some((item) => item.parentId !== parentId)) {
    throw new Error(`The items of a ${control.scope.kind} must be side by side in it`)
  }
  const parent = graph.getNode(parentId)
  if (!parent) return
  const index = parent.childIds.indexOf(first.id)
  const container = graph.createNode('FRAME', parentId, {
    ...stackedAs(parent),
    name: part.charAt(0).toUpperCase() + part.slice(1),
    x: first.x,
    y: first.y
  })
  graph.insertChildAt(container.id, parentId, index)
  for (const item of control.items) graph.reparentNode(item.id, container.id)
  bindPart(graph, control.scope, container, part)
}

/** Makes a marked part the slot that draws it in its control, named after it. */
function bindMarkedPart(
  graph: SceneGraph,
  controls: ReadonlyMap<string, MarkedControl>,
  { node, type }: Marked
): void {
  const role = rekaRole(type)
  if (role?.role === 'root' || role?.role === 'frame') return
  const control = controlOf(graph, controls, node, type)
  if (role?.role !== 'part') throw new Error(`<${type}> is not read from HTML yet`)
  if (node.type !== 'FRAME') throw new Error(`<${type}> needs an element with a box`)
  graph.updateNode(node.id, { name: type.slice(type.indexOf('.') + 1) })
  bindPart(graph, control.scope, node, role.part)
}

/**
 * Makes the components the page marks with a Reka UI root behave as that control, as Design JSX
 * does for its Reka elements: the root's component, or the set its variants are in, keeps the
 * behaviour, and each box marked as a part of it becomes the slot that draws that part, named
 * after it. An instance of a control marked inside a group control, such as a radio in a radio
 * group, is one of the group's items. Every variant of a set must mark the same control with the
 * same bindings.
 */
export function applyMarkedBehaviours(graph: SceneGraph, sources: LayerSources): void {
  const marked = rekaMarked(graph, sources)
  const controls = markedControls(graph, marked)
  for (const each of marked) bindMarkedPart(graph, controls, each)
  for (const each of marked) collectItem(graph, controls, each)
  for (const control of controls.values()) holdItems(graph, control)
  for (const { scope, spec } of controls.values()) {
    finishBehaviour(graph, scope, { ...spec, kind: scope.kind })
  }
}
