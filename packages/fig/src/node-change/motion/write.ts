import type { VariableDataEntry } from '@open-pencil/kiwi/fig/codec'
import type { SceneNode } from '@open-pencil/scene-graph'
import {
  motionBaseValue,
  motionTarget,
  type KeyframeTrack,
  type KeyframeValue,
  type MotionTarget
} from '@open-pencil/scene-graph/motion'
import type { GUID } from '@open-pencil/scene-graph/primitives'
import { appendAll } from '@open-pencil/std/arrays'

import type { KiwiNodeChange, SceneNodeToKiwiContext } from '../export/context'
import { modeledEffectIndexes } from '../paint'
import { easingToKiwi } from '../variable/easing'
import { staticVariableData } from '../variable/expression'
import {
  EFFECT_MOTION_VARIABLE_FIELDS,
  PAINT_MOTION_VARIABLE_FIELDS,
  PERCENT_ADDRESSES,
  VARIABLE_FIELD_BY_ADDRESS
} from './fields'
import { isKeyframeExpression } from './read'

type Fields = Record<string, unknown>
/** A record's fields by name, to read and write the ones its typings leave out. */
const fieldsOf = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {}
const listOf = (value: unknown): Fields[] =>
  Array.isArray(value) ? value.filter((item): item is Fields => typeof item === 'object') : []

const MICROSECONDS = 1_000_000

/** A value a `.fig` keyframe can hold: any but a path's shape, which is kept beside the layer. */
type FileValue = Exclude<KeyframeValue, { type: 'PATH' }>

const fileValue = (value: KeyframeValue | null): FileValue | null =>
  value && value.type !== 'PATH' ? value : null

/** A value as a keyframe or an expression argument stores it, in the file's units. */
function kiwiValue(value: FileValue, percent: boolean) {
  if (value.type === 'FLOAT') return { floatValue: percent ? value.value * 100 : value.value }
  if (value.type === 'COLOR') return { colorValue: { ...value.value } }
  if (value.type === 'VECTOR') return { vectorValue: { ...value.value } }
  return { boolValue: value.value }
}

const DATA_TYPES = { FLOAT: 'FLOAT', COLOR: 'COLOR', VECTOR: 'VECTOR', BOOLEAN: 'BOOLEAN' } as const
const VALUE_TYPES = { FLOAT: 'FLOAT', COLOR: 'COLOR', VECTOR: 'VECTOR', BOOLEAN: 'BOOL' } as const

/** A plain value as an expression's argument. */
function valueData(value: FileValue, percent: boolean): VariableDataEntry {
  const type = DATA_TYPES[value.type]
  return { value: kiwiValue(value, percent), dataType: type, resolvedDataType: type }
}

/**
 * What names a track in a field's `KEYFRAME` expression: a layer's own track, or a track of a
 * preset it applies, with the preset's instance.
 */
type TrackParameter =
  | { type: 'MANUAL'; value: { manual: { keyframeTrackId: { guid: GUID } } } }
  | {
      type: 'ANIMATION_PRESET'
      value: {
        animationPreset: { animationPresetId: { guid: GUID }; keyframeTrackId: { guid: GUID } }
      }
    }

const manualTrack = (trackGuid: GUID): TrackParameter => ({
  type: 'MANUAL',
  value: { manual: { keyframeTrackId: { guid: trackGuid } } }
})

/**
 * A field animated by the track `parameter` names: Figma's `KEYFRAME` expression around what the
 * field holds when nothing animates it, its own value or the variable it is bound to. A field
 * already animated keeps its expression and names one more track in it.
 */
function animatedData(
  base: VariableDataEntry,
  resolvedDataType: string,
  parameter: TrackParameter
): VariableDataEntry {
  if (isKeyframeExpression(base)) {
    const animated = structuredClone(base)
    const expression = fieldsOf(fieldsOf(animated.value).expressionValue)
    const reference = listOf(expression.expressionArguments).at(1)
    const parameters = fieldsOf(fieldsOf(reference?.value).keyframeTrackParameterValue).parameters
    if (Array.isArray(parameters)) parameters.push(parameter)
    return animated
  }
  return {
    value: {
      expressionValue: {
        expressionFunction: 'KEYFRAME',
        expressionArguments: [
          base,
          {
            value: {
              keyframeTrackParameterValue: {
                parameters: [parameter]
              }
            },
            dataType: 'KEYFRAME_TRACK_PARAMETER_DATA',
            resolvedDataType: 'KEYFRAME_TRACK_PARAMETER_DATA'
          }
        ]
      }
    },
    dataType: 'EXPRESSION',
    resolvedDataType
  } as VariableDataEntry
}

