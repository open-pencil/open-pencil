import { invoke } from '@tauri-apps/api/core'
import { appCacheDir } from '@tauri-apps/api/path'
import {
  BaseDirectory,
  lstat,
  remove,
  rename,
  writeFile as tauriWrite
} from '@tauri-apps/plugin-fs'

import { createMutex } from '@open-pencil/std/async'
import { randomHex } from '@open-pencil/std/random'

import { describeDiagnosticError, recordDocumentFailure } from '@/app/diagnostics'
import { storageLocationOf } from '@/app/integrations/storage/location'
import { storageCoverDrawer } from '@/app/integrations/storage/providers'
import type { StorageCoverDrawer, StorageDocumentBinding } from '@/app/integrations/storage/types'
import { persistStorageCanvasLocally } from '@/app/storage/sync/persist'
import { isAndroid, isTauri } from '@/app/tauri/env'

type WriteDocumentState = { documentName: string }

/** Distinguishes staging files written within the same millisecond. */
let stagingWrites = 0

/**
 * Writes a saved document into a file the user picked with the system "save as" sheet.
 *
 * That picker hands back a `content://` URI, and the fs plugin resolves paths with
 * `std::fs`, which cannot open one. The webview stages the bytes in the cache directory
 * and the platform copies them through its ContentResolver — sending a multi-megabyte
 * design file over IPC would be slow and memory-hungry on a device.
 */
async function writeToAndroidDocument(uri: string, data: Uint8Array): Promise<void> {
  // Each save stages its own file: nothing serializes two saves around this name, and a
  // shared one would let the first one's cleanup delete the bytes the second one is copying.
  stagingWrites += 1
  const name = `openpencil-save-${Date.now()}-${stagingWrites}.fig`
  // The write itself is inside the guard: a full disk fails there rather than in the copy,
  // and a staged file left behind by that failure would never be cleaned up.
  try {
    await tauriWrite(name, data, { baseDir: BaseDirectory.Cache })
    await invoke('write_content_uri', {
      uri,
      sourcePath: `${await appCacheDir()}/${name}`
    })
  } finally {
    await remove(name, { baseDir: BaseDirectory.Cache }).catch(() => undefined)
  }
}

/**
 * The name the picked document has in its provider, such as `Final.fig`.
 *
 * A `content://` URI carries no name of its own, and the save sheet lets the person rename
 * the file, so the editor asks the provider rather than keeping the previous name. Some
 * providers answer with nothing at all, and the document id is then the only source left —
 * it usually still ends in the name that was typed, as `primary:Download/Final.fig` does.
 */
export async function androidDocumentName(uri: string): Promise<string | null> {
  // A provider that refuses the query leaves the URI as the only source of the name.
  const name = await invoke<string>('content_uri_display_name', { uri }).catch(() => null)
  return name || nameFromDocumentURI(uri)
}

/** The file name a document URI still carries, decoded, or `null` when it carries none. */
function nameFromDocumentURI(uri: string): string | null {
  const withoutQuery = uri.split('?')[0] ?? ''
  const lastSegment = withoutQuery.slice(withoutQuery.lastIndexOf('/') + 1)
  if (!lastSegment) return null

  let decoded: string
  try {
    decoded = decodeURIComponent(lastSegment)
  } catch {
    return null
  }

  // A document id reads `primary:Download/Final.fig`: the volume ends at the first colon
  // and the name follows the last slash, so an id with neither keeps the name it was.
  const afterVolume = decoded.slice(decoded.indexOf(':') + 1)
  const name = afterVolume.slice(afterVolume.lastIndexOf('/') + 1)
  return name || null
}

type DocumentWriterOptions = {
  state: WriteDocumentState
  getFilePath: () => string | null
  getFileHandle: () => FileSystemFileHandle | null
  getStorageBinding: () => StorageDocumentBinding | null
  setSavedVersion: (version: number) => void
  setLastWriteTime: (time: number) => void
  /** Draws the cover storage shows of the document as it is saved, with the provider's `draw`. */
  buildCover?: (draw: StorageCoverDrawer) => Uint8Array | null
  /** A desktop save replaced the file, which a watcher on the old one may no longer see. */
  onFileReplaced?: () => void
  onWriteSuccess?: (version: number) => void | Promise<void>
}

/** Where a save goes, taken when it is asked for, so a later retarget does not redirect it. */
interface WriteTarget {
  storage: StorageDocumentBinding | null
  filePath: string | null
  fileHandle: FileSystemFileHandle | null
}

/** How many bytes one raw `write_file` call carries; smaller archive chunks are gathered. */
const TAURI_WRITE_BYTES = 8 * 1024 * 1024

/**
 * Writes `stream` to `path` as raw request bodies of up to `TAURI_WRITE_BYTES`, the first replacing
 * what is there: `FileHandle.write` would send each chunk as a JSON number array.
 */
