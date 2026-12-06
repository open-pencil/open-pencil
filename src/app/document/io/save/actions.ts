import { messageStores } from '@open-pencil/vue/i18n'

import { downloadBlob } from '@/app/document/io/browser'
import { isFileWriteRefused } from '@/app/document/io/capability'
import { documentFileName, documentNameFromFigPath } from '@/app/document/io/names'
import { startSaveProgress, type SaveProgress } from '@/app/document/io/save/feedback'
import { chooseBrowserFigSaveHandle, chooseTauriFigSavePath } from '@/app/document/io/save/targets'
import type { NamedDocumentState } from '@/app/document/io/state'
import type { DocumentSourceAccess, DocumentSourceIdentity } from '@/app/document/io/types'
import { createDocumentWriter } from '@/app/document/io/write'
import type { StorageCoverDrawer } from '@/app/integrations/storage/types'
import { rememberRecentFile } from '@/app/recent-files'
import { IS_TAURI } from '@/constants'

type SaveActionsOptions = Omit<DocumentSourceAccess, 'getSavedVersion'> & {
  state: NamedDocumentState
  /** The document's content revision, recorded as the saved version. */
  version: () => number
  /** The `.fig`, encoded and compressed, streaming as its target writes it. */
  buildFigStream: () => Promise<ReadableStream<Uint8Array>>
  runSave: (save: () => Promise<boolean>) => Promise<boolean>
  withSaveTarget: (
    plan: () => void,
    save: () => Promise<boolean>,
    rollback?: 'always' | 'existing-source'
  ) => Promise<boolean>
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
  getDocumentKeeper,
  setDocumentKeeper,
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

  async function finishDownload(version: number) {
    try {
      await onDownloadSuccess?.(version)
    } catch (error) {
      console.warn('[Recovery] Cleanup after document download failed:', error)
    }
  }

  async function saveFigFileInPlace(): Promise<boolean> {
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
        await finishDownload(version)
        return true
      })
    }
    return false
  }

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
        const wrote = await withProgress(async (progress) => {
          const { stream, version } = await buildVersionedFigStream()
          return writeFile(progress.track(stream), version)
        })
        if (wrote) {
          setSourceIdentity(target)
          // A file saved to disk is listed on Home like one opened from there.
          if (target.path) rememberRecentFile(target.path, state.documentKind)
          startWatchingFile()
        }
        return wrote
      },
      'existing-source'
    )
  }

  async function saveFigFileAs() {
    if (IS_TAURI) {
      const path = await chooseTauriFigSavePath(state.documentKind)
      return path ? runSave(() => writePickedFile({ path, handle: null }, path)) : false
    }

    // The picker helper returns null when the browser has no File System Access API.
    const handle = await chooseBrowserFigSaveHandle(state.documentKind)
    if (handle) {
      return runSave(async () => {
        try {
          return await writePickedFile({ path: null, handle }, handle.name)
        } catch (error) {
          if (!isFileWriteRefused(error)) throw error
          // If the browser refuses the picked file, a download builds the archive again.
          return downloadBuilt(handle.name, true)
        }
      })
    }

    const filename = prompt(
      messageStores.files.get().saveAsPrompt,
      getDownloadName() ?? documentFileName('Untitled', state.documentKind)
    )
    if (!filename) return false
    return runSave(() => downloadBuilt(filename))
  }

  async function download(filename: string, stream: ReadableStream<Uint8Array>) {
    downloadBlob(await new Response(stream).blob(), filename, 'application/octet-stream')
  }

  /** A download builds its stream only once the person has chosen the name. */
  function downloadBuilt(filename: string, clearLocalSource = false): Promise<boolean> {
    return withSaveTarget(
      () => {
        setStorageBinding(null)
        setDocumentKeeper(null)
        if (clearLocalSource) {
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
          if (clearLocalSource) {
            setSourceIdentity({ handle: null, path: null })
            startWatchingFile()
          }
          await finishDownload(version)
          return true
        })
    )
  }

  return { saveFigFileInPlace, saveFigFileAs, writeFile }
}
