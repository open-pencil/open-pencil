import { omitBy } from 'es-toolkit'
import * as v from 'valibot'

import { colorToHex8, parseColor } from '../color'
import type { SceneGraph } from '../graph'
import { parseSVGPathData } from '../parse-path'
import type { Easing, SceneNode } from '../types'
import type { Motion } from '../variables/motion'
import { motionFromSpec, motionToSpec } from '../variables/motion/spec'
import { vectorNetworkToSVGPaths } from '../vector-network'
import { motionAddress, motionTarget, type MotionTarget } from './fields'
import { motionPresetSettings, type MotionPreset, type MotionPresetSetting } from './presets'
import {
  easingSpecSchema,
  type KeyframeSpec,
  type KeyframesSpec,
  type PresetSpec,
  type TimelineSpec
} from './schema'
import { isTurnMotionField } from './space'
import { defaultKeyframeEasing, DEFAULT_MOTION_TIMELINE } from './timeline'
import type {
  Keyframe,
  KeyframeOperation,
  KeyframeTrack,
  KeyframeValue,
  MotionTimeline
} from './types'

/**
 * The operation Figma gives a track on `target`: moves and turns on the plane add, scales
 * multiply, and a turn in space replaces the layer's own.
 */
export function defaultKeyframeOperation(target: MotionTarget): KeyframeOperation {
  if (target.kind !== 'motion') return 'SET'
  if (target.field.startsWith('scale')) return 'SCALE'
  if (isTurnMotionField(target.field)) return 'SET'
  if (target.field.startsWith('translation') || target.field.startsWith('rotation')) return 'OFFSET'
  return 'SET'
}

/** What a spec's key names: a motion field by its own name, or any track address. */
function targetOfKey(key: string): MotionTarget {
  const target = motionTarget(key) ?? motionTarget(`motion/${key}`)
  if (!target) throw new Error(`"${key}" is not a field keyframes animate`)
  return target
}

/** How a spec names a track's address: a motion field by its own name. */
function keyOfAddress(address: string): string {
  return address.startsWith('motion/') ? address.slice('motion/'.length) : address
}

function valueOfSpec(
  value: KeyframeSpec['value'],
  target: MotionTarget,
  graph: SceneGraph,
  key: string
): KeyframeValue {
  // A shape is path data and nothing else, read as a <Vector>'s is.
  if (target.kind === 'shape') {
    if (typeof value !== 'string') throw new Error(`"${key}" takes SVG path data`)
    const parsed = parseSVGPathData(value, 'NONZERO', { includeOpenRegions: true })
    if (!parsed.ok) throw new Error(`"${key}" has invalid path data: ${parsed.error}`)
    return { type: 'PATH', value: parsed.network }
  }
  if (typeof value === 'number') return { type: 'FLOAT', value }
  if (typeof value === 'boolean') return { type: 'BOOLEAN', value }
  if (typeof value === 'string') {
    if (target.kind === 'node' || target.kind === 'motion' || target.field !== 'color')
      throw new Error(`"${key}" takes numbers, not "${value}"`)
    return { type: 'COLOR', value: parseColor(value, graph.documentColorSpace) }
  }
  const pair =
    target.kind === 'motion' && (target.field === 'translation' || target.field === 'scale')
  if (!pair) throw new Error(`"${key}" takes numbers, not an { x, y } pair`)
  return { type: 'VECTOR', value: { x: value.x, y: value.y } }
}

function valueToSpec(value: KeyframeValue): KeyframeSpec['value'] {
  if (value.type === 'COLOR') return colorToHex8(value.value)
  if (value.type === 'VECTOR') return { x: value.value.x, y: value.value.y }
  if (value.type === 'PATH') return vectorNetworkToSVGPaths(value.value, null).join('')
  return value.value
}

function keyframeOfSpec(
  graph: SceneGraph,
  spec: KeyframeSpec,
  target: MotionTarget,
  key: string
): Keyframe {
  const eased = motionFromSpec<Motion>(
    graph,
    { easing: spec.easing },
    { duration: 0, easing: defaultKeyframeEasing() }
  )
  return {
    time: spec.time,
    value: valueOfSpec(spec.value, target, graph, key),
    easing: eased.easing,
    ...(eased.easingVariableId && { easingVariableId: eased.easingVariableId })
  }
}

/** A layer's keyframe tracks from a spec, by address, each in time order. */
export function keyframeTracksFromSpec(
  graph: SceneGraph,
  spec: KeyframesSpec
): Record<string, KeyframeTrack> {
  const tracks: Record<string, KeyframeTrack> = {}
  for (const [key, track] of Object.entries(spec)) {
    const target = targetOfKey(key)
    const list = Array.isArray(track) ? track : track.keyframes
    const operation = Array.isArray(track)
      ? defaultKeyframeOperation(target)
      : (track.operation.toUpperCase() as KeyframeOperation)
    tracks[motionAddress(target)] = {
      operation,
      keyframes: list
        .map((keyframe) => keyframeOfSpec(graph, keyframe, target, key))
        .toSorted((a, b) => a.time - b.time)
    }
  }
  return tracks
}

