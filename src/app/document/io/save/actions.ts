import { isAbortError } from '@open-pencil/std/errors'
import { messageStores } from '@open-pencil/vue/i18n'

import { downloadBlob } from '@/app/document/io/browser'
import { isFileWriteRefused } from '@/app/document/io/capability'
import { documentFileName, documentNameFromFigPath } from '@/app/document/io/names'
import { startSaveProgress, type SaveProgress } from '@/app/document/io/save/feedback'
import { chooseBrowserFigSaveHandle, chooseTauriFigSavePath } from '@/app/document/io/save/targets'
import type { NamedDocumentState } from '@/app/document/io/state'
import type {
  DocumentFileStream,
  DocumentSourceAccess,
  DocumentSourceIdentity
} from '@/app/document/io/types'
import { createDocumentWriter, type SaveGuard } from '@/app/document/io/write'
import { storageStatusLister } from '@/app/integrations/storage/providers'
import type {
  StorageCoverDrawer,
  StorageLayerStatus,
  StorageStatusLister
} from '@/app/integrations/storage/types'
import { rememberRecentFile } from '@/app/recent-files'
import { IS_TAURI } from '@/constants'

type SaveActionsOptions = Omit<
  DocumentSourceAccess,
  'getSavedVersion' | 'getSourceModified' | 'setSourceModified' | 'setStorageSaveRoom'
> & {
  state: NamedDocumentState
  /** The document's content revision, recorded as the saved version. */
  version: () => number
  /** The `.fig`, encoded and compressed, streaming as its target writes it. */
  buildFigStream: () => Promise<DocumentFileStream>
  /** Runs a save to a new target once those before it finish; `false` if the document closed. */
  runSave: (save: () => Promise<boolean>) => Promise<boolean>
  /** Runs a save to the target `plan` sets, going back to the one before when it fails. */
  withSaveTarget: (
    plan: () => void,
    save: () => Promise<boolean>,
    options?: { keepFirstTarget?: boolean }
  ) => Promise<boolean>
  startWatchingFile: () => void
  /** Draws the cover storage shows of the document as it is saved, with the provider's `draw`. */
  buildCover?: (draw: StorageCoverDrawer) => Uint8Array | null
  /** Lists the layers with a status in the document as it is saved, with the provider's `list`. */
  listStatuses?: (list: StorageStatusLister) => StorageLayerStatus[] | undefined
  onWriteSuccess?: (version: number, written?: number) => void | Promise<void>
  onDownloadSuccess?: (version: number) => void | Promise<void>
  /** After Save As writes the document to a new file, which it now saves to. */
  onSavedToNewFile?: () => void
}

