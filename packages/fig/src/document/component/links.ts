import { compact } from 'es-toolkit'

import type { GUID } from '@open-pencil/kiwi/fig'
import { guidToString, stringToGuid } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  deleteLayerOverride,
  hasLayerOverride,
  instanceMainComponent,
  recordOwnContent,
  setLayerOverride
} from '@open-pencil/scene-graph/instances'
import { assignmentOverrideField } from '@open-pencil/scene-graph/instances/overrides'

/**
 * A component set's boolean, text, instance swap, and slot properties are its own, but a .fig
 * file gives every variant a copy of each under an id of its own, linked to the set's by
 * `parentPropDefId`; the variant's layers bind to its copy, and an instance of the variant
 * assigns it. Figma's scripts see only the set's property, whichever variant shows (desktop
 * 126), and OpenPencil keeps the set's alone, as it does for the sets it makes.
 */

/** A variant's copies, each by its own id to the id of the set property it copies. */
export type PropertyCopies = ReadonlyMap<string, string>

interface SavedCopy {
  id?: GUID
  parentPropDefId?: GUID
  /** The variant the copy was read for; a duplicate of it carries the copy too. */
  keptBy?: string
}

export function savedPropertyCopies(component: SceneNode): SavedCopy[] {
  const saved = component.source.fig.rawNodeFields.componentPropDefs
  return Array.isArray(saved) ? (saved as SavedCopy[]).filter((copy) => copy.parentPropDefId) : []
}

/** The copies a component's file saved for it, not for the variant it was duplicated from. */
export function keptPropertyCopies(component: SceneNode): PropertyCopies {
  return new Map(
    savedPropertyCopies(component).flatMap(({ id, parentPropDefId, keptBy }) =>
      id && parentPropDefId && keptBy === component.id
        ? [[guidToString(id), guidToString(parentPropDefId)]]
        : []
    )
  )
}

/** The set a variant belongs to, or none for any other node. */
export function variantSet(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  if (node.type !== 'COMPONENT' || !node.parentId) return undefined
  const parent = graph.getNode(node.parentId)
  return parent?.type === 'COMPONENT_SET' ? parent : undefined
}

function isOrWasVariant(graph: SceneGraph, node: SceneNode): boolean {
  return (
    node.type === 'COMPONENT' &&
    (!!variantSet(graph, node) || node.deletedFrom.length > 0 || keptPropertyCopies(node).size > 0)
  )
}

/**
 * The variant whose properties a layer's references name: the variant itself or the one it is
 * drawn in, or, inside an instance, the instance's component, whose layers it copies. An
 * instance's own references belong to where it is drawn. A variant that left its set counts.
 */
export function bindingVariant(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  const holder = graph.closest(node.id, (candidate) =>
    candidate.id === node.id
      ? isOrWasVariant(graph, candidate)
      : candidate.type === 'INSTANCE' || isOrWasVariant(graph, candidate)
  )
  if (holder?.type !== 'INSTANCE') return holder
  return instanceVariant(graph, holder)
}

/**
 * The variant an instance shows, if it shows one, in its set or out of it. An instance nested in
 * another instance links to the layer it was copied from, so this follows those links to the
 * component.
 */
export function instanceVariant(graph: SceneGraph, instance: SceneNode): SceneNode | undefined {
  if (instance.type !== 'INSTANCE') return undefined
  const main = instanceMainComponent(graph, instance)
  return main && isOrWasVariant(graph, main) ? main : undefined
}

/**
 * Keeps a variant's copies as the file saved them, `{ id, parentPropDefId }`, in its raw fields,
 * which the export writes them from again (`variantPropertyCopies`): the layers and instances
 * a save leaves untouched still name these GUIDs. A document read from an archive keeps no other
 * raw fields on its layers. Each copy records the variant it was read for (`keptBy`): a duplicate
 * of the variant carries the same list, and only the variant the file saved writes those GUIDs.
 */
