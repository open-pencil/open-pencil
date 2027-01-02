import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

import { idOf } from './identity'

/** What decides which of the records sharing a GUID a document is read from. */
export interface RecordIdentity {
  id: string | undefined
  /** Whether the record is marked deleted, which readers skip. */
  deleted?: boolean
}

export function isDeletedRecord(record: NodeChange): boolean {
  return record.phase === 'REMOVED'
}

/**
 * The items without those passed over for another with the same GUID: the last live one counts,
 * and a deleted one stays only when none is live. Pasting a component into another document once
 * left it listed on the page as well as in its frame, so saves wrote it twice, the misplaced
 * record first.
 */
export function withoutRepeats<Item>(
  items: readonly Item[],
  identify: (item: Item) => RecordIdentity
): Item[] {
  const kept = new Map<string, { item: Item; deleted?: boolean }>()
  const current = new Set<Item>()
  for (const item of items) {
    const { id, deleted } = identify(item)
    const earlier = id === undefined ? undefined : kept.get(id)
    if (earlier && !earlier.deleted && deleted) continue
    if (earlier) current.delete(earlier.item)
    current.add(item)
    if (id !== undefined) kept.set(id, { item, deleted })
  }
  return items.filter((item) => current.has(item))
}

/** The records a document is read from: the live ones, without repeats. */
export function currentRecords(records: readonly NodeChange[]): NodeChange[] {
  const identify = (record: NodeChange) => ({ id: idOf(record), deleted: isDeletedRecord(record) })
  return withoutRepeats(records, identify).filter((record) => !isDeletedRecord(record))
}
