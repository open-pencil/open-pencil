import * as v from 'valibot'

import type { NodeChange, VariableDataEntry } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { CubicBezier, Easing } from '@open-pencil/scene-graph'
import {
  DEFAULT_MOTION_TIMELINE,
  defaultKeyframeEasing,
  EFFECT_MOTION_FIELDS,
  PAINT_MOTION_FIELDS,
  type Keyframe,
  type KeyframeTrack,
  type KeyframeValue,
  type MotionTimeline
} from '@open-pencil/scene-graph/motion'
import type { Color, Vector } from '@open-pencil/scene-graph/primitives'

import { float32Decimal } from '../basics'
import { modeledEffectIndexes } from '../paint'
import { easingFromKiwi } from '../variable/easing'
import {
  ADDRESS_BY_VARIABLE_FIELD,
  EFFECT_MOTION_VARIABLE_FIELDS,
  PAINT_MOTION_VARIABLE_FIELDS,
  PERCENT_ADDRESSES
} from './fields'
import {
  keyframeRecordSchema,
  keyframeTrackRecordSchema,
  keyframeTrackReferenceSchema,
  keyframeValueSchema
} from './schema'

/** A track's record and its keyframes' records, whole, in saved order. */
export interface KeyframeTrackRecords {
  track: NodeChange
  keyframes: readonly NodeChange[]
}

/** Finds a track's records by the track's GUID. */
export type KeyframeTrackLookup = (trackId: string) => KeyframeTrackRecords | undefined

/** The track a field's value names when the field is animated, by the track's GUID. */
export function keyframeTrackId(data: VariableDataEntry | undefined): string | undefined {
  const expression = data?.value?.expressionValue
  if (expression?.expressionFunction !== 'KEYFRAME') return undefined
  const reference = v.safeParse(keyframeTrackReferenceSchema, expression.expressionArguments?.[1])
  if (!reference.success) return undefined
  // A field a preset animates too names the preset's track beside its own.
  const guid = reference.output.value.keyframeTrackParameterValue.parameters.find(
    (parameter) => parameter.value?.manual
  )?.value?.manual?.keyframeTrackId.guid
  return guid && guidToString(guid)
}

type Fields = Record<string, unknown>
const fieldsOf = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {}
const entriesOf = (value: unknown): Fields[] => (Array.isArray(value) ? value.map(fieldsOf) : [])

/** Whether a field's value is animated by a track: a layer's own, or a preset's. */
export function isKeyframeExpression(data: unknown): boolean {
  const value = fieldsOf(fieldsOf(data).value)
  return fieldsOf(value.expressionValue).expressionFunction === 'KEYFRAME'
}

/** The tracks a record's fields name, as track GUIDs by the address of what each animates. */
export function keyframeTrackReferences(record: NodeChange): Map<string, string> {
  const references = new Map<string, string>()
  const add = (address: string, data: unknown) => {
    const trackId = keyframeTrackId(data as VariableDataEntry | undefined)
    if (trackId) references.set(address, trackId)
  }
  for (const entry of entriesOf(fieldsOf(record.parameterConsumptionMap).entries)) {
    const address = ADDRESS_BY_VARIABLE_FIELD.get(String(entry.variableField))
    if (address) add(address, entry.variableData)
  }
  for (const [list, paints] of [
    ['fills', record.fillPaints],
    ['strokes', record.strokePaints]
  ] as const)
    entriesOf(paints).forEach((paint, index) => {
      for (const field of PAINT_MOTION_FIELDS)
        add(`${list}/${index}/${field}`, paint[PAINT_MOTION_VARIABLE_FIELDS[field]])
    })
  const effects = record.effects ?? []
  const modeled = modeledEffectIndexes(effects)
  effects.forEach((effect, at) => {
    const index = modeled[at]
    if (index === null) return
    for (const field of EFFECT_MOTION_FIELDS)
      add(`effects/${index}/${field}`, fieldsOf(effect)[EFFECT_MOTION_VARIABLE_FIELDS[field]])
  })
  return references
}

const pointDecimals = ({ x, y }: Vector): Vector => ({
  x: float32Decimal(x),
  y: float32Decimal(y)
})
const colorDecimals = ({ r, g, b, a }: Color): Color => ({
  r: float32Decimal(r),
  g: float32Decimal(g),
  b: float32Decimal(b),
  a: float32Decimal(a)
})
const bezierDecimals = ({ x1, y1, x2, y2 }: CubicBezier): CubicBezier => ({
  x1: float32Decimal(x1),
  y1: float32Decimal(y1),
  x2: float32Decimal(x2),
  y2: float32Decimal(y2)
})

