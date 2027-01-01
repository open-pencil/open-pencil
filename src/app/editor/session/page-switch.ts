import type { Editor } from '@open-pencil/core'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { errorMessage } from '@open-pencil/std/errors'

import type { CodeInstanceDrawing } from '@/app/code/components/instances/open'
import type { EditorPreparationController } from '@/app/editor/preparation/controller'
import { pageProgressUnit, type EditorPreparationHandle } from '@/app/editor/preparation/types'
import type { AppEditorState, AppSwitchPageOptions } from '@/app/editor/session/types'
import { notificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'

export function createAppPageSwitching(
  editor: Editor,
  state: AppEditorState,
  preparationController: EditorPreparationController,
  drawCodeInstances: CodeInstanceDrawing['drawBeforePresentation']
) {
  interface DeferredPagePresentation {
    graph: SceneGraph
    pageId: string
    visible: () => boolean
  }
  let deferredPage: DeferredPagePresentation | null = null

  async function presentPage(
    preparation: EditorPreparationHandle,
    page?: DeferredPagePresentation
  ): Promise<boolean> {
    const outcome = { deferred: false }
    const visible = page
      ? () => {
          const shown = page.visible()
          if (!shown) outcome.deferred = true
          return shown
        }
      : undefined
    try {
      // A frame the old surface already drew does not show the tab after its canvas returns.
      visible?.()
      await preparationController.waitForPresentation(preparation.id, editor.state, visible)
      preparation.signal.throwIfAborted()
    } catch (error) {
      preparation.signal.throwIfAborted()
      // A failed frame does not roll back the page already committed.
      if (deferredPage === page) deferredPage = null
      preparation.fail({ code: 'render-failed', message: errorMessage(error), retryable: true })
      toast.error(notificationMessages.get().operationFailed({ error: errorMessage(error) }))
      return false
    }
    if (outcome.deferred && page) deferredPage = page
    else if (deferredPage === page) deferredPage = null
    return true
  }

  /** A link can finish focusing in the background. Cover its canvas when it is next shown. */
  async function resumeDeferredPagePresentation(): Promise<void> {
    const pending = deferredPage
    if (!pending || !pending.visible()) return
    if (pending.graph !== editor.graph || pending.pageId !== state.currentPageId) {
      deferredPage = null
      return
    }
    if (state.preparation) return
    const preparation = preparationController.begin({
      kind: 'page-switch',
      phase: 'preparing-render',
      subject: editor.graph.getNode(pending.pageId)?.name ?? null
    })
    try {
      editor.requestRepaint()
      if (await presentPage(preparation, pending)) preparation.complete()
    } catch (error) {
      if (!preparation.signal.aborted) throw error
    }
  }

  async function switchPage(pageId: string, options: AppSwitchPageOptions = {}) {
    const document = editor.graph
    const page = editor.graph.getNode(pageId)
    const preparation =
      options.preparation ??
      preparationController.begin({
        kind: 'page-switch',
        phase: 'populating-page',
        subject: page?.name ?? null
      })
    const ownsPreparation = options.preparation === undefined
    let succeeded = false
    try {
      const prepared = await editor.preparePage(pageId, {
        signal: preparation.signal,
        onProgress: (progress) => {
          options.onProgress?.(progress)
          preparation.update({
            ...progress,
            unit: pageProgressUnit(progress.phase)
          })
        }
      })
      preparation.signal.throwIfAborted()
      if (prepared && editor.commitPageSwitch(prepared)) {
        deferredPage = null
        // The page's code components are drawn before it counts as shown, as its fonts are.
        await drawCodeInstances(preparation, state.preparation, pageId)
        preparation.signal.throwIfAborted()
        preparation.update({ phase: 'preparing-render', detail: page?.name ?? null })
        await options.beforePresentation?.()
        preparation.signal.throwIfAborted()
        const link = options.presentationWhile
          ? { graph: document, pageId, visible: options.presentationWhile }
          : undefined
        if (!(await presentPage(preparation, link))) return
        preparation.signal.throwIfAborted()
      }
      succeeded = true
    } catch (error) {
      if (preparation.signal.aborted) {
        // Another switch took over; its page is the one to show, so this one ends quietly.
        // A caller's own preparation reports its cancellation itself.
        if (ownsPreparation) return
        throw error
      }
      if (ownsPreparation) {
        preparation.fail({ code: 'layout-failed', message: errorMessage(error), retryable: true })
      }
      throw error
    } finally {
      if (ownsPreparation && succeeded) preparation.complete()
    }
  }

  return {
    switchPage,
    resumeDeferredPagePresentation,
    clearDeferredPage: () => {
      deferredPage = null
    }
  }
}
