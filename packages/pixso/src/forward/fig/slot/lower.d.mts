import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

type Guid = NonNullable<NodeChange['guid']>
export interface SlotMapping {
  kind: string
  sourceSlotGuid?: Guid
  generatedComponentGuid?: Guid
  defID?: Guid
}
export interface VerifiedInactive {
  proofs: Array<{ fieldPath: string; reason: string }>
  sourceEvaluator: { evaluator: string; derivedBounds: boolean } | null
}
export interface SlotReport {
  changedValues: number
  mappings: SlotMapping[]
  limitations: string[]
}

export function lowerSlotContent(
  message: { nodeChanges: NodeChange[] },
  inactive?: VerifiedInactive
): SlotReport