function keepCopyGuids(variant: SceneNode, copies: ReadonlyMap<string, string>): void {
  const componentPropDefs = [...copies].map(([copy, property]) => ({
    id: stringToGuid(copy),
    parentPropDefId: stringToGuid(property),
    keptBy: variant.id
  }))
  variant.source = {
    ...variant.source,
    fig: {
      ...variant.source.fig,
      rawNodeFields: { ...variant.source.fig.rawNodeFields, componentPropDefs }
    }
  }
}

/**
 * Names the set's properties in what the instances around `instance` override on it, as its
 * assignments name them.
 */
function foldAssignmentOverrides(
  graph: SceneGraph,
  instance: SceneNode,
  copies: PropertyCopies
): void {
  for (const [copy, property] of copies) {
    const recorded = assignmentOverrideField(copy)
    if (!hasLayerOverride(graph, instance, recorded)) continue
    deleteLayerOverride(graph, instance, recorded)
    const value = instance.componentPropertyAssignments[property]
    setLayerOverride(graph, instance, assignmentOverrideField(property), value)
  }
}

/**
 * Gives the layers just read the set's properties in place of their variants' copies: a
 * variant drops its copies, a layer drawn in it, or in an instance of it, binds to the set's
 * properties, and an instance of it assigns them. `copiesOf` reads a variant's copies from its
 * record, so a variant read on an earlier page still links the instances of a later one.
 * Property ids are only unique within a set, as a set copied in the same file keeps its
 * properties' ids, so a copy stands only for a property of its own set. A variant that left its
 * set before the page loaded took the set's properties, which its kept copies stand for. Returns
 * the set properties each layer binds to through a copy.
 */
function foldVariantPropertyCopies(
  graph: SceneGraph,
  materialized: readonly SceneNode[],
  copiesOf: (variant: SceneNode) => PropertyCopies
): Map<SceneNode, Set<string>> {
  const boundThroughCopies = new Map<SceneNode, Set<string>>()
  const cache = new Map<string, PropertyCopies>()
  const copiesInSet = (variant: SceneNode, set: SceneNode): PropertyCopies => {
    const properties = new Set(set.componentPropertyDefinitions.map((item) => item.id))
    return new Map([...copiesOf(variant)].filter(([, property]) => properties.has(property)))
  }
  const copies = (variant: SceneNode): PropertyCopies => {
    let own = cache.get(variant.id)
    if (!own) {
      const set = variantSet(graph, variant)
      own = set ? copiesInSet(variant, set) : keptPropertyCopies(variant)
      cache.set(variant.id, own)
    }
    return own
  }
  for (const node of materialized) {
    const own = variantSet(graph, node) ? copies(node) : undefined
    if (own?.size) {
      node.componentPropertyDefinitions = node.componentPropertyDefinitions.filter(
        (definition) => !own.has(definition.id)
      )
      keepCopyGuids(node, own)
    }
    if (node.componentPropertyReferences.length > 0) {
      const variant = bindingVariant(graph, node)
      const bound = variant ? copies(variant) : undefined
      const properties = compact(
        node.componentPropertyReferences.map(({ propertyId }) => bound?.get(propertyId))
      )
      if (properties.length > 0) {
        boundThroughCopies.set(node, new Set(properties))
        node.componentPropertyReferences = node.componentPropertyReferences.map((reference) => {
          const property = bound?.get(reference.propertyId)
          return property ? { ...reference, propertyId: property } : reference
        })
      }
    }
    const main = instanceVariant(graph, node)
    const assigned = main ? copies(main) : undefined
    if (assigned?.size) {
      node.componentPropertyAssignments = Object.fromEntries(
        Object.entries(node.componentPropertyAssignments).map(([propertyId, value]) => [
          assigned.get(propertyId) ?? propertyId,
          value
        ])
      )
      foldAssignmentOverrides(graph, node, assigned)
    }
  }
  return boundThroughCopies
}

export function linkComponentProperties(
  graph: SceneGraph,
  materialized: readonly SceneNode[],
  copiesOf: (variant: SceneNode) => PropertyCopies
): void {
  const boundThroughCopies = foldVariantPropertyCopies(graph, materialized, copiesOf)
  recordOwnContent(
    graph,
    [...boundThroughCopies.keys()],
    (layer, propertyId) => boundThroughCopies.get(layer)?.has(propertyId) ?? false
  )
}
