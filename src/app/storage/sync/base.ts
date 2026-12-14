import type { LocalCanvasMeta } from '@/app/storage/local-store/types'
import type { StorageSaveBase } from '@/app/storage/sync/types'

/**
 * The provider revision content made from `base` builds on: the one its own last save became
 * once that upload is done, otherwise the one it was made from.
 */
export function remoteBaseOf(
  base: StorageSaveBase,
  copy: Pick<LocalCanvasMeta, 'remoteRevision' | 'syncedRevision'> | null
): string | null {
  if (base.localRevision !== null && copy?.syncedRevision === base.localRevision) {
    return copy.remoteRevision ?? null
  }
  return base.remoteRevision
}
