import {
  issueSeverityRank,
  type DesignIssueHighlight,
  type DesignIssueMarker,
  type DesignIssueSeverity
} from '@open-pencil/core/canvas'
import type { LintIgnored, LintMessage } from '@open-pencil/core/lint'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { compareCodeUnits } from '@open-pencil/std/strings'

export type { DesignIssueSeverity }

/** A lint message with an identity that survives re-checks while the finding persists. */
export interface DesignIssue extends LintMessage {
  id: string
  /** The page the layer is on. */
  pageId: string
}

/** A rule a layer ignores, with the finding it hides there while the rule still reports one. */
export interface IgnoredIssue {
  id: string
  ruleId: string
  nodeId: string
  severity: DesignIssueSeverity
  /** The page the layer is on. */
  pageId: string
  /** The hidden finding, which gives the row its detail; `null` once the layer has none. */
  issue: DesignIssue | null
}

/** One page's check: the findings it shows, and the ones its layers ignore. */
export interface PageCheck {
  issues: DesignIssue[]
  ignored: IgnoredIssue[]
}

export interface DesignIssueGroup {
  ruleId: string
  severity: DesignIssueSeverity
  issues: DesignIssue[]
  ignored: IgnoredIssue[]
}

export type DesignIssueCounts = Record<DesignIssueSeverity, number>

export const DESIGN_ISSUE_SEVERITIES: readonly DesignIssueSeverity[] = ['error', 'warning', 'info']

/** Sorts the most severe first. */
export function compareIssueSeverity(
  a: { severity: DesignIssueSeverity },
  b: { severity: DesignIssueSeverity }
): number {
  return issueSeverityRank(b.severity) - issueSeverityRank(a.severity)
}

/**
 * Identifies each finding by rule, layer and its position among that rule's findings on the
 * layer, so a row keeps its hover and focus state when an unrelated edit re-runs the check.
 */
export function toDesignIssues(messages: readonly LintMessage[], pageId: string): DesignIssue[] {
  const seen = new Map<string, number>()
  return messages.map((message) => {
    const base = `${message.ruleId}:${message.nodeId}`
    const index = seen.get(base) ?? 0
    seen.set(base, index + 1)
    return { ...message, id: `${base}:${index}`, pageId }
  })
}

/** An ignore per layer and rule, the first finding it hides giving its row the detail. */
export function toIgnoredIssues(ignored: readonly LintIgnored[], pageId: string): IgnoredIssue[] {
  return ignored.map(({ ruleId, nodeId, severity, messages }) => {
    const id = `ignored:${ruleId}:${nodeId}`
    const issue = toDesignIssues(messages.slice(0, 1), pageId).at(0) ?? null
    return { id, ruleId, nodeId, severity, pageId, issue }
  })
}

export function countIssues(issues: readonly DesignIssue[]): DesignIssueCounts {
  const counts: DesignIssueCounts = { error: 0, warning: 0, info: 0 }
  for (const issue of issues) counts[issue.severity]++
  return counts
}

/**
 * One marker per layer with errors or warnings. Suggestions stay in the panel: they are
 * common enough that marking every one would bury the problems that need attention.
 */
export function markersForIssues(issues: readonly DesignIssue[]): DesignIssueMarker[] {
  const markers = new Map<string, DesignIssueMarker>()
  for (const issue of issues) {
    if (issue.severity === 'info') continue
    const marker = markers.get(issue.nodeId)
    if (!marker) {
      markers.set(issue.nodeId, { nodeId: issue.nodeId, severity: issue.severity, count: 1 })
      continue
    }
    marker.count++
    if (compareIssueSeverity(issue, marker) < 0) {
      marker.severity = issue.severity
    }
  }
  return [...markers.values()]
}

/**
 * Groups findings by rule, most severe and then most frequent first; rows keep layer order. The
 * ignored findings listed join their rule's group, or make one of their own after the rest.
 */
export function groupIssuesByRule(
  issues: readonly DesignIssue[],
  ignored: readonly IgnoredIssue[] = []
): DesignIssueGroup[] {
  const groups = new Map<string, DesignIssueGroup>()
  const groupFor = ({ ruleId, severity }: { ruleId: string; severity: DesignIssueSeverity }) => {
    const known = groups.get(ruleId)
    if (known) return known
    const group: DesignIssueGroup = { ruleId, severity, issues: [], ignored: [] }
    groups.set(ruleId, group)
    return group
  }
  for (const issue of issues) groupFor(issue).issues.push(issue)
  for (const entry of ignored) groupFor(entry).ignored.push(entry)
  return [...groups.values()].sort(
    (a, b) =>
      Number(b.issues.length > 0) - Number(a.issues.length > 0) ||
      compareIssueSeverity(a, b) ||
      b.issues.length - a.issues.length ||
      compareCodeUnits(a.ruleId, b.ruleId)
  )
}

/** Findings on the given layers or anywhere inside them. */
export function issuesWithin<T extends { nodeId: string }>(
  issues: readonly T[],
  graph: Pick<SceneGraph, 'getNode'>,
  rootIds: ReadonlySet<string>
): T[] {
  if (rootIds.size === 0) return []
  const inside = new Map<string, boolean>()
  function isInside(nodeId: string): boolean {
    const known = inside.get(nodeId)
    if (known !== undefined) return known
    const node = graph.getNode(nodeId)
    const result = rootIds.has(nodeId) || (!!node?.parentId && isInside(node.parentId))
    inside.set(nodeId, result)
    return result
  }
  return issues.filter((issue) => isInside(issue.nodeId))
}

function numberData(issue: DesignIssue, key: string): number | undefined {
  const value = issue.data?.[key]
  return typeof value === 'number' ? value : undefined
}

export function highlightForIssue(issue: DesignIssue): DesignIssueHighlight {
  const minSize = issue.ruleId === 'touch-target-size' ? numberData(issue, 'minSize') : undefined
  return {
    nodeId: issue.nodeId,
    severity: issue.severity,
    minSize: minSize ? { width: minSize, height: minSize } : undefined
  }
}

export function mostSevereIssue(issues: readonly DesignIssue[]): DesignIssue | undefined {
  let result: DesignIssue | undefined
  for (const issue of issues) {
    if (!result || compareIssueSeverity(issue, result) < 0) result = issue
  }
  return result
}
