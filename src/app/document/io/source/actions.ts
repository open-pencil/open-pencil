import { createEventHook } from '@vueuse/core'
import { isEqual } from 'es-toolkit'
import { watch } from 'vue'

import type { Editor, EditorState } from '@open-pencil/core'
import {
  exportFigFile,
  exportFigFileStream,
  madeDuplicateResourcesLocal
} from '@open-pencil/core/io/formats/fig'

import { createAutosave } from '@/app/document/autosave'
import { autosaveFilesEnabled, setAutosaveFilesEnabled } from '@/app/document/autosave/preferences'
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
import { createFileGuard, isSamePath } from '@/app/document/io/source/guard'
import { type ChangedFile, readFileModified } from '@/app/document/io/source/modified'
import { trackDocumentSaves } from '@/app/document/io/source/saves'
import { createDocumentSourceState } from '@/app/document/io/source/state'
import type {
  DocumentFileStream,
  DocumentKeeper,
  DocumentSourceAccess
} from '@/app/document/io/types'
import type { SaveGuard } from '@/app/document/io/write'
import { createDocumentRecovery, type RecoverySource } from '@/app/document/recovery'
import { createRecoveryCover } from '@/app/document/recovery/cover'
import { recoveryEnabled } from '@/app/document/recovery/preferences'
import { storageLocationOf } from '@/app/integrations/storage/location'
import { storageKeepsComments } from '@/app/integrations/storage/providers'
import type { StorageDocumentBinding, StorageLocation } from '@/app/integrations/storage/types'
import {
  libraryFileLocations,
  rebaseLibraryFiles,
  restoreLibraryFiles
} from '@/app/libraries/places/files'
import { cacheRecentFileCover, drawHomeCardCover } from '@/app/recent-files'
import { createCanvasId } from '@/app/storage/id'
import type { StorageSaveBase } from '@/app/storage/sync/types'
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
  /** Takes back the offer to reload a changed file, once the document no longer waits on it. */
  withdrawReloadOffer: () => void
  getRenderer: () => Editor['renderer']
}

