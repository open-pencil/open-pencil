import { computed, ref } from 'vue'

import { computeAllLayouts } from '@open-pencil/core/layout'
import { DocumentFontUses, fontManager, fontResolver } from '@open-pencil/core/text'
import { errorMessage } from '@open-pencil/std/errors'
import { useEditorEvent } from '@open-pencil/vue/editor/events'
import { useLocale } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import { loadFont, onInstalledFontsChanged, requestLocalFontAccess } from '@/app/editor/fonts'

export function useDocumentFontStatus() {
  const editor = useEditorStore()
  const revision = ref(0)
  const retrying = ref(false)
  /** A font installed while a retry runs, which may have missed it, retries once more after. */
  let retryAgain = false

  // The page's text faces, kept by layer: a keystroke updates one layer rather than walking
  // a page of tens of thousands of layers again.
  let uses = new DocumentFontUses(editor.graph, editor.state.currentPageId)

  const refresh = () => {
    revision.value++
  }
  const rebuild = () => {
    uses = new DocumentFontUses(editor.graph, editor.state.currentPageId)
    refresh()
  }
  const updateNode = (nodeId: string) => {
    uses.update(nodeId)
    refresh()
  }

  useEditorEvent('font:resolution-changed', refresh)
  // Fonts a paste or script loads reach no resolver, so their arrival refreshes the status too.
  useEditorEvent('font:loaded', refresh)
  useEditorEvent('graph:replaced', rebuild)
  useEditorEvent('page:changed', rebuild)
  useEditorEvent('node:created', (node) => updateNode(node.id))
  useEditorEvent('node:updated', updateNode)
  useEditorEvent('node:reparented', updateNode)
  useEditorEvent('node:reordered', updateNode)
  useEditorEvent('node:deleted', (nodeId) => {
    uses.remove(nodeId)
    refresh()
  })

  const { locale } = useLocale()
  const status = computed(() => {
    void revision.value
    return uses.status(fontManager, locale.value, editor.state.editingTextId)
  })

  async function retry() {
    if (retrying.value) {
      retryAgain = true
      return
    }
    retrying.value = true
    const preparation = editor.preparationController.begin({ kind: 'font-retry' })
    let succeeded = false
    try {
      if (fontManager.localAccessState() === 'prompt') {
        await requestLocalFontAccess().catch(() => [])
      }
      const issues = status.value.issues
      await Promise.all(
        issues.map(async ({ family, style }) => {
          fontManager.resetWebFontFailures(family, style)
          fontResolver.reset(`face:${family.trim().toLowerCase()}:${style.toLowerCase()}`)
          await loadFont(family, style, '', preparation.signal)
        })
      )
      editor.renderer?.invalidateAllPictures()
      editor.graph.applyDerivedLayoutDuring(() =>
        computeAllLayouts(editor.graph, editor.state.currentPageId)
      )
      preparation.update({ phase: 'preparing-render' })
      editor.requestRender()
      if (editor.renderer) {
        await editor.preparationController.waitForPresentation(preparation.id, editor.state)
      }
      refresh()
      succeeded = true
    } catch (error) {
      if (!preparation.signal.aborted) {
        preparation.fail({
          code: 'font-failed',
          message: errorMessage(error),
          retryable: true
        })
      }
    } finally {
      if (succeeded) preparation.complete()
      retrying.value = false
    }
    if (retryAgain) {
      retryAgain = false
      if (status.value.issues.length > 0) await retry()
    }
  }

  // A missing font installed while the document is open is loaded then, as a retry would.
  onInstalledFontsChanged(() => {
    if (status.value.issues.length > 0) void retry()
  })

  function selectAffectedNodes() {
    editor.select(status.value.issues.flatMap((issue) => issue.nodeIds))
  }

  return { status, retrying, retry, selectAffectedNodes }
}
