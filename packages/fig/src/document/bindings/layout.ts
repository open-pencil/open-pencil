import {
  resolvedNumericBindingUpdate,
  numericVariableBindingScales
} from '#fig/node-change/variable/bindings'
import { effectBindingScales } from '#fig/node-change/variable/effects'
import { sortBy } from 'es-toolkit/array'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { forEachInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges,
  type KeptSizes
} from '@open-pencil/scene-graph/resize'

const SIZE_FIELD_NAMES = ['width', 'height'] as const
const SIZE_FIELDS = new Set<string>(SIZE_FIELD_NAMES)
const FLOAT32_SIZE_NOISE = 1e-3

function sameSize(before: number, after: number | undefined): boolean {
  return after === undefined || Math.abs(after - before) < FLOAT32_SIZE_NOISE
}

type BoundSizes = Map<string, Partial<Pick<SceneNode, 'width' | 'height'>>>

export interface SavedBoxes {
  sizes: ReadonlySet<string>
  placements: ReadonlySet<string>
}

interface LayoutBinding {
  node: SceneNode
  field: string
  updates: Partial<SceneNode>
}

function depthOf(graph: SceneGraph, node: SceneNode): number {
  let depth = 0
  for (let parent = node.parentId; parent; parent = graph.getNode(parent)?.parentId ?? null) {
    depth++
  }
  return depth
}

function keptSizes(
  graph: SceneGraph,
  originals: ReadonlyMap<string, Pick<SceneNode, 'width' | 'height'>>,
  boundSizes: BoundSizes,
  savedSizes: ReadonlySet<string>
): KeptSizes {
  const kept: BoundSizes = new Map()
  for (const [id, original] of originals) {
    const bound = graph.getNode(id)?.boundVariables ?? {}
    const resolved = boundSizes.get(id)
    const keptFields = savedSizes.has(id)
      ? SIZE_FIELD_NAMES
      : SIZE_FIELD_NAMES.filter((field) => field in bound)
    const size = Object.fromEntries(
      keptFields.map((field) => [field, resolved?.[field] ?? original[field]])
    )
    if (!isEmptyObject(size)) {
      kept.set(id, size)
    }
  }
  return kept
}

function resizeWithConstraints(
  graph: SceneGraph,
  node: SceneNode,
  updates: Partial<SceneNode>,
  saved: SavedBoxes,
  boundSizes: BoundSizes
) {
  const before = { width: node.width, height: node.height }
  const unchanged = sameSize(before.width, updates.width) && sameSize(before.height, updates.height)
  if (unchanged) {
    graph.updateNode(node.id, updates)
    return
  }
  const originals = collectResizeDescendants(graph, node.id)
  graph.updateNode(node.id, updates)
  const after = graph.getNode(node.id)
  if (!originals || !after) {
    return
  }
  for (const id of originals.keys()) {
    if (saved.placements.has(id)) {
      originals.delete(id)
    }
  }
  const kept = keptSizes(graph, originals, boundSizes, saved.sizes)
  const placed = computeConstrainedResizeChanges(graph, node.id, before, after, originals, kept)
  for (const [id, change] of placed) {
    graph.updateNode(id, change)
  }
}

/** Apply resolved scalar layout values after hierarchy and explicit modes exist. */
export function applyDocumentLayoutBindings(
  graph: SceneGraph,
  saved: SavedBoxes,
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
  const bindings: LayoutBinding[] = []
  const boundSizes: BoundSizes = new Map()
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
      if ((field === 'width' || field === 'height') && saved.sizes.has(node.id)) continue
      if (sizesOverridden.get(node.id)?.has(field)) continue
      const variableId = node.boundVariables[field]
      const variable = graph.variables.get(variableId)
      if (!variable) continue
      const modeId = graph.getNodeVariableModeId(node.id, variable.collectionId)
      const value = graph.resolveVariable(variableId, modeId)
      if (typeof value !== 'number') continue
      const effectiveValue = field === 'opacity' ? value : value * (scales[field] ?? 1)
      const updates = resolvedNumericBindingUpdate(field, effectiveValue)
      if (!updates) continue
      bindings.push({ node, field, updates })
      if (SIZE_FIELDS.has(field)) {
        boundSizes.set(node.id, { ...boundSizes.get(node.id), ...updates })
      }
    }
  }
  const parentsFirst = sortBy(bindings, [({ node }) => depthOf(graph, node)])
  for (const { node, field, updates } of parentsFirst) {
    if (SIZE_FIELDS.has(field)) {
      resizeWithConstraints(graph, node, updates, saved, boundSizes)
    } else {
      graph.updateNode(node.id, updates)
    }
  }
}
