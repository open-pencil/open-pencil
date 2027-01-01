import { filename } from 'pathe/utils'

import { resolveEditorProfile, type Editor } from '@open-pencil/core'
import { stopFigReaderWorker } from '@open-pencil/core/io/formats/fig'
import { errorMessage } from '@open-pencil/std/errors'
import { nextFrame } from '@open-pencil/vue/shared/frame'

import { describeDiagnosticError, recordDocumentFailure } from '@/app/diagnostics'
import { viewDiagnosticsAction } from '@/app/diagnostics/view'
import { readFigDocument } from '@/app/document/io/fig'
import { applyImportedDocument } from '@/app/document/io/imported-document'
import { readReloadSource } from '@/app/document/io/reload-source'
import { captureReloadState, restoreReloadState } from '@/app/document/io/reload-state'
import type { ConflictChoice } from '@/app/document/io/save/conflict/prompt'
import { readFileModified } from '@/app/document/io/source/modified'
import type { NamedDocumentState, OpenFileOptions } from '@/app/document/io/state'
import type { EditorPreparationController } from '@/app/editor/preparation/controller'
import { notificationMessages } from '@/app/i18n/notifications'
import { openFailureMessage } from '@/app/i18n/notifications/open-failure'
import { toast, type ToastAction } from '@/app/shell/ui'

type ReloadActionsOptions = {
  editor: Editor
  state: NamedDocumentState
  getFilePath: () => string | null
  getFileHandle: () => FileSystemFileHandle | null
  hasUnsavedChanges: () => boolean
  getDocumentRevision: () => number
  getLastWriteTime: () => number
  whenSavesSettled: () => Promise<void>
  /** `modified` is the file's time, read before its bytes. */
  markDocumentSaved: (modified: number | null) => void
  preparationController: EditorPreparationController
}

export function createOpenActions({
  editor,
  state,
  setDocumentSource,
  fitCurrentPageToViewport,
  preparationController
}: OpenFileOptions) {
  async function openFigFile(file: File, handle?: FileSystemFileHandle, path?: string) {
    const load = preparationController.begin({ kind: 'document-open', subject: file.name })
    let succeeded = false
    try {
      load.update({ phase: 'reading', detail: file.name })
      const modified = await readFileModified({ path, handle })
      await nextFrame()
      load.update({ phase: 'decoding', detail: file.name })
      const imported = await readFigDocument(file, load.signal)
      await nextFrame()
      load.update({ phase: 'materializing', detail: file.name })
      await applyImportedDocument(editor, imported, load)
      // Into a reused tab too, the document opens with the panels its kind starts with.
      state.showUI = resolveEditorProfile(editor.state).panelsOpen
      state.documentName = filename(file.name) ?? file.name
      setDocumentSource(file.name, 'fig', handle, path, modified)
      await fitCurrentPageToViewport()
      load.update({ phase: 'preparing-render', detail: state.documentName })
      editor.requestRender()
      // The document is open by now: a canvas that cannot show it fails the render, not the read.
      await preparationController
        .waitForPresentation(load.id, editor.state)
        .catch((error: unknown) => {
          const message = errorMessage(error)
          load.fail({ code: 'render-failed', message, retryable: true })
          toast.error(notificationMessages.get().operationFailed({ error: message }))
        })
      succeeded = true
    } catch (e) {
      if (load.signal.aborted) return
      const diagnostic = describeDiagnosticError(e)
      load.fail({
        code: 'decode-failed',
        message: errorMessage(e),
        retryable: diagnostic.retryable ?? true
      })
      recordDocumentFailure({
        operation: 'open',
        format: 'fig',
        ...diagnostic,
        retryable: diagnostic.retryable
      })
      console.error('Failed to open .fig file:', e)
      toast.error(
        notificationMessages.get().openFileFailed({
          name: file.name,
          error: openFailureMessage(e)
        }),
        viewDiagnosticsAction()
      )
    } finally {
      if (succeeded) load.complete()
    }
  }

  return { openFigFile }
}

/** The document moved to another file, or was edited, while a reload was reading the one it had. */
class ReloadSupersededError extends Error {
  constructor(readonly offerAgain: boolean) {
    super('The document changed while its file was read')
    this.name = 'ReloadSupersededError'
  }
}

