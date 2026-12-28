// The interactions a copy shows: the ones it follows, with its owner's claims applied.
import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph } from '../graph'
import {
  claimedInteractions,
  interactionClaimFields,
  recordedInteractionClaims
} from '../interactions/claims'
import type { Interaction, InteractionClaim } from '../interactions/types'
import type { SceneNode } from '../types'
import { instanceLayerSource, overrideTarget } from './addressing'
import { lineageOverrides } from './adopt'
import { instanceMainComponent } from './main-component'
import { instanceOverridesAt, type InstanceOverrideState, type OverridePath } from './overrides'
import { overriddenInteractionId } from './overrides/interactions'

type Recorded = ReadonlyMap<string, unknown>

const NOTHING_RECORDED: Recorded = new Map()

function recordedOn(graph: SceneGraph, node: SceneNode): Recorded {
  const target = overrideTarget(graph, node)
  return target
    ? instanceOverridesAt(target.owner.instanceOverrides, target.path)
    : NOTHING_RECORDED
}

function claimed(source: Interaction[], recorded: Recorded): Interaction[] {
  const claims = recordedInteractionClaims(recorded)
  return claims.size === 0 ? source : claimedInteractions(source, claims)
}

/**
 * What a copy of `source` showing `componentId` follows. A nested instance swapped to another
 * component takes that component's interactions, and keeps what the layer it copies claims, as
 * it keeps that layer's other overrides.
 */
function inherited(
  graph: SceneGraph,
  source: SceneNode,
  componentId: string | null
): Interaction[] {
  if (source.type !== 'INSTANCE' || componentId === null) return source.interactions
  const component = graph.getNode(componentId)
  if (!component || instanceMainComponent(graph, source)?.id === componentId)
    return source.interactions
  return claimed(
    component.interactions,
    new Map([...lineageOverrides(graph, source), ...recordedOn(graph, source)])
  )
}

/** What a copy of `source` showing `componentId` shows, with what its owner `recorded` for it. */
export function shownInteractions(
  graph: SceneGraph,
  source: SceneNode,
  componentId: string | null,
  recorded: Recorded | null
): Interaction[] {
  return claimed(inherited(graph, source, componentId), recorded ?? NOTHING_RECORDED)
}

/** What a layer of an instance, or an instance, shows before what is recorded for it. */
export function followedInteractions(graph: SceneGraph, node: SceneNode): Interaction[] {
  const source = instanceLayerSource(graph, node)
  if (source) return inherited(graph, source, node.componentId)
  return instanceMainComponent(graph, node)?.interactions ?? []
}

/** What `instance` shows once it is an instance of `component`. */
export function ownInteractions(
  graph: SceneGraph,
  instance: SceneNode,
  component: SceneNode
): Interaction[] {
  return claimed(
    followedInteractions(graph, { ...instance, componentId: component.id }),
    recordedOn(graph, instance)
  )
}

/** What recording the interactions `node` shows changes in the claims `overrides` hold at `path`. */
export function interactionOverrideChanges(
  graph: SceneGraph,
  node: SceneNode,
  overrides: InstanceOverrideState,
  path: OverridePath
): { changed: [string, InteractionClaim][]; dropped: string[] } {
  const claims = interactionClaimFields(followedInteractions(graph, node), node.interactions)
  const recorded = instanceOverridesAt(overrides, path)
  return {
    changed: [...claims].filter(([field, claim]) => !isEqual(recorded.get(field), claim)),
    dropped: [...recorded.keys()].filter(
      (field) => overriddenInteractionId(field) !== undefined && !claims.has(field)
    )
  }
}
