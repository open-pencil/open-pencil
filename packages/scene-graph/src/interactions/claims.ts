import { keyBy } from 'es-toolkit/array'
import { omit, pick, pickBy } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import type { InstanceOverrideField, InstanceOverrideState } from '../instances/overrides'
import {
  interactionOverrideField,
  overriddenInteractionId
} from '../instances/overrides/interactions'
import {
  interactionTargetIds,
  mapInteractionReferences,
  type InteractionReferenceMapper
} from './references'
import type {
  Interaction,
  InteractionAction,
  InteractionChange,
  InteractionClaim,
  LinkAction,
  LinkChange
} from './types'

/** What an instance does to the interactions of one of its layers, by id. */
export type InteractionClaims = Map<string, InteractionClaim>

/** Whether a claim changes links of the component's interaction rather than giving a whole one. */
export function isInteractionChange(claim: InteractionClaim): claim is InteractionChange {
  return claim !== null && 'links' in claim
}

/** The interactions `overridden`, a layer's recorded overrides, claims. */
export function recordedInteractionClaims(
  overridden: ReadonlyMap<string, unknown>
): InteractionClaims {
  const claims: InteractionClaims = new Map()
  for (const [field, value] of overridden) {
    const id = overriddenInteractionId(field)
    if (id !== undefined) claims.set(id, (value ?? null) as InteractionClaim)
  }
  return claims
}

function changedInteraction(source: Interaction, { links }: InteractionChange): Interaction {
  return {
    ...source,
    actions: source.actions.map((action, index) =>
      action.type === 'LINK' ? { ...action, ...links.at(index) } : action
    )
  }
}

/**
 * The interactions a copy shows: its source's in their order, each replaced, changed, or left out
 * as `claims` say, then the ones the instance adds, as Figma merges them (desktop 126). An
 * interaction the source gains later shows, and one it changes does unless it is claimed. A
 * change to one the source no longer has shows nothing.
 */
export function claimedInteractions(
  source: readonly Interaction[],
  claims: InteractionClaims
): Interaction[] {
  const inherited = new Set(source.map(({ id }) => id))
  return [
    ...source.flatMap((interaction) => {
      const claim = claims.get(interaction.id)
      if (claim === null) return []
      if (claim === undefined) return [interaction]
      return [isInteractionChange(claim) ? changedInteraction(interaction, claim) : claim]
    }),
    ...[...claims].flatMap(([id, claim]) =>
      claim && !isInteractionChange(claim) && !inherited.has(id) ? [claim] : []
    )
  ]
}

/**
 * What a value recorded over `inner`, another for the same field, comes to: an instance that
 * changes some of an interaction's links leaves the rest as the instance inside it has them.
 */
export function composedOverride(
  field: InstanceOverrideField,
  inner: unknown,
  outer: unknown
): unknown {
  if (overriddenInteractionId(field) === undefined || inner === undefined) return outer
  const [source, change] = [inner, outer].map((claim) => (claim ?? null) as InteractionClaim)
  if (!isInteractionChange(change)) return outer
  if (source === null) return null
  if (!isInteractionChange(source)) return changedInteraction(source, change)
  const length = Math.max(source.links.length, change.links.length)
  return {
    id: change.id,
    links: Array.from({ length }, (_, index) => ({
      ...source.links.at(index),
      ...change.links.at(index)
    }))
  }
}

/** The whole interactions an instance claims anywhere in it. */
export function recordedInteractions({ self, layers }: InstanceOverrideState): Interaction[] {
  return [self, ...layers.values()].flatMap((fields) =>
    [...recordedInteractionClaims(fields).values()].filter(
      (claim): claim is Interaction => claim !== null && !isInteractionChange(claim)
    )
  )
}

const LINK_CHANGE_FIELDS = [
  'targetId',
  'preserveScroll',
  'resetScroll',
  'resetComponents',
  'resetVideo'
] as const satisfies readonly (keyof LinkChange)[]

/** What `link` changes about `source`, or undefined where a change cannot say it. */
function linkChange(source: InteractionAction, link: InteractionAction): LinkChange | undefined {
  if (source.type !== 'LINK' || link.type !== 'LINK') return isEqual(source, link) ? {} : undefined
  const rest = (action: LinkAction) => omit(action, [...LINK_CHANGE_FIELDS])
  if (!isEqual(rest(source), rest(link))) return undefined
  // A flag the source sets and the link leaves unset cannot be cleared by naming it.
  if (LINK_CHANGE_FIELDS.some((field) => source[field] !== undefined && link[field] === undefined))
    return undefined
  return pickBy(pick(link, [...LINK_CHANGE_FIELDS]), (value, field) => value !== source[field])
}

/** How `shown` differs from the interaction it follows: its links' changes, or whole. */
function interactionClaim(source: Interaction | undefined, shown: Interaction): InteractionClaim {
  if (!source || !isEqual(source.trigger, shown.trigger)) return shown
  if (source.actions.length !== shown.actions.length) return shown
  const links: LinkChange[] = []
  for (const [index, action] of shown.actions.entries()) {
    const change = linkChange(source.actions[index], action)
    if (!change) return shown
    links.push(change)
  }
  return { id: shown.id, links }
}

/**
 * The claims that make `source`'s interactions show as `shown`, by override field: the ones it
 * lacks removed, and what differs in the others.
 */
export function interactionClaimFields(
  source: readonly Interaction[],
  shown: readonly Interaction[]
): Map<string, InteractionClaim> {
  const inherited = keyBy(source, ({ id }) => id)
  const kept = new Set(shown.map(({ id }) => id))
  const claims = new Map<string, InteractionClaim>()
  for (const { id } of source) if (!kept.has(id)) claims.set(interactionOverrideField(id), null)
  for (const interaction of shown) {
    const from: Interaction | undefined = inherited[interaction.id]
    if (!isEqual(from, interaction))
      claims.set(interactionOverrideField(interaction.id), interactionClaim(from, interaction))
  }
  return claims
}

/** A claim as `shown`, the layer's interaction it makes, has it now: its links' targets move. */
export function refreshedInteractionClaim(
  claim: unknown,
  shown: Interaction | undefined
): InteractionClaim {
  const recorded = (claim ?? null) as InteractionClaim
  if (!isInteractionChange(recorded)) return shown ?? null
  return {
    ...recorded,
    links: recorded.links.map((link, index) => {
      const action = shown?.actions.at(index)
      return action?.type === 'LINK'
        ? { ...link, ...pick(action, Object.keys(link) as (keyof LinkChange)[]) }
        : link
    })
  }
}

/** The layers a claim's links go to. */
export function interactionClaimTargetIds(claim: InteractionClaim): string[] {
  if (claim === null) return []
  if (!isInteractionChange(claim)) return interactionTargetIds([claim])
  return claim.links.flatMap(({ targetId }) => (targetId ? [targetId] : []))
}

/** A copy of a claim naming other layers and variables. */
export function mapInteractionClaim(
  claim: Interaction | InteractionChange,
  references: InteractionReferenceMapper
): InteractionClaim {
  if (!isInteractionChange(claim)) return mapInteractionReferences([claim], references)[0]
  const { target = (id) => id } = references
  return {
    ...claim,
    links: claim.links.map((link) =>
      link.targetId ? { ...link, targetId: target(link.targetId) } : { ...link }
    )
  }
}
