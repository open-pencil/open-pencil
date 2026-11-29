import { messageStores } from '@open-pencil/vue/i18n'

import { downloadBlob } from '@/app/document/io/browser'
import { isFileWriteRefused } from '@/app/document/io/capability'
import { documentFileName, documentNameFromFigPath } from '@/app/document/io/names'
import { startSaveProgress, type SaveProgress } from '@/app/document/io/save/feedback'
import { chooseBrowserFigSaveHandle, chooseTauriFigSavePath } from '@/app/document/io/save/targets'
import type { NamedDocumentState } from '@/app/document/io/state'
import type { DocumentSourceAccess } from '@/app/document/io/types'
import { androidDocumentName, createDocumentWriter } from '@/app/document/io/write'
import type { StorageCoverDrawer } from '@/app/integrations/storage/types'
import { rememberRecentFile } from '@/app/recent-files'
import { IS_TAURI } from '@/constants'

type SaveActionsOptions = Omit<DocumentSourceAccess, 'getSavedVersion'> & {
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
  hasWritableSource,
  setSourceIdentity,
  setSavedVersion,
  setLastWriteTime,
  startWatchingFile,
  buildCover,
  onWriteSuccess,
  onDownloadSuccess
}: SaveActionsOptions) {
  const writeFile = createDocumentWriter({
    state,
    getFilePath,
    getFileHandle,
    getStorageBinding,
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
      // Android's picker returns a document URI rather than a path: there is no path to
      // watch, and the name comes from the provider instead of from the string.
      const isDocumentURI = path.startsWith('content://')
      const previous = {
        filePath: getFilePath(),
        fileHandle: getFileHandle(),
        storageBinding: getStorageBinding(),
        downloadName: getDownloadName(),
        documentName: state.documentName
      }
      // The target is stored before the write is attempted. A write that fails would leave
      // the document pointing at a file it never wrote, and the next plain Save would keep
      // writing there, so the target is put back the way it was.
      const restore = () => {
        setStorageBinding(previous.storageBinding)
        setFileHandle(previous.fileHandle)
        setFilePath(previous.filePath)
        setDownloadName(previous.downloadName)
        state.documentName = previous.documentName
      }
      setStorageBinding(null)
      setFilePath(path)
      setFileHandle(null)
      if (isDocumentURI) {
        // The save sheet lets the person rename the file, so the editor takes the name the
        // provider now holds instead of keeping the one the document had before.
        const picked = await androidDocumentName(path)
        if (picked) state.documentName = documentNameFromFigPath(picked)
      } else {
        state.documentName = documentNameFromFigPath(path)
      }
      try {
        const wrote = await withProgress(async (progress) => {
          const { stream, version } = await buildVersionedFigStream()
          return writeFile(progress.track(stream), version)
        })
        if (!wrote) {
          restore()
          return false
        }
        setSourceIdentity({ handle: null, path })
        // A file saved to disk is listed on Home like one opened from there. A content://
        // document has no watchable path, so no file watcher starts for it.
        if (!isDocumentURI) {
          rememberRecentFile(path, state.documentKind)
          startWatchingFile()
        }
        return true
      } catch (error) {
        restore()
        throw error
      }
    }

    // The picker helper returns null when the browser has no File System Access API.
    const handle = await chooseBrowserFigSaveHandle(state.documentKind)
    if (handle) {
      setStorageBinding(null)
      setFileHandle(handle)
      setFilePath(null)
      state.documentName = documentNameFromFigPath(handle.name)
      try {
        const wrote = await withProgress(async (progress) => {
          const { stream, version } = await buildVersionedFigStream()
          return writeFile(progress.track(stream), version)
        })
        if (wrote) setSourceIdentity({ handle, path: null })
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
