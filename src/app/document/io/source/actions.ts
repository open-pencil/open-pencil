import { createEventHook } from '@vueuse/core'

import type { Editor, EditorState } from '@open-pencil/core'
import {
  exportFigFile,
  exportFigFileStream,
  madeDuplicateResourcesLocal
} from '@open-pencil/core/io/formats/fig'
import { createMutex } from '@open-pencil/std/async'

import { createAutosave } from '@/app/document/autosave'
import { isFileWriteRefused } from '@/app/document/io/capability'
import { createDocumentChanges } from '@/app/document/io/changes'
import {
  documentFileName,
  documentNameFromFigPath,
  downloadNameFromPath,
  figDownloadName,
  isFigArchiveName
} from '@/app/document/io/names'
import { createSaveActions } from '@/app/document/io/save/actions'
import { createDocumentSourceState } from '@/app/document/io/source/state'
import type { DocumentKeeper, DocumentSourceAccess } from '@/app/document/io/types'
import { createDocumentRecovery } from '@/app/document/recovery'
import { createRecoveryCover } from '@/app/document/recovery/cover'
import { recoveryEnabled } from '@/app/document/recovery/preferences'
import { storageLocationOf } from '@/app/integrations/storage/location'
import { storageKeepsComments } from '@/app/integrations/storage/providers'
import type { StorageDocumentBinding, StorageLocation } from '@/app/integrations/storage/types'
import { cacheRecentFileCover, drawHomeCardCover } from '@/app/recent-files'
import { createCanvasId } from '@/app/storage/id'
import { isTauri } from '@/app/tauri/env'
import { trackDocumentFormat } from '@/app/telemetry'

type DocumentSourceState = EditorState & {
  documentName: string
  autosaveEnabled: boolean
  roomKeepsEdits: boolean
}

export { createDocumentSourceState }

type DocumentSourceOptions = DocumentSourceAccess & {
  editor: Editor
  state: DocumentSourceState
  stopWatchingFile: () => void
  startWatchingFile: () => Promise<void>
  getRenderer: () => Editor['renderer']
}

