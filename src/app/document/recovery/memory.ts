import { compareCodeUnits } from '@open-pencil/std/strings'

import { recoveryRecord } from '@/app/document/recovery/record'
import type {
  RecoverySnapshot,
  RecoverySnapshotInput,
  RecoverySnapshotMeta,
  RecoveryStore
} from '@/app/document/recovery/types'
import { binaryBlob } from '@/app/storage/idb'

/** A copy of a copy's record; a file's handle is shared, as it names the file and holds no state. */
function copyRecord<T extends RecoverySnapshotMeta>({ source, ...record }: T): T {
  const copy = structuredClone(record)
  return { ...copy, source: source && { ...source } } as T
}

export function createMemoryRecoveryStore(): RecoveryStore {
  const snapshots = new Map<string, RecoverySnapshot>()
  const covers = new Map<string, Uint8Array>()

  return {
    async list() {
      return [...snapshots.values()]
        .map(({ figBytes: _figBytes, ...metadata }) => copyRecord(metadata))
        .toSorted((left, right) => compareCodeUnits(right.updatedAt, left.updatedAt))
    },
    async read(id: string) {
      const snapshot = snapshots.get(id)
      return snapshot ? copyRecord(snapshot) : null
    },
    async readCover(id: string) {
      const cover = covers.get(id)
      return cover ? new Uint8Array(cover) : null
    },
    async write(input: RecoverySnapshotInput) {
      const metadata = recoveryRecord(input)
      snapshots.set(input.id, {
        ...metadata,
        figBytes: binaryBlob(input.figBytes)
      })
      if (input.cover) covers.set(input.id, new Uint8Array(input.cover))
      else covers.delete(input.id)
      return copyRecord(metadata)
    },
    async remove(id: string) {
      snapshots.delete(id)
      covers.delete(id)
    },
    async claim(id: string, sessionId: string, from: string) {
      const snapshot = snapshots.get(id)
      if (!snapshot || snapshot.sessionId !== from) return false
      snapshots.set(id, { ...snapshot, sessionId })
      return true
    },
    async clear() {
      snapshots.clear()
      covers.clear()
    }
  }
}
