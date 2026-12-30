import type { Editor, EditorState } from '@open-pencil/core'
import { prefetchFigmaSchema } from '@open-pencil/core/clipboard'

import { downloadBlob, fitPageToViewport } from '@/app/document/io/browser'
import { createDOMOpenActions } from '@/app/document/io/dom'
import { createOpenActions, createReloadActions } from '@/app/document/io/read'
import type { ConflictChoice } from '@/app/document/io/save/conflict/prompt'
import {
  createDocumentSourceActions,
  createDocumentSourceState
} from '@/app/document/io/source/actions'
import type { ChangedFile } from '@/app/document/io/source/modified'
import { createFileWatcher } from '@/app/document/io/watch/watcher'
import type { EditorPreparationController } from '@/app/editor/preparation/controller'

type DocumentIOState = EditorState & {
  documentName: string
  autosaveEnabled: boolean
  roomKeepsEdits: boolean
  showUI: boolean
}

export function createDocumentIOActions(
  editor: Editor,
  state: DocumentIOState,
  preparationController: EditorPreparationController
) {
  const sourceState = createDocumentSourceState()

  void prefetchFigmaSchema()

  const reloadActions = createReloadActions({
    editor,
    state,
    getFilePath: sourceState.getFilePath,
    getFileHandle: sourceState.getFileHandle,
    hasUnsavedChanges: () => sourceActions.hasUnsavedChanges(),
    getDocumentRevision: () => sourceActions.getDocumentRevision(),
    getLastWriteTime: sourceState.getLastWriteTime,
    whenSavesSettled: () => sourceActions.whenSavesSettled(),
    markDocumentSaved: (modified) => {
      sourceActions.markDocumentSaved()
      sourceActions.noteSourceRead(modified)
    },
    preparationController
  })
  const { reloadFromDisk } = reloadActions
  const { startWatchingFile, stopWatchingFile, disposeFileWatcher } = createFileWatcher({
    getFilePath: sourceState.getFilePath,
    getFileHandle: sourceState.getFileHandle,
    getLastWriteTime: sourceState.getLastWriteTime,
    getSourceModified: sourceState.getSourceModified,
    reloadFromDisk: () => {
      void reloadFromDisk()
    }
  })
  const fitCurrentPageToViewport = (signal?: AbortSignal) => fitPageToViewport(editor, signal)
  const sourceActions = createDocumentSourceActions({
    editor,
    state,
    stopWatchingFile,
    startWatchingFile,
    withdrawReloadOffer: reloadActions.withdrawReloadOffer,
    getRenderer: () => editor.renderer,
    ...sourceState
  })
  const { openFigFile } = createOpenActions({
    editor,
    state,
    setDocumentSource: sourceActions.setDocumentSource,
    fitCurrentPageToViewport,
    preparationController
  })
  const { openDOMFile, importDOMText } = createDOMOpenActions({
    editor,
    state,
    setDocumentSource: sourceActions.setDocumentSource,
    fitCurrentPageToViewport,
    preparationController
  })

  return {
    renameDocument: sourceActions.renameDocument,
    onDocumentRenamed: sourceActions.onDocumentRenamed,
    onAutosaveFailed: sourceActions.onAutosaveFailed,
    setAutosave: sourceActions.setAutosave,
    downloadBlob,
    fitCurrentPageToViewport,
    getDocumentFilePath: sourceState.getFilePath,
    getDocumentFileHandle: sourceState.getFileHandle,
    getSourceIdentity: sourceState.getSourceIdentity,
    getStorageBinding: sourceState.getStorageBinding,
    getStorageSaveBase: sourceState.getStorageSaveBase,
    setStorageSaveBase: sourceState.setStorageSaveBase,
    setStorageSaveRoom: sourceState.setStorageSaveRoom,
    hasWritableSource: sourceState.hasWritableSource,
    getRecoveryId: sourceActions.getRecoveryId,
    adoptRecoverySnapshot: sourceActions.adoptRecoverySnapshot,
    persistRecoveryNow: sourceActions.persistRecoveryNow,
    discardRecovery: sourceActions.discardRecovery,
    setDocumentSource: sourceActions.setDocumentSource,
    setStorageDocumentSource: sourceActions.setStorageDocumentSource,
    setKeptDocumentSource: sourceActions.setKeptDocumentSource,
    setPlannedFilePath: sourceActions.setPlannedFilePath,
    saveFigFileToPath: sourceActions.saveFigFileToPath,
    saveFigFileCopy: sourceActions.saveFigFileCopy,
    saveFigFileToStorage: sourceActions.saveFigFileToStorage,
    startWatchingCurrentFile: sourceActions.startWatchingCurrentFile,
    /** Reloads the file, or with unsaved changes offers to, as when it changed on disk. */
    reloadFromDisk: () => void reloadFromDisk(),
    /** Reads the file again in place of the document, whatever edits it holds. */
    reloadDiscardingChanges: reloadActions.reload,
    /** Asks only about the file the document saves to: one it has left is no longer its to settle. */
    askAboutChange: async (
      { file }: ChangedFile,
      ask: () => Promise<ConflictChoice>
    ): Promise<ConflictChoice> =>
      sourceActions.savesTo(file) ? reloadActions.askInPlaceOfOffer(ask) : 'cancel',
    disposeDocumentIO: () => {
      disposeFileWatcher()
      sourceActions.disposeDocumentIO()
    },
    openFigFile,
    openDOMFile,
    importDOMText,
    hasUnsavedChanges: sourceActions.hasUnsavedChanges,
    hasUnsavedDocumentEdits: sourceActions.hasUnsavedDocumentEdits,
    /**
     * When the document was last changed: by an edit here, or else as its file last was. Null for
     * a document nothing changed since it was made or opened from storage.
     */
    lastEditedAt: () => sourceActions.lastEditedAt() ?? sourceState.getSourceModified(),
    markDocumentSaved: () => sourceActions.markDocumentSaved(),
    markDocumentChanged: sourceActions.markDocumentChanged,
    adoptChanges: sourceActions.adoptChanges,
    saveFigFile: sourceActions.saveFigFile,
    saveFigFileAs: sourceActions.saveFigFileAs,
    whenSavesSettled: sourceActions.whenSavesSettled
  }
}
