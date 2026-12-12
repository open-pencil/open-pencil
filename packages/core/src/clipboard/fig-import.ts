import { materializeFigFragment } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  captureTransferredState,
  removeGraphTransfer,
  applyGraphTransfer,
  prepareGraphTransfer
} from '@open-pencil/scene-graph/transfer'
import { isUnsupportedVariableValue } from '@open-pencil/scene-graph/variables'

import { readerSessionOptions, type FigReaderDiagnostic } from '#core/kiwi/fig/session/options'
import { heldShaderAssets, shaderAssetKey } from '#core/shaders/figma'

/**
 * Stripping a binding leaves the resolved style unchanged, so the text is shaped as it was. Keep
 * the shaped glyphs and path across the update: changing `styleRuns` otherwise clears them
 * (`textCacheInvalidationChanges`), which would straighten a pasted text that followed a path.
 */
function keepTextShaping(node: SceneNode, changes: Partial<SceneNode>): Partial<SceneNode> {
  if (node.type !== 'TEXT') return changes
  const kept: Partial<SceneNode> = { ...changes }
  if (node.derivedTextGlyphs) kept.derivedTextGlyphs = node.derivedTextGlyphs
  if (node.textPathData) kept.textPathData = node.textPathData
  if (node.textPicture) kept.textPicture = node.textPicture
  if (node.derivedLayout) kept.derivedLayout = node.derivedLayout
  return kept
}

/**
 * A retained variable can hold an expression OpenPencil does not model (Figma's `PAINT_TO_COLOR`
 * aliases a PAINT variable from a COLOR one) whose references name a variable the copy does not
 * carry, such as a PAINT variable left out of the graph. The reader marks a reference it cannot
 * resolve as `null`; a reference to a variable skipped only after it was read stays an id the
 * transfer has no mapping for, and the whole paste fails with `Missing variable alias transfer
 * mapping`. Mark such references unresolved before the transfer, as the reader would; references
 * to variables the fragment keeps stay mapped.
 */
function dropUnheldVariableReferences(fragment: ReturnType<typeof materializeFigFragment>): void {
  const { graph } = fragment
  for (const variable of graph.variables.values()) {
    let changed = false
    const valuesByMode: typeof variable.valuesByMode = {}
    for (const [mode, value] of Object.entries(variable.valuesByMode)) {
      if (isUnsupportedVariableValue(value)) {
        const references = value.references.map((id) =>
          id !== null && !graph.variables.has(id) ? null : id
        )
        if (references.some((id, index) => id !== value.references[index])) {
          valuesByMode[mode] = { ...value, references }
          changed = true
          continue
        }
      }
      valuesByMode[mode] = value
    }
    if (changed) graph.variables.set(variable.id, { ...variable, valuesByMode })
  }
}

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
    let dropped = 0
    const held = (bindings: Record<string, string>): Record<string, string> => {
      const kept: Record<string, string> = {}
      for (const [field, id] of Object.entries(bindings)) {
        if (graph.variables.has(id)) {
          kept[field] = id
          continue
        }
        dropped += 1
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
    if (dropped > 0) graph.updateNode(node.id, keepTextShaping(node, { boundVariables, styleRuns }))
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
  dropUnheldVariableReferences(fragment)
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
