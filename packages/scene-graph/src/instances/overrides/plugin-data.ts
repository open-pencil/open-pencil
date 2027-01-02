import type { PluginDataEntryKey } from '#scene-graph/plugin-data/field'

import type { InstanceOverrideField } from './index'

const PLUGIN_DATA_OVERRIDE_PREFIX = 'pluginData/'

/**
 * The override field that claims one plugin-data entry of a layer: the value the instance gives
 * it, or null for one it removes. The layer's other entries keep following its component's.
 */
export function pluginDataOverrideField({
  pluginId,
  key
}: PluginDataEntryKey): InstanceOverrideField {
  return `${PLUGIN_DATA_OVERRIDE_PREFIX}${pluginId}/${key}`
}

export function overriddenPluginDataEntry(
  field: InstanceOverrideField
): PluginDataEntryKey | undefined {
  if (!field.startsWith(PLUGIN_DATA_OVERRIDE_PREFIX)) return undefined
  const entry = field.slice(PLUGIN_DATA_OVERRIDE_PREFIX.length)
  // A key can hold slashes, as a shared entry's does; a plugin id or a namespace cannot.
  const separator = entry.indexOf('/')
  return { pluginId: entry.slice(0, separator), key: entry.slice(separator + 1) }
}
