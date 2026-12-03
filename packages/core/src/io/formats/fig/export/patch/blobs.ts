import type { FigRecordPatch } from '@open-pencil/fig'
import { shareMappedBlobIndices } from '@open-pencil/fig/node-change'

type PatchContent = Required<Pick<FigRecordPatch, 'records' | 'fields'>>

/**
 * The blobs a patch adds that its records and fields still cite, renumbered after the archive's
 * `blobCount` in the order they are cited. Writing a record makes blobs for all of its geometry,
 * and narrowing it to the fields an edit changed drops the fields that cited most of them; the
 * archive copy written to compare with adds its own. Kept, they would be written with nothing
 * citing them, so every save of an edited layer grew the file and an edit saved after its undo
 * never gave back the archive's bytes. Records and fields citing nothing new are kept as they are.
 *
 * Null when a record cites an index past the archive's blobs that the write made no blob for, as
 * a raw payload copied from another file can: the patch cannot write what that index meant, so
 * the document is written whole, as it was before archives were patched.
 */
export function keepCitedBlobs(
  content: PatchContent,
  blobs: readonly Uint8Array[],
  blobCount: number
): (PatchContent & Pick<FigRecordPatch, 'blobs'>) | null {
  const cited = new Map<number, number>()
  const kept: Uint8Array[] = []
  const missing: number[] = []
  const cite = (index: number) => {
    if (index < blobCount) return index
    const known = cited.get(index)
    if (known !== undefined) return known
    const blob = blobs[index - blobCount] as Uint8Array | undefined
    if (!blob) {
      missing.push(index)
      return index
    }
    const renumbered = blobCount + kept.length
    cited.set(index, renumbered)
    kept.push(blob)
    return renumbered
  }
  const records = content.records.map((record) => shareMappedBlobIndices(record, cite))
  const fields = content.fields.map((field) => shareMappedBlobIndices(field, cite))
  return missing.length > 0 ? null : { records, fields, blobs: kept }
}
