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
    // Figma's paste drops statuses: a pasted copy is a new design nobody has reviewed. Nor does a
    // copy start the flow of the frame it was copied from.
    for (const key of ['status', 'flowStart'] as const) {
      if (!node.props[key] || !node.props.source) continue
      const { editedFields } = node.props.source
      node.props[key] = null
      node.props.source = { ...node.props.source, editedFields: [...editedFields, key] }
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
