// The plugin data a copy shows: its component layer's entries, with its owner's claims applied.
import { partition, sortBy, uniqBy } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import { OPEN_PENCIL_PLUGIN_ID } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { PluginDataEntry, SceneNode } from '../types'
import {
  overriddenPluginDataEntry,
  pluginDataOverrideField,
  type PluginDataEntryKey
} from './overrides/plugin-data'

const OPEN_PENCIL_KEYS: ReadonlySet<string> = new Set(
  Object.values(OPEN_PENCIL_PLUGIN_DATA).map(({ key }) => key)
)

/**
 * Whether an instance can claim an entry: one a plugin or a script set. What OpenPencil keeps in
 * plugin data repeats or belongs to other fields, which have claims and sync rules of their own.
 */
export function isClaimablePluginData({ pluginId, key }: PluginDataEntryKey): boolean {
  return pluginId !== OPEN_PENCIL_PLUGIN_ID || !OPEN_PENCIL_KEYS.has(key)
}

function withValue(
  entries: readonly PluginDataEntry[],
  { pluginId, key }: PluginDataEntryKey,
  value: string | null
): PluginDataEntry[] {
  const at = entries.findIndex((entry) => entry.pluginId === pluginId && entry.key === key)
  const before = at === -1 ? entries : entries.slice(0, at)
  const after = (at === -1 ? [] : entries.slice(at)).filter(
    (entry) => entry.pluginId !== pluginId || entry.key !== key
  )
  return [...before, ...(value === null ? [] : [{ pluginId, key, value }]), ...after]
}

/** `entries` with the ones `recorded` claims set or removed, each where it was. */
export function claimedPluginData(
  entries: PluginDataEntry[],
  recorded: ReadonlyMap<string, unknown>
): PluginDataEntry[] {
  let shown = entries
  for (const [field, value] of recorded) {
    const entry = overriddenPluginDataEntry(field)
    if (entry) shown = withValue(shown, entry, typeof value === 'string' ? value : null)
  }
  return shown
}

/** The override fields of the entries an edit from `before` to `after` sets, changes, or removes. */
export function changedPluginDataFields(
  before: readonly PluginDataEntry[],
  after: readonly PluginDataEntry[]
): string[] {
  const valuesOf = (entries: readonly PluginDataEntry[], field: string) =>
    entries.filter((entry) => pluginDataOverrideField(entry) === field).map(({ value }) => value)
  return uniqBy([...before, ...after].filter(isClaimablePluginData), pluginDataOverrideField)
    .map(pluginDataOverrideField)
    .filter((field) => !isEqual(valuesOf(before, field), valuesOf(after, field)))
}

/**
 * The plugin data a copy has once it follows `layer` with its owner's claims over it, or undefined
 * when it has that already. OpenPencil's own entries stay as the copy has them
 * (`syncedContentMarks`).
 */
export function followedPluginData(
  copy: SceneNode,
  layer: SceneNode,
  recorded: ReadonlyMap<string, unknown>
): PluginDataEntry[] | undefined {
  const inherited = layer.pluginData.filter(isClaimablePluginData)
  const followed = claimedPluginData(inherited, recorded)
  const [current, own] = partition(copy.pluginData, isClaimablePluginData)
  if (followed.length === 0 && current.length === 0) return undefined
  // An edit moves the entry it sets last, which changes nothing a plugin reads. Entries with the
  // same key keep their order, since a plugin reads the first.
  const ordered = (entries: PluginDataEntry[]) => sortBy(entries, ['pluginId', 'key'])
  if (isEqual(ordered(current), ordered(followed))) return undefined
  return [...followed, ...own]
}
