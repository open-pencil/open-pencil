import { computed, onScopeDispose, ref, watch } from 'vue'

import { computeAllLayouts } from '@open-pencil/core/layout'
import { DocumentFontUses, fontFaceDemand, fontManager, fontResolver } from '@open-pencil/core/text'
import { errorMessage } from '@open-pencil/std/errors'
import { untilAborted } from '@open-pencil/std/timing'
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

  // A face on its way is not missing one: text the editor holds back until its fonts resolve,
  // and faces the canvas is fetching, count once they settle, so loading a face flashes no
  // warning that moves the canvas. The canvas's fetches report through `font:resolution-changed`.
  onScopeDispose(fontManager.onNodesBlocked(refresh))
  onScopeDispose(fontManager.onNodesUnblocked(refresh))
  const held = (nodeId: string) => fontManager.isNodeBlocked(editor.graph, nodeId)
  const fetching = ({ family, style }: { family: string; style: string }) =>
    fontResolver.state(fontFaceDemand(family, style)).state === 'loading'

  const { locale } = useLocale()
  /** Every face the page lacks, loading or not: what a retry, or a font installed, works on. */
  const fullStatus = computed(() => {
    void revision.value
    return uses.status(fontManager, locale.value, editor.state.editingTextId)
  })
  /** What the notice shows: the faces still missing once their loads have settled. */
  const status = computed(() => {
    const all = fullStatus.value
    const issues = all.issues.flatMap((issue) => {
      if (fetching(issue)) return []
      const nodeIds = issue.nodeIds.filter((nodeId) => !held(nodeId))
      return nodeIds.length > 0 ? [{ ...issue, nodeIds }] : []
    })
    return { ...all, faithful: issues.length === 0, issues }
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
      const issues = fullStatus.value.issues
      await Promise.all(
        issues.map(async ({ family, style }) => {
          const demand = fontFaceDemand(family, style)
          // A face still loading settles first: resetting it now would show it missing while
          // its load runs on.
          if (fetching({ family, style })) {
            await untilAborted(fontResolver.demand(demand), preparation.signal)
          }
          fontManager.resetWebFontFailures(family, style)
          fontResolver.reset(demand)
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
      if (editor.state.preparation) installedDuringPreparation = true
      else if (fullStatus.value.issues.length > 0) await retry()
    }
  }

  // A missing font installed while the document is open is loaded then, as a retry would. A
  // retry's own preparation would cut short another under way, such as a page switch, so a font
  // installed meanwhile, or during a retry that such a switch cancelled, waits for that to finish.
  let installedDuringPreparation = false
  const retryInstalled = () => {
    if (fullStatus.value.issues.length > 0) void retry()
  }
  onInstalledFontsChanged(() => {
    if (editor.state.preparation && !retrying.value) installedDuringPreparation = true
    else retryInstalled()
  })
  watch(
    () => editor.state.preparation,
    (preparation) => {
      if (preparation || !installedDuringPreparation) return
      installedDuringPreparation = false
      retryInstalled()
    }
  )

  function selectAffectedNodes() {
    editor.select(status.value.issues.flatMap((issue) => issue.nodeIds))
  }

  return { status, retrying, retry, selectAffectedNodes }
}
