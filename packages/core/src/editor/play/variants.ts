// What "Change to" interactions do to a live island's instances, by the rules of Figma's player
// (desktop 126): an instance rests on one variant, "while hovering" and "while pressing" show
// another over it for as long as they last, and only the variant shown says what happens next.
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { findLayerByPath } from '@open-pencil/scene-graph/behaviours'
import { instanceMainComponent } from '@open-pencil/scene-graph/instances'
import type {
  Interaction,
  InteractionTransition,
  LinkAction
} from '@open-pencil/scene-graph/interactions'
import { resolveMotion } from '@open-pencil/scene-graph/variables'

import type { InstanceState } from './states'

/** A variant shown over the one an instance rests on, until the pointer lets go of `layer`. */
export interface HeldVariant {
  componentId: string
  /** The layer whose interaction holds it, by path. */
  layer: string
  transition: InteractionTransition | null
}

/** The variants one instance of an island shows; one nothing changed has none. */
export interface InstanceVariants {
  /** The variant it rests on, or null for the one the document gives it. */
  rest: string | null
  hovered: HeldVariant | null
  pressed: HeldVariant | null
}

/** How the last change of an instance's variant plays: its path, and its transition if any. */
export interface VariantChange {
  path: string
  transition: InteractionTransition | null
}

/** What an island's interactions changed so far. Each change makes a new one. */
export interface PlayVariants {
  instances: ReadonlyMap<string, InstanceVariants>
  /** The last change of each instance; a change drops those of the instances inside it. */
  changes: readonly VariantChange[]
}

export const DESIGNED_VARIANTS: PlayVariants = { instances: new Map(), changes: [] }

export const DESIGNED: InstanceVariants = { rest: null, hovered: null, pressed: null }

export const shownId = ({ rest, hovered, pressed }: InstanceVariants) =>
  pressed?.componentId ?? hovered?.componentId ?? rest

/** How each changed instance is shown, by path, for `resolvePlayState`. */
export function variantStates({ instances }: PlayVariants): Map<string, InstanceState> {
  const states = new Map<string, InstanceState>()
  for (const [path, variants] of instances) {
    const componentId = shownId(variants)
    if (componentId !== null) states.set(path, { componentId })
  }
  return states
}

export const isChange = (action: Interaction['actions'][number]): action is LinkAction =>
  action.type === 'LINK' && action.navigation === 'CHANGE_TO' && action.targetId !== null

/** The instance a layer's "Change to" changes: the nearest one showing a variant of that set. */
export function changedInstance(
  graph: SceneGraph,
  layer: SceneNode,
  targetId: string
): SceneNode | undefined {
  const set = graph.getNode(targetId)?.parentId
  if (!set || graph.getNode(set)?.type !== 'COMPONENT_SET') return undefined
  return graph.closest(
    layer.id,
    (node) => node.type === 'INSTANCE' && instanceMainComponent(graph, node)?.parentId === set
  )
}

/** Whether a layer has an interaction that changes an instance to another variant. */
export function changesVariant(graph: SceneGraph, node: SceneNode): boolean {
  return node.interactions.some(({ actions }) =>
    actions.some(
      (action) =>
        isChange(action) &&
        action.targetId !== null &&
        changedInstance(graph, node, action.targetId) !== undefined
    )
  )
}

/** The transition each changed instance plays, by path, in the modes it is in; null for none. */
export function variantTransitions(graph: SceneGraph, rootId: string, { changes }: PlayVariants) {
  return new Map(
    changes.map(({ path, transition }) => {
      const instance = findLayerByPath(graph, rootId, path)
      // Only a smart animate moves layers from one variant to the other.
      const plays = instance && transition?.style === 'SMART_ANIMATE'
      return [path, plays ? resolveMotion(graph, transition, instance.id) : null] as const
    })
  )
}