async function writeTauriFile(path: string, stream: ReadableStream<Uint8Array>): Promise<void> {
  const pending = new Uint8Array(TAURI_WRITE_BYTES)
  let used = 0
  let append = false
  const flush = async () => {
    await tauriWrite(path, pending.subarray(0, used), { append })
    append = true
    used = 0
  }
  await stream.pipeTo(
    new WritableStream<Uint8Array>({
      async write(chunk) {
        for (let offset = 0; offset < chunk.byteLength;) {
          const take = Math.min(TAURI_WRITE_BYTES - used, chunk.byteLength - offset)
          pending.set(chunk.subarray(offset, offset + take), used)
          used += take
          offset += take
          if (used === TAURI_WRITE_BYTES) await flush()
        }
      },
      close: () => (used > 0 || !append ? flush() : undefined)
    })
  )
}

/**
 * Writes `stream` beside `path` and moves it over `path` once it is complete, so a save that fails
 * partway leaves the file as it was. Each save has its own copy, without a leading dot, which the
 * fs scope would refuse (`desktop/AGENTS.md`). A symbolic link is written through instead, so it
 * keeps pointing at its target, as a save always did.
 * @returns whether the file was replaced rather than written in place.
 */
async function saveTauriFile(path: string, stream: ReadableStream<Uint8Array>): Promise<boolean> {
  if ((await lstat(path).catch(() => null))?.isSymlink) {
    await writeTauriFile(path, stream)
    return false
  }
  const partial = `${path}.${randomHex(8)}.saving`
  try {
    await writeTauriFile(partial, stream)
    await rename(partial, path)
    return true
  } catch (error) {
    await remove(partial).catch(() => undefined)
    throw error
  }
}

export function createDocumentWriter({
  state,
  getFilePath,
  getFileHandle,
  getStorageBinding,
  setSavedVersion,
  setLastWriteTime,
  buildCover,
  onFileReplaced,
  onWriteSuccess
}: DocumentWriterOptions) {
  async function finishWrite(version: number): Promise<true> {
    setLastWriteTime(Date.now())
    setSavedVersion(version)
    try {
      await onWriteSuccess?.(version)
    } catch (error) {
      console.warn('[Recovery] Cleanup after document write failed:', error)
    }
    // The watcher ignores a change this recent; reset it after cleanup so a slow recovery
    // snapshot cannot let the completed write look like an external edit.
    setLastWriteTime(Date.now())
    return true
  }

  async function writeNow(
    stream: ReadableStream<Uint8Array>,
    version: number,
    { storage, filePath, fileHandle }: WriteTarget
  ): Promise<boolean> {
    try {
      if (storage) {
        // Drawn before the file is read out, from the same state the file holds.
        const draw = storageCoverDrawer(storage.providerId)
        const coverBytes = draw ? (buildCover?.(draw) ?? null) : null
        await persistStorageCanvasLocally({
          ...storageLocationOf(storage),
          canvasId: storage.documentId,
          name: state.documentName || 'Untitled',
          figBytes: await new Response(stream).blob(),
          coverBytes
        })
        return await finishWrite(version)
      }
      if (filePath && isTauri()) {
        // The system picker answers with a document URI, which no filesystem call can open.
        // Stage the stream's bytes in the cache and let the platform copy them through its
        // ContentResolver — sending a multi-megabyte archive over IPC would be slow on device.
        if (isAndroid() && filePath.startsWith('content://')) {
          const data = new Uint8Array(await new Response(stream).arrayBuffer())
          await writeToAndroidDocument(filePath, data)
          return await finishWrite(version)
        }
        const replaced = await saveTauriFile(filePath, stream)
        const finished = await finishWrite(version)
        if (replaced) onFileReplaced?.()
        return finished
      }
      if (fileHandle) {
        // The browser writes into a copy and swaps it in on close; a failure discards the copy.
        await stream.pipeTo(await fileHandle.createWritable())
        return await finishWrite(version)
      }
      await stream.cancel()
      return false
    } catch (error) {
      // A target that failed before reading the stream leaves its producer, such as the archive
      // worker's port, waiting; a stream already read or cancelled ignores this.
      await stream.cancel(error).catch(() => undefined)
      recordDocumentFailure({
        operation: 'save',
        format: 'fig',
        ...describeDiagnosticError(error),
        retryable: describeDiagnosticError(error).retryable
      })
      throw error
    }
  }

  /** A save waits for the one before it, so two never write the same file at once. */
  const writes = createMutex()

  /**
   * Writes the `.fig` as `stream` produces it: the archive is never held whole, and a failure
   * partway leaves the previous file in place. A write the document has no target for cancels it.
   */
  return function writeFile(stream: ReadableStream<Uint8Array>, version: number): Promise<boolean> {
    const target: WriteTarget = {
      storage: getStorageBinding(),
      filePath: getFilePath(),
      fileHandle: getFileHandle()
    }
    return writes.run(() => writeNow(stream, version, target))
  }
}
