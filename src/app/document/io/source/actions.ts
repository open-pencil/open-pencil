import { createEventHook } from '@vueuse/core'

import type { Editor, EditorState } from '@open-pencil/core'
import {
  exportFigFile,
  exportFigFileStream,
  madeDuplicateResourcesLocal
} from '@open-pencil/core/io/formats/fig'

import { createAutosave } from '@/app/document/autosave'
import { createDocumentChanges } from '@/app/document/io/changes'
import {
  documentFileName,
  documentNameFromFigPath,
  downloadNameFromPath,
  figDownloadName,
  isFigArchiveName,
  savesToSource
} from '@/app/document/io/names'
import { createSaveActions } from '@/app/document/io/save/actions'
import { readFileModified } from '@/app/document/io/source/modified'
import { createDocumentSourceState } from '@/app/document/io/source/state'
import type { DocumentKeeper, DocumentSourceAccess } from '@/app/document/io/types'
import { createDocumentRecovery, type RecoverySource } from '@/app/document/recovery'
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
  getSourceModified,
  setSourceModified,
  getRenderer
}: DocumentSourceOptions) {
  const changes = createDocumentChanges(editor)

  /** The file the document saves to; a browser's path is the URL it came from, not a file. */
  function sourceFile() {
    return { path: isTauri() ? getFilePath() : null, handle: getFileHandle() }
  }

  /** The file a recovery copy names. */
  function recoverySource(): RecoverySource | null {
    const { path, handle } = sourceFile()
    return path || handle ? { path, handle, modified: getSourceModified() } : null
  }

  // While a save goes to a new target, a recovery copy keeps naming the file the document had:
  // until the write succeeds, the new one is not where the document is.
  let committedSource: RecoverySource | null | undefined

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
   * The document as its next save writes it. Pixel art writes its `.aseprite` to a file or a
   * download; storage keeps every kind as a `.fig`, pixel art marked as such. Storage that keeps
   * comments itself, as Cloud does, gets the file without them; every other target keeps them.
   */
  async function buildDocumentStream(): Promise<ReadableStream<Uint8Array>> {
    const binding = getStorageBinding()
    if (state.documentKind === 'pixel' && !binding) return new Blob([await spriteBytes()]).stream()
    const withoutComments = storageKeepsComments(binding?.providerId)
    return exportFigFileStream(editor.graph, { ...figExportOptions(), withoutComments })
  }

  /** Pixel art's `.aseprite`, its writer loaded on first use: most sessions never save a sprite. */
  async function spriteBytes(): Promise<Uint8Array<ArrayBuffer>> {
    const { writeAsepriteDocument } = await import('@open-pencil/core/io/formats/aseprite')
    return writeAsepriteDocument(editor.graph)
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
    layoutVersion: changes.layoutRevision,
    isEnabled: () => recoveryEnabled.value,
    buildFigFile: buildRecoveryFigFile,
    buildCover: createRecoveryCover(editor, () => {
      const renderer = getRenderer()
      return renderer ? drawHomeCardCover(editor, renderer) : null
    }),
    autosaves: () => hasWritableSource() && state.autosaveEnabled,
    source: () => (committedSource === undefined ? recoverySource() : committedSource)
  })

  const { saveFigFile, saveFigFileAs, writeFile } = createSaveActions({
    state,
    version: changes.revision,
    buildDocumentStream,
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
      void startWatchingFile()
    },
    onWriteSuccess: (version) => {
      void noteSourceModified()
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
    saveCurrentDocument: async (version) => {
      await saveAndTrack(async () => writeFile(await buildDocumentStream(), version))
    },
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

  function renameDocument(name: string) {
    const trimmed = name.trim()
    if (state.hostRestrictions.readOnly || !trimmed || trimmed === state.documentName) return
    state.documentName = trimmed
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
    setStorageBinding(null)
    setDocumentKeeper(null)
    const native = savesToSource(sourceFormat)
    setFileHandle(native ? (handle ?? null) : null)
    setFilePath(native ? (path ?? null) : null)
    setDownloadName(figDownloadName(fileName, sourceFormat))
    setSourceIdentity({ handle: handle ?? null, path: path ?? null })
    void noteSourceModified(modified)
    markDocumentOpened()
    void recovery.markProtectedVersion(changes.revision())
    trackDocumentFormat('document_opened', sourceFormat)
    if (native && (handle || path)) {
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

  /**
   * Save to a new target; when the write fails, the document keeps the source it had. A second
   * retarget while one is in flight is refused, and a failure restores nothing once the document
   * has moved on from the planned target, such as to a file Save As chose meanwhile, so a failure
   * never restores over another save's target.
   */
  async function saveToNewTarget(planTarget: () => void): Promise<boolean> {
    if (retargeting) return false
    retargeting = true
    committedSource = recoverySource()
    const previous = { ...currentTarget(), documentName: state.documentName }
    planTarget()
    const planned = currentTarget()
    const plannedName = state.documentName
    const restore = () => {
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
      // A rename made while the save waited stays.
      if (state.documentName === plannedName) state.documentName = previous.documentName
      if (previous.filePath || previous.fileHandle) void startWatchingFile()
    }
    try {
      const saved = await saveAndTrack(saveFigFile)
      if (!saved) restore()
      return saved
    } catch (error) {
      restore()
      throw error
    } finally {
      retargeting = false
      committedSource = undefined
    }
  }

  async function saveFigFileToPath(path: string): Promise<boolean> {
    // Only the desktop app writes paths; a browser would fall back to a download.
    if (!isTauri()) return false
    const saved = await saveToNewTarget(() => setPlannedFilePath(path))
    if (saved) void startWatchingFile()
    return saved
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

  /**
   * As `saveFigFileCopy`, but the document's own file, as a path or page that names it by its
   * kind expects: pixel art's `.aseprite`, any other kind's `.fig`.
   */
  async function saveDocumentCopy(write: (data: Uint8Array) => Promise<void>): Promise<boolean> {
    if (state.documentKind !== 'pixel') return saveFigFileCopy(write)
    const version = changes.revision()
    await write(await spriteBytes())
    await recovery.markProtectedVersion(version)
    return true
  }

  /** Upload the document to storage as a new stored document and keep editing it there. */
  async function saveFigFileToStorage(location: StorageLocation): Promise<boolean> {
    const saved = await saveToNewTarget(() => {
      stopWatchingFile()
      setFileHandle(null)
      setFilePath(null)
      setDocumentKeeper(null)
      setDownloadName(documentFileName(state.documentName, state.documentKind))
      setStorageBinding({ ...storageLocationOf(location), documentId: createCanvasId() })
    })
    if (saved) {
      setSourceIdentity({ handle: null, path: null })
      state.autosaveEnabled = true
    }
    return saved
  }

  function startWatchingCurrentFile() {
    void startWatchingFile()
  }

  function disposeDocumentIO() {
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
    saveDocumentCopy: (write: (data: Uint8Array) => Promise<void>) =>
      saveAndTrack(() => saveDocumentCopy(write)),
    saveFigFileToStorage,
    setKeptDocumentSource,
    startWatchingCurrentFile,
    disposeDocumentIO,
    saveFigFile: () => saveAndTrack(saveFigFile),
    saveFigFileAs: () => saveAndTrack(saveFigFileAs),
    hasUnsavedChanges: changes.hasUnsavedChanges,
    markDocumentSaved,
    /** Notes the file's time once the document is read from it again. */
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
