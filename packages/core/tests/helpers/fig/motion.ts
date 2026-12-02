import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { GUID } from '@open-pencil/scene-graph/primitives'

/** A record's GUID as text, to match records by. */
export const recordKey = (record: Pick<NodeChange, 'guid'>) =>
  `${record.guid?.sessionID}:${record.guid?.localID}`

/** The records directly below `parent`, in written order. */
export const childrenOf = (records: readonly NodeChange[], parent: NodeChange) =>
  records.filter(
    (record) =>
      record.parentIndex && recordKey({ guid: record.parentIndex.guid }) === recordKey(parent)
  )

/** A keyframe record's number. */
export const floatOf = (keyframe: NodeChange) =>
  (keyframe.keyframeValue as { value?: { floatValue?: number } } | undefined)?.value?.floatValue

/** A track a field's `KEYFRAME` expression names: a layer's own, or a preset's. */
export interface TrackParameter {
  type: string
  value?: {
    animationPreset?: { animationPresetId?: { guid: GUID }; keyframeTrackId?: { guid: GUID } }
  }
}

/** The tracks a field's `KEYFRAME` expression names. */
export function parametersOf(data: unknown): TrackParameter[] | undefined {
  const argument = (
    data as { value?: { expressionValue?: { expressionArguments?: { value?: unknown }[] } } }
  ).value?.expressionValue?.expressionArguments?.[1]
  return (argument?.value as { keyframeTrackParameterValue?: { parameters?: TrackParameter[] } })
    ?.keyframeTrackParameterValue?.parameters
}