export function createReloadActions({
  editor,
  state,
  getFilePath,
  getFileHandle,
  hasUnsavedChanges,
  getDocumentRevision,
  getLastWriteTime,
  whenSavesSettled,
  markDocumentSaved,
  preparationController
}: ReloadActionsOptions) {
  let offer: { toastId: number; action: ToastAction } | null = null
  /** Questions about the changed file not answered yet, one per save that found it changed. */
  let questions = 0

  function withdrawReloadOffer() {
    if (offer) toast.removeOffer(offer.toastId, offer.action)
    offer = null
  }

  /** Tells later whether the document still has the file it has now, as Save As gives it another. */
  function currentFile() {
    const path = getFilePath()
    const handle = getFileHandle()
    return { path, handle, isCurrent: () => getFilePath() === path && getFileHandle() === handle }
  }

  /**
   * Asks the person about the changed file in place of the offer, which returns when they cancel,
   * as the file still differs. An answer about a file the document has since left counts as one.
   */
  async function askInPlaceOfOffer(ask: () => Promise<ConflictChoice>): Promise<ConflictChoice> {
    const file = currentFile()
    withdrawReloadOffer()
    questions++
    let choice: ConflictChoice
    try {
      choice = await ask()
    } finally {
      questions--
    }
    if (!file.isCurrent()) return 'cancel'
    if (choice === 'cancel' && hasUnsavedChanges()) offerReload()
    return choice
  }

  /**
   * The file changed on disk while the document holds edits: they are kept, as VS Code keeps them,
   * and the person may reload, which discards them.
   */
  function offerReload() {
    if (questions > 0) return
    withdrawReloadOffer()
    const messages = notificationMessages.get()
    const file = currentFile()
    const action = {
      label: messages.reloadDiscardingChanges,
      run: (toastId: number) => {
        toast.remove(toastId)
        // An offer for a file the document has since left, as after Save As, reloads nothing.
        if (file.isCurrent()) void reload()
      }
    }
    const message = messages.fileChangedOnDisk({ name: state.documentName })
    offer = { toastId: toast.warning(message, action, { sticky: true }), action }
  }

  async function reloadFromDisk() {
    const file = currentFile()
    await whenSavesSettled()
    if (!file.isCurrent()) return
    if (hasUnsavedChanges()) {
      offerReload()
      return
    }
    // An edit made while the file is read is kept, and the reload offered instead.
    await readAgain({ keepEdits: true })
  }

  /** A save still being written holds the document as it was, so it never lands on what is read. */
  async function reload() {
    const file = currentFile()
    await whenSavesSettled()
    if (file.isCurrent()) await readAgain()
  }

  async function readAgain({ keepEdits = false }: { keepEdits?: boolean } = {}) {
    withdrawReloadOffer()
    const load = preparationController.begin({
      kind: 'document-reload',
      subject: state.documentName
    })
    const file = currentFile()
    let succeeded = false
    try {
      const snapshot = captureReloadState(state)
      const revision = getDocumentRevision()
      const lastWriteTime = getLastWriteTime()
      // A large document does not fit in a page twice: the open one's reader worker stops first,
      // and it keeps loading pages and writing its archive from the copy this thread holds.
      stopFigReaderWorker(editor.graph)
      load.update({ phase: 'reading', detail: state.documentName })
      // One file for both reads; its time, read before the bytes, is never newer than they are.
      const { path, handle, isCurrent } = file
      const modified = await readFileModified({ path, handle })
      const imported = await readReloadSource({
        filePath: path,
        fileHandle: handle,
        signal: load.signal
      })
      // A reload that keeps the open document still ends as completed: the tab holds a real
      // document, so a save waiting for the reload runs, and asks before replacing a changed file.
      if (!imported) {
        succeeded = true
        return
      }
      // A save meanwhile moved the document to another file, as Save As does, or wrote this one.
      if (!isCurrent() || getLastWriteTime() !== lastWriteTime) {
        editor.releaseGraphResources(imported)
        succeeded = true
        return
      }
      await applyImportedDocument(editor, imported, load, {
        beforeReplace: () => {
          if (!isCurrent() || getLastWriteTime() !== lastWriteTime) {
            throw new ReloadSupersededError(false)
          }
          if ((keepEdits || getDocumentRevision() !== revision) && hasUnsavedChanges()) {
            throw new ReloadSupersededError(true)
          }
        },
        // Saved as read, before its shaders are drawn and the page it showed loads: an edit made
        // meanwhile, such as a page rename, is not in the file, and a save notes its own time.
        afterReplace: () => markDocumentSaved(modified)
      })
      await restoreReloadState(editor, state, snapshot)
      editor.requestRender()
      succeeded = true
    } catch (error) {
      if (load.signal.aborted) return
      if (error instanceof ReloadSupersededError) {
        succeeded = true
        if (error.offerAgain && file.isCurrent()) offerReload()
        return
      }
      const diagnostic = describeDiagnosticError(error)
      load.fail({
        code: 'decode-failed',
        message: errorMessage(error),
        retryable: diagnostic.retryable ?? true
      })
      recordDocumentFailure({
        operation: 'open',
        format: 'fig',
        ...diagnostic,
        retryable: diagnostic.retryable
      })
      toast.error(
        notificationMessages.get().openFileFailed({
          name: state.documentName,
          error: openFailureMessage(error)
        }),
        viewDiagnosticsAction()
      )
    } finally {
      if (succeeded) load.complete()
    }
  }

  return { reloadFromDisk, reload, withdrawReloadOffer, askInPlaceOfOffer }
}
