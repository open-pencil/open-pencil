import { uniq } from 'es-toolkit'

import type { PluginDataEntry, SceneNode } from '@open-pencil/scene-graph'
import {
  OPEN_PENCIL_PLUGIN_DATA,
  readPluginData,
  withPluginData
} from '@open-pencil/scene-graph/plugin-data'

const { lintIgnores } = OPEN_PENCIL_PLUGIN_DATA

/** The rules a layer ignores, by rule id. */
export function lintIgnoresOf(node: Pick<SceneNode, 'pluginData'>): string[] {
  return readPluginData(node.pluginData, lintIgnores) ?? []
}

/** A layer's plugin data with `ruleIds` ignored or no longer ignored; `null` when unchanged. */
export function pluginDataIgnoring(
  node: Pick<SceneNode, 'pluginData'>,
  ruleIds: readonly string[],
  ignored: boolean
): PluginDataEntry[] | null {
  const current = lintIgnoresOf(node)
  const next = ignored
    ? uniq([...current, ...ruleIds])
    : current.filter((ruleId) => !ruleIds.includes(ruleId))
  if (next.length === current.length) return null
  return withPluginData(node.pluginData, lintIgnores, next.length > 0 ? next : undefined)
}
