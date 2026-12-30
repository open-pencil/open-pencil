import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { errorMessage } from '@open-pencil/std/errors'

import { createSourceIndex, idOf, isActiveRecord } from '../instance-overrides/source-index'

/** The first record whose GUID an earlier one has. */
function repeatedRecord(records: readonly NodeChange[]): NodeChange | undefined {
  const seen = new Set<string>()
  return records.find((record) => {
    const id = idOf(record)
    if (id === undefined) return false
    if (seen.has(id)) return true
    seen.add(id)
    return false
  })
}

/**
 * Throws when these records hold a layer twice, of which a read keeps only the last
 * (`currentRecords`), or when the reader's own index refuses them, so a save fails with the file
 * on disk as it was instead of replacing it with one that loses a layer or never opens.
 */
export function assertOpenableRecords(records: readonly NodeChange[]): void {
  const live = records.filter(isActiveRecord)
  const repeated = repeatedRecord(live)
  if (repeated) {
    const name = repeated.name ? `"${repeated.name}" ` : ''
    throw new Error(
      `The file was not saved because it would hold the same layer twice: ${name}(${idOf(repeated)})`
    )
  }
  try {
    createSourceIndex(live)
  } catch (cause) {
    throw new Error(`The saved file would not open again: ${errorMessage(cause)}`, { cause })
  }
}
