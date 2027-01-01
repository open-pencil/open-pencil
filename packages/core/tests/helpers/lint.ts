import { createLinter, type LintMessage } from '@open-pencil/core/lint'
import type { SceneGraph } from '@open-pencil/scene-graph'

/** What one lint rule reports on a graph's first page. */
export function lint(graph: SceneGraph, rule: string): LintMessage[] {
  const pageId = graph.getPages()[0].id
  return createLinter({ rules: [rule], config: { rules: { [rule]: 'warning' } } }).lintGraph(
    graph,
    [pageId]
  ).messages
}
