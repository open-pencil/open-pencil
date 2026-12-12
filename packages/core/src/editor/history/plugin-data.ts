import { isEqual } from 'es-toolkit'

import type { PluginDataEntry, SceneNode } from '@open-pencil/scene-graph'
import {
  OPEN_PENCIL_PLUGIN_DATA,
  readPluginData,
  withPluginData
} from '@open-pencil/scene-graph/plugin-data'

import { restoredLintIgnores } from '#core/lint/ignores'

import { adoptChanges } from './records'

const { lintIgnores } = OPEN_PENCIL_PLUGIN_DATA

export function lintIgnoresIn(pluginData: readonly PluginDataEntry[] | undefined) {
  return readPluginData(pluginData, lintIgnores) ?? []
}

const entryKey = ({ pluginId, key }: PluginDataEntry) => `${pluginId}\u0000${key}`

export function pluginDataByKey(
  pluginData: readonly PluginDataEntry[]
): Map<string, PluginDataEntry> {
  return new Map(pluginData.map((entry) => [entryKey(entry), entry]))
}

function adoptedEntries(
  baseline: readonly PluginDataEntry[],
  atPause: readonly PluginDataEntry[],
  live: readonly PluginDataEntry[]
): PluginDataEntry[] {
  const adopted = pluginDataByKey(baseline)
  const paused = pluginDataByKey(atPause)
  const now = pluginDataByKey(live)
  for (const key of new Set([...paused.keys(), ...now.keys()])) {
    const othersChanged = !isEqual(paused.get(key), now.get(key))
    const editLeftAlone = isEqual(adopted.get(key), paused.get(key))
    if (!othersChanged || !editLeftAlone) {
      continue
    }
    const entry = now.get(key)
    if (entry) {
      adopted.set(key, entry)
    } else {
      adopted.delete(key)
    }
  }
  return [...adopted.values()]
}

function adoptedPluginData(
  baseline: readonly PluginDataEntry[],
  atPause: readonly PluginDataEntry[],
  live: readonly PluginDataEntry[]
): PluginDataEntry[] {
  const ignores = restoredLintIgnores(
    { live: lintIgnoresIn(baseline), before: lintIgnoresIn(atPause), after: lintIgnoresIn(live) },
    'after'
  )
  const stored = ignores.length > 0 ? ignores : undefined
  return withPluginData(adoptedEntries(baseline, atPause, live), lintIgnores, stored)
}

export function adoptLayerChanges(
  baseline: SceneNode,
  atPause: SceneNode,
  live: SceneNode
): SceneNode {
  const adopted = adoptChanges(baseline, atPause, live)
  const editChangedPluginData = !isEqual(baseline.pluginData, atPause.pluginData)
  if (!editChangedPluginData) {
    return adopted
  }
  const pluginData = adoptedPluginData(baseline.pluginData, atPause.pluginData, live.pluginData)
  return { ...adopted, pluginData }
}
