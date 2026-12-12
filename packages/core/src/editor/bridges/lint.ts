import { uniq } from 'es-toolkit'

import type { LintIgnore } from '@open-pencil/scene-graph'
import { lintIgnoreKey } from '@open-pencil/scene-graph/plugin-data'

import type { createClipboardActions } from '#core/editor/clipboard'
import { recordEdit } from '#core/editor/history/edit'
import type { createNodeActions } from '#core/editor/nodes/actions'
import type { createStructureActions } from '#core/editor/structure'
import type { EditorContext } from '#core/editor/types'
import { applyLintFixes as applyFixes, type LintFixRequest } from '#core/lint/fixes'
import { nextLintIgnores, readLintIgnores, writeLintIgnores } from '#core/lint/ignores'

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

  function setLintIgnored(findings: readonly LintIgnore[], ignored: boolean): number {
    const current = readLintIgnores(ctx.graph)
    const next = nextLintIgnores(current, findings, ignored)
    const wasIgnored = new Set(current.map(lintIgnoreKey))
    const isIgnored = new Set(next.map(lintIgnoreKey))
    const changed = uniq(findings.map(lintIgnoreKey)).filter(
      (key) => wasIgnored.has(key) !== isIgnored.has(key)
    ).length
    if (changed === 0) {
      return 0
    }
    const label = ignored ? 'Ignore design issue' : 'Restore design issue'
    recordEdit(ctx, { label, selection: 'keep' }, () => writeLintIgnores(ctx.graph, next))
    return changed
  }

  return { applyLintFixes, setLintIgnored }
}