export function createDocumentSourceActions({
  editor,
  state,
  stopWatchingFile,
  startWatchingFile,
  withdrawReloadOffer,
  getFileHandle,
  setFileHandle,
  getFilePath,
  setFilePath,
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
  getSavedVersion,
  setSavedVersion,
  setLastWriteTime,
  getSourceModified,
  setSourceModified,
  getRenderer
}: DocumentSourceOptions) {
  const changes = createDocumentChanges(editor)

  /** The file the document saves to; a browser's path is the URL it came from, not a file. */
  function sourceFile() {
    return { path: isTauri() ? getFilePath() : null, handle: getFileHandle() }
  }

  const guard = createFileGuard({
    sourceFile,
    getGraph: () => editor.graph,
    getSourceModified,
    pauseAutosave: () => {
      state.autosaveEnabled = false
    }
  })

  /** The file a recovery copy names. */
  function recoverySource(): RecoverySource | null {
    const { path, handle } = sourceFile()
    return path || handle ? { path, handle, modified: getSourceModified() } : null
  }

  // While a save goes to a new target, a recovery copy keeps naming the file the document had:
  // until the write succeeds, the new one is not where the document is.
  let committedSource: RecoverySource | null | undefined
  /**
   * Whether the save in flight named the document's library files from its new folder, which its
   * recovery copy, kept with the file it had, must not record.
   */
  let librariesMoved = false

  // Each reading of the file's time replaces the one before; a time given outright, as a
  // restored copy's, replaces one still being read.
  let modifiedReads = 0

  /** Notes the file's time as the document reads or writes it, or `known` when given. */
  async function noteSourceModified(known?: number | null) {
    const read = ++modifiedReads
    setSourceModified(known ?? null)
    const file = sourceFile()
    if (known !== undefined || (!file.path && !file.handle)) return
    const time = await readFileModified(file)
    if (read === modifiedReads) setSourceModified(time)
  }

  const { saveAndTrack, whenSavesSettled, closeSaves } = trackDocumentSaves(changes)
  let disposed = false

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
  async function buildFigStream(): Promise<DocumentFileStream> {
    // Read before the file is captured, which the export does from the graph as it is now.
    const roomId = getStorageSaveRoom()
    const withoutComments = storageKeepsComments(getStorageBinding()?.providerId)
    const options = { ...figExportOptions(), withoutComments }
    return { stream: await exportFigFileStream(editor.graph, options), roomId }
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

  async function buildRecoveryFigFile() {
    const stream = await exportFigFileStream(editor.graph, {
      pageId: state.currentPageId,
      documentName: state.documentName
    })
    return new Response(stream).blob()
  }

  const recovery = createDocumentRecovery({
    state,
    version: changes.revision,
    layoutVersion: changes.layoutRevision,
    isEnabled: () => recoveryEnabled.value && !librariesMoved,
    buildFigFile: buildRecoveryFigFile,
    buildCover: createRecoveryCover(editor, () => {
      const renderer = getRenderer()
      return renderer ? drawHomeCardCover(editor, renderer) : null
    }),
    autosaves: () => hasWritableSource() && state.autosaveEnabled,
    source: () => (committedSource === undefined ? recoverySource() : committedSource)
  })

  /**
   * Moves the document to the file at `path` as a save does, so the library files it names from
   * its folder are still the same files from the new one.
   */
  function moveToFilePath(path: string | null) {
    const from = getFilePath()
    setFilePath(path)
    // Announced once the document's path and the files it names agree, as a room follows them.
    if (path && path !== from) {
      editor.updateEnabledLibraries(() => rebaseLibraryFiles(editor.graph, from, path))
    }
  }

  const { saveFigFileInPlace, saveFigFileAs, writeDocument } = createSaveActions({
    state,
    version: changes.revision,
    buildFigStream,
    runSave: saveAndTrack,
    withSaveTarget,
    getFilePath,
    setFilePath: moveToFilePath,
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
    buildCover: (draw) => {
      const renderer = getRenderer()
      return renderer ? draw(editor.graph, renderer, state.currentPageId) : null
    },
    listStatuses: (list) => list(editor.graph),
    startWatchingFile: () => {
      if (!disposed) void startWatchingFile()
    },
    onWriteSuccess: async (version, written) => {
      withdrawReloadOffer()
      // Read before the next save starts, which compares it with the file's time.
      await noteSourceModified(written)
      recacheRecentCover(version)
      return recovery.markProtectedVersion(version)
    },
    onDownloadSuccess: (version) => recovery.markProtectedVersion(version),
    onSavedToNewFile: () => {
      turnAutosave(autosaveFilesEnabled.value)
    }
  })

  /** Whether the document saves to a file, not to storage, a keeper, or a download. */
  function savesToFile() {
    const { path, handle } = sourceFile()
    return Boolean(path || handle) && !getStorageBinding() && !getDocumentKeeper()
  }

  /**
   * Turns autosave on or off for this document; for one that saves to a file, also for the files
   * opened from now on and those open in other tabs.
   */
  function setAutosave(enabled: boolean) {
    turnAutosave(enabled)
    if (savesToFile()) setAutosaveFilesEnabled(enabled)
  }

  /** Edits made while autosave was off save once it turns on, without waiting for another edit. */
  function turnAutosave(enabled: boolean) {
    state.autosaveEnabled = enabled
    if (enabled) autosave.saveCurrent()
  }

  const stopFollowingFilePreference = watch(autosaveFilesEnabled, (enabled) => {
    if (savesToFile()) turnAutosave(enabled)
  })

  const autosaveFailed = createEventHook<unknown>()
  const autosave = createAutosave({
    state,
    version: changes.revision,
    getSavedVersion,
    hasWritableSource,
    // Tracked from its check of the file on, so whoever waits for saves on their way waits for it.
    saveCurrentDocument: async () => {
      await saveAndTrack(async () => {
        // A save it waited for may have written its edits, or moved the document elsewhere.
        const version = changes.revision()
        if (!state.autosaveEnabled || !hasWritableSource() || version <= getSavedVersion()) {
          return false
        }
        return guard.guardAutosave(() => writeDocument(version, { guard: guard.guardSave() }))
      })
    },
    onFailed: (error) => void autosaveFailed.trigger(error)
  })

  /**
   * Saves in place, unless another program changed the file; `replacing` allows writing over the
   * change a `FileChangedOnDiskError` names, but none made after it. A document that saves nowhere
   * yet asks where, as Save As does, with no save kept waiting while the person chooses.
   */
  async function saveInPlace({ replacing }: { replacing?: ChangedFile } = {}): Promise<boolean> {
    let savesNowhere = false
    const saved = await saveAndTrack(async () => {
      savesNowhere = !hasWritableSource() && !getDownloadName()
      return savesNowhere ? false : saveFigFileInPlace(guard.guardSave(replacing))
    })
    return savesNowhere ? saveFigFileAs() : saved
  }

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
  let renames = 0

  function renameDocument(name: string) {
    const trimmed = name.trim()
    if (state.hostRestrictions.readOnly || !trimmed || trimmed === state.documentName) return
    state.documentName = trimmed
    renames++
    // Storage keeps the name with the document; a file's name is its path, which saving leaves as is.
    if (getStorageBinding()) changes.markChanged()
    void renamed.trigger(trimmed)
  }

  /**
   * `modified` is the file's time the document was read at, when it is not the file as it is now,
   * as for a restored recovery copy.
   */
  function setDocumentSource(
    fileName: string,
    sourceFormat: string,
    handle?: FileSystemFileHandle,
    path?: string,
    modified?: number | null
  ) {
    stopWatchingFile()
    withdrawReloadOffer()
    setStorageBinding(null)
    setDocumentKeeper(null)
    const isFig = sourceFormat === 'fig'
    setFileHandle(isFig ? (handle ?? null) : null)
    setFilePath(isFig ? (path ?? null) : null)
    setDownloadName(figDownloadName(fileName, sourceFormat))
    setSourceIdentity({ handle: handle ?? null, path: path ?? null })
    void noteSourceModified(modified)
    // An edit made after the document went in, such as an agent's while the page is fitted, is not
    // in the file, so it stays to save.
    const editedSinceOpening = changes.hasUnsavedDocumentEdits()
    markDocumentOpened()
    if (editedSinceOpening) changes.markChanged()
    void recovery.markProtectedVersion(changes.revision())
    trackDocumentFormat('document_opened', sourceFormat)
    if (isFig && (handle || path)) {
      state.autosaveEnabled = autosaveFilesEnabled.value
      void startWatchingFile()
    }
  }

  /**
   * Saves the document to stored `binding` from now on, its content made from `base`: the revision
   * it was read from. Without one, its saves build on what this device's copy holds.
   */
  function setStorageDocumentSource(
    binding: StorageDocumentBinding,
    documentName: string,
    base: StorageSaveBase | null = null
  ) {
    stopWatchingFile()
    setFileHandle(null)
    setFilePath(null)
    setDownloadName(documentFileName(documentName, state.documentKind))
    setSourceIdentity({ handle: null, path: null })
    setDocumentKeeper(null)
    setStorageBinding(binding)
    setStorageSaveBase(base)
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
    moveToFilePath(path)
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

  /**
   * Runs `save` to the target `planTarget` sets, as part of a tracked save; when it fails, the
   * document keeps the source it had. With `keepFirstTarget`, one that had nowhere to save keeps the
   * new target instead, for the next save to retry, unless the browser will not write there. A
   * failure restores nothing once the document has moved on from the planned target, such as to
   * another document opened in its tab.
   */
  async function withSaveTarget(
    planTarget: () => void,
    save: () => Promise<boolean>,
    { keepFirstTarget = false }: { keepFirstTarget?: boolean } = {}
  ): Promise<boolean> {
    const keepsTarget = keepFirstTarget && !hasWritableSource()
    const renamesBefore = renames
    committedSource = recoverySource()
    const previous = {
      ...currentTarget(),
      storageSaveBase: getStorageSaveBase(),
      documentName: state.documentName
    }
    const librariesBefore = libraryFileLocations(editor.graph)
    planTarget()
    const planned = currentTarget()
    const librariesPlanned = libraryFileLocations(editor.graph)
    librariesMoved = !isEqual(librariesBefore, librariesPlanned)
    const plannedName = state.documentName
    const restore = (error?: unknown) => {
      if (disposed || (keepsTarget && !isFileWriteRefused(error))) return
      const now = currentTarget()
      const moved =
        now.filePath !== planned.filePath ||
        now.fileHandle !== planned.fileHandle ||
        now.storageBinding !== planned.storageBinding ||
        now.keeper !== planned.keeper ||
        now.downloadName !== planned.downloadName
      if (moved) return
      setStorageBinding(previous.storageBinding)
      setStorageSaveBase(previous.storageSaveBase)
      setDocumentKeeper(previous.keeper)
      setFileHandle(previous.fileHandle)
      setFilePath(previous.filePath)
      // Exactly as they were, which a first save, with no folder to rebase from, can't rebuild.
      editor.updateEnabledLibraries(() =>
        restoreLibraryFiles(editor.graph, librariesBefore, librariesPlanned, {
          plannedPath: planned.filePath,
          restoredPath: previous.filePath
        })
      )
      setDownloadName(previous.downloadName)
      // A rename made while the save waited stays.
      if (renames === renamesBefore) {
        if (state.documentName === plannedName) state.documentName = previous.documentName
      } else if (
        previous.storageBinding &&
        !planned.storageBinding &&
        state.documentName !== previous.documentName
      ) {
        // Storage keeps the name with the document, and was not its target as the name was given.
        changes.markChanged()
      }
      if (previous.filePath || previous.fileHandle) void startWatchingFile()
    }
    try {
      const saved = await save()
      if (!saved) restore()
      return saved
    } catch (error) {
      restore(error)
      throw error
    } finally {
      committedSource = undefined
      // A copy due while the save waited was skipped, so edits it would have held, made after
      // the save took its copy or kept by a save that failed, get one now; none is written where
      // the save holds them all.
      const copySkipped = librariesMoved
      librariesMoved = false
      if (copySkipped) {
        void recovery.persistNow().catch((error: unknown) => {
          console.warn('[Recovery] Snapshot failed:', error)
        })
      }
    }
  }

  /** Saves to a new target, then runs `onSaved`; a second one while one is in flight is refused. */
  async function saveToNewTarget(
    planTarget: () => void,
    onSaved: () => void,
    guardFor: () => SaveGuard | undefined = () => undefined
  ): Promise<boolean> {
    if (retargeting) return false
    retargeting = true
    try {
      return await saveAndTrack(async () => {
        const saveGuard = guardFor()
        const saved = await withSaveTarget(planTarget, () => saveFigFileInPlace(saveGuard))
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
      () => {
        // An edit made while the save ran saves now, as autosave turns on.
        turnAutosave(autosaveFilesEnabled.value)
        void startWatchingFile()
      },
      // The file it already has may hold changes the document never read; another is the caller's.
      () => (isSamePath(path, getFilePath()) ? guard.guardSave() : undefined)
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
  async function saveFigFileToStorage(location: StorageLocation): Promise<boolean> {
    const plan = () => {
      stopWatchingFile()
      setFileHandle(null)
      setFilePath(null)
      setDocumentKeeper(null)
      setDownloadName(documentFileName(state.documentName, state.documentKind))
      setStorageBinding({ ...storageLocationOf(location), documentId: createCanvasId() })
    }
    return saveToNewTarget(plan, () => {
      setSourceIdentity({ handle: null, path: null })
      turnAutosave(true)
    })
  }

  function startWatchingCurrentFile() {
    void startWatchingFile()
  }

  function disposeDocumentIO() {
    disposed = true
    closeSaves()
    withdrawReloadOffer()
    stopFollowingFilePreference()
    changes.dispose()
    stopWatchingFile()
    autosave.disposeAutosave()
    recovery.disposeRecovery()
  }

  return {
    renameDocument,
    onDocumentRenamed: renamed.on,
    onAutosaveFailed: autosaveFailed.on,
    setAutosave,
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
    saveFigFile: saveInPlace,
    savesTo: guard.savesTo,
    saveFigFileAs,
    whenSavesSettled,
    hasUnsavedChanges: changes.hasUnsavedChanges,
    hasUnsavedDocumentEdits: changes.hasUnsavedDocumentEdits,
    lastEditedAt: changes.editedAt,
    markDocumentSaved,
    /** Notes the file's time the document was read at: `modified` when it was read beforehand. */
    noteSourceRead: (modified?: number | null) => void noteSourceModified(modified),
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
