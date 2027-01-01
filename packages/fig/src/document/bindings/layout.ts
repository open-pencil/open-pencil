import {
  resolvedNumericBindingUpdate,
  numericVariableBindingScales
} from '#fig/node-change/variable/bindings'
import { effectBindingScales } from '#fig/node-change/variable/effects'
import { sortBy } from 'es-toolkit/array'
import { pick } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { fitPlacedBooleans } from '@open-pencil/scene-graph/group-bounds'
import { hasLayerOverride } from '@open-pencil/scene-graph/instances'
import { enforcedAspectRatio } from '@open-pencil/scene-graph/layout'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges,
  type KeptSize,
  type KeptSizes
} from '@open-pencil/scene-graph/resize'
import {
  BOUND_SIZE_TOLERANCE,
  boundNumberAtScale,
  boundSides,
  isSizeField,
  sizeFollowingLockedRatio,
  type BoundSides,
  type SizeField
} from '@open-pencil/scene-graph/variables'

const SIZE_FIELD_NAMES = ['width', 'height'] as const satisfies readonly SizeField[]

function sameSize(before: number, after: number | undefined): boolean {
  return after === undefined || Math.abs(after - before) < BOUND_SIZE_TOLERANCE
}

type SizeFieldsById = Map<string, Set<SizeField>>

function addSizeField(fields: SizeFieldsById, id: string, field: SizeField) {
  const forNode = fields.get(id) ?? new Set<SizeField>()
  forNode.add(field)
  fields.set(id, forNode)
}

/**
 * The size a binding's value is compared with. A text on a path was grown to its lettering as it
 * was read, and its variable gives the size of the box its path is in.
 */
function boundSide(node: SceneNode, field: SizeField): number {
  return node.textPathBox?.[field] ?? node[field]
}

interface SizeBindings {
  leftToConstraints: SizeFieldsById
  resizes: Map<string, LayoutBinding>
  bound: Map<string, BoundSides>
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
  const kept = new Map<string, KeptSize>()
  for (const [id, original] of originals) {
    const bound = graph.getNode(id)?.boundVariables ?? {}
    const leftToConstraints = sizeBindings.leftToConstraints.get(id)
    const sides = sizeBindings.bound.get(id)
    const keptFields = savedSizes.has(id)
      ? SIZE_FIELD_NAMES
      : SIZE_FIELD_NAMES.filter(
          (field) => sides?.[field] || (field in bound && !leftToConstraints?.has(field))
        )
    const size = Object.fromEntries(keptFields.map((field) => [field, original[field]]))
    if (!isEmptyObject(size)) {
      kept.set(id, { ...size, ...(sides && { bound: sides }) })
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

/** The number a node's bound variable gives a field in the node's modes, at its binding's scale. */
function boundNumber(
  graph: SceneGraph,
  node: SceneNode,
  field: string,
  scales: Readonly<Record<string, number | undefined>>
): number | undefined {
  // Each collection an alias reaches resolves in the mode the node is in for it.
  const value = graph.resolveNumberVariableForNode(node.id, node.boundVariables[field])
  if (value === undefined) return undefined
  return field === 'opacity' ? value : boundNumberAtScale(graph, node, field, value, scales[field])
}

function recordBoundSides(
  graph: SceneGraph,
  node: SceneNode,
  sizeBindings: SizeBindings,
  unresized: Partial<Record<SizeField, number>>,
  overridden: (field: SizeField) => boolean
) {
  const values = { ...unresized, ...sizeBindings.resizes.get(node.id)?.updates }
  const sides = boundSides(
    graph,
    node,
    SIZE_FIELD_NAMES.filter((side) => side in values),
    [node, { ...pick(node, SIZE_FIELD_NAMES), ...values }],
    overridden
  )
  if (sides) {
    sizeBindings.bound.set(node.id, sides)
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
  const sizeBindings: SizeBindings = {
    leftToConstraints: new Map(),
    resizes: new Map(),
    bound: new Map()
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
    // An instance's size overrides, recorded on its outermost instance, win over the binding.
    const overridden = (field: SizeField) => hasLayerOverride(graph, node, field)
    const locksRatio = enforcedAspectRatio(node) !== null
    const unresized: Partial<Record<SizeField, number>> = {}
    for (const field in node.boundVariables) {
      if (isSizeField(field) && saved.sizes.has(node.id)) continue
      if (isSizeField(field) && overridden(field)) continue
      const effectiveValue = boundNumber(graph, node, field, scales)
      if (effectiveValue === undefined) continue
      const updates = resolvedNumericBindingUpdate(field, effectiveValue)
      if (!updates) continue
      if (isSizeField(field)) {
        Object.assign(
          updates,
          sizeFollowingLockedRatio(graph, node, field, effectiveValue, overridden)
        )
      }
      if (isSizeField(field) && sameSize(boundSide(node, field), effectiveValue)) {
        if (locksRatio) {
          Object.assign(unresized, updates)
        } else {
          addSizeField(sizeBindings.leftToConstraints, node.id, field)
        }
        continue
      }
      const binding: LayoutBinding = { node, field, updates }
      if (isSizeField(field)) {
        const resize = sizeBindings.resizes.get(node.id)
        if (resize) {
          Object.assign(resize.updates, updates)
          continue
        }
        sizeBindings.resizes.set(node.id, binding)
      }
      bindings.push(binding)
    }
    recordBoundSides(graph, node, sizeBindings, unresized, overridden)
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
