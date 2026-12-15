import type { SceneGraph } from '../graph'
import { readPluginData, withPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import { slotPropertyId } from '../slots/frames'
import type { SceneNode } from '../types'
import { listingPart, type BehaviourKind, type ListingPart } from './kinds'
import { findLayerByPath, layerPath } from './layers'
import { behaviourOwner, partBinding, readBehaviour } from './model'
import type { Behaviour } from './schema'

/** What a child of a menu's or a select's listing is marked as, or undefined for an item. */
export function readListingPart(node: Pick<SceneNode, 'pluginData'>): ListingPart | undefined {
  return readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.listingPart)
}

/** The layer's plugin data marking it as a listing part, or as an item again when undefined. */
export function withListingPart(
  node: Pick<SceneNode, 'pluginData'>,
  part: ListingPart | undefined
): SceneNode['pluginData'] {
  return withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.listingPart, part)
}

/** A layer of a listing: an item, or a group, label, or separator, and the group it is in. */
export interface ListingEntry {
  node: SceneNode
  part: ListingPart | 'item'
  /** The group the layer is a child of, if any. */
  group?: SceneNode
}

/**
 * The layers a menu's or a select's listing holds, in order: each child of the listing frame,
 * and each child of a group right after the group. A layer marked as none of the listing parts
 * is an item, as every child was before listings had parts.
 */
export function listingEntries(graph: SceneGraph, listId: string): ListingEntry[] {
  const visit = (parentId: string, group?: SceneNode): ListingEntry[] =>
    graph.getChildren(parentId).flatMap((node) => {
      const part = readListingPart(node) ?? 'item'
      const entry: ListingEntry = group ? { node, part, group } : { node, part }
      return part === 'group' ? [entry, ...visit(node.id, node)] : [entry]
    })
  return visit(listId)
}

/** Where a layer of a main component sits in a menu's or a select's listing. */
export interface ListingPlace {
  /** The component or component set that keeps the behaviour. */
  owner: SceneNode
  kind: BehaviourKind
  /** The slot frame whose children the control lists. */
  list: SceneNode
  /** What the layer is marked as, or an item. */
  part: ListingPart | 'item'
}

/** The slot frame a component's menu or select lists the children of, and its part. */
export interface ListingFrame {
  /** The behaviour part the frame is bound to: a menu's content, or a select's viewport. */
  part: string
  frame: SceneNode
}

/**
 * The slot frame a component (a variant, for a set) lists as its menu's or select's entries
 * under `behaviour`: the innermost bound listing part's. Undefined for a kind without a listing
 * and for one whose listing part is not bound to a slot of the component.
 */
export function listingFrame(
  graph: SceneGraph,
  component: SceneNode,
  behaviour: Behaviour
): ListingFrame | undefined {
  // A select's viewport is a slot inside its content slot, so the walk enters slots.
  const slotFrames = (parentId: string): SceneNode[] =>
    graph
      .getChildren(parentId)
      .flatMap((child) =>
        child.type === 'INSTANCE'
          ? []
          : [...(slotPropertyId(child) ? [child] : []), ...slotFrames(child.id)]
      )
  const frames = slotFrames(component.id)
  const frameOf = (partId: string) => {
    const propertyId = partBinding(behaviour, partId)
    return propertyId ? frames.find((frame) => slotPropertyId(frame) === propertyId) : undefined
  }
  const part = listingPart(behaviour.kind, (partId) => !!frameOf(partId))
  const frame = part && frameOf(part.id)
  return part && frame ? { part: part.id, frame } : undefined
}

/**
 * The listing a layer of a main component is an entry of: a child of the slot its menu or
 * select lists, or of a group there. Undefined for any other layer, and for a layer of an
 * instance, whose marks come from its component.
 */
export function listingPlace(graph: SceneGraph, node: SceneNode): ListingPlace | undefined {
  if (!node.parentId) return undefined
  // An item may itself be an instance, so the walk starts at its parent.
  const component = graph.closest(
    node.parentId,
    (each) => each.type === 'COMPONENT' || each.type === 'INSTANCE'
  )
  if (component?.type !== 'COMPONENT') return undefined
  const owner = behaviourOwner(graph, component)
  const behaviour = owner && readBehaviour(owner)
  if (!owner || !behaviour) return undefined
  const list = listingFrame(graph, component, behaviour)?.frame
  if (!list) return undefined
  // Groups hold entries too, so the listing is the first ancestor that is not a group.
  const container = graph.closest(
    node.parentId,
    (each) => each.id === list.id || readListingPart(each) !== 'group'
  )
  if (container?.id !== list.id) return undefined
  return { owner, kind: behaviour.kind, list, part: readListingPart(node) ?? 'item' }
}

/**
 * The layer and the layers at its path in the other variants of its component set. Preview lists
 * a menu's entries from the variant an instance shows when closed, and the open one draws them,
 * so an entry is marked alike in every variant.
 */
export function listingTwins(graph: SceneGraph, node: SceneNode): SceneNode[] {
  const variant = node.parentId
    ? graph.closest(node.parentId, (each) => each.type === 'COMPONENT')
    : undefined
  const set = variant?.parentId ? graph.getNode(variant.parentId) : undefined
  if (!variant || set?.type !== 'COMPONENT_SET') return [node]
  const path = layerPath(graph, variant.id, node.id)
  return graph.getChildren(set.id).flatMap((other) => {
    const twin = other.id === variant.id ? node : findLayerByPath(graph, other.id, path)
    return twin ? [twin] : []
  })
}

/** The label that names a group: its first child marked as a label, if any. */
export function groupLabel(graph: SceneGraph, groupId: string): SceneNode | undefined {
  return graph.getChildren(groupId).find((child) => readListingPart(child) === 'label')
}
