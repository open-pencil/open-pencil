import type { GUID } from '#scene-graph/primitives'

import { isRecord } from '@open-pencil/std/records'

/** What a `componentId` override holds for a swap to a component the document lacks. */
interface MissingComponentSwap {
  readonly missingComponent: GUID
}

export function isGuid(value: unknown): value is GUID {
  return isRecord(value) && typeof value.sessionID === 'number' && typeof value.localID === 'number'
}

export function missingComponentSwap(component: GUID): MissingComponentSwap {
  return { missingComponent: component }
}

/** The missing component a recorded `componentId` override swaps in, if it swaps one in. */
export function swappedInMissingComponent(recorded: unknown): GUID | undefined {
  return isRecord(recorded) && isGuid(recorded.missingComponent)
    ? recorded.missingComponent
    : undefined
}
