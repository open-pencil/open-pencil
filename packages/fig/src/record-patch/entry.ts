import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

import { isDeletedRecord, type RecordIdentity } from '../records/current'
import { idOf, parentIdOf } from '../records/identity'

const VARIABLE_TYPES = new Set(['VARIABLE', 'VARIABLE_SET'])

/**
 * A record as merging sees it: its identity, place and type, with its contents either the bytes
 * the archive holds or a record to encode.
 */
export interface RecordEntry<Value> extends RecordIdentity {
  parent: string | undefined
  type: string | undefined
  parentIndex: NodeChange['parentIndex']
  value: Value
}

export function entryOf(record: NodeChange): RecordEntry<NodeChange> {
  return {
    id: idOf(record),
    parent: parentIdOf(record),
    type: record.type,
    deleted: isDeletedRecord(record),
    parentIndex: record.parentIndex,
    value: record
  }
}

export const isVariable = (entry: { type: string | undefined }) =>
  !!entry.type && VARIABLE_TYPES.has(entry.type)
