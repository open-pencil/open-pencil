import {
  resolvedNumericBindingUpdate,
  numericVariableBindingScales
} from '#fig/node-change/variable/bindings'
import { effectBindingScales } from '#fig/node-change/variable/effects'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { forEachInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges
} from '@open-pencil/scene-graph/resize'

const SIZE_FIELDS = new Set(['width', 'height'])
const FLOAT32_SIZE_NOISE = 1e-3

function sameSize(before: number, after: number | undefined): boolean {
  return after === undefined || Math.abs(after - before) < FLOAT32_SIZE_NOISE
}

function resizeWithConstraints(graph: SceneGraph, node: SceneNode, updates: Partial<SceneNode>) {
  const before = { width: node.width, height: node.height }
  const unchanged = sameSize(before.width, updates.width) && sameSize(before.height, updates.height)
  if (unchanged || before.width <= 0 || before.height <= 0) {
    graph.updateNode(node.id, updates)
    return
  }
  const originals = collectResizeDescendants(graph, node.id)
  graph.updateNode(node.id, updates)
  const after = graph.getNode(node.id)
  if (!originals || !after) {
    return
  }
  const placed = computeConstrainedResizeChanges(graph, node.id, before, after, originals)
  for (const [id, change] of placed) {
    graph.updateNode(id, change)
  }
}

/** Apply resolved scalar layout values after hierarchy and explicit modes exist. */
export function applyDocumentLayoutBindings(
  graph: SceneGraph,
  savedSizeNodes: ReadonlySet<string>,
  materialized: readonly SceneNode[],
  layoutScales: ReadonlyMap<string, number> = new Map()
): void {
  // An instance and the descendants its overrides name materialize together, so the owners
  // that matter for these nodes are among them.
  const sizesOverridden = new Map<string, Set<string>>()
  for (const owner of materialized) {
    if (owner.type !== 'INSTANCE') continue
    forEachInstanceOverride(owner.instanceOverrides, (id, field) => {
      if (field !== 'width' && field !== 'height') return
      const target = id || owner.id
      const fields = sizesOverridden.get(target) ?? new Set<string>()
      fields.add(field)
      sizesOverridden.set(target, fields)
    })
  }
  for (const node of materialized) {
    const scales = {
      ...numericVariableBindingScales(
        node.boundVariables,
        layoutScales.get(node.id) ?? 1,
        node.variableBindingScales
      ),
      ...effectBindingScales(node.variableBindingScales)
    }
    graph.updateNode(node.id, { variableBindingScales: scales })
    for (const field in node.boundVariables) {
      if ((field === 'width' || field === 'height') && savedSizeNodes.has(node.id)) continue
      if (sizesOverridden.get(node.id)?.has(field)) continue
      const variableId = node.boundVariables[field]
      const variable = graph.variables.get(variableId)
      if (!variable) continue
      const modeId = graph.getNodeVariableModeId(node.id, variable.collectionId)
      const value = graph.resolveVariable(variableId, modeId)
      if (typeof value !== 'number') continue
      const effectiveValue = field === 'opacity' ? value : value * (scales[field] ?? 1)
      const updates = resolvedNumericBindingUpdate(field, effectiveValue)
      if (updates && SIZE_FIELDS.has(field)) {
        resizeWithConstraints(graph, node, updates)
      } else if (updates) {
        graph.updateNode(node.id, updates)
      }
    }
  }
}