/** A track's record and its keyframes', the keyframes children of the track. */
export function trackRecords(
  context: SceneNodeToKiwiContext,
  trackGuid: GUID,
  track: KeyframeTrack,
  percent: boolean,
  localIdCounter: { value: number }
): KiwiNodeChange[] {
  const records: KiwiNodeChange[] = [
    {
      guid: trackGuid,
      phase: 'CREATED',
      type: 'KEYFRAME_TRACK',
      name: 'Keyframe Track',
      visible: true,
      ...(track.operation !== 'SET' && { keyframeOperation: track.operation })
    }
  ]
  track.keyframes.forEach((keyframe, index) => {
    const value = fileValue(keyframe.value)
    if (!value) return
    const time = Math.round(keyframe.time * MICROSECONDS)
    records.push({
      guid: mintMotionGuid(context, localIdCounter),
      phase: 'CREATED',
      parentIndex: { guid: trackGuid, position: context.fractionalPosition(index) },
      type: 'KEYFRAME',
      name: 'Keyframe',
      visible: true,
      ...(time !== 0 && { timelinePosition: BigInt(time) }),
      keyframeValue: { value: kiwiValue(value, percent), valueType: VALUE_TYPES[value.type] },
      easingData: easingToKiwi(keyframe.easing)
    })
  })
  return records
}

/** A new GUID for a motion record, marked as taken in the write. */
export function mintMotionGuid(
  context: SceneNodeToKiwiContext,
  localIdCounter: { value: number }
): GUID {
  const guid: GUID = { sessionID: 1, localID: localIdCounter.value++ }
  context.assignedGuidValues?.add(`${guid.sessionID}:${guid.localID}`)
  return guid
}

/**
 * What a field holds once the track around it is taken away: its static value or variable, as
 * the `KEYFRAME` expression a saved record carries keeps it, or nothing when that was a plain
 * value the layer's own fields already write.
 */
function unwrapped(data: unknown): VariableDataEntry | undefined {
  if (!isKeyframeExpression(data)) return data as VariableDataEntry | undefined
  const inner = staticVariableData(data as VariableDataEntry)
  const value = inner?.value
  return value?.alias || value?.expressionValue ? inner : undefined
}

function unwrapKey(record: Fields, key: string): void {
  if (!(key in record) || !isKeyframeExpression(record[key])) return
  const inner = unwrapped(record[key])
  if (inner) record[key] = inner
  else Reflect.deleteProperty(record, key)
}

/**
 * Takes the `KEYFRAME` expressions a record kept from its file off every field, leaving what each
 * held beneath: the layer's tracks are written afresh, and a track since removed leaves no
 * expression naming it.
 */
function unwrapSavedTracks(nc: KiwiNodeChange): void {
  const map = nc.parameterConsumptionMap as { entries?: Fields[] } | undefined
  if (map?.entries) {
    map.entries = map.entries.flatMap((entry) => {
      if (!isKeyframeExpression(entry.variableData)) return [entry]
      const inner = unwrapped(entry.variableData)
      return inner ? [{ ...entry, variableData: inner }] : []
    })
  }
  for (const paint of [...listOf(nc.fillPaints), ...listOf(nc.strokePaints)])
    for (const key of Object.values(PAINT_MOTION_VARIABLE_FIELDS)) unwrapKey(paint, key)
  for (const effect of listOf(nc.effects))
    for (const [field, key] of Object.entries(EFFECT_MOTION_VARIABLE_FIELDS)) {
      if (key === `${field}Var`) keepSavedLiteral(effect, key, field)
      unwrapKey(effect, key)
    }
}

/**
 * Keeps the static number a saved `KEYFRAME` expression on `key` holds as the effect's `plain`
 * field when the record does not hold it itself, so a field the scene graph keeps nowhere, such as `splay`, is written back with
 * the value its file gave rather than its first keyframe's.
 */
function keepSavedLiteral(effect: Fields, key: string, plain: string): void {
  const data = effect[key]
  if (!isKeyframeExpression(data)) return
  const literal = staticVariableData(data as VariableDataEntry)?.value?.floatValue
  if (typeof literal === 'number' && typeof effect[plain] !== 'number') effect[plain] = literal
}

/** A saved effect field's own value, for a field the scene graph keeps nowhere, such as `splay`. */
function recordValue(effect: Fields, key: string): FileValue | null {
  const value = effect[key.replace(/Var$/, '')]
  if (typeof value === 'number') return { type: 'FLOAT', value }
  return null
}

