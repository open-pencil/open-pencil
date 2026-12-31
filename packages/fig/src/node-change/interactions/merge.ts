import { isEqual } from 'es-toolkit/predicate'

import { isRecord } from '@open-pencil/std/records'

type RawRecord = Record<string, unknown>

/**
 * Whether a claim only changes links of the interaction it names: Figma then leaves out what
 * starts it, and writes the fields of its actions that differ.
 */
export function isLinkChange(claim: RawRecord): boolean {
  return !isRecord(claim.event) || claim.event.interactionType === undefined
}

function changedRecord(record: unknown, change: RawRecord): unknown {
  if (!isRecord(record) || !Array.isArray(record.actions) || !Array.isArray(change.actions))
    return record
  const changes: unknown[] = change.actions
  return {
    ...record,
    actions: record.actions.map((action: unknown, index) => {
      const changed = changes[index]
      return isRecord(action) && isRecord(changed) ? { ...action, ...changed } : action
    })
  }
}

/**
 * A layer's interaction records with an instance's claims over them, as Figma merges them
 * (desktop 126): each replaced, changed, or removed by its id where it is, and new ones after the
 * rest. A change to one the layer does not have is left out.
 */
export function mergedInteractionRecords(layer: unknown, claims: unknown): unknown[] {
  const merged: unknown[] = Array.isArray(layer) ? [...layer] : []
  for (const claim of Array.isArray(claims) ? claims.filter(isRecord) : []) {
    const index = merged.findIndex(
      (record) => isRecord(record) && claim.id !== undefined && isEqual(record.id, claim.id)
    )
    if (index === -1) {
      if (claim.isDeleted !== true && !isLinkChange(claim)) merged.push(claim)
    } else if (claim.isDeleted === true) merged.splice(index, 1)
    else merged[index] = isLinkChange(claim) ? changedRecord(merged[index], claim) : claim
  }
  return merged
}

/** What a claim leaves of a layer's interactions, for a claim that has any. */
export function claimedInteractionRecords(
  layer: { prototypeInteractions?: unknown },
  claim: { prototypeInteractions?: unknown }
): { prototypeInteractions?: unknown[] } {
  if (claim.prototypeInteractions === undefined) return {}
  return {
    prototypeInteractions: mergedInteractionRecords(
      layer.prototypeInteractions,
      claim.prototypeInteractions
    )
  }
}