export function createDocumentSourceActions({
  editor,
  state,
  stopWatchingFile,
  startWatchingFile,
  getFileHandle,
  setFileHandle,
  getFilePath,
  setFilePath,
  getDownloadName,
  setDownloadName,
  getStorageBinding,
  setStorageBinding,
  getDocumentKeeper,
  setDocumentKeeper,
  hasWritableSource,
  setSourceIdentity,
  getSavedVersion,
  setSavedVersion,
  setLastWriteTime,
  getRenderer
}: DocumentSourceOptions) {
  const changes = createDocumentChanges(editor)
  const saveTargets = createMutex()
  let disposed = false

  function runSave<T>(save: () => Promise<T> | T): Promise<T | false> {
    return saveTargets.run(() => (disposed ? false : save()))
  }

  /** Runs a save, marking the revision it started from saved if it succeeds, releasing it if not. */
  async function saveAndTrack(save: () => Promise<boolean>) {
    const revision = changes.capture()
    let saved = false
    try {
      saved = await save()
    } finally {
      if (saved) changes.markSaved(revision)
      else changes.release(revision)
    }
    return saved
  }

  function figExportOptions() {
    const renderer = getRenderer()
    return {
      ck: renderer?.ck,
      renderer: renderer ?? undefined,
      pageId: state.currentPageId,
      documentName: state.documentName
    }
  }

  /**
   * The document as its next save writes it. Storage that keeps comments itself, as Cloud does,
   * gets the file without them; every other target, a download included, keeps them.
   */
  function buildFigStream() {
    const withoutComments = storageKeepsComments(getStorageBinding()?.providerId)
    return exportFigFileStream(editor.graph, { ...figExportOptions(), withoutComments })
  }

  /**
   * A write changes the file's time, which keys its Home preview, so the sharp cover is drawn
   * again for it; without it Home falls back to the small cover inside the file. An edit made
   * while `version` was being written is not in the file, so the cover is left to the next save.
   */
  function recacheRecentCover(version: number) {
    const path = getFilePath()
    const renderer = getRenderer()
    if (!isTauri() || !path || !renderer || !isFigArchiveName(path)) return
    if (changes.revision() !== version) return
    void cacheSavedFileCover(path, renderer).catch((error: unknown) => {
      console.warn('[Recent files] Could not cache the preview after saving', error)
    })
  }

  async function cacheSavedFileCover(path: string, renderer: NonNullable<Editor['renderer']>) {
    const cover = drawHomeCardCover(editor, renderer)
    if (cover) {
      await cacheRecentFileCover(path, cover)
    }
  }

  function buildRecoveryFigFile() {
    return exportFigFile(editor.graph, {
      pageId: state.currentPageId,
      documentName: state.documentName
    })
  }

  const recovery = createDocumentRecovery({
    state,
    version: changes.revision,
    isEnabled: () => recoveryEnabled.value,
    buildFigFile: buildRecoveryFigFile,
    buildCover: createRecoveryCover(editor, () => {
      const renderer = getRenderer()
      return renderer ? drawHomeCardCover(editor, renderer) : null
    }),
    autosaves: () => hasWritableSource() && state.autosaveEnabled
  })

  const {
    saveFigFileInPlace,
    saveFigFileAs: pickAndSaveFigFile,
    writeFile
  } = createSaveActions({
    state,
    version: changes.revision,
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
    buildCover: (draw) => {
      const renderer = getRenderer()
      return renderer ? draw(editor.graph, renderer, state.currentPageId) : null
    },
    startWatchingFile: () => {
      if (!disposed) void startWatchingFile()
    },
    onWriteSuccess: (version) => {
      recacheRecentCover(version)
      return recovery.markProtectedVersion(version)
    },
    onDownloadSuccess: (version) => recovery.markProtectedVersion(version)
  })

  const autosaveFailed = createEventHook<unknown>()
  const autosave = createAutosave({
    state,
    version: changes.revision,
    getSavedVersion,
    hasWritableSource,
    saveCurrentDocument: () =>
      saveTargets.run(async () => {
        const version = changes.revision()
        if (
          disposed ||
          !state.autosaveEnabled ||
          !hasWritableSource() ||
          version <= getSavedVersion()
        ) {
          return
        }
        await saveAndTrack(async () => writeFile(await buildFigStream(), version))
      }),
    onFailed: (error) => void autosaveFailed.trigger(error)
  })

  function markDocumentSaved() {
    changes.markSaved()
    setSavedVersion(changes.revision())
  }

  /**
   * Marks a document just opened as saved, unless opening repaired it, as a file OpenPencil 0.17
   * saved with a library resource pasted twice: that repair is a change the file does not have
   * yet, which an autosave or the next save writes. Remove the repair check in 0.19.
   */
  function markDocumentOpened() {
    markDocumentSaved()
    if (madeDuplicateResourcesLocal(editor.graph)) changes.markChanged()
  }

  // Only names the person gives; a save's provisional name and the room's own are no rename.
  const renamed = createEventHook<string>()
  let renameGeneration = 0

  function renameDocument(name: string) {
    const trimmed = name.trim()
    if (state.hostRestrictions.readOnly || !trimmed || trimmed === state.documentName) return
    state.documentName = trimmed
    renameGeneration++
    // Storage keeps the name with the document; a file's name is its path, which saving leaves as is.
    if (getStorageBinding()) changes.markChanged()
    void renamed.trigger(trimmed)
  }

  function setDocumentSource(
    fileName: string,
    sourceFormat: string,
    handle?: FileSystemFileHandle,
    path?: string
  ) {
    stopWatchingFile()
    setStorageBinding(null)
    setDocumentKeeper(null)
    const isFig = sourceFormat === 'fig'
    setFileHandle(isFig ? (handle ?? null) : null)
    setFilePath(isFig ? (path ?? null) : null)
    setDownloadName(figDownloadName(fileName, sourceFormat))
    setSourceIdentity({ handle: handle ?? null, path: path ?? null })
    markDocumentOpened()
    void recovery.markProtectedVersion(changes.revision())
    trackDocumentFormat('document_opened', sourceFormat)
    if (isFig && (handle || path)) {
      void startWatchingFile()
    }
  }

  function setStorageDocumentSource(binding: StorageDocumentBinding, documentName: string) {
    stopWatchingFile()
    setFileHandle(null)
    setFilePath(null)
    setDownloadName(documentFileName(documentName, state.documentKind))
    setSourceIdentity({ handle: null, path: null })
    setDocumentKeeper(null)
    setStorageBinding(binding)
    state.documentName = documentName
    state.autosaveEnabled = true
    markDocumentOpened()
    void recovery.markProtectedVersion(changes.revision())
  }

  /**
   * Saves the open document through `keeper`, such as the page the app is framed in, from now on.
   * It stays named as it was opened, and counts as saved.
   */
  function setKeptDocumentSource(keeper: DocumentKeeper) {
    stopWatchingFile()
    setFileHandle(null)
    setFilePath(null)
    setStorageBinding(null)
    setSourceIdentity({ handle: null, path: null })
    setDocumentKeeper(keeper)
    markDocumentSaved()
    void recovery.markProtectedVersion(changes.revision())
  }

  function setPlannedFilePath(path: string) {
    stopWatchingFile()
    setStorageBinding(null)
    setDocumentKeeper(null)
    setFileHandle(null)
    setFilePath(path)
    const downloadName = downloadNameFromPath(path)
    setDownloadName(downloadName)
    state.documentName = documentNameFromFigPath(downloadName)
  }

  let retargeting = false

  /** Where the document saves now, compared by identity to see whether anything moved it. */
  function currentTarget() {
    return {
      filePath: getFilePath(),
      fileHandle: getFileHandle(),
      storageBinding: getStorageBinding(),
      keeper: getDocumentKeeper(),
      downloadName: getDownloadName()
    }
  }

  /** Restores the original source after a failed write. Call while holding saveTargets. */
  async function withSaveTarget(
    planTarget: () => void,
    save: () => Promise<boolean>,
    rollback: 'always' | 'existing-source' = 'always'
  ): Promise<boolean> {
    const previous = { ...currentTarget(), documentName: state.documentName }
    const restorePrevious = rollback === 'always' || hasWritableSource()
    const startRename = renameGeneration
    planTarget()
    const planned = currentTarget()
    const plannedName = state.documentName
    const restore = (error?: unknown) => {
      if (disposed) return
      // A first picked file remains available for retry if the browser can write to it.
      if (!restorePrevious && !isFileWriteRefused(error)) return
      const now = currentTarget()
      const moved =
        now.filePath !== planned.filePath ||
        now.fileHandle !== planned.fileHandle ||
        now.storageBinding !== planned.storageBinding ||
        now.keeper !== planned.keeper ||
        now.downloadName !== planned.downloadName
      if (moved) return
      setStorageBinding(previous.storageBinding)
      setDocumentKeeper(previous.keeper)
      setFileHandle(previous.fileHandle)
      setFilePath(previous.filePath)
      setDownloadName(previous.downloadName)
      const renamedWhileSaving = renameGeneration !== startRename
      if (!renamedWhileSaving && state.documentName === plannedName) {
        state.documentName = previous.documentName
      }
      if (
        renamedWhileSaving &&
        previous.storageBinding &&
        !planned.storageBinding &&
        state.documentName !== previous.documentName
      ) {
        changes.markChanged()
      }
      if (previous.filePath || previous.fileHandle) void startWatchingFile()
    }
    try {
      const saved = await saveAndTrack(save)
      if (!saved) restore()
      return saved
    } catch (error) {
      restore(error)
      throw error
    }
  }

  async function saveFigFile(): Promise<boolean> {
    const saved = await runSave(() =>
      hasWritableSource() || getDownloadName() ? saveAndTrack(saveFigFileInPlace) : null
    )
    return saved ?? saveFigFileAs()
  }

  async function saveFigFileAs(): Promise<boolean> {
    return disposed ? false : pickAndSaveFigFile()
  }

  async function saveToNewTarget(planTarget: () => void, onSaved: () => void): Promise<boolean> {
    if (retargeting) return false
    retargeting = true
    try {
      return await runSave(async () => {
        const saved = await withSaveTarget(planTarget, saveFigFileInPlace)
        if (saved && !disposed) onSaved()
        return saved
      })
    } finally {
      retargeting = false
    }
  }

  async function saveFigFileToPath(path: string): Promise<boolean> {
    // Only the desktop app writes paths; a browser would fall back to a download.
    if (!isTauri()) return false
    return saveToNewTarget(
      () => setPlannedFilePath(path),
      () => void startWatchingFile()
    )
  }

  /**
   * Hand the document to `write`, such as an MCP server saving it to a path a browser cannot
   * reach, and count it saved as a download is. Where the document saves next does not change.
   */
  async function saveFigFileCopy(write: (data: Uint8Array) => Promise<void>): Promise<boolean> {
    const version = changes.revision()
    await write(await exportFigFile(editor.graph, figExportOptions()))
    await recovery.markProtectedVersion(version)
    return true
  }

  /** Upload the document to storage as a new stored document and keep editing it there. */
  function saveFigFileToStorage(location: StorageLocation): Promise<boolean> {
    return saveToNewTarget(
      () => {
        stopWatchingFile()
        setFileHandle(null)
        setFilePath(null)
        setDocumentKeeper(null)
        setDownloadName(documentFileName(state.documentName, state.documentKind))
        setStorageBinding({ ...storageLocationOf(location), documentId: createCanvasId() })
      },
      () => {
        setSourceIdentity({ handle: null, path: null })
        state.autosaveEnabled = true
      }
    )
  }

  function startWatchingCurrentFile() {
    void startWatchingFile()
  }

  function disposeDocumentIO() {
    disposed = true
    changes.dispose()
    stopWatchingFile()
    autosave.disposeAutosave()
    recovery.disposeRecovery()
  }

  return {
    renameDocument,
    onDocumentRenamed: renamed.on,
    onAutosaveFailed: autosaveFailed.on,
    setDocumentSource,
    setStorageDocumentSource,
    setPlannedFilePath,
    saveFigFileToPath,
    saveFigFileCopy: (write: (data: Uint8Array) => Promise<void>) =>
      saveAndTrack(() => saveFigFileCopy(write)),
    saveFigFileToStorage,
    setKeptDocumentSource,
    startWatchingCurrentFile,
    disposeDocumentIO,
    saveFigFile,
    saveFigFileAs,
    hasUnsavedChanges: changes.hasUnsavedChanges,
    markDocumentSaved,
    markDocumentChanged: changes.markChanged,
    adoptChanges: changes.adopt,
    getStorageBinding,
    getRecoveryId: () => recovery.getRecoveryId(),
    adoptRecoverySnapshot: (id: string) => {
      changes.markChanged()
      return recovery.adoptRecoverySnapshot(id)
    },
    persistRecoveryNow: () => recovery.persistNow(),
    discardRecovery: () => recovery.discardRecovery()
  }
}
