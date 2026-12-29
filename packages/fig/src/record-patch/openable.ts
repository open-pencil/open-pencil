import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { errorMessage } from '@open-pencil/std/errors'

import { createSourceIndex, isActiveRecord } from '../instance-overrides/source-index'

/**
 * Throws when the reader's own index refuses these records, as it does a layer written twice, so
 * a save fails with the file on disk as it was instead of replacing it with one that never opens.
 */
export function assertOpenableRecords(records: readonly NodeChange[]): void {
  try {
    createSourceIndex(records.filter(isActiveRecord))
  } catch (cause) {
    throw new Error(`The saved file would not open again: ${errorMessage(cause)}`, { cause })
  }
}
