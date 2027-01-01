import { type FigPropertyRename, keptPropertyCopies } from '@open-pencil/fig'
import { stringToGuid } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { archiveBaseline } from '#core/kiwi/fig/session/archive/changes'

function instancesWithin(graph: SceneGraph, parentId: string): string[] {
  return graph
    .getChildren(parentId)
    .flatMap((child) => (child.type === 'INSTANCE' ? [child.id] : instancesWithin(graph, child.id)))
}

function departedVariants(graph: SceneGraph): SceneNode[] {
  const before = archiveBaseline(graph)?.before ?? new Map<string, SceneNode>()
  return [...before].flatMap(([id, saved]) => {
    const node = graph.getNode(id)
    const savedParent = before.get(saved.parentId ?? '') ?? graph.getNode(saved.parentId ?? '')
    const hasLeft =
      node?.type === 'COMPONENT' &&
      savedParent?.type === 'COMPONENT_SET' &&
      node.parentId !== saved.parentId
    return hasLeft ? [node] : []
  })
}

/**
 * An older OpenPencil named the set's property on the instances in a variant, not the variant's
 * copy, which alone is defined once the variant leaves the set.
 */
export function propertyRenamesOfDepartedVariants(
  graph: SceneGraph,
  guidByLayer: ReadonlyMap<string, string>
): FigPropertyRename[] {
  return departedVariants(graph).flatMap((variant) => {
    const guidByReplacedId = new Map(
      [...keptPropertyCopies(variant)].map(([copy, property]) => [property, stringToGuid(copy)])
    )
    return instancesWithin(graph, variant.id).flatMap((id) => {
      const guid = guidByLayer.get(id)
      return guid && guidByReplacedId.size > 0
        ? [{ guid: stringToGuid(guid), guidByReplacedId }]
        : []
    })
  })
}
