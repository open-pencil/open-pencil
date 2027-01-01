// The interactions a copy shows: the ones it follows, with its owner's claims applied.
import { sortBy } from 'es-toolkit/array'
import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph } from '../graph'
import {
  claimedInteractions,
  composedOverride,
  interactionClaimFields,
  isInteractionChange,
  recordedInteractionClaims
} from '../interactions/claims'
import type { Interaction, InteractionClaim } from '../interactions/types'
import type { SceneNode } from '../types'
import {
  instanceLayerLineage,
  instanceLayerSource,
  lineageOverrides,
  overrideTarget
} from './addressing'
import { isInstanceLayerId, parseInstanceLayerId } from './layer-ids'
import { instanceMainComponent } from './main-component'
import { instanceOverridesAt, type InstanceOverrideState, type OverridePath } from './overrides'
import { interactionOverrideField } from './overrides/interactions'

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

/** The main component an instance shows, or a component a slot holds, itself or a copy of it. */
function shownComponent(graph: SceneGraph, layer: SceneNode): SceneNode | undefined {
  return layer.type === 'COMPONENT'
    ? (instanceLayerLineage(graph, layer).at(-1) ?? layer)
    : instanceMainComponent(graph, layer)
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
  if (componentId === null) return source.interactions
  const component = graph.getNode(componentId)
  if (!component || shownComponent(graph, source)?.id === componentId) return source.interactions
  const recorded = lineageOverrides(graph, source)
  for (const [field, value] of recordedOn(graph, source))
    recorded.set(field, composedOverride(field, recorded.get(field), value))
  return claimed(component.interactions, recorded)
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

/**
 * Has the instances among `nodes`, and the layers inside them, show what they follow with their
 * claims over it, once a copy has the claims, or the component, go to other layers. One whose
 * component the document lacks keeps what it shows.
 */
export function refreshInteractions(graph: SceneGraph, nodes: Iterable<SceneNode>): void {
  const following = [...nodes].filter(
    (node) =>
      node.interactions.length > 0 && (node.type === 'INSTANCE' || isInstanceLayerId(node.id))
  )
  // A copy follows a layer nested less deep, which is brought up to date first.
  for (const node of sortBy(following, [({ id }) => parseInstanceLayerId(id)?.path.length ?? 0])) {
    if (!instanceLayerSource(graph, node) && !instanceMainComponent(graph, node)) continue
    const interactions = claimed(followedInteractions(graph, node), recordedOn(graph, node))
    if (!isEqual(interactions, node.interactions)) graph.updateNode(node.id, { interactions })
  }
}

/** What recording the interactions `node` shows changes in the claims `overrides` hold at `path`. */
export function interactionOverrideChanges(
  graph: SceneGraph,
  node: SceneNode,
  overrides: InstanceOverrideState,
  path: OverridePath
): { changed: [string, InteractionClaim][]; dropped: string[] } {
  const followed = followedInteractions(graph, node)
  const claims = interactionClaimFields(followed, node.interactions)
  const present = new Set(followed.map(({ id }) => id))
  const recorded = instanceOverridesAt(overrides, path)
  return {
    changed: [...claims].filter(([field, claim]) => !isEqual(recorded.get(field), claim)),
    dropped: [...recordedInteractionClaims(recorded)].flatMap(([id, claim]) => {
      // A removal of, or a change to, one the component lacks now waits for it to come back.
      const waits = !present.has(id) && (claim === null || isInteractionChange(claim))
      const field = interactionOverrideField(id)
      return waits || claims.has(field) ? [] : [field]
    })
  }
}
