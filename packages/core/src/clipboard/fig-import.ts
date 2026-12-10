import { materializeFigFragment } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  captureTransferredState,
  removeGraphTransfer,
  applyGraphTransfer,
  prepareGraphTransfer
} from '@open-pencil/scene-graph/transfer'

import { readerSessionOptions, type FigReaderDiagnostic } from '#core/kiwi/fig/session/options'
import { heldShaderAssets, shaderAssetKey } from '#core/shaders/figma'

/**
 * A copy can bind a layer to a variable it does not carry: Figma keeps a binding by id after the
 * variable is deleted, and opening the file keeps it so that saving writes it back. A paste moves
 * the layer into another document, where that id names nothing and the transfer refuses it, so
 * the binding drops, the saved value stays, and the paste reports it as an unresolved binding.
 */
function dropUnheldBindings(
  fragment: ReturnType<typeof materializeFigFragment>,
  report: (diagnostic: FigReaderDiagnostic) => void
): void {
  const { graph } = fragment
  const sourceIds = new Map([...fragment.sources].map(([sourceId, id]) => [id, sourceId]))
  for (const node of graph.getAllNodes()) {
    const sourceId = sourceIds.get(node.id) ?? node.id
    let dropped = false
    const held = (bindings: Record<string, string>): Record<string, string> => {
      const kept: Record<string, string> = {}
      for (const [field, id] of Object.entries(bindings)) {
        if (graph.variables.has(id)) {
          kept[field] = id
          continue
        }
        dropped = true
        report({ kind: 'binding', diagnostic: { sourceId, field, key: id, path: [] } })
      }
      return kept
    }
    const boundVariables = held(node.boundVariables)
    const styleRuns = node.styleRuns.map((run) =>
      run.style.boundVariables
        ? { ...run, style: { ...run.style, boundVariables: held(run.style.boundVariables) } }
        : run
    )
    if (dropped) graph.updateNode(node.id, { boundVariables, styleRuns })
  }
}

/** Interpret in isolation before any destination mutation. */
export function prepareClipboardImport(
  changes: NodeChange[],
  graph: SceneGraph,
  parentId: string,
  blobs: Uint8Array[] = [],
  offsetX = 0,
  offsetY = 0
) {
  const held = heldShaderAssets(graph)
  const diagnostics: FigReaderDiagnostic[] = []
  const fragment = materializeFigFragment(changes, blobs, {
    ...readerSessionOptions(diagnostics),
    missingComponent: 'detach-empty',
    holdsShader: (asset) => held.has(shaderAssetKey(asset.key, asset.version))
  })
  dropUnheldBindings(fragment, (diagnostic) => diagnostics.push(diagnostic))
  const plan = prepareGraphTransfer({
    source: fragment.graph,
    rootIds: fragment.rootIds,
    dependencyPageIds: fragment.dependencyPageIds,
    target: graph,
    parentId
  })
  const roots = new Set(plan.rootIds)
  for (const node of plan.nodes) {
    if (roots.has(node.id)) {
      node.props.x = (node.props.x ?? 0) + offsetX
      node.props.y = (node.props.y ?? 0) + offsetY
    }
    // Figma's paste drops statuses: a pasted copy is a new design nobody has reviewed.
    if (node.props.status && node.props.source) {
      const { editedFields } = node.props.source
      node.props.status = null
      node.props.source = { ...node.props.source, editedFields: [...editedFields, 'status'] }
    }
  }
  let snapshot = plan
  const operation = {
    sourceIds: fragment.sources,
    /** Records the paste skipped, as opening a file reports them. */
    diagnostics,
    plan,
    capture: () => {
      snapshot = captureTransferredState(graph, plan)
    },
    undo: () => removeGraphTransfer(graph, snapshot),
    redo: () => applyGraphTransfer(graph, snapshot),
    commit: () => applyGraphTransfer(graph, plan)
  }
  return operation
}
