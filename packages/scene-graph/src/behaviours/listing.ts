import type { SceneGraph } from '../graph'
import { readPluginData, withPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { SceneNode } from '../types'
import type { ListingPart } from './kinds'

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

/** The label that names a group: its first child marked as a label, if any. */
export function groupLabel(graph: SceneGraph, groupId: string): SceneNode | undefined {
  return graph.getChildren(groupId).find((child) => readListingPart(child) === 'label')
}
