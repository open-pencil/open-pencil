import { invoke } from '@tauri-apps/api/core'
import { lstat, remove, rename, writeFile as tauriWrite } from '@tauri-apps/plugin-fs'
import * as v from 'valibot'

import { createMutex } from '@open-pencil/std/async'

import { describeDiagnosticError, recordDocumentFailure } from '@/app/diagnostics'
import type { DocumentKeeper } from '@/app/document/io/types'
import { storageLocationOf } from '@/app/integrations/storage/location'
import { storageCoverDrawer, storageStatusLister } from '@/app/integrations/storage/providers'
import type {
  StorageCoverDrawer,
  StorageDocumentBinding,
  StorageLayerStatus,
  StorageStatusLister
} from '@/app/integrations/storage/types'
import { persistStorageCanvasLocally } from '@/app/storage/sync/persist'
import { isTauri } from '@/app/tauri/env'

type WriteDocumentState = { documentName: string }

type DocumentWriterOptions = {
  state: WriteDocumentState
  getFilePath: () => string | null
  getFileHandle: () => FileSystemFileHandle | null
  getStorageBinding: () => StorageDocumentBinding | null
  getDocumentKeeper: () => DocumentKeeper | null
  /** The file name a keeper is handed. */
  getDownloadName: () => string | null
  setSavedVersion: (version: number) => void
  /** The document's content revision now, which a save's `version` names as it was at export. */
  currentVersion: () => number
  setLastWriteTime: (time: number) => void
  /** Draws the cover storage shows of the document as it is saved, with the provider's `draw`. */
  buildCover?: (draw: StorageCoverDrawer) => Uint8Array | null
  /** Lists the layers with a status in the document as it is saved, with the provider's `list`. */
  listStatuses?: (list: StorageStatusLister) => StorageLayerStatus[] | undefined
  /** A desktop save replaced the file, which a watcher on the old one may no longer see. */
  onFileReplaced?: () => void
  onWriteSuccess?: (version: number) => void | Promise<void>
}

/** Where a save goes, taken when it is asked for, so a later retarget does not redirect it. */
interface WriteTarget {
  storage: StorageDocumentBinding | null
  keeper: DocumentKeeper | null
  fileName: string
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
 * partway leaves the file as it was. The editor reaches only files it was given, so the desktop
 * app names and allows each save's copy, beside a document it was given (`allow_save_partial`). A
 * symbolic link is written through instead, so it keeps pointing at its target, as a save always
 * did.
 * @returns whether the file was replaced rather than written in place.
 */
async function saveTauriFile(path: string, stream: ReadableStream<Uint8Array>): Promise<boolean> {
  if ((await lstat(path).catch(() => null))?.isSymlink) {
    await writeTauriFile(path, stream)
    return false
  }
  const partial = v.parse(v.string(), await invoke<unknown>('allow_save_partial', { path }))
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
  getDocumentKeeper,
  getDownloadName,
  setSavedVersion,
  setLastWriteTime,
  currentVersion,
  buildCover,
  listStatuses,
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
    { storage, keeper, fileName, filePath, fileHandle }: WriteTarget
  ): Promise<boolean> {
    try {
      if (storage) {
        // Drawn before the file is read out, from the same state the file holds.
        const draw = storageCoverDrawer(storage.providerId)
        const coverBytes = draw ? (buildCover?.(draw) ?? null) : null
        // Listed from the live document, which is the file's state only while no edit has come
        // since the export began; after one, the provider keeps its last list.
        const list = storageStatusLister(storage.providerId)
        const statuses = list && currentVersion() === version ? listStatuses?.(list) : undefined
        await persistStorageCanvasLocally({
          ...storageLocationOf(storage),
          canvasId: storage.documentId,
          name: state.documentName || 'Untitled',
          figBytes: await new Response(stream).blob(),
          coverBytes,
          statuses
        })
        return await finishWrite(version)
      }
      if (keeper) {
        // Saved only once the keeper answers, so a page that could not store the file leaves it unsaved.
        const file = new File([await new Response(stream).blob()], fileName, {
          type: 'application/octet-stream'
        })
        await keeper.keep(file)
        return await finishWrite(version)
      }
      if (filePath && isTauri()) {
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
      keeper: getDocumentKeeper(),
      fileName: getDownloadName() ?? `${state.documentName || 'Untitled'}.fig`,
      filePath: getFilePath(),
      fileHandle: getFileHandle()
    }
    return writes.run(() => writeNow(stream, version, target))
  }
}