/**
 * An easing as a spec writes it most simply: a preset by its name, a custom curve as CSS, and a
 * spring as stored.
 */
export function easingToSpec(easing: Easing): NonNullable<KeyframeSpec['easing']> {
  const { bezier } = easing
  if (easing.easing === 'CUSTOM_CUBIC' && bezier)
    return `cubic-bezier(${bezier.x1}, ${bezier.y1}, ${bezier.x2}, ${bezier.y2})`
  if (easing.easing === 'CUSTOM_SPRING' && easing.spring) return structuredClone(easing)
  return easing.easing
}

const sameEasing = (a: Easing, b: Easing) => JSON.stringify(a) === JSON.stringify(b)

function keyframeToSpec(graph: SceneGraph, keyframe: Keyframe): KeyframeSpec {
  const { easing } = motionToSpec(graph, { duration: 0, ...keyframe })
  const spec: KeyframeSpec = { time: keyframe.time, value: valueToSpec(keyframe.value) }
  // The default curve goes without saying, unless a variable gives it.
  if (typeof easing === 'object' && 'variable' in easing) spec.easing = easing
  else if (!sameEasing(keyframe.easing, defaultKeyframeEasing()))
    spec.easing = easingToSpec(keyframe.easing)
  return spec
}

/** A layer's keyframe tracks as a spec writes them: operations only where they differ from Figma's. */
export function keyframeTracksToSpec(
  graph: SceneGraph,
  tracks: Record<string, KeyframeTrack>
): KeyframesSpec {
  const spec: KeyframesSpec = {}
  for (const [address, track] of Object.entries(tracks)) {
    const target = motionTarget(address)
    if (!target || track.keyframes.length === 0) continue
    const keyframes = track.keyframes.map((keyframe) => keyframeToSpec(graph, keyframe))
    spec[keyOfAddress(address)] =
      track.operation === defaultKeyframeOperation(target)
        ? keyframes
        : {
            operation: track.operation.toLowerCase() as 'set' | 'offset' | 'scale',
            keyframes
          }
  }
  return spec
}

/** A frame's timeline from a spec: what it sets over the defaults. */
export function timelineFromSpec(spec: TimelineSpec): MotionTimeline {
  return { ...DEFAULT_MOTION_TIMELINE, ...omitBy(spec, (value) => value === undefined) }
}

/** A frame's timeline as a spec writes it: only what differs from the defaults. */
export function timelineToSpec(timeline: SceneNode['timeline']): TimelineSpec | undefined {
  if (!timeline) return undefined
  const spec: Record<string, number | boolean> = {}
  for (const [key, value] of Object.entries(timeline)) {
    if (value !== undefined && value !== DEFAULT_MOTION_TIMELINE[key as keyof MotionTimeline])
      spec[key] = value
  }
  return Object.keys(spec).length > 0 ? spec : undefined
}

function presetSettingOfSpec(
  graph: SceneGraph,
  kind: MotionPreset['kind'],
  name: string,
  value: unknown
): MotionPresetSetting {
  const settings = motionPresetSettings(kind)
  if (!Object.hasOwn(settings, name)) throw new Error(`The ${kind} preset has no setting "${name}"`)
  const setting = settings[name]
  if (setting.type === 'easing') {
    const easing = v.parse(easingSpecSchema, value)
    return motionFromSpec<Motion>(
      graph,
      { easing },
      { duration: 0, easing: defaultKeyframeEasing() }
    ).easing
  }
  const expected = Array.isArray(setting.type) ? 'string' : setting.type
  if (typeof value !== expected || (Array.isArray(setting.type) && !setting.type.includes(value)))
    throw new Error(`The ${kind} preset's "${name}" takes ${String(setting.type)}`)
  return value as MotionPresetSetting
}

/** A layer's presets from a spec. */
export function presetsFromSpec(graph: SceneGraph, specs: PresetSpec[]): MotionPreset[] {
  return specs.map((spec) => ({
    kind: spec.kind,
    offset: spec.offset ?? 0,
    settings: Object.fromEntries(
      Object.entries(spec.settings ?? {}).map(([name, value]) => [
        name,
        presetSettingOfSpec(graph, spec.kind, name, value)
      ])
    )
  }))
}

/** A layer's presets as a spec writes them: settings only where given, easings written simply. */
export function presetsToSpec(presets: MotionPreset[]): PresetSpec[] {
  return presets.map((preset) => {
    const settings = Object.fromEntries(
      Object.entries(preset.settings).map(([name, value]) => [
        name,
        typeof value === 'object' ? easingToSpec(value) : value
      ])
    )
    return {
      kind: preset.kind,
      ...(preset.offset > 0 && { offset: preset.offset }),
      ...(Object.keys(settings).length > 0 && { settings })
    }
  })
}
