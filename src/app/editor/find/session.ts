import { watchDebounced } from '@vueuse/core'
import { uniq } from 'es-toolkit'
import { computed, effectScope, reactive, ref, shallowRef, watch } from 'vue'

import {
  findTextOnPage,
  resolveEditorProfile,
  textSearchPattern,
  type Editor,
  type TextMatch,
  type TextSearchOptions
} from '@open-pencil/core'

import type { AppEditorState, AppSwitchPage } from '@/app/editor/session/types'

/** Quiet period after typing or an edit before the document is searched again. */
const SEARCH_DELAY_MS = 120

export type FindScope = 'page' | 'document'

interface FindOptions extends TextSearchOptions {
  query: string
  replacement: string
  scope: FindScope
}

function samePlace(a: TextMatch, b: TextMatch): boolean {
  return a.nodeId === b.nodeId && a.start === b.start
}

/**
 * Find and replace over a document's text, kept with the document so each tab has its own search.
 * While the panel is open it searches again once typing or an edit settles and marks what it
 * found on the canvas; closed, it does nothing but remember the query.
 */
export function createFind(editor: Editor, state: AppEditorState, switchPage: AppSwitchPage) {
  const effects = effectScope(true)
  const isOpen = ref(false)
  /** Whether the panel shows its Replace fields too. */
  const replacing = ref(false)
  /** Advances to move the cursor into the Find field, as opening Find again does. */
  const focusRequest = ref(0)
  const options = reactive<FindOptions>({
    query: '',
    replacement: '',
    matchCase: false,
    wholeWord: false,
    scope: 'page'
  })
  const matches = shallowRef<readonly TextMatch[]>([])
  const index = ref(0)
  const current = computed(() => matches.value.at(index.value) ?? null)
  /** Set while pages a large file has not read yet are read to be searched. */
  const loadingPages = ref(false)
  const replaceRunning = ref(false)
  let disposed = false
  const canReplace = computed(() => resolveEditorProfile(state).edits)

  function found(): TextMatch[] {
    const pattern = textSearchPattern(options.query, options)
    if (!pattern) return []
    const pageIds =
      options.scope === 'page'
        ? [state.currentPageId]
        : editor.graph.getPages().map((page) => page.id)
    return pageIds.flatMap((pageId) => findTextOnPage(editor.graph, pageId, pattern))
  }

  /** Searches again, staying on the match it was on, or on the one that took its place. */
  function refresh() {
    const last = current.value
    matches.value = found()
    const kept = last ? matches.value.findIndex((match) => samePlace(match, last)) : -1
    if (kept !== -1) index.value = kept
    else if (last?.pageId !== state.currentPageId) index.value = 0
    else index.value = Math.max(0, Math.min(index.value, matches.value.length - 1))
  }

  /** Searches for what was just asked, starting at the first match and showing it on this page. */
  function search() {
    matches.value = found()
    index.value = 0
    if (current.value?.pageId === state.currentPageId) showMatch(current.value)
  }

  function showMatch(match: TextMatch) {
    if (!editor.graph.getNode(match.nodeId)) return
    editor.select([match.nodeId])
    editor.revealNodes([match.nodeId])
  }

  /** Goes to a match, round past either end, on its own page. */
  async function goTo(target: number) {
    const count = matches.value.length
    if (count === 0) return
    index.value = ((target % count) + count) % count
    const match = matches.value[index.value]
    if (match.pageId === state.currentPageId) showMatch(match)
    else if (editor.graph.getNode(match.pageId))
      await switchPage(match.pageId, { beforePresentation: () => showMatch(match) })
  }

  /** Goes to the next match, or to the previous by -1; opens Find first where it is closed. */
  async function step(by: 1 | -1) {
    if (isOpen.value) await goTo(index.value + by)
    else open()
  }

  /** Reads the pages not loaded yet, so a search of the document covers them. */
  async function loadPages() {
    const { graph } = editor
    const wanted = () =>
      isOpen.value && options.scope === 'document' && editor.graph === graph && !disposed
    loadingPages.value = true
    try {
      for (const page of graph.getPages()) {
        if (!wanted()) return
        await editor.loadPageNodes(page.id)
      }
    } finally {
      loadingPages.value = false
    }
    if (wanted()) refresh()
  }

  /**
   * Replaces `targets` as one undo step. Their pages are prepared first, so the new text is
   * measured in its fonts. Returns how many were replaced.
   */
  async function replace(targets: readonly TextMatch[]): Promise<number> {
    const { graph } = editor
    for (const pageId of uniq(targets.map((match) => match.pageId))) {
      await editor.preparePageNodes(pageId)
    }
    if (editor.graph !== graph) return 0
    const replaced = editor.replaceTextMatches(targets, options.replacement, {
      keepCase: !options.matchCase
    })
    await editor.loadFontsForNodes(uniq(targets.map((match) => match.nodeId)))
    return replaced
  }

  /** Runs one replacement at a time, over matches as they are now. */
  async function runReplace<T>(run: () => Promise<T>): Promise<T | null> {
    if (replaceRunning.value || loadingPages.value || !canReplace.value) return null
    replaceRunning.value = true
    try {
      if (state.editingTextId) editor.commitTextEdit()
      refresh()
      return await run()
    } finally {
      replaceRunning.value = false
    }
  }

  /** Replaces the current match and goes to the next, past the text just put in. */
  function replaceCurrent() {
    return runReplace(async () => {
      const match = current.value
      if (!match) return
      const at = index.value
      const next = matches.value.at(at + 1)
      const lengthBefore = match.text.length
      await replace([match])
      matches.value = found()
      const grown = (editor.graph.getNode(match.nodeId)?.text.length ?? 0) - lengthBefore
      const nextStart = next && next.nodeId === match.nodeId ? next.start + grown : next?.start
      const following = matches.value.findIndex(
        ({ nodeId, start }) => nodeId === next?.nodeId && start === nextStart
      )
      // After the last match it goes round to the first, as Next does.
      const fallback = next ? at : 0
      await goTo(following === -1 ? fallback : following)
    })
  }

  /** Replaces every match and returns how many went, or null when it could not run. */
  function replaceAll() {
    return runReplace(async () => {
      const count = await replace(matches.value)
      refresh()
      return count
    })
  }

  /**
   * Opens Find in the side panel, which shows if it was hidden, with its field focused, and with
   * the Replace field too where asked.
   */
  function open({ replace: withReplace = false } = {}) {
    if (!resolveEditorProfile(state).panels) return
    if (withReplace) replacing.value = true
    state.showUI = true
    isOpen.value = true
    focusRequest.value++
  }

  function close() {
    isOpen.value = false
  }

  effects.run(() => {
    watchDebounced(
      () => [options.query, options.matchCase, options.wholeWord, options.scope],
      () => isOpen.value && search(),
      { debounce: SEARCH_DELAY_MS }
    )
    watchDebounced(
      () => state.sceneVersion,
      () => isOpen.value && !editor.isInteractiveEditing() && refresh(),
      { debounce: SEARCH_DELAY_MS }
    )
    watch([isOpen, () => state.currentPageId], ([shown]) => {
      if (shown) refresh()
      else matches.value = []
    })
    watch(
      () => isOpen.value && options.scope === 'document',
      (wholeDocument) => wholeDocument && void loadPages()
    )
    watch([matches, current], () =>
      editor.setTextMatches(
        matches.value.length > 0 ? { matches: matches.value, current: current.value } : null
      )
    )
  })

  function dispose() {
    disposed = true
    effects.stop()
  }

  return {
    isOpen,
    replacing,
    focusRequest,
    options,
    matches,
    index,
    loadingPages,
    replaceRunning,
    canReplace,
    open,
    close,
    goTo,
    step,
    replaceCurrent,
    replaceAll,
    dispose
  }
}

export type Find = ReturnType<typeof createFind>
