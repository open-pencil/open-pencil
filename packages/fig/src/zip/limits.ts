import { sumBy } from 'es-toolkit/math'

import { CENTRAL_HEADER_BYTES, END_RECORD_BYTES, LOCAL_HEADER_BYTES } from './directory'
import type { ZipStreamEntry } from './stream'

const DATA_DESCRIPTOR_BYTES = 16
/** ZIP offsets are 32-bit and entry counts 16-bit; the highest value of each announces ZIP64. */
const MAX_ZIP_BYTES = 0xffffffff - 1
const MAX_ZIP_ENTRIES = 0xffff - 1

/** What fflate 0.8.3 allows for in its own output buffer: 5 bytes for each block of 7,000. */
const DEFLATE_BLOCK_OVERHEAD_BYTES = 5
const MIN_DEFLATE_BLOCK_BYTES = 7000

/** Data that does not compress grows: DEFLATE's fixed codes take up to 9 bits for a byte. */
function maxDeflatedBytes(size: number): number {
  const blocks = 1 + Math.ceil(size / MIN_DEFLATE_BLOCK_BYTES)
  return Math.ceil((size * 9) / 8) + blocks * DEFLATE_BLOCK_OVERHEAD_BYTES
}

/** The most bytes the archive `entries` make can take, exact when none is deflated. */
export function maxZipArchiveSize(entries: readonly ZipStreamEntry[]): number {
  const encoder = new TextEncoder()
  const entrySize = ({ name, data, deflate }: ZipStreamEntry) =>
    LOCAL_HEADER_BYTES +
    CENTRAL_HEADER_BYTES +
    2 * encoder.encode(name).byteLength +
    (deflate ? maxDeflatedBytes(data.byteLength) : data.byteLength) +
    DATA_DESCRIPTOR_BYTES
  return sumBy(entries, entrySize) + END_RECORD_BYTES
}

/** Throws before anything is written: fflate writes offsets past the limit cut to 32 bits. */
export function assertWritableArchive(entries: readonly ZipStreamEntry[]): void {
  if (maxZipArchiveSize(entries) > MAX_ZIP_BYTES) {
    throw new Error(
      'This document takes more than 4 GB and cannot be saved as a .fig file. Remove some images or videos and save again.'
    )
  }
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new Error(
      'This document has too many images and videos to be saved as a .fig file. Remove some and save again.'
    )
  }
}

/** Throws for a file only ZIP64 describes, going by its size alone. */
export function assertReadableArchiveSize(size: number): void {
  if (size > MAX_ZIP_BYTES) {
    throw new Error('This .fig file is larger than 4 GB and cannot be opened.')
  }
}
