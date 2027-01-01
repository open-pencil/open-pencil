import { invoke } from '@tauri-apps/api/core'
import { lstat, remove, rename, writeFile as tauriWrite } from '@tauri-apps/plugin-fs'
import * as v from 'valibot'

import { createMutex } from '@open-pencil/std/async'

import { describeDiagnosticError, recordDocumentFailure } from '@/app/diagnostics'
import { FileChangedOnDiskError, readFileModified } from '@/app/document/io/source/modified'
import type { DocumentKeeper } from '@/app/document/io/types'
import { storageLocationOf } from '@/app/integrations/storage/location'
import { storageCoverDrawer } from '@/app/integrations/storage/providers'
import type {
  StorageCoverDrawer,
  StorageDocumentBinding,
  StorageLayerStatus
} from '@/app/integrations/storage/types'
import { persistStorageCanvasLocally } from '@/app/storage/sync/persist'
import type { StorageSaveBase } from '@/app/storage/sync/types'
import { isTauri } from '@/app/tauri/env'

type WriteDocumentState = { documentName: string }

type DocumentWriterOptions = {
  state: WriteDocumentState
  getFilePath: () => string | null
  getFileHandle: () => FileSystemFileHandle | null
  getStorageBinding: () => StorageDocumentBinding | null
  getStorageSaveBase: () => StorageSaveBase | null
  setStorageSaveBase: (base: StorageSaveBase | null) => void
  /** The room a storage save is written for now, or null when it is no room's. */
  getStorageSaveRoom?: () => string | null
  getDocumentKeeper: () => DocumentKeeper | null
  /** The file name a keeper is handed. */
  getDownloadName: () => string | null
  setSavedVersion: (version: number) => void
  setLastWriteTime: (time: number) => void
  /** Draws the cover storage shows of the document as it is saved, with the provider's `draw`. */
  buildCover?: (draw: StorageCoverDrawer) => Uint8Array | null
  /** A desktop save replaced the file, which a watcher on the old one may no longer see. */
  onFileReplaced?: () => void
  /** `written` is the time of the file as this save wrote it, where that is known. */
  onWriteSuccess?: (version: number, written?: number) => void | Promise<void>
}

/** Where a save goes, taken when it is asked for, so a later retarget does not redirect it. */
interface WriteTarget {
  storage: StorageDocumentBinding | null
  keeper: DocumentKeeper | null
  fileName: string
  filePath: string | null
  fileHandle: FileSystemFileHandle | null
  /** The tab's save base when the save was asked for, which its content was made from. */
  base: StorageSaveBase | null
  /** The room the tab followed as the save's file was captured. */
  roomId: string | null
}

/** Runs before a save touches its file and again right before it replaces it; throwing keeps it. */
type BeforeReplace = () => Promise<void>

/** Makes the check of a save to the file the document has now. */
export type SaveGuard = () => BeforeReplace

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
 * @returns whether the file was replaced rather than written in place, and the time of the file it
 * was replaced with, read before the move, which keeps it, so another program's is never taken for it.
 */
async function saveTauriFile(
  path: string,
  stream: ReadableStream<Uint8Array>,
  beforeReplace?: BeforeReplace
): Promise<{ replaced: boolean; written?: number }> {
  await beforeReplace?.()
  if ((await lstat(path).catch(() => null))?.isSymlink) {
    await writeTauriFile(path, stream)
    return { replaced: false }
  }
  const partial = v.parse(v.string(), await invoke<unknown>('allow_save_partial', { path }))
  try {
    await writeTauriFile(partial, stream)
    const written = (await readFileModified({ path: partial })) ?? undefined
    await beforeReplace?.()
    await rename(partial, path)
    return { replaced: true, written }
  } catch (error) {
    await remove(partial).catch(() => undefined)
    throw error
  }
}

/** The browser writes into a copy and swaps it in on close; a failure discards the copy. */
async function saveHandleFile(
  handle: FileSystemFileHandle,
  stream: ReadableStream<Uint8Array>,
  beforeReplace?: BeforeReplace
): Promise<void> {
  await beforeReplace?.()
  const writable = await handle.createWritable()
  await stream.pipeTo(writable, { preventClose: true })
  try {
    await beforeReplace?.()
  } catch (error) {
    await writable.abort(error)
    throw error
  }
  await writable.close()
}

