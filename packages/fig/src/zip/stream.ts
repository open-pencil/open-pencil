import { Zip, ZipDeflate, ZipPassThrough } from 'fflate'

import { assertWritableArchive } from './limits'

/** A file a streamed archive holds, deflated or stored as given. */
export interface ZipStreamEntry {
  name: string
  data: Uint8Array
  deflate?: boolean
}

/**
 * The modification time every entry of a written archive records. fflate otherwise stamps the
 * time of the write, so the same files written a moment apart differ in their entry headers. ZIP
 * stores the time as a DOS date, which starts at 1980, and fflate writes it from the local fields
 * of the zone current at the write, so the date is built at each write: one built earlier would
 * read as 1979 after the zone moves west, which fflate refuses.
 */
export function zipEntryMtime(): Date {
  return new Date(1980, 0, 1)
}

/** How much of an entry is handed on at a time, so a large image never moves as one piece. */
const CHUNK_BYTES = 1024 * 1024

function* zipChunks(entries: readonly ZipStreamEntry[]): Generator<Uint8Array> {
  const pending: Uint8Array[] = []
  const zip = new Zip((error, chunk) => {
    if (error) throw error
    pending.push(chunk)
  })
  for (const entry of entries) {
    const file = entry.deflate ? new ZipDeflate(entry.name) : new ZipPassThrough(entry.name)
    file.mtime = zipEntryMtime()
    zip.add(file)
    let start = 0
    do {
      const end = Math.min(start + CHUNK_BYTES, entry.data.byteLength)
      file.push(entry.data.subarray(start, end), end === entry.data.byteLength)
      yield* pending.splice(0)
      start = end
    } while (start < entry.data.byteLength)
  }
  zip.end()
  yield* pending.splice(0)
}

/** The chunks of `iterator`, each produced only when the stream's reader asks for it. */
export function pullStream(iterator: Iterator<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        const next = iterator.next()
        if (next.done) controller.close()
        else controller.enqueue(next.value)
      },
      cancel() {
        iterator.return?.()
      }
    },
    { highWaterMark: 0 }
  )
}

/**
 * A ZIP archive of `entries`, written as its reader asks for it. Stored entries pass through as
 * views of the bytes given, with data descriptors after them as Figma's own archives have, so
 * writing one costs the file's bytes once rather than a second copy of them.
 */
export function zipStream(entries: readonly ZipStreamEntry[]): ReadableStream<Uint8Array> {
  assertWritableArchive(entries)
  return pullStream(zipChunks(entries))
}

function* byteChunks(bytes: Uint8Array): Generator<Uint8Array> {
  for (let start = 0; start < bytes.byteLength; start += CHUNK_BYTES) {
    yield bytes.subarray(start, start + CHUNK_BYTES)
  }
}

/** Bytes already in memory as a stream of views of them. */
export function bytesStream(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return pullStream(byteChunks(bytes))
}

/** A stream's bytes in one buffer, for callers that need the whole file. */
export async function readStreamBytes(
  stream: ReadableStream<Uint8Array>
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(stream).arrayBuffer())
}
