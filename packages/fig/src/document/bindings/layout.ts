import {
  resolvedNumericBindingUpdate,
  numericVariableBindingScales
} from '#fig/node-change/variable/bindings'
import { effectBindingScales } from '#fig/node-change/variable/effects'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { forEachInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import { isSizeField, sizeFollowingLockedRatio } from '@open-pencil/scene-graph/variables'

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
      if (!isSizeField(field)) {
        return
      }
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
    const sizes = sizesOverridden.get(node.id)
    const overridden = (field: string) => sizes?.has(field) ?? false
    for (const field in node.boundVariables) {
      if (isSizeField(field) && savedSizeNodes.has(node.id)) {
        continue
      }
      if (overridden(field)) {
        continue
      }
      const variableId = node.boundVariables[field]
      const variable = graph.variables.get(variableId)
      if (!variable) continue
      const modeId = graph.getNodeVariableModeId(node.id, variable.collectionId)
      const value = graph.resolveVariable(variableId, modeId)
      if (typeof value !== 'number') continue
      const effectiveValue = field === 'opacity' ? value : value * (scales[field] ?? 1)
      const updates = resolvedNumericBindingUpdate(field, effectiveValue)
      if (!updates) {
        continue
      }
      const follower = isSizeField(field)
        ? sizeFollowingLockedRatio(graph, node, field, effectiveValue, overridden)
        : {}
      graph.updateNode(node.id, { ...updates, ...follower })
    }
  }
}
