import { watchDebounced } from '@vueuse/core'
import { countBy, isEqual, uniq } from 'es-toolkit'
import { computed, effectScope, reactive, ref, shallowRef, watch } from 'vue'

import {
  findOnPage,
  resolveEditorProfile,
  textSearchPattern,
  type Editor,
  type FindLayerKind,
  type FindMatch,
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
  /** The layers listed, by their group; replacing is always in text. */
  kind: FindLayerKind | 'all'
}

function samePlace(a: FindMatch, b: FindMatch): boolean {
  return a.nodeId === b.nodeId && a.field === b.field && a.start === b.start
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
    scope: 'page',
    kind: 'all'
  })
  /** Everything found, before the kind of layer narrows it. */
  const allMatches = shallowRef<readonly FindMatch[]>([])
  const canReplace = computed(() => resolveEditorProfile(state).edits)
  /** Whether the Replace field shows, which leaves names out and lists text alone, as in Figma. */
  const inReplace = computed(() => replacing.value && canReplace.value)
  /** What is listed: as of the last search, so the current match stays itself until the next. */
  const matches = shallowRef<readonly FindMatch[]>([])
  const kindCounts = computed<Partial<Record<FindLayerKind, number>>>(() =>
    countBy(allMatches.value, (match) => match.kind)
  )
  /** The words the matches are for, which the field can be ahead of while typing. */
  const searchedQuery = ref('')
  const totalCount = computed(() => allMatches.value.length)
  const textMatches = computed(() => matches.value.filter((match) => match.field === 'text'))
  const index = ref(0)
  const current = computed(() => matches.value.at(index.value) ?? null)
  /** Set while pages a large file has not read yet are read to be searched. */
  const loadingPages = ref(false)
  const replaceRunning = ref(false)
  let disposed = false

  function found(): FindMatch[] {
    const pattern = textSearchPattern(options.query, options)
    if (!pattern) return []
    const pageIds =
      options.scope === 'page'
        ? [state.currentPageId]
        : editor.graph.getPages().map((page) => page.id)
    return pageIds.flatMap((pageId) =>
      findOnPage(editor.graph, pageId, pattern, { names: !inReplace.value })
    )
  }

  function collect() {
    allMatches.value = found()
    searchedQuery.value = options.query
    matches.value =
      inReplace.value || options.kind === 'all'
        ? allMatches.value
        : allMatches.value.filter((match) => match.kind === options.kind)
  }

  /** Searches again, staying on the match it was on, or on the one that took its place. */
  function refresh() {
    const last = current.value
    collect()
    const kept = last ? matches.value.findIndex((match) => samePlace(match, last)) : -1
    if (kept !== -1) index.value = kept
    else if (last?.pageId !== state.currentPageId) index.value = 0
    else index.value = Math.max(0, Math.min(index.value, matches.value.length - 1))
  }

  /** Searches for what was just asked, starting at the first match and showing it on this page. */
  function search() {
    collect()
    index.value = 0
    if (current.value?.pageId === state.currentPageId) showMatch(current.value)
  }

  function showMatch(match: FindMatch) {
    if (!editor.graph.getNode(match.nodeId)) return
    editor.select([match.nodeId])
    editor.revealNodes([match.nodeId])
  }

  /** How many page switches to a match are under way. */
  let switching = 0

  /**
   * Goes to a match, round past either end, on its own page. A switch still under way gives way to
   * the new one, so going back to this page's match switches to this page again.
   */
  async function goTo(target: number) {
    const count = matches.value.length
    if (count === 0) return
    index.value = ((target % count) + count) % count
    const match = matches.value[index.value]
    if (match.pageId === state.currentPageId && switching === 0) {
      showMatch(match)
      return
    }
    if (!editor.graph.getNode(match.pageId)) return
    switching++
    try {
      await switchPage(match.pageId, { beforePresentation: () => showMatch(match) })
    } finally {
      switching--
    }
  }

  /** Goes to the next match, or to the previous by -1; opens Find first where it is closed. */
  async function step(by: 1 | -1) {
    if (isOpen.value) await goTo(index.value + by)
    else open()
  }

  /**
   * Reads the pages not loaded yet, so a search of the document covers them. False when the search
   * closed, left the document, or got another document meanwhile.
   */
  async function loadPages(): Promise<boolean> {
    const { graph } = editor
    const wanted = () =>
      isOpen.value && options.scope === 'document' && editor.graph === graph && !disposed
    loadingPages.value = true
    try {
      for (const page of graph.getPages()) {
        if (!wanted()) return false
        await editor.loadPageNodes(page.id)
      }
    } finally {
      loadingPages.value = false
    }
    if (!wanted()) return false
    refresh()
    return true
  }

  /**
   * Replaces `targets` as one undo step. Their pages are prepared first, so the new text is
   * measured in its fonts. Returns how many were replaced.
   */
  async function replace(targets: readonly FindMatch[]): Promise<number> {
    const { graph } = editor
    // As asked: the fields can change while the pages are prepared.
    const { replacement, matchCase } = options
    for (const pageId of uniq(targets.map((match) => match.pageId))) {
      await editor.preparePageNodes(pageId)
    }
    if (editor.graph !== graph) return 0
    const replaced = editor.replaceTextMatches(targets, replacement, { keepCase: !matchCase })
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

  /**
   * Replaces the current match and goes to the next, past the text just put in. Where its text or
   * the search has just changed, it only shows the match now current, which was not asked for.
   */
  function replaceCurrent() {
    const asked = current.value
    return runReplace(async () => {
      const match = current.value
      if (!match) return
      if (!isEqual(match, asked)) {
        await goTo(index.value)
        return
      }
      const at = index.value
      const next = matches.value.at(at + 1)
      const lengthBefore = match.text.length
      await replace([match])
      if (!isOpen.value) return
      collect()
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

  /**
   * Replaces every match and returns how many went, or null when it could not run. A page of the
   * document that cannot be read rejects before anything is replaced, and a search changed or
   * closed while pages are read is no longer the one that was asked for, so it replaces nothing.
   */
  function replaceAll() {
    return runReplace(async () => {
      if (options.scope === 'document') {
        const asked = { ...options }
        if (!(await loadPages()) || !isEqual({ ...options }, asked)) return null
      }
      const count = await replace(matches.value)
      if (isOpen.value) refresh()
      return count
    })
  }

  /**
   * Opens Find in the side panel, which shows if it was hidden, with its field focused, and with
   * the Replace field too where asked. False where the view has no panels, as a preview has none.
   */
  function open({ replace: withReplace = false } = {}): boolean {
    if (!resolveEditorProfile(state).panels) return false
    if (withReplace) replacing.value = true
    state.showUI = true
    isOpen.value = true
    focusRequest.value++
    return true
  }

  function close() {
    isOpen.value = false
  }

  effects.run(() => {
    watchDebounced(
      () => [options.query, options.matchCase, options.wholeWord, options.scope, options.kind],
      () => isOpen.value && search(),
      { debounce: SEARCH_DELAY_MS }
    )
    watchDebounced(
      () => state.sceneVersion,
      () => isOpen.value && !editor.isInteractiveEditing() && refresh(),
      { debounce: SEARCH_DELAY_MS }
    )
    watch([isOpen, () => state.currentPageId], ([shown]) => {
      if (shown) {
        refresh()
        return
      }
      allMatches.value = []
      matches.value = []
      searchedQuery.value = ''
    })
    // At once, so Replace never finds a name still current and takes the text in its place.
    watch(inReplace, () => isOpen.value && refresh())
    watch(
      () => isOpen.value && options.scope === 'document',
      (wholeDocument) => wholeDocument && void loadPages()
    )
    watch([textMatches, current], () =>
      editor.setTextMatches(
        textMatches.value.length > 0 ? { matches: textMatches.value, current: current.value } : null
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
    searchedQuery,
    kindCounts,
    totalCount,
    index,
    loadingPages,
    replaceRunning,
    canReplace,
    inReplace,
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
