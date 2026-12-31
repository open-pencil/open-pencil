import { isEqual } from 'es-toolkit'

import type { Editor } from '@open-pencil/core'

import { isFileWriteRefused } from '@/app/document/io/capability'
import type { DocumentSourceAccess } from '@/app/document/io/types'
import type { RecoverySource } from '@/app/document/recovery'
import { libraryFileLocations, restoreLibraryFiles } from '@/app/libraries/places/files'

type SaveTargetOptions = Pick<
  DocumentSourceAccess,
  | 'getFilePath'
  | 'setFilePath'
  | 'getFileHandle'
  | 'setFileHandle'
  | 'getDownloadName'
  | 'setDownloadName'
  | 'getStorageBinding'
  | 'setStorageBinding'
  | 'getStorageSaveBase'
  | 'setStorageSaveBase'
  | 'getDocumentKeeper'
  | 'setDocumentKeeper'
  | 'hasWritableSource'
> & {
  editor: Editor
  state: { documentName: string }
  currentRecoverySource: () => RecoverySource | null
  /** How many names the person has given the document. */
  countRenames: () => number
  markChanged: () => void
  startWatchingFile: () => void
  isClosed: () => boolean
  persistRecovery: () => Promise<void>
}

/** Moves a document to the target a save tries, and back when the save fails. */
export function createSaveTargets({
  editor,
  state,
  currentRecoverySource,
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
  getDocumentKeeper,
  setDocumentKeeper,
  hasWritableSource,
  countRenames,
  markChanged,
  startWatchingFile,
  isClosed,
  persistRecovery
}: SaveTargetOptions) {
  // While a save goes to a new target, a recovery copy keeps naming the file the document had:
  // until the write succeeds, the new one is not where the document is.
  let committedSource: RecoverySource | null | undefined
  /**
   * Whether the save in flight named the document's library files from its new folder, which its
   * recovery copy, kept with the file it had, must not record.
   */
  let librariesMoved = false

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
    const renamesBefore = countRenames()
    committedSource = currentRecoverySource()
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
      if (isClosed() || (keepsTarget && !isFileWriteRefused(error))) return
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
      if (countRenames() === renamesBefore) {
        if (state.documentName === plannedName) state.documentName = previous.documentName
      } else if (
        previous.storageBinding &&
        !planned.storageBinding &&
        state.documentName !== previous.documentName
      ) {
        // Storage keeps the name with the document, and was not its target as the name was given.
        markChanged()
      }
      if (previous.filePath || previous.fileHandle) startWatchingFile()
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
        void persistRecovery().catch((error: unknown) => {
          console.warn('[Recovery] Snapshot failed:', error)
        })
      }
    }
  }

  return {
    withSaveTarget,
    /** The file a recovery copy names now. */
    recoverySource: () =>
      committedSource === undefined ? currentRecoverySource() : committedSource,
    librariesMoved: () => librariesMoved
  }
}