export function createSaveActions({
  state,
  version: currentVersion,
  buildFigStream,
  runSave,
  withSaveTarget,
  getFilePath,
  setFilePath,
  getFileHandle,
  setFileHandle,
  getDownloadName,
  setDownloadName,
  getStorageBinding,
  setStorageBinding,
  getStorageSaveBase,
  setStorageSaveBase,
  getStorageSaveRoom,
  getDocumentKeeper,
  setDocumentKeeper,
  hasWritableSource,
  setSourceIdentity,
  setSavedVersion,
  setLastWriteTime,
  startWatchingFile,
  buildCover,
  listStatuses,
  onWriteSuccess,
  onDownloadSuccess,
  onSavedToNewFile
}: SaveActionsOptions) {
  const writeFile = createDocumentWriter({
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
    onFileReplaced: startWatchingFile,
    onWriteSuccess
  })

  async function buildVersionedFigStream() {
    const version = currentVersion()
    return { ...(await buildFigStream()), version }
  }

  /**
   * Writes the document where it saves to, as `version`. Its statuses are listed as the export
   * starts, so an edit made meanwhile neither shows in them nor leaves the save without any.
   */
  async function writeDocument(
    version: number,
    { progress, guard }: { progress?: SaveProgress; guard?: SaveGuard } = {}
  ): Promise<boolean> {
    const list = storageStatusLister(getStorageBinding()?.providerId)
    const statuses = list ? listStatuses?.(list) : undefined
    const { stream, roomId } = await buildFigStream()
    return writeFile(progress ? progress.track(stream) : stream, version, roomId, statuses, guard)
  }

  /** Runs a save the person waits for, showing its progress once it takes a while. */
  async function withProgress<T>(save: (progress: SaveProgress) => Promise<T>): Promise<T> {
    const progress = startSaveProgress()
    try {
      return await save(progress)
    } finally {
      progress.end()
    }
  }

  /** Writes the document to where it saves now, as a save the person waits for. */
  function writeWithProgress(guard?: SaveGuard): Promise<boolean> {
    return withProgress((progress) => writeDocument(currentVersion(), { progress, guard }))
  }

  /** The download is out by now, so recovery failing to clean up does not fail the save. */
  async function finishDownload(version: number) {
    try {
      await onDownloadSuccess?.(version)
    } catch (error) {
      console.warn('[Recovery] Cleanup after document download failed:', error)
    }
  }

  /**
   * Saves where the document saves now, or `false` when that is nowhere. `guard` may refuse to
   * write over the file it already saves to.
   */
  async function saveFigFileInPlace(guard?: SaveGuard): Promise<boolean> {
    const filePath = getFilePath()
    const fileHandle = getFileHandle()
    const storageBinding = getStorageBinding()
    const downloadName = getDownloadName()
    if (hasWritableSource()) {
      return writeWithProgress(guard).then((wrote) => {
        if (wrote && !storageBinding) setSourceIdentity({ handle: fileHandle, path: filePath })
        return wrote
      })
    }
    if (downloadName) {
      return withProgress(async (progress) => {
        const { stream, version } = await buildVersionedFigStream()
        await download(downloadName, progress.track(stream))
        await finishDownload(version)
        return true
      })
    }
    return false
  }

  /** A document with no target of its own keeps the file picked first, for the next save to retry. */
  function writePickedFile(target: DocumentSourceIdentity, name: string): Promise<boolean> {
    return withSaveTarget(
      () => {
        setStorageBinding(null)
        setDocumentKeeper(null)
        setFilePath(target.path)
        setFileHandle(target.handle)
        state.documentName = documentNameFromFigPath(name)
      },
      async () => {
        const wrote = await writeWithProgress()
        if (wrote) {
          setSourceIdentity(target)
          // A file saved to disk is listed on Home like one opened from there.
          if (target.path) rememberRecentFile(target.path, state.documentKind)
          onSavedToNewFile?.()
        }
        startWatchingFile()
        return wrote
      },
      { keepFirstTarget: true }
    )
  }

  async function saveFigFileAs() {
    if (IS_TAURI) {
      const path = await chooseTauriFigSavePath(state.documentName, state.documentKind)
      return path ? runSave(() => writePickedFile({ path, handle: null }, path)) : false
    }

    // A missing picker falls back to downloading. Cancelling a picker ends the save.
    let handle: FileSystemFileHandle | null
    try {
      handle = await chooseBrowserFigSaveHandle(state.documentName, state.documentKind)
    } catch (error) {
      if (isAbortError(error)) return false
      throw error
    }
    if (handle) {
      const picked = handle
      return runSave(async () => {
        try {
          return await writePickedFile({ path: null, handle: picked }, picked.name)
        } catch (error) {
          if (!isFileWriteRefused(error)) throw error
          // The browser gave out the file but will not write to it: download it under that name.
          // The refused write may have read part of the stream, so the download writes the
          // document again.
          return downloadBuilt(picked.name, { forgetFile: true })
        }
      })
    }

    const filename = prompt(
      messageStores.files.get().saveAsPrompt,
      getDownloadName() ?? documentFileName(state.documentName, state.documentKind)
    )
    if (!filename) return false
    return runSave(() => downloadBuilt(filename))
  }

  async function download(filename: string, stream: ReadableStream<Uint8Array>) {
    downloadBlob(await new Response(stream).blob(), filename, 'application/octet-stream')
  }

  /**
   * A download builds its stream only once the person has chosen the name. With `forgetFile`, the
   * document lets go of the file it had, so the tab is not taken for it.
   */
  function downloadBuilt(filename: string, { forgetFile = false } = {}): Promise<boolean> {
    return withSaveTarget(
      () => {
        setStorageBinding(null)
        setDocumentKeeper(null)
        if (forgetFile) {
          setFileHandle(null)
          setFilePath(null)
        }
        setDownloadName(filename)
        // Named first, as the other targets are, so the archive's meta.json records the new name.
        state.documentName = documentNameFromFigPath(filename)
      },
      () =>
        withProgress(async (progress) => {
          const { stream, version } = await buildVersionedFigStream()
          await download(filename, progress.track(stream))
          if (forgetFile) {
            setSourceIdentity({ handle: null, path: null })
            startWatchingFile()
          }
          await finishDownload(version)
          return true
        })
    )
  }

  return { saveFigFileInPlace, saveFigFileAs, writeDocument }
}