function keyframeValue(data: unknown, percent: boolean): KeyframeValue | null {
  const parsed = v.safeParse(keyframeValueSchema, data)
  const value = parsed.success ? parsed.output.value : undefined
  if (!value) return null
  if (value.floatValue !== undefined) {
    const number = float32Decimal(value.floatValue)
    return { type: 'FLOAT', value: percent ? number / 100 : number }
  }
  if (value.colorValue) return { type: 'COLOR', value: colorDecimals(value.colorValue) }
  if (value.vectorValue) return { type: 'VECTOR', value: pointDecimals(value.vectorValue) }
  if (value.boolValue !== undefined) return { type: 'BOOLEAN', value: value.boolValue }
  return null
}

/** An easing's numbers as the shortest decimals the file's float32 numbers stand for. */
function easingDecimals(easing: Easing): Easing {
  return {
    ...easing,
    ...(easing.bezier && { bezier: bezierDecimals(easing.bezier) }),
    ...(easing.spring && {
      spring: {
        ...easing.spring,
        stiffness: float32Decimal(easing.spring.stiffness),
        damping: float32Decimal(easing.spring.damping),
        mass: float32Decimal(easing.spring.mass)
      }
    })
  }
}

function keyframeOf(record: NodeChange, percent: boolean): Keyframe | null {
  const parsed = v.safeParse(keyframeRecordSchema, record)
  if (!parsed.success) return null
  const { timelinePosition, keyframeValue: data, easingData } = parsed.output
  const value = keyframeValue(data, percent)
  if (!value) return null
  return {
    time: Number(timelinePosition ?? 0) / 1_000_000,
    value,
    easing: easingData?.easingType
      ? easingDecimals(easingFromKiwi(easingData))
      : defaultKeyframeEasing()
  }
}

/** A track as the scene graph keeps it, from its records; null for records that are not one. */
export function keyframeTrackFromRecords(
  records: KeyframeTrackRecords,
  address: string
): KeyframeTrack | null {
  const track = v.safeParse(keyframeTrackRecordSchema, records.track)
  if (!track.success) return null
  const percent = PERCENT_ADDRESSES.has(address)
  const keyframes = records.keyframes
    .flatMap((record) => keyframeOf(record, percent) ?? [])
    .toSorted((a, b) => a.time - b.time)
  return { operation: track.output.keyframeOperation ?? 'SET', keyframes }
}

/** A record's keyframe tracks by address, read through `lookup`. */
export function keyframeTracksOf(
  record: NodeChange,
  lookup: KeyframeTrackLookup
): Record<string, KeyframeTrack> {
  const tracks: Record<string, KeyframeTrack> = {}
  for (const [address, trackId] of keyframeTrackReferences(record)) {
    const records = lookup(trackId)
    const track = records && keyframeTrackFromRecords(records, address)
    if (track) tracks[address] = track
  }
  return tracks
}

const timelineRecordSchema = v.looseObject({
  timelineDuration: v.optional(v.union([v.bigint(), v.number()])),
  videoPlayback: v.optional(
    v.looseObject({
      autoplay: v.optional(v.boolean()),
      mediaLoop: v.optional(v.boolean()),
      muted: v.optional(v.boolean())
    })
  )
})

/**
 * How a frame's timeline plays, from the record: a file keeps the duration only when it is not
 * the 2 s default, and the playback switches beside the frame's video settings. Null for a frame
 * that keeps neither.
 */
export function motionTimelineOf(record: NodeChange): MotionTimeline | null {
  const parsed = v.safeParse(timelineRecordSchema, record)
  if (!parsed.success) return null
  const { timelineDuration, videoPlayback } = parsed.output
  if (timelineDuration === undefined && !videoPlayback) return null
  return {
    duration:
      timelineDuration === undefined
        ? DEFAULT_MOTION_TIMELINE.duration
        : Number(timelineDuration) / 1_000_000,
    autoplay: videoPlayback?.autoplay ?? DEFAULT_MOTION_TIMELINE.autoplay,
    loop: videoPlayback?.mediaLoop ?? DEFAULT_MOTION_TIMELINE.loop,
    muted: videoPlayback?.muted ?? DEFAULT_MOTION_TIMELINE.muted
  }
}