/** Wraps the field `target` names on the written record in the expression for its track. */
function wrapField(
  node: SceneNode,
  nc: KiwiNodeChange,
  target: Exclude<MotionTarget, { kind: 'shape' }>,
  address: string,
  track: KeyframeTrack,
  parameter: TrackParameter
): boolean {
  const first = fileValue(track.keyframes[0].value)
  if (!first) return false
  const percent = PERCENT_ADDRESSES.has(address)
  if (target.kind === 'node' || target.kind === 'motion') {
    const variableField = VARIABLE_FIELD_BY_ADDRESS.get(address)
    if (!variableField) return false
    const base = fileValue(motionBaseValue(node, target)) ?? first
    const map = (nc.parameterConsumptionMap ?? { entries: [] }) as { entries?: Fields[] }
    const entries = map.entries ?? []
    const bound = entries.find((entry) => entry.variableField === variableField)
    const data = animatedData(
      (bound?.variableData as VariableDataEntry | undefined) ?? valueData(base, percent),
      DATA_TYPES[base.type],
      parameter
    )
    nc.parameterConsumptionMap = {
      entries: [
        ...entries.filter((entry) => entry !== bound),
        { variableField, variableData: data }
      ]
    } as KiwiNodeChange['parameterConsumptionMap']
    return true
  }
  if (target.kind === 'paint') {
    const paint = listOf(target.list === 'fills' ? nc.fillPaints : nc.strokePaints).at(target.index)
    if (!paint) return false
    const base = fileValue(motionBaseValue(node, target)) ?? first
    const key = PAINT_MOTION_VARIABLE_FIELDS[target.field]
    const bound = paint[key] as VariableDataEntry | undefined
    paint[key] = animatedData(bound ?? valueData(base, false), DATA_TYPES[base.type], parameter)
    return true
  }
  const effects = nc.effects ?? []
  const record = effects.at(modeledEffectIndexes(effects).indexOf(target.index))
  if (!record) return false
  const effect = fieldsOf(record)
  const key = EFFECT_MOTION_VARIABLE_FIELDS[target.field]
  // A field the scene graph keeps nowhere takes the saved effect's own value as its base.
  const base = fileValue(motionBaseValue(node, target)) ?? recordValue(effect, key) ?? first
  const bound = effect[key] as VariableDataEntry | undefined
  effect[key] = animatedData(bound ?? valueData(base, false), DATA_TYPES[base.type], parameter)
  return true
}

/**
 * Writes a layer's keyframe tracks as Figma keeps them: each track a `KEYFRAME_TRACK` record with
 * its keyframes below it, which go to `context.keyframeRecords` for the caller to place on the
 * internal canvas, and the field it animates wrapped in a `KEYFRAME` expression naming it.
 * Without that sink the tracks are left out and the layer is written still.
 */
export function serializeKeyframeTracks(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  nc: KiwiNodeChange,
  localIdCounter: { value: number }
): void {
  unwrapSavedTracks(nc)
  const sink = context.keyframeRecords
  if (!sink) return
  for (const [address, track] of Object.entries(node.keyframeTracks)) {
    const target = motionTarget(address)
    // A shape track has no field in the file; it is kept as plugin data beside the layer.
    if (!target || target.kind === 'shape' || track.keyframes.length === 0) continue
    const trackGuid = mintMotionGuid(context, localIdCounter)
    if (!wrapField(node, nc, target, address, track, manualTrack(trackGuid))) continue
    appendAll(
      sink,
      trackRecords(context, trackGuid, track, PERCENT_ADDRESSES.has(address), localIdCounter)
    )
  }
}

/**
 * Binds the field `address` names to a track of the preset `instance` on the written record, as
 * Figma binds a preset's tracks to what they animate; false for a field the record cannot name.
 */
export function bindPresetTrack(
  node: SceneNode,
  nc: KiwiNodeChange,
  address: string,
  track: KeyframeTrack,
  instance: GUID,
  trackGuid: GUID
): boolean {
  const target = motionTarget(address)
  // Presets animate no path's shape.
  if (!target || target.kind === 'shape') return false
  return wrapField(node, nc, target, address, track, {
    type: 'ANIMATION_PRESET',
    value: {
      animationPreset: {
        animationPresetId: { guid: instance },
        keyframeTrackId: { guid: trackGuid }
      }
    }
  })
}

/** Writes how a frame's timeline plays, as a file keeps it beside the frame's video settings. */
export function serializeMotionTimeline(node: SceneNode, nc: KiwiNodeChange): void {
  const { timeline } = node
  if (!timeline) return
  nc.timelineDuration = BigInt(Math.round(timeline.duration * MICROSECONDS))
  nc.videoPlayback = {
    ...(nc.videoPlayback as Fields | undefined),
    autoplay: timeline.autoplay,
    mediaLoop: timeline.loop,
    muted: timeline.muted
  }
}

/**
 * Places the motion records a write collected on the internal canvas, after its `firstIndex`
 * children: the manual tracks, and the preset instances and definitions; the rest sit below them.
 */
export function placeKeyframeTracks(
  records: readonly KiwiNodeChange[],
  canvas: GUID,
  firstIndex: number,
  position: (index: number) => string
): void {
  let index = firstIndex
  for (const record of records)
    if (!record.parentIndex) record.parentIndex = { guid: canvas, position: position(index++) }
}
