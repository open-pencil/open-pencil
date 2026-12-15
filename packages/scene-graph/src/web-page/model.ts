import { readPluginData, withPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { SceneNode } from '../types'
import type { WebPage } from './schema'

/** The web page a frame shows, or null when it is not one or its data is unreadable. */
export function readWebPage(node: SceneNode): WebPage | null {
  return readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.webPage) ?? null
}

/** The node's plugin data with the web page set, or removed when null. */
export function withWebPage(node: SceneNode, page: WebPage | null): SceneNode['pluginData'] {
  return withPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.webPage, page ?? undefined)
}
