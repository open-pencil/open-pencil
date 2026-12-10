import { messageStores } from '@open-pencil/vue/i18n'

import { downloadBlob } from '@/app/document/io/browser'
import { isFileWriteRefused } from '@/app/document/io/capability'
import { documentFileName, documentNameFromFigPath } from '@/app/document/io/names'
import { startSaveProgress, type SaveProgress } from '@/app/document/io/save/feedback'
import { chooseBrowserFigSaveHandle, chooseTauriFigSavePath } from '@/app/document/io/save/targets'
import type { NamedDocumentState } from '@/app/document/io/state'
import type { DocumentSourceAccess } from '@/app/document/io/types'
import { createDocumentWriter } from '@/app/document/io/write'
import type { StorageCoverDrawer } from '@/app/integrations/storage/types'
import { rememberRecentFile } from '@/app/recent-files'
import { IS_TAURI } from '@/constants'

type SaveActionsOptions = Omit<
  DocumentSourceAccess,
  'getSavedVersion' | 'getSourceModified' | 'setSourceModified'
> & {
  state: NamedDocumentState
  /** The document's content revision, recorded as the saved version. */
  version: () => number
  /** The `.fig`, encoded and compressed, streaming as its target writes it. */
  buildFigStream: () => Promise<ReadableStream<Uint8Array>>
  startWatchingFile: () => void
  /** Draws the cover storage shows of the document as it is saved, with the provider's `draw`. */
  buildCover?: (draw: StorageCoverDrawer) => Uint8Array | null
  onWriteSuccess?: (version: number) => void | Promise<void>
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
  getDocumentKeeper,
  setDocumentKeeper,
  hasWritableSource,
  setSourceIdentity,
  setSavedVersion,
  setLastWriteTime,
  startWatchingFile,
  buildCover,
  onWriteSuccess,
  onDownloadSuccess,
  onSavedToNewFile
}: SaveActionsOptions) {
  const writeFile = createDocumentWriter({
    state,
    getFilePath,
    getFileHandle,
    getStorageBinding,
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
    return { stream: await buildFigStream(), version }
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

  function saveFigFile() {
    const filePath = getFilePath()
    const fileHandle = getFileHandle()
    const storageBinding = getStorageBinding()
    const downloadName = getDownloadName()
    if (hasWritableSource()) {
      return withProgress(async (progress) => {
        const { stream, version } = await buildVersionedFigStream()
        const wrote = await writeFile(progress.track(stream), version)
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
      const path = await chooseTauriFigSavePath(state.documentKind)
      if (!path) return false
      // Until the new file is written, the document still belongs where it was.
      const previous = {
        path: getFilePath(),
        handle: getFileHandle(),
        storage: getStorageBinding(),
        keeper: getDocumentKeeper(),
        name: state.documentName
      }
      setStorageBinding(null)
      setDocumentKeeper(null)
      setFilePath(path)
      setFileHandle(null)
      state.documentName = documentNameFromFigPath(path)
      let wrote = false
      try {
        wrote = await withProgress(async (progress) => {
          const { stream, version } = await buildVersionedFigStream()
          return writeFile(progress.track(stream), version)
        })
      } finally {
        if (!wrote) {
          setFilePath(previous.path)
          setFileHandle(previous.handle)
          setStorageBinding(previous.storage)
          setDocumentKeeper(previous.keeper)
          state.documentName = previous.name
        }
      }
      if (wrote) {
        setSourceIdentity({ handle: null, path })
        // A file saved to disk is listed on Home like one opened from there.
        rememberRecentFile(path, state.documentKind)
        onSavedToNewFile?.()
      }
      startWatchingFile()
      return wrote
    }

    // The picker helper returns null when the browser has no File System Access API.
    const handle = await chooseBrowserFigSaveHandle(state.documentKind)
    if (handle) {
      setStorageBinding(null)
      setDocumentKeeper(null)
      setFileHandle(handle)
      setFilePath(null)
      state.documentName = documentNameFromFigPath(handle.name)
      try {
        const wrote = await withProgress(async (progress) => {
          const { stream, version } = await buildVersionedFigStream()
          return writeFile(progress.track(stream), version)
        })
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
      getDownloadName() ?? documentFileName('Untitled', state.documentKind)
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

  return { saveFigFile, saveFigFileAs, writeFile }
}
