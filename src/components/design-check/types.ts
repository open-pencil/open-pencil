import type { Component } from 'vue'

import type { LintFixRequest, LintTarget } from '@open-pencil/core/lint'

import type { IssueAction, IssueSwatch } from '@/app/editor/design-check/format'
import type { DesignIssue, DesignIssueSeverity } from '@/app/editor/design-check/issues'

export interface IssueRowView {
  /** Stays the same across re-checks while the finding, or its ignore, lasts. */
  key: string
  /** The layer and rule the row is about, which ignoring and restoring name. */
  target: LintTarget
  /** The page the layer is on. */
  pageId: string
  /** The finding; an ignored row whose layer no longer has it has none. */
  issue: DesignIssue | null
  /** Listed while ignored findings are shown: dimmed, offering restore instead of ignore. */
  ignored: boolean
  layerName: string
  layerIcon: Component
  detail: string | null
  swatch: IssueSwatch | null
  action: IssueAction | null
  hidden: boolean
  missing: boolean
  selected: boolean
  /** The page the layer is on, shown when it is not the current page. */
  pageLabel: string | null
  /** Where the layer sits, by its nearest containers. */
  location: string | null
}

export interface IssueGroupView {
  ruleId: string
  severity: DesignIssueSeverity
  title: string
  help: string | null
  /** How many rows the group lists, ignored ones shown included, whether or not they are built. */
  count: number
  /** The rows shown: none while the group is collapsed, its first page or more while open. */
  rows: IssueRowView[]
  /** Safe fixes of the rows, which the group applies together. */
  fixes: LintFixRequest[]
  /** Whether every safe fix binds a variable, which the group button names. */
  bindsOnly: boolean
}

export type DesignCheckScope = 'page' | 'selection' | 'document'

export type DesignCheckEmptyState =
  | { kind: 'no-selection'; label: string; description: string }
  | { kind: 'filtered'; label: string }
  | { kind: 'clean'; label: string; description: string }