export function createDocumentWriter({
  state,
  getFilePath,
  getFileHandle,
  getStorageBinding,
  getStorageSaveBase,
  setStorageSaveBase,
  getStorageSaveRoom,
  getDocumentKeeper,
  getDownloadName,
  setSavedVersion,
  setLastWriteTime,
  buildCover,
  onFileReplaced,
  onWriteSuccess
}: DocumentWriterOptions) {
  async function finishWrite(version: number, written?: number): Promise<true> {
    setLastWriteTime(Date.now())
    setSavedVersion(version)
    try {
      await onWriteSuccess?.(version, written)
    } catch (error) {
      console.warn('[Recovery] Cleanup after document write failed:', error)
    }
    // The watcher ignores a change this recent; reset it after cleanup so a slow recovery
    // snapshot cannot let the completed write look like an external edit.
    setLastWriteTime(Date.now())
    return true
  }

  /**
   * The content each save's base came from: what the tab opened or reloaded, which its saves'
   * bases chain from. A base that is no save's is its own.
   */
  const lineages = new WeakMap<StorageSaveBase, StorageSaveBase | null>()
  const lineageOf = (base: StorageSaveBase | null) => {
    const opened = base && lineages.get(base)
    return opened === undefined ? base : opened
  }

  /**
   * The room a save to `storage` is written for: the one the tab followed both as the file was
   * captured and once it is read out, since a room it came to follow meanwhile may hold another
   * document than the file; none once the tab is bound elsewhere.
   */
  const roomOf = (storage: StorageDocumentBinding, capturedIn: string | null) => {
    const now = storage === getStorageBinding() ? (getStorageSaveRoom?.() ?? null) : null
    return capturedIn !== null && now === capturedIn ? now : null
  }

  /** The last storage save: where it went, the content it built on, and the base it left. */
  let previous: {
    storage: StorageDocumentBinding
    lineage: StorageSaveBase | null
    result: StorageSaveBase
  } | null = null

  async function writeToPath(
    path: string,
    stream: ReadableStream<Uint8Array>,
    version: number,
    beforeReplace?: BeforeReplace
  ): Promise<true> {
    const { replaced, written } = await saveTauriFile(path, stream, beforeReplace)
    // The time is this file's, not that of one the document has moved to since.
    const finished = await finishWrite(version, getFilePath() === path ? written : undefined)
    if (replaced) onFileReplaced?.()
    return finished
  }

  async function writeNow(
    stream: ReadableStream<Uint8Array>,
    version: number,
    {
      storage,
      keeper,
      fileName,
      filePath,
      fileHandle,
      base: askedWith,
      roomId: capturedIn
    }: WriteTarget,
    statuses: StorageLayerStatus[] | undefined,
    beforeReplace?: BeforeReplace
  ): Promise<boolean> {
    try {
      if (storage) {
        // Drawn before the file is read out, from the same state the file holds.
        const draw = storageCoverDrawer(storage.providerId)
        const coverBytes = draw ? (buildCover?.(draw) ?? null) : null
        // The content holds every save the tab was asked for before it from the same content, and
        // saves run one at a time, so it was made from the last of them. A reload or a save
        // elsewhere meanwhile does not move it onto what the copy holds since.
        const lineage = lineageOf(askedWith)
        const madeFrom =
          previous?.storage === storage && previous.lineage === lineage
            ? previous.result
            : askedWith
        const figBytes = await new Response(stream).blob()
        const roomId = roomOf(storage, capturedIn)
        const { base } = await persistStorageCanvasLocally({
          ...storageLocationOf(storage),
          canvasId: storage.documentId,
          name: state.documentName || 'Untitled',
          figBytes,
          coverBytes,
          statuses,
          base: madeFrom,
          roomId
        })
        lineages.set(base, lineage)
        previous = { storage, lineage, result: base }
        // The tab's next save builds on this one, unless the tab took other content meanwhile.
        const current = getStorageSaveBase()
        if (getStorageBinding() === storage && (current === askedWith || current === madeFrom)) {
          setStorageSaveBase(base)
        }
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
        return await writeToPath(filePath, stream, version, beforeReplace)
      }
      if (fileHandle) {
        await saveHandleFile(fileHandle, stream, beforeReplace)
        return await finishWrite(version)
      }
      await stream.cancel()
      return false
    } catch (error) {
      // A target that failed before reading the stream leaves its producer, such as the archive
      // worker's port, waiting; a stream already read or cancelled ignores this.
      await stream.cancel(error).catch(() => undefined)
      // The file was left alone on purpose, which is no failure to diagnose.
      if (error instanceof FileChangedOnDiskError) throw error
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
   * `statuses` are the layers with a status in that file, for storage that reports them.
   */
  return function writeFile(
    stream: ReadableStream<Uint8Array>,
    version: number,
    roomId: string | null = null,
    statuses?: StorageLayerStatus[],
    guard?: SaveGuard
  ): Promise<boolean> {
    const target: WriteTarget = {
      storage: getStorageBinding(),
      keeper: getDocumentKeeper(),
      fileName: getDownloadName() ?? `${state.documentName || 'Untitled'}.fig`,
      filePath: getFilePath(),
      fileHandle: getFileHandle(),
      base: getStorageSaveBase(),
      roomId
    }
    // Taken with the target, so it checks the file this save writes.
    const beforeReplace = guard?.()
    return writes.run(() => writeNow(stream, version, target, statuses, beforeReplace))
  }
}
