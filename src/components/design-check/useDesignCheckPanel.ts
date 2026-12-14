import { computed, nextTick, onBeforeUnmount, reactive, ref, watch, type Ref } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { useEditorStore } from '@/app/editor/active-store'
import {
  countIssues,
  DESIGN_ISSUE_SEVERITIES,
  groupIssuesByRule,
  issuesWithin,
  type DesignIssue,
  type DesignIssueSeverity,
  type IgnoredIssue,
  type PageCheck
} from '@/app/editor/design-check/issues'
import type { DesignCheck } from '@/app/editor/design-check/session'
import { appPreferences } from '@/app/settings/preferences/store'

import { emptyState } from './empty-state'
import { issueGroupView, type RowContext } from './rows'
import type { DesignCheckScope, IssueGroupView, IssueRowView } from './types'
import { usePresetLabels } from './usePresetLabels'

/** Rows an open group shows at first, and how many more each "show more" adds. */
const ROW_PAGE = 50
const MORE_ROWS = ROW_PAGE * 4

/**
 * State of the Lint panel: scope, filters, grouped rows and empty states. While the panel is
 * shown it keeps the design check running and brings focused issues into view in `list`.
 */
export function useDesignCheckPanel(options: {
  active: () => boolean
  list: Readonly<Ref<HTMLElement | null>>
  initialScope?: DesignCheckScope
}) {
  const store = useEditorStore()
  const messages = useMessages('design-check')
  const presetLabels = usePresetLabels()
  const check = store.designCheck

  const scope = ref<DesignCheckScope>(options.initialScope ?? 'page')
  const visibleSeverities = ref<DesignIssueSeverity[]>([...DESIGN_ISSUE_SEVERITIES])
  /** Whether findings layers ignore are listed too, dimmed in their rules' groups. */
  const showIgnored = ref(false)
  /** Explicit open state per rule; suggestions start collapsed, problems start open. */
  const openGroups = reactive(new Map<string, boolean>())
  /** Rows shown per rule once more than the first page was asked for, until the list changes. */
  const rowLimits = reactive(new Map<string, number>())
  watch([options.active, () => store.state.currentPageId, scope], () => rowLimits.clear())

  // Issues in scope

  /** The current page's check, once it has caught up with a page switch. */
  const snapshot = computed(() => {
    const current = check.snapshot.value
    return current?.pageId === store.state.currentPageId ? current : null
  })

  const scopedIssues = computed<DesignIssue[]>(() => inScope((result) => result.issues))
  const scopedIgnored = computed<IgnoredIssue[]>(() => inScope((result) => result.ignored))

  /** One part of the checks in scope: the current page, its selection, or every checked page. */
  function inScope<T extends { nodeId: string }>(part: (check: PageCheck) => readonly T[]): T[] {
    const page = snapshot.value ? [...part(snapshot.value)] : []
    if (scope.value === 'page') return page
    if (scope.value === 'selection') return issuesWithin(page, store.graph, store.state.selectedIds)
    return documentChecks().flatMap((result) => part(result))
  }

  /** Every checked page's result, in page order, the current page from its live check. */
  function documentChecks(): PageCheck[] {
    const results = check.pages.results.value
    return store.graph.getPages().flatMap((page) => {
      const result = page.id === store.state.currentPageId ? snapshot.value : results.get(page.id)
      return result ? [result] : []
    })
  }

  const counts = computed(() => countIssues(scopedIssues.value))
  const ignoredCount = computed(() => scopedIgnored.value.length)
  // With nothing left to list the filter turns off, and its chip goes until something is ignored.
  watch(ignoredCount, (count) => {
    if (count === 0) showIgnored.value = false
  })

  // Groups and rows

  const filtersActive = computed(
    () => visibleSeverities.value.length < DESIGN_ISSUE_SEVERITIES.length
  )

  /** Empty while the panel is hidden: rows read every issue's layer, which nobody would see. */
  const groups = computed<IssueGroupView[]>(() => {
    if (!options.active()) return []
    const context = rowContext()
    const visible = (entry: { severity: DesignIssueSeverity }) =>
      visibleSeverities.value.includes(entry.severity)
    const ignored = showIgnored.value ? scopedIgnored.value.filter(visible) : []
    return groupIssuesByRule(scopedIssues.value.filter(visible), ignored).map((group) =>
      issueGroupView(group, isGroupOpen(group) ? rowLimit(group.ruleId) : 0, context)
    )
  })

  /**
   * Rows show layers as they are now, which Vue cannot track in the graph; the scene version
   * changes with them, so reading it here rebuilds the rows after an edit.
   */
  function rowContext(): RowContext {
    void store.state.sceneVersion
    return {
      graph: store.graph,
      messages: messages.value,
      currentPageId: store.state.currentPageId,
      selectedIds: store.state.selectedIds
    }
  }

  function isGroupOpen(group: Pick<IssueGroupView, 'ruleId' | 'severity'>): boolean {
    return openGroups.get(group.ruleId) ?? group.severity !== 'info'
  }

  function setGroupOpen(ruleId: string, open: boolean) {
    openGroups.set(ruleId, open)
  }

  function rowLimit(ruleId: string): number {
    return rowLimits.get(ruleId) ?? ROW_PAGE
  }

  function showMoreRows(ruleId: string) {
    rowLimits.set(ruleId, rowLimit(ruleId) + MORE_ROWS)
  }

  /** Shows a group's rows at least up to `index`, a whole page at a time. */
  function showRowsUpTo(ruleId: string, index: number) {
    if (index >= rowLimit(ruleId))
      rowLimits.set(ruleId, Math.ceil((index + 1) / ROW_PAGE) * ROW_PAGE)
  }

  function clearFilters() {
    visibleSeverities.value = [...DESIGN_ISSUE_SEVERITIES]
    showIgnored.value = false
  }

  // Status

  /** Pages still waiting for their background check, while the document is listed. */
  const checkingDocument = computed(
    () => scope.value === 'document' && check.pages.queued.value.length > 0
  )

  const loading = computed(
    () => snapshot.value === null || (checkingDocument.value && groups.value.length === 0)
  )

  /** Pages a large file has not loaded yet, which the document list cannot include. */
  const documentNote = computed(() => {
    const count = check.pages.notLoaded.value.length
    return scope.value === 'document' && count > 0
      ? messages.value.documentUnchecked({ count })
      : null
  })

  const empty = computed(() =>
    loading.value
      ? null
      : emptyState(
          {
            scope: scope.value,
            hasSelection: store.state.selectedIds.size > 0,
            issueCount: scopedIssues.value.length,
            groupCount: groups.value.length,
            filtersActive: filtersActive.value,
            presetLabel: presetLabels.value[appPreferences.value.designCheck.preset]
          },
          messages.value
        )
  )

  // Canvas and focus

  /** Highlights a row's layer on the canvas; layers on other pages are not on screen. */
  function hoverRow(row: IssueRowView | null) {
    const onCanvas = row && !row.missing && row.pageId === store.state.currentPageId
    check.highlightIssue(onCanvas ? row.issue : null)
  }

  /** Ignores a row's finding; a row that leaves the list takes its canvas outline with it. */
  function ignoreRow(row: IssueRowView) {
    if (!showIgnored.value) hoverRow(null)
    check.setIgnored([row.target], true)
  }

  /** Opens a row's layer; an ignored finding is not among the issues a row can focus. */
  function openRow(row: IssueRowView) {
    if (row.issue && !row.ignored) void check.openIssue(row.issue)
    else void check.openLayer(row.target.nodeId)
  }

  /** Shows a focused issue's row, such as after a canvas marker click: unfiltered, open, in view. */
  async function revealIssue(issueId: string) {
    const issue = check.snapshot.value?.issues.find(({ id }) => id === issueId)
    if (!issue) return
    if (!visibleSeverities.value.includes(issue.severity)) {
      visibleSeverities.value = [...visibleSeverities.value, issue.severity]
    }
    openGroups.set(issue.ruleId, true)
    const ruleIssues = scopedIssues.value.filter(({ ruleId }) => ruleId === issue.ruleId)
    showRowsUpTo(
      issue.ruleId,
      ruleIssues.findIndex(({ id }) => id === issueId)
    )
    await nextTick()
    options.list.value
      ?.querySelector(`[data-issue-id="${CSS.escape(issueId)}"]`)
      ?.scrollIntoView({ block: 'center' })
  }

  // A hidden panel has no rows, so an issue focused meanwhile is revealed once the panel opens.
  watch(
    () => (options.active() ? check.focusedIssueId.value : null),
    (issueId) => {
      if (issueId) void revealIssue(issueId)
    },
    { flush: 'post' }
  )

  useCheckFollowsPanel(check, options.active, scope)

  return {
    check,
    scope,
    visibleSeverities,
    counts,
    groups,
    showIgnored,
    ignoredCount,
    emptyState: empty,
    documentNote,
    loading,
    isGroupOpen,
    setGroupOpen,
    clearFilters,
    showMoreRows,
    hoverRow,
    ignoreRow,
    openRow
  }
}

/**
 * Keeps the design check running while the panel is shown, and every page checked while it lists
 * the document; a hidden or closed panel leaves no layer highlighted.
 */
function useCheckFollowsPanel(
  check: DesignCheck,
  active: () => boolean,
  scope: Readonly<Ref<DesignCheckScope>>
) {
  watch(
    active,
    (shown) => {
      check.panelVisible.value = shown
      if (!shown) check.highlightIssue(null)
    },
    { immediate: true }
  )
  watch(
    () => active() && scope.value === 'document',
    (listing) => {
      check.documentScope.value = listing
    },
    { immediate: true }
  )
  onBeforeUnmount(() => {
    check.panelVisible.value = false
    check.documentScope.value = false
    check.highlightIssue(null)
  })
}
