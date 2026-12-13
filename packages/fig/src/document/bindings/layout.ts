import {
  resolvedNumericBindingUpdate,
  numericVariableBindingScales
} from '#fig/node-change/variable/bindings'
import { effectBindingScales } from '#fig/node-change/variable/effects'
import { sortBy } from 'es-toolkit/array'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { fitPlacedBooleans } from '@open-pencil/scene-graph/group-bounds'
import { forEachInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges,
  type KeptSizes
} from '@open-pencil/scene-graph/resize'
import { sameAtFloat32, scaledAtFloat32 } from '@open-pencil/scene-graph/scaling'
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

/**
 * The sides each layer keeps through its parent's resize: all of a size Figma saved, and the sides
 * a binding sets at the size they had. Figma places a layer by its parent's constraints at its old
 * size, then its own binding resizes it from its top-left, the side a locked ratio follows included
 * (Figma desktop 126).
 */
function keptSizes(
  graph: SceneGraph,
  originals: ReadonlyMap<string, Pick<SceneNode, 'width' | 'height'>>,
  sizeBindings: SizeBindings,
  savedSizes: ReadonlySet<string>
): KeptSizes {
  const kept: BoundSizes = new Map()
  for (const [id, original] of originals) {
    const bound = graph.getNode(id)?.boundVariables ?? {}
    const leftToConstraints = sizeBindings.leftToConstraints.get(id)
    const keptFields = savedSizes.has(id)
      ? SIZE_FIELD_NAMES
      : SIZE_FIELD_NAMES.filter((field) => field in bound && !leftToConstraints?.has(field))
    const size = Object.fromEntries(keptFields.map((field) => [field, original[field]]))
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
  // The booleans placed take their results' boxes where a measurer is installed, as a resize does.
  fitPlacedBooleans(graph, originals)
}

function sizesOverriddenBy(materialized: readonly SceneNode[]): SizeFieldsById {
  // An instance and the descendants its overrides name materialize together, so the owners
  // that matter for these nodes are among them.
  const sizesOverridden: SizeFieldsById = new Map()
  for (const owner of materialized) {
    if (owner.type !== 'INSTANCE') continue
    forEachInstanceOverride(owner.instanceOverrides, (id, field) => {
      if (isSizeField(field)) {
        addSizeField(sizesOverridden, id || owner.id, field)
      }
    })
  }
  return sizesOverridden
}

/** The number a node's bound variable gives a field in the node's mode, at its binding's scale. */
function boundNumber(
  graph: SceneGraph,
  node: SceneNode,
  field: string,
  scales: Readonly<Record<string, number | undefined>>
): number | undefined {
  const variableId = node.boundVariables[field]
  const variable = graph.variables.get(variableId)
  if (!variable) return undefined
  const modeId = graph.getNodeVariableModeId(node.id, variable.collectionId)
  const value = graph.resolveVariable(variableId, modeId)
  if (typeof value !== 'number') return undefined
  return field === 'opacity' ? value : scaledAtFloat32(value, scales[field] ?? 1)
}

/** Apply resolved scalar layout values after hierarchy and explicit modes exist. */
export function applyDocumentLayoutBindings(
  graph: SceneGraph,
  saved: SavedBoxes,
  materialized: readonly SceneNode[],
  layoutScales: ReadonlyMap<string, number> = new Map()
): void {
  const sizesOverridden = sizesOverriddenBy(materialized)
  const bindings: LayoutBinding[] = []
  const sizeBindings: SizeBindings = { leftToConstraints: new Map() }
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
    const overridden = (field: SizeField) => sizes?.has(field) ?? false
    for (const field in node.boundVariables) {
      if (isSizeField(field) && saved.sizes.has(node.id)) continue
      if (isSizeField(field) && overridden(field)) continue
      const effectiveValue = boundNumber(graph, node, field, scales)
      if (effectiveValue === undefined) continue
      const updates = resolvedNumericBindingUpdate(field, effectiveValue)
      if (!updates) continue
      // A value the node already holds, scaled in doubles where Figma saved float32, is no change.
      const held = node[field as keyof SceneNode]
      if (!isSizeField(field) && sameAtFloat32(held, updates[field as keyof SceneNode])) continue
      if (isSizeField(field) && sameSize(node[field], effectiveValue)) {
        addSizeField(sizeBindings.leftToConstraints, node.id, field)
        continue
      }
      if (isSizeField(field)) {
        Object.assign(
          updates,
          sizeFollowingLockedRatio(graph, node, field, effectiveValue, overridden)
        )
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
