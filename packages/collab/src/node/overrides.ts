// An instance's overrides as a room keeps them: a map of their own with one entry for each field
// of each layer, so peers that override different layers of one instance both keep their edits.
import { writeRecord, type YFields } from '#collab/records'
import * as Y from 'yjs'

import type { SceneNode } from '@open-pencil/scene-graph'
import { instanceFieldSpec } from '@open-pencil/scene-graph/instances'
import {
  deserializeInstanceOverrideState,
  serializeInstanceOverrideState,
  type SerializedInstanceOverrideState
} from '@open-pencil/scene-graph/instances/overrides'

import { readDecorationLengths } from './lengths'

export const OVERRIDES_FIELD = 'instanceOverrides'

/**
 * Between a layer's path and the field an entry overrides. A layer id from another format may hold
 * it, so both are escaped before they are joined: the separator as `%1F`, and `%` as `%25`.
 */
const SEPARATOR = '\u001f'
const ESCAPED = /%(?:25|1F)/g

const escapeKeyPart = (part: string) => part.replaceAll('%', '%25').replaceAll(SEPARATOR, '%1F')
const unescapeKeyPart = (part: string) =>
  part.replaceAll(ESCAPED, (escape) => (escape === '%25' ? '%' : SEPARATOR))
const entryKey = (path: string, field: string) =>
  escapeKeyPart(path) + SEPARATOR + escapeKeyPart(field)

type OverrideState = SceneNode['instanceOverrides']

/** The room entries of `state`, keyed by path and field; the instance's own path is empty. */
function overrideEntries(state: OverrideState): Record<string, unknown> {
  const serialized = serializeInstanceOverrideState(state)
  const entries: Record<string, unknown> = {}
  for (const [field, value] of serialized.self) entries[entryKey('', field)] = value
  for (const [path, fields] of serialized.layers)
    for (const [field, value] of fields) entries[entryKey(path, field)] = value
  return entries
}

/**
 * The overrides a room holds for a layer. Rooms written before entries were shared hold the whole
 * state as one value, which reads as it was written.
 */
export function readOverrides(value: unknown): OverrideState {
  const state = readOverrideState(value)
  for (const fields of [
    state.self,
    ...state.layers.values(),
    ...(state.legacyCopies?.values() ?? [])
  ])
    for (const [field, override] of fields) {
      // A field that copies follow, such as a cell, may have been overridable when it was saved.
      if (instanceFieldSpec(field)?.role === 'followed') fields.delete(field)
      else fields.set(field, readDecorationLengths(field, override))
    }
  return state
}

function readOverrideState(value: unknown): OverrideState {
  if (!(value instanceof Y.Map)) return deserializeInstanceOverrideState(value)
  const self: SerializedInstanceOverrideState['self'] = []
  const layers = new Map<string, SerializedInstanceOverrideState['self']>()
  for (const [key, entry] of value.entries()) {
    const at = key.indexOf(SEPARATOR)
    if (at === -1) continue
    const path = unescapeKeyPart(key.slice(0, at))
    const field: [string, SerializedInstanceOverrideState['self'][number][1]] = [
      unescapeKeyPart(key.slice(at + SEPARATOR.length)),
      entry as SerializedInstanceOverrideState['self'][number][1]
    ]
    if (path === '') self.push(field)
    else layers.set(path, [...(layers.get(path) ?? []), field])
  }
  return deserializeInstanceOverrideState({ self, layers: [...layers] })
}

/**
 * Writes the entries of `node`'s overrides that differ from the room's and removes those it no
 * longer has. An instance holds its map from the start, so peers that override it first write
 * into the same map rather than each into a map of their own, of which one would be lost.
 */
export function writeOverrides(ynode: YFields, node: SceneNode): void {
  const entries = overrideEntries(node.instanceOverrides)
  let overrides = ynode.get(OVERRIDES_FIELD)
  if (!(overrides instanceof Y.Map)) {
    if (Object.keys(entries).length === 0 && node.type !== 'INSTANCE') {
      if (ynode.has(OVERRIDES_FIELD)) ynode.delete(OVERRIDES_FIELD)
      return
    }
    overrides = new Y.Map<unknown>()
    ynode.set(OVERRIDES_FIELD, overrides)
  }
  writeRecord(overrides as Y.Map<unknown>, entries, { drop: true })
}
