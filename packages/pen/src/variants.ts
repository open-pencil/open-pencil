import type { SceneGraph } from '@open-pencil/scene-graph'
import { createComponentPropertyId } from '@open-pencil/scene-graph/components'

import type { PenNode, PenOverride, PenVariant } from './schema'

type Axes = Record<string, string[]>

/** A `variants` node's axes, each with its values, the first the default. */
function axesOf(set: PenNode): Axes {
  const axes: Axes = {}
  if (typeof set.reusable !== 'object') return axes
  for (const [axis, values] of Object.entries(set.reusable)) {
    if (Array.isArray(values)) axes[axis] = values
  }
  return axes
}

/** A variant's value on each axis it names; none for one that matches every value. */
function valuesOf(variant: PenNode): PenVariant {
  const values: PenVariant = {}
  if (typeof variant.reusable !== 'object') return values
  for (const [axis, value] of Object.entries(variant.reusable)) {
    if (typeof value === 'string') values[axis] = value
  }
  return values
}

/**
 * The variants of a `variants` node in document order: its reusable layers that are not inside
 * another, however deep in plain frames they sit.
 */
export function variantsOf(set: PenNode): PenNode[] {
  const found: PenNode[] = []
  const visit = (nodes: readonly PenNode[]) => {
    for (const node of nodes) {
      if (node.reusable) found.push(node)
      else visit(node.children ?? [])
    }
  }
  visit(set.children ?? [])
  return found
}

/**
 * The variant a ref to a `variants` node draws, as pen.dev picks it: the first whose values match
 * the ref's on every axis the variant names, where an axis the ref leaves out, or gives a value
 * the node does not list, takes its first value; the first variant when none matches.
 */
export function pickVariant(set: PenNode, variant: PenVariant | undefined): PenNode | undefined {
  const wanted = Object.fromEntries(
    Object.entries(axesOf(set)).map(([axis, values]) => {
      const asked = variant?.[axis]
      return [axis, asked !== undefined && values.includes(asked) ? asked : values[0]]
    })
  )
  const variants = variantsOf(set)
  const matches = (candidate: PenNode) =>
    Object.entries(valuesOf(candidate)).every(([axis, value]) => wanted[axis] === value)
  return variants.find(matches) ?? variants[0]
}

/** The component a layer's `ref` names: the variant it picks when that is a `variants` node. */
export function referencedComponent(
  pen: PenOverride,
  components: ReadonlyMap<string, PenNode>
): PenNode | undefined {
  const referenced = typeof pen.ref === 'string' ? components.get(pen.ref) : undefined
  return referenced?.type === 'variants' ? pickVariant(referenced, pen.variant) : referenced
}

/**
 * Gives each `variants` node read into the graph, a component set, its axes as variant
 * properties, and each of its variants its values on them. A variant that names no value on an
 * axis, which pen.dev matches with every value, has none there. A set's variants are its own
 * layers, as in Figma, so one pen.dev keeps inside a plain frame of the set stays a component of
 * its own: refs still draw it, but it has no values and its instances no variant properties.
 */
export function defineVariantProperties(graph: SceneGraph, sets: Iterable<PenNode>): void {
  for (const set of sets) {
    if (graph.getNode(set.id)?.type !== 'COMPONENT_SET') continue
    graph.updateNode(set.id, {
      componentPropertyDefinitions: Object.entries(axesOf(set)).map(([name, values]) => ({
        id: createComponentPropertyId(),
        name,
        type: 'VARIANT',
        defaultValue: values[0] ?? '',
        variantOptions: values
      }))
    })
    for (const variant of variantsOf(set)) {
      const node = graph.getNode(variant.id)
      if (node?.type !== 'COMPONENT' || node.parentId !== set.id) continue
      graph.updateNode(variant.id, { componentPropertyValues: valuesOf(variant) })
    }
  }
}
