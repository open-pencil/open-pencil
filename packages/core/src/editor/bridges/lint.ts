import { groupBy } from 'es-toolkit'

import type { createClipboardActions } from '#core/editor/clipboard'
import type { createNodeActions } from '#core/editor/nodes/actions'
import type { createStructureActions } from '#core/editor/structure'
import type { EditorContext } from '#core/editor/types'
import { applyLintFixes as applyFixes, type LintFixRequest } from '#core/lint/fixes'
import { pluginDataIgnoring } from '#core/lint/ignores'
import type { LintTarget } from '#core/lint/types'

type NodeActions = ReturnType<typeof createNodeActions>
type StructureActions = ReturnType<typeof createStructureActions>
type ClipboardActions = ReturnType<typeof createClipboardActions>

export function createLintFixBridge(
  ctx: EditorContext,
  nodes: NodeActions,
  structure: StructureActions,
  clipboard: ClipboardActions
) {
  /** Applies lint fixes that still hold as one undo step; returns how many applied. */
  function applyLintFixes(requests: readonly LintFixRequest[]): number {
    return ctx.undo.runBatch('Fix design issues', () =>
      applyFixes(
        {
          graph: ctx.graph,
          updateNode: (id, changes) => nodes.updateNodeWithUndo(id, changes, 'Fix design issue'),
          bindVariable: nodes.bindVariable,
          convertToFrame: (id) => structure.convertLayerType(id, 'FRAME'),
          deleteNodes: (ids) => clipboard.deleteNodes(ids)
        },
        requests
      )
    )
  }

  /**
   * Ignores findings, or stops ignoring them, on their layers as one undo step; returns how many
   * layers changed. An ignore is the layer's own, so it moves, copies and goes with the layer.
   */
  function setLintIgnored(targets: readonly LintTarget[], ignored: boolean): number {
    const changes = Object.entries(groupBy(targets, (target) => target.nodeId)).flatMap(
      ([nodeId, onNode]) => {
        const node = ctx.graph.getNode(nodeId)
        const ruleIds = onNode.map((target) => target.ruleId)
        const pluginData = node ? pluginDataIgnoring(node, ruleIds, ignored) : null
        return pluginData ? [{ nodeId, pluginData }] : []
      }
    )
    if (changes.length === 0) return 0
    const label = ignored ? 'Ignore design issue' : 'Restore design issue'
    ctx.undo.runBatch(label, () => {
      for (const { nodeId, pluginData } of changes) {
        nodes.updateNodeWithUndo(nodeId, { pluginData }, label)
      }
    })
    return changes.length
  }

  return { applyLintFixes, setLintIgnored }
}
