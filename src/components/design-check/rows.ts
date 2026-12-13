import type { SceneGraph } from '@open-pencil/scene-graph'

import {
  issueAction,
  issueDetail,
  issueSwatch,
  ruleHelp,
  ruleTitle,
  type DesignCheckMessages
} from '@/app/editor/design-check/format'
import type { DesignIssue, DesignIssueGroup, IgnoredIssue } from '@/app/editor/design-check/issues'
import { layerLocation } from '@/app/editor/design-check/location'
import { IconFrame, sceneNodeIcon } from '@/components/icons'

import type { IssueGroupView, IssueRowView } from './types'

/** What a row reads besides its issue: the document as it is now, and who is looking. */
export interface RowContext {
  graph: SceneGraph
  messages: DesignCheckMessages
  currentPageId: string
  selectedIds: ReadonlySet<string>
}

function isHidden(graph: SceneGraph, nodeId: string): boolean {
  let node = graph.getNode(nodeId)
  while (node) {
    if (!node.visible) return true
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  }
  return false
}

/** An issue's row, with its layer as it is now; a layer deleted since the check shows as missing. */
export function issueRowView(issue: DesignIssue, context: RowContext): IssueRowView {
  const { graph, messages } = context
  const node = graph.getNode(issue.nodeId)
  const onOtherPage = issue.pageId !== context.currentPageId
  return {
    key: issue.id,
    target: { nodeId: issue.nodeId, ruleId: issue.ruleId },
    pageId: issue.pageId,
    issue,
    ignored: false,
    layerName: node?.name ?? issue.nodeName,
    layerIcon: node ? sceneNodeIcon(node) : IconFrame,
    detail: issueDetail(issue, messages),
    swatch: issueSwatch(issue),
    action: node ? issueAction(issue, messages) : null,
    hidden: node ? isHidden(graph, node.id) : false,
    missing: !node,
    selected: context.selectedIds.has(issue.nodeId),
    pageLabel: onOtherPage ? pageLabel(issue.pageId, context) : null,
    location: node ? layerLocationLabel(node.id, context) : null
  }
}

export function layerLocationLabel(
  nodeId: string,
  context: Pick<RowContext, 'graph' | 'messages'>
): string | null {
  const path = layerLocation(context.graph, nodeId)
  return path ? context.messages.layerLocation({ path }) : null
}

function pageLabel(pageId: string, context: RowContext): string {
  return context.messages.onPage({ page: context.graph.getNode(pageId)?.name ?? '' })
}

/** An ignored finding's row: the finding's own while the layer has it, else just the layer. */
export function ignoredRowView(entry: IgnoredIssue, context: RowContext): IssueRowView {
  const base = { key: entry.id, ignored: true, action: null }
  if (entry.issue) return { ...issueRowView(entry.issue, context), ...base }
  const node = context.graph.getNode(entry.nodeId)
  return {
    ...base,
    target: { nodeId: entry.nodeId, ruleId: entry.ruleId },
    pageId: entry.pageId,
    issue: null,
    layerName: node?.name ?? '',
    layerIcon: node ? sceneNodeIcon(node) : IconFrame,
    detail: null,
    swatch: null,
    hidden: node ? isHidden(context.graph, node.id) : false,
    missing: !node,
    selected: context.selectedIds.has(entry.nodeId),
    pageLabel: entry.pageId === context.currentPageId ? null : pageLabel(entry.pageId, context),
    location: node ? layerLocationLabel(node.id, context) : null
  }
}

/**
 * A rule's group with its first `shownRows` rows, ignored ones listed after the rest: each row
 * reads its layer and a large page has thousands of issues, so only rows on screen are built.
 * Fixes skip deleted and ignored findings either way.
 */
export function issueGroupView(
  group: DesignIssueGroup,
  shownRows: number,
  context: RowContext
): IssueGroupView {
  const fixes = group.issues.flatMap(({ nodeId, fix }) =>
    fix && context.graph.getNode(nodeId) ? [{ nodeId, fix }] : []
  )
  return {
    ruleId: group.ruleId,
    severity: group.severity,
    title: ruleTitle(group.ruleId, context.messages),
    help: ruleHelp(group.ruleId, context.messages),
    count: group.issues.length + group.ignored.length,
    rows: [
      ...group.issues.slice(0, shownRows).map((issue) => issueRowView(issue, context)),
      ...group.ignored
        .slice(0, Math.max(0, shownRows - group.issues.length))
        .map((entry) => ignoredRowView(entry, context))
    ],
    fixes,
    bindsOnly: fixes.every(({ fix }) => fix.kind === 'bind-variable')
  }
}
