import type { SceneNode } from '@open-pencil/scene-graph'
import {
  isInteractionChange,
  recordedInteractionClaims,
  type InteractionClaims
} from '@open-pencil/scene-graph/interactions'

import { forEachExportedOverride, instanceExportAddress } from '../instance/geometry'
import { writeInteractionClaims } from '../interactions/write'
import {
  instanceGuidResolver,
  type KiwiSymbolOverridePayload,
  type SceneNodeToKiwiContext
} from './context'

/** What an instance does to its layers' interactions, one override for each layer. */
export function interactionClaimOverrides(
  context: SceneNodeToKiwiContext,
  instance: SceneNode,
  localIdCounter: { value: number }
): KiwiSymbolOverridePayload[] {
  const claimed = new Map<SceneNode, InteractionClaims>()
  forEachExportedOverride(context.graph, instance, (target, field, value) => {
    for (const [id, claim] of recordedInteractionClaims(new Map([[field, value]]))) {
      const claims = claimed.get(target) ?? new Map()
      const shown =
        context.wholeInteractionClaims && claim && isInteractionChange(claim)
          ? target.interactions.find((interaction) => interaction.id === id)
          : undefined
      claimed.set(target, claims.set(id, shown ?? claim))
    }
  })
  const resolveGuid = instanceGuidResolver(context, localIdCounter)
  return [...claimed].flatMap(([target, claims]) => {
    const guids = instanceExportAddress(instance, target, resolveGuid)
    if (!guids) return []
    return {
      guidPath: { guids },
      prototypeInteractions: writeInteractionClaims(context, claims, localIdCounter)
    }
  })
}
