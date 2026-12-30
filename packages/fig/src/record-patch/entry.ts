import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

import { isActiveRecord } from '../instance-overrides/source-index'

const VARIABLE_TYPES = new Set(['VARIABLE', 'VARIABLE_SET'])

/** A GUID as `session:local`, or undefined when there is none. */
export function guidKey(guid: GUID | undefined): string | undefined {
  return guid ? guidToString(guid) : undefined
}

/**
 * A record as merging sees it: its identity, place and type, with its contents either the bytes
 * the archive holds or a record to encode.
 */
export interface RecordEntry<Value> {
  id: string | undefined
  parent: string | undefined
  type: string | undefined
  /** `REMOVED` marks a deleted record, which readers skip. */
  phase: NodeChange['phase']
  parentIndex: NodeChange['parentIndex']
  value: Value
}

export function entryOf(record: NodeChange): RecordEntry<NodeChange> {
  return {
    id: guidKey(record.guid),
    parent: guidKey(record.parentIndex?.guid),
    type: record.type,
    phase: record.phase,
    parentIndex: record.parentIndex,
    value: record
  }
}

export const isVariable = (entry: { type: string | undefined }) =>
  !!entry.type && VARIABLE_TYPES.has(entry.type)

/**
 * The entries without those a reader passes over for another with the same GUID: it takes the
 * last live one (`currentRecords`), and a deleted one stays only when none is live.
 */
export function withoutRepeats<Entry extends RecordEntry<unknown>>(
  entries: readonly Entry[]
): readonly Entry[] {
  const kept = new Map<string, Entry>()
  for (const entry of entries) {
    if (!entry.id) continue
    const earlier = kept.get(entry.id)
    if (!earlier || !isActiveRecord(earlier) || isActiveRecord(entry)) kept.set(entry.id, entry)
  }
  return entries.filter((entry) => !entry.id || kept.get(entry.id) === entry)
}
