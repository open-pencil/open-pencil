import { allElements, elementPath } from '#dom-css/behaviours/states/layers'
import { ownerVariants } from '#dom-css/behaviours/states/model'
import type { StateElement } from '#dom-css/behaviours/states/types'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { behaviourContract, layerPath, type Behaviour } from '@open-pencil/scene-graph/behaviours'
import { slotPropertyId } from '@open-pencil/scene-graph/slots'

/** Layer paths of the slot frames that draw each part, the same in every variant. */
function partPaths(graph: SceneGraph, set: SceneNode, behaviour: Behaviour): Map<string, string> {
  const partOfSlot = new Map(Object.entries(behaviour.parts).map(([part, slot]) => [slot, part]))
  const paths = new Map<string, string>()
  const visit = (variant: SceneNode, node: SceneNode) => {
    const part = partOfSlot.get(slotPropertyId(node) ?? '')
    if (part) paths.set(layerPath(graph, variant.id, node.id), part)
    for (const child of graph.getChildren(node.id)) visit(variant, child)
  }
  for (const variant of ownerVariants(graph, set))
    for (const child of graph.getChildren(variant.id)) visit(variant, child)
  return paths
}

/** Each layer's behaviour part: the root, and the slot frames that draw the others. */
export function behaviourParts(
  graph: SceneGraph,
  set: SceneNode,
  behaviour: Behaviour,
  root: StateElement
): Map<StateElement, string> {
  const paths = partPaths(graph, set, behaviour)
  const contract = behaviourContract(behaviour.kind).parts
  const parts = new Map<StateElement, string>([[root, 'root']])
  // A part's path holds one element per way its variants draw it, such as an instance of
  // another knob in one; the first, the rest variant's, is the part.
  const claimed = new Set<string>()
  for (const element of allElements(root)) {
    const path = elementPath(element)
    const part = paths.get(path)
    if (!part || claimed.has(path) || !contract.some((item) => item.id === part)) continue
    claimed.add(path)
    parts.set(element, part)
  }
  return parts
}

/**
 * The parts a behaviour's primitive renders, which stay layers of their own whatever they show.
 * An overlay's trigger may be another component, which its parts go around, so an overlay has
 * none.
 */
export function primitiveParts(
  parts: ReadonlyMap<StateElement, string>,
  overlay: object | null
): ReadonlySet<StateElement> {
  return new Set(overlay ? [] : parts.keys())
}
