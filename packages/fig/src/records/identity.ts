import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

/** A GUID as `session:local`, or undefined when there is none. */
export function guidKey(guid: GUID | undefined): string | undefined {
  return guid ? guidToString(guid) : undefined
}

/** A record's archive identity, or undefined for the rare record without a GUID. */
export function idOf(record: NodeChange): string | undefined {
  return guidKey(record.guid)
}

export function parentIdOf(record: NodeChange): string | undefined {
  return guidKey(record.parentIndex?.guid)
}

/** Records by identity, without the child ordering the source index also builds. */
export function indexRecords(records: readonly NodeChange[]): Map<string, NodeChange> {
  const byId = new Map<string, NodeChange>()
  for (const record of records) {
    const id = idOf(record)
    if (id !== undefined) byId.set(id, record)
  }
  return byId
}
