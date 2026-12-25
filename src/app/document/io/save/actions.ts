import { isAbortError } from '@open-pencil/std/errors'
import { messageStores } from '@open-pencil/vue/i18n'

import { downloadBlob } from '@/app/document/io/browser'
import { isFileWriteRefused } from '@/app/document/io/capability'
import { documentFileName, documentNameFromFigPath } from '@/app/document/io/names'
import { startSaveProgress, type SaveProgress } from '@/app/document/io/save/feedback'
import { chooseBrowserFigSaveHandle, chooseTauriFigSavePath } from '@/app/document/io/save/targets'
import type { NamedDocumentState } from '@/app/document/io/state'
import type { DocumentFileStream, DocumentSourceAccess } from '@/app/document/io/types'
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

  /** `guard` may refuse to write over the file the document already saves to. */
  function saveFigFile(guard?: SaveGuard) {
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
        await onDownloadSuccess?.(version)
        return true
      })
    }
    return saveFigFileAs()
  }

  async function saveFigFileAs() {
    if (IS_TAURI) {
      const path = await chooseTauriFigSavePath(state.documentName, state.documentKind)
      if (!path) return false
      setStorageBinding(null)
      setDocumentKeeper(null)
      setFilePath(path)
      setFileHandle(null)
      state.documentName = documentNameFromFigPath(path)
      const wrote = await writeWithProgress()
      if (wrote) {
        setSourceIdentity({ handle: null, path })
        // A file saved to disk is listed on Home like one opened from there.
        rememberRecentFile(path, state.documentKind)
        onSavedToNewFile?.()
      }
      startWatchingFile()
      return wrote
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
      setStorageBinding(null)
      setDocumentKeeper(null)
      setFileHandle(handle)
      setFilePath(null)
      state.documentName = documentNameFromFigPath(handle.name)
      try {
        const wrote = await writeWithProgress()
        if (wrote) {
          setSourceIdentity({ handle, path: null })
          onSavedToNewFile?.()
        }
        startWatchingFile()
        return wrote
      } catch (error) {
        if (!isFileWriteRefused(error)) throw error
        // The browser gave out the file but will not write to it: download it under that name,
        // and forget the file, so the tab is not taken for it. The refused write may have read
        // part of the stream, so the download writes the document again.
        setFileHandle(null)
        setSourceIdentity({ handle: null, path: null })
        return downloadBuilt(handle.name)
      }
    }

    const filename = prompt(
      messageStores.files.get().saveAsPrompt,
      getDownloadName() ?? documentFileName(state.documentName, state.documentKind)
    )
    if (!filename) return false
    return downloadBuilt(filename)
  }

  async function download(filename: string, stream: ReadableStream<Uint8Array>) {
    downloadBlob(await new Response(stream).blob(), filename, 'application/octet-stream')
  }

  /** A download builds its stream only once the person has chosen the name. */
  async function downloadBuilt(filename: string): Promise<boolean> {
    setStorageBinding(null)
    setDocumentKeeper(null)
    setDownloadName(filename)
    // Named first, as the other targets are, so the archive's meta.json records the new name.
    state.documentName = documentNameFromFigPath(filename)
    return withProgress(async (progress) => {
      const { stream, version } = await buildVersionedFigStream()
      await download(filename, progress.track(stream))
      await onDownloadSuccess?.(version)
      return true
    })
  }

  return { saveFigFile, saveFigFileAs, writeDocument }
}
