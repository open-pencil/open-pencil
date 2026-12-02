import {
  resolvedNumericBindingUpdate,
  numericVariableBindingScales
} from '#fig/node-change/variable/bindings'
import { effectBindingScales } from '#fig/node-change/variable/effects'
import { sortBy } from 'es-toolkit/array'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { hasLayerOverride } from '@open-pencil/scene-graph/instances'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges,
  type KeptSizes
} from '@open-pencil/scene-graph/resize'
import {
  isSizeField,
  sizeFollowingLockedRatio,
  type SizeField
} from '@open-pencil/scene-graph/variables'

const SIZE_FIELD_NAMES: readonly SizeField[] = ['width', 'height']
const FLOAT32_SIZE_NOISE = 1e-3

function sameSize(before: number, after: number | undefined): boolean {
  return after === undefined || Math.abs(after - before) < FLOAT32_SIZE_NOISE
}

type BoundSizes = Map<string, Partial<Pick<SceneNode, 'width' | 'height'>>>
type SizeFieldsById = Map<string, Set<SizeField>>

function addSizeField(fields: SizeFieldsById, id: string, field: SizeField) {
  const forNode = fields.get(id) ?? new Set<SizeField>()
  forNode.add(field)
  fields.set(id, forNode)
}

interface SizeBindings {
  resolved: BoundSizes
  leftToConstraints: SizeFieldsById
}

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
  sizeBindings: SizeBindings,
  savedSizes: ReadonlySet<string>
): KeptSizes {
  const kept: BoundSizes = new Map()
  for (const [id, original] of originals) {
    const bound = graph.getNode(id)?.boundVariables ?? {}
    const resolved = sizeBindings.resolved.get(id)
    const leftToConstraints = sizeBindings.leftToConstraints.get(id)
    const keptFields = savedSizes.has(id)
      ? SIZE_FIELD_NAMES
      : SIZE_FIELD_NAMES.filter((field) => field in bound && !leftToConstraints?.has(field))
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
  sizeBindings: SizeBindings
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
  const kept = keptSizes(graph, originals, sizeBindings, saved.sizes)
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
  const bindings: LayoutBinding[] = []
  const sizeBindings: SizeBindings = { resolved: new Map(), leftToConstraints: new Map() }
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
    // An instance's size overrides, recorded on its outermost instance, win over the binding.
    const overridden = (field: SizeField) => hasLayerOverride(graph, node, field)
    for (const field in node.boundVariables) {
      if (isSizeField(field) && saved.sizes.has(node.id)) continue
      if (isSizeField(field) && overridden(field)) continue
      const variableId = node.boundVariables[field]
      const variable = graph.variables.get(variableId)
      if (!variable) continue
      const modeId = graph.getNodeVariableModeId(node.id, variable.collectionId)
      const value = graph.resolveVariable(variableId, modeId)
      if (typeof value !== 'number') continue
      const effectiveValue = field === 'opacity' ? value : value * (scales[field] ?? 1)
      const updates = resolvedNumericBindingUpdate(field, effectiveValue)
      if (!updates) continue
      if (isSizeField(field) && sameSize(node[field], effectiveValue)) {
        addSizeField(sizeBindings.leftToConstraints, node.id, field)
        continue
      }
      if (isSizeField(field)) {
        Object.assign(
          updates,
          sizeFollowingLockedRatio(graph, node, field, effectiveValue, overridden)
        )
        sizeBindings.resolved.set(node.id, { ...sizeBindings.resolved.get(node.id), ...updates })
      }
      bindings.push({ node, field, updates })
    }
  }
  const parentsFirst = sortBy(bindings, [({ node }) => depthOf(graph, node)])
  for (const { node, field, updates } of parentsFirst) {
    if (isSizeField(field)) {
      resizeWithConstraints(graph, node, updates, saved, sizeBindings)
    } else {
      graph.updateNode(node.id, updates)
    }
  }
}
