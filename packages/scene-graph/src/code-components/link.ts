import { propertyOwner } from '../components/properties'
import type { SceneGraph } from '../graph'
import { readPluginData, withPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { SceneNode } from '../types'
import type { CodeLink } from './schema'

/**
 * The node that keeps a drawn component's code link: a component set for its variants, otherwise
 * the main component itself; none for any other layer.
 */
export function codeLinkOwner(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  if (node.type !== 'COMPONENT' && node.type !== 'COMPONENT_SET') return undefined
  return propertyOwner(graph, node)
}

/** Where a main component's or component set's code is, or null when it does not say. */
export function readCodeLink(owner: Pick<SceneNode, 'pluginData'>): CodeLink | null {
  return readPluginData(owner.pluginData, OPEN_PENCIL_PLUGIN_DATA.codeLink) ?? null
}

/** The owner's plugin data with the code link set, or removed when null. */
export function withCodeLink(
  owner: Pick<SceneNode, 'pluginData'>,
  link: CodeLink | null
): SceneNode['pluginData'] {
  return withPluginData(owner.pluginData, OPEN_PENCIL_PLUGIN_DATA.codeLink, link ?? undefined)
}
