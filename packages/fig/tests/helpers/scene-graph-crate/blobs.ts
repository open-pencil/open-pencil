import { parseFigBuffer } from '#fig/archive/index'
import { isBlobIndexField } from '#fig/node-change/blobs'

/** A file's blobs, each by its bytes: a layer keeps a blob's bytes where the file has its index. */
export class BlobIndexes {
  private readonly indexes = new Map<unknown, number>()

  private readonly blobs: readonly Uint8Array[]

  constructor(file: Uint8Array) {
    this.blobs = parseFigBuffer(new Uint8Array(file).buffer).blobs
    for (const [index, blob] of this.blobs.entries()) {
      const key = Bun.hash(blob)
      if (!this.indexes.has(key)) this.indexes.set(key, index)
    }
  }

  /** The first blob holding these bytes, as files repeat blobs. */
  of(bytes: Uint8Array): number | string {
    return this.indexes.get(Bun.hash(bytes)) ?? 'not a blob of the file'
  }

  first(index: number): number | string {
    return index in this.blobs ? this.of(this.blobs[index]) : index
  }
  /** JSON the crate wrote, each blob index it names as the first of the blob's repeats. */
  numbered(value: unknown): unknown {
    return JSON.parse(
      JSON.stringify(value, (key, inner: unknown) =>
        isBlobIndexField(key) && typeof inner === 'number' ? this.first(inner) : inner
      )
    )
  }
}
