import { allElements, elementPath, layerKind } from '#dom-css/behaviours/states/layers'
import { ownerVariants } from '#dom-css/behaviours/states/model'
import type { StateElement } from '#dom-css/behaviours/states/types'
import { groupBy } from 'es-toolkit/array'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  behaviourContract,
  findLayerByPath,
  layerPath,
  type Behaviour
} from '@open-pencil/scene-graph/behaviours'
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

/**
 * Whether `element` is the rest variant's own frame for the part slot `slot`: the rest
 * variant's layer at its path, drawn as it is and bound to that slot.
 */
function restFrame(
  graph: SceneGraph,
  { restId, slot }: { restId: string; slot: string | undefined },
  element: StateElement
): boolean {
  const layer = findLayerByPath(graph, restId, elementPath(element))
  return (
    layer !== undefined &&
    layerKind(graph, layer) === element.kind &&
    slotPropertyId(layer) === slot
  )
}

/** A behaviour's parts and the layers its variants draw in their place. */
export interface BehaviourParts {
  /** Each part's layer: the root, and the slot frames that draw the others. */
  parts: Map<StateElement, string>
  /**
   * The other layers variants draw in a part's slot, such as a knob of another component in
   * one, which are drawn as the design draws them, shown in their variants.
   */
  alternates: Set<StateElement>
}

/**
 * Each layer's behaviour part. Variants may draw a part with layers of their own, such as
 * another knob component, yet a primitive renders each part once, as a slider counts a value
 * per thumb: the rest variant's layer is the part, or the first where the rest variant draws
 * none, and the others are its alternates.
 */
export function behaviourParts(
  graph: SceneGraph,
  set: SceneNode,
  behaviour: Behaviour,
  { root, restId }: { root: StateElement; restId: string }
): BehaviourParts {
  const paths = partPaths(graph, set, behaviour)
  const contract = behaviourContract(behaviour.kind).parts
  const parts = new Map<StateElement, string>([[root, 'root']])
  const alternates = new Set<StateElement>()
  const byPart = groupBy(
    allElements(root).filter((element) => {
      const part = paths.get(elementPath(element))
      return part !== undefined && contract.some((item) => item.id === part)
    }),
    (element) => paths.get(elementPath(element)) ?? ''
  )
  for (const [part, elements] of Object.entries(byPart)) {
    const rest = { restId, slot: behaviour.parts[part] }
    const element = elements.find((item) => restFrame(graph, rest, item)) ?? elements.at(0)
    if (!element) continue
    parts.set(element, part)
    for (const other of elements) if (other !== element) alternates.add(other)
  }
  return { parts, alternates }
}

/**
 * The layers a behaviour's primitive renders, and the alternates variants draw in their place,
 * which stay layers of their own whatever they show. An overlay's trigger may be another
 * component, which its parts go around, so an overlay has none.
 */
export function primitiveParts(
  { parts, alternates }: BehaviourParts,
  overlay: object | null
): ReadonlySet<StateElement> {
  return new Set(overlay ? [] : [...parts.keys(), ...alternates])
}
