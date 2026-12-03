import type { DesignStyleDeclaration } from '#dom-css/types'
import { isEqual, uniq } from 'es-toolkit'

import type { Easing, SceneNode } from '@open-pencil/scene-graph'
import {
  animatedLayer,
  applyKeyframeOperation,
  layerTracks,
  motionBaseValue,
  motionTarget,
  trackValueAt,
  type Keyframe,
  type KeyframeTrack,
  type KeyframeValue,
  type MotionField,
  type MotionTarget,
  type AnimatedLayer
} from '@open-pencil/scene-graph/motion'
import { appendAll } from '@open-pencil/std/arrays'

/** How finely a stretch the target cannot ease as the timeline does is sampled, steps a second. */
const SAMPLES_PER_SECOND = 30

/** A layer's projected style with some of its fields changed, for one moment of its motion. */
export type StyleOf = (node: SceneNode) => DesignStyleDeclaration

/** A value a property takes at a stop: CSS text, or a number a script animates. */
export type AnimatedValue = string | number

/**
 * How an animation target writes a layer's motion transform: the properties each motion field
 * moves, their values for a transform, and which easings it can ease a stretch by.
 */
export interface AnimationTarget {
  properties(field: MotionField): string[]
  /** The values a layer's motion fields give, from how it is drawn at a moment. */
  transform(node: SceneNode, layer: AnimatedLayer): Record<string, AnimatedValue>
  eases(easing: Easing): boolean
  /**
   * Whether the target's values between two moments follow the timeline's when eased one into
   * the other; a stretch they do not is sampled. Every stretch does by default.
   */
  continuous?(from: AnimatedLayer, to: AnimatedLayer): boolean
}

/** A moment of a group's animation, what its properties are then, and how it eases to the next. */
export interface AnimationStop {
  time: number
  values: Record<string, AnimatedValue>
  /** The keyframe whose easing shapes the stretch to the next stop, or null for straight. */
  easing: Keyframe | null
}

/** Tracks that write a property in common, played together, and their stops. */
export interface AnimationGroup {
  properties: string[]
  stops: AnimationStop[]
}

/** Values for properties a projection leaves out at their default, so a stop can name them. */
const PROPERTY_REST: Readonly<Partial<Record<string, string>>> = {
  opacity: '1',
  'box-shadow': 'none',
  filter: 'none',
  'backdrop-filter': 'none',
  'background-color': 'transparent',
  'border-radius': '0px',
  'border-top-left-radius': '0px',
  'border-top-right-radius': '0px',
  'border-bottom-left-radius': '0px',
  'border-bottom-right-radius': '0px',
  gap: '0px',
  'row-gap': '0px',
  'column-gap': '0px',
  'padding-top': '0px',
  'padding-right': '0px',
  'padding-bottom': '0px',
  'padding-left': '0px'
}

/** Shorthands a projection writes for a layer's sides and corners, and their longhands in order. */
const SHORTHANDS: Readonly<Record<string, readonly string[]>> = {
  padding: ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'],
  'padding-block': ['padding-top', 'padding-bottom'],
  'padding-inline': ['padding-left', 'padding-right'],
  gap: ['row-gap', 'column-gap'],
  'border-radius': [
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-right-radius',
    'border-bottom-left-radius'
  ]
}

/** Which of a shorthand's values each longhand takes, by how many values it was written with. */
const SIDE_VALUES: Readonly<Record<number, readonly number[]>> = {
  1: [0, 0, 0, 0],
  2: [0, 1, 0, 1],
  3: [0, 1, 2, 1],
  4: [0, 1, 2, 3]
}

/**
 * A style with its side and corner shorthands as longhands, so a moment that writes one side on
 * its own and one that writes all four alike name the same properties.
 */
function longhands(style: DesignStyleDeclaration): DesignStyleDeclaration {
  const expanded: DesignStyleDeclaration = {}
  for (const [property, value] of Object.entries(style)) {
    const sides = Object.hasOwn(SHORTHANDS, property) ? SHORTHANDS[property] : undefined
    const values = value.split(/\s+/)
    const picks =
      sides && !value.includes('(') && !value.includes('/') && SIDE_VALUES[values.length]
    if (!sides || !picks) {
      expanded[property] = value
      continue
    }
    for (const [index, side] of sides.entries())
      expanded[side] =
        values[sides.length === 2 ? Math.min(index, values.length - 1) : (picks[index] ?? 0)] ??
        value
  }
  return expanded
}

interface Track {
  address: string
  track: KeyframeTrack
}

/** The motion fields a layer's transform multiplies together. */
const MULTIPLIED = new Set(['motion/scale', 'motion/scaleX', 'motion/scaleY'])

/** The layer's fields after `tracks` at `time`, each applied to what those before it left. */
function valuesAt(
  node: SceneNode,
  tracks: Track[],
  time: number,
  easingOf: (keyframe: Keyframe) => Easing
): Map<string, KeyframeValue> {
  const values = new Map<string, KeyframeValue>()
  for (const { address, track } of tracks) {
    const target = motionTarget(address)
    const base = values.get(address) ?? (target && motionBaseValue(node, target))
    const value = trackValueAt(track, time, easingOf)
    if (base && value) values.set(address, applyKeyframeOperation(track, base, value))
  }
  return values
}

/** The values `properties` take on the layer as `tracks` draw it at `time`. */
function valuesOf(
  node: SceneNode,
  tracks: Track[],
  time: number,
  properties: string[],
  context: PlanContext
): Record<string, AnimatedValue> {
  const layer = animatedLayer(node, valuesAt(node, tracks, time, context.easingOf), time)
  const style: Partial<Record<string, AnimatedValue>> = {
    ...context.styleOf({ ...node, ...layer.fields }),
    ...context.target.transform(node, layer)
  }
  const rest: Partial<DesignStyleDeclaration> = context.rest
  // A property the projection leaves out is at its default then, not at the layer's own value.
  return Object.fromEntries(
    properties.map((property) => [
      property,
      style[property] ?? PROPERTY_REST[property] ?? rest[property] ?? 'initial'
    ])
  )
}

interface PlanContext {
  styleOf: StyleOf
  rest: DesignStyleDeclaration
  target: AnimationTarget
  easingOf: (keyframe: Keyframe) => Easing
}

/** The properties a track changes: those its motion field moves, or its keyframes change. */
function trackProperties(node: SceneNode, entry: Track, context: PlanContext): string[] {
  const target = motionTarget(entry.address)
  if (!target) return []
  if (target.kind === 'motion') return context.target.properties(target.field)
  const { rest } = context
  const changed = new Set<string>()
  for (const keyframe of entry.track.keyframes) {
    const layer = animatedLayer(node, valuesAt(node, [entry], keyframe.time, context.easingOf))
    const style = context.styleOf({ ...node, ...layer.fields })
    for (const property of uniq([...Object.keys(style), ...Object.keys(rest)]))
      if (style[property] !== rest[property]) changed.add(property)
  }
  return [...changed]
}

interface TrackGroup {
  tracks: Track[]
  properties: string[]
}

function groupTracks(entries: { track: Track; properties: string[] }[]): TrackGroup[] {
  const order = new Map(entries.map((entry, index) => [entry.track, index]))
  const groups: TrackGroup[] = []
  for (const { track, properties } of entries) {
    const joined = groups.filter((group) =>
      group.properties.some((property) => properties.includes(property))
    )
    const tracks = [...joined.flatMap((each) => each.tracks), track]
    // Merged groups keep the tracks' own order, which is the order they apply in.
    tracks.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
    for (const each of joined) groups.splice(groups.indexOf(each), 1)
    groups.push({
      tracks,
      properties: uniq([...joined.flatMap((each) => each.properties), ...properties])
    })
  }
  return groups
}

/**
 * The keyframe whose easing the target can ease the stretch from `from` to `to` by as the tracks
 * play it, `still` when no track moves through it, or null when it cannot: a track moving
 * through it without keyframes at both ends, tracks easing it differently, or an easing the
 * target has none of.
 */
function stretchEasing(
  tracks: Track[],
  from: number,
  to: number,
  target: AnimationTarget,
  easingOf: (keyframe: Keyframe) => Easing
): Keyframe | null | 'still' {
  let easing: Keyframe | undefined
  let moving = 0
  let scales = false
  for (const { address, track } of tracks) {
    const { keyframes } = track
    const first = keyframes.at(0)
    const last = keyframes.at(-1)
    // A track before its first keyframe or after its last holds its value.
    if (!first || !last || to <= first.time || from >= last.time) continue
    // Scales moving together multiply, which no easing between their products follows: a
    // scale track, and the layer's scale fields, which the transform multiplies whatever sets them.
    moving++
    scales ||= track.operation === 'SCALE' || MULTIPLIED.has(address)
    if (moving > 1 && scales) return null
    const start = keyframes.find((keyframe) => keyframe.time === from)
    const end = keyframes.find((keyframe) => keyframe.time === to)
    if (!start || !end) return null
    // The curve the timeline plays, which an Easing variable gives while it lives.
    const curve = easingOf(end)
    if (!target.eases(curve)) return null
    if (
      easing &&
      (!isEqual(easingOf(easing), curve) || easing.easingVariableId !== end.easingVariableId)
    )
      return null
    easing = end
  }
  return easing ?? 'still'
}

/** A moment a group's stop is at, how the stretch after it eases, and whether it is a sample. */
interface Moment {
  time: number
  easing: Keyframe | null
  /** A sample inside a stretch the target cannot ease, which may go where a line meets it. */
  sampled?: boolean
}

/** How far a sample may stray from the line its neighbours draw, as a share of its run's range. */
const SAMPLE_TOLERANCE = 0.005

/** The numbers a stop's values hold, in order, such as both of `translate: 4px 2px`. */
const numbersOf = (stop: AnimationStop): number[] =>
  Object.values(stop.values).flatMap((value) =>
    typeof value === 'number' ? [value] : (value.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number)
  )

/**
 * A run of samples with those the line between the samples kept either side already draws left
 * out, within the tolerance of the run's range, as Ramer–Douglas–Peucker keeps a curve's corners.
 */
function simplifiedRun(run: AnimationStop[]): AnimationStop[] {
  const points = run.map(numbersOf)
  const width = points[0]?.length ?? 0
  if (run.length < 3 || points.some((point) => point.length !== width)) return run
  const span = Array.from({ length: width }, (_, at) => {
    let low = Infinity
    let high = -Infinity
    for (const point of points) {
      low = Math.min(low, point[at] ?? 0)
      high = Math.max(high, point[at] ?? 0)
    }
    return high - low
  })
  const keep = new Set([0, run.length - 1])
  const visit = (from: number, to: number) => {
    let farthest = -1
    let worst = 0
    for (let index = from + 1; index < to; index++) {
      const share = (run[index].time - run[from].time) / (run[to].time - run[from].time)
      for (let at = 0; at < width; at++) {
        const start = points[from][at] ?? 0
        const line = start + ((points[to][at] ?? 0) - start) * share
        const off = span[at] > 0 ? Math.abs((points[index][at] ?? 0) - line) / span[at] : 0
        if (off > worst) [worst, farthest] = [off, index]
      }
    }
    if (farthest < 0 || worst <= SAMPLE_TOLERANCE) return
    keep.add(farthest)
    visit(from, farthest)
    visit(farthest, to)
  }
  visit(0, run.length - 1)
  return run.filter((_, index) => keep.has(index))
}

/** The stops with each run of samples simplified, between the stops that end it. */
function simplified(stops: AnimationStop[], moments: Moment[]): AnimationStop[] {
  const result: AnimationStop[] = []
  let run: AnimationStop[] = []
  for (const [index, stop] of stops.entries()) {
    if (moments[index]?.sampled) {
      run.push(stop)
      continue
    }
    if (run.length > 0) {
      // The run starts at the stop before it and ends at this one, which both stay.
      const start = result.pop()
      const kept = simplifiedRun(start ? [start, ...run, stop] : [...run, stop])
      appendAll(result, kept.slice(0, -1))
      run = []
    }
    result.push(stop)
  }
  return result
}

/** The moments a group's stops are at, and the easing of the stretch after each. */
function groupMoments(
  node: SceneNode,
  group: TrackGroup,
  duration: number,
  { target, easingOf }: PlanContext
): Moment[] {
  const layerAt = (time: number) =>
    animatedLayer(node, valuesAt(node, group.tracks, time, easingOf), time)
  const continuous = (from: number, to: number) =>
    !target.continuous || target.continuous(layerAt(from), layerAt(to))
  const times = uniq([
    0,
    duration,
    ...group.tracks.flatMap(({ track }) => track.keyframes.map((keyframe) => keyframe.time))
  ])
    .filter((time) => time >= 0 && time <= duration)
    .sort((a, b) => a - b)
  const moments: Moment[] = []
  for (let index = 0; index < times.length; index++) {
    const time = times[index]
    if (index === times.length - 1) {
      moments.push({ time, easing: null })
      continue
    }
    const next = times[index + 1]
    const easing = continuous(time, next)
      ? stretchEasing(group.tracks, time, next, target, easingOf)
      : null
    if (easing !== null) {
      moments.push({ time, easing: easing === 'still' ? null : easing })
      continue
    }
    // The target cannot ease this stretch as the timeline does: it is sampled, straight between.
    const steps = Math.max(2, Math.ceil((next - time) * SAMPLES_PER_SECOND))
    for (let step = 0; step < steps; step++)
      moments.push({ time: time + ((next - time) * step) / steps, easing: null, sampled: step > 0 })
  }
  return moments
}

/**
 * A layer's motion over `duration` seconds of its frame's timeline, as a target animates it:
 * tracks writing a property in common play as one group, each stretch eased by its keyframe's
 * easing, or sampled where the target cannot ease it as the timeline does. Empty for a layer
 * the target cannot animate.
 */
export function layerAnimationPlan(options: {
  node: SceneNode
  duration: number
  styleOf: StyleOf
  target: AnimationTarget
  /** A keyframe's easing as the timeline plays it, following its Easing variable. */
  easingOf?: (keyframe: Keyframe) => Easing
  /** The tracks the export can play, by what they animate; every track by default. */
  plays?: (target: MotionTarget) => boolean
}): AnimationGroup[] {
  const { node, duration, styleOf, target, plays = () => true } = options
  const easingOf = options.easingOf ?? ((keyframe: Keyframe) => keyframe.easing)
  const projected: StyleOf = (layer) => longhands(styleOf(layer))
  const context: PlanContext = { styleOf: projected, rest: projected(node), target, easingOf }
  const entries = layerTracks(node)
    .filter(([address]) => {
      const played = motionTarget(address)
      return played !== null && plays(played)
    })
    .map(([address, track]) => ({ address, track }))
    .map((track) => ({ track, properties: trackProperties(node, track, context) }))
    .filter(({ properties }) => properties.length > 0)
  return groupTracks(entries).map((group) => {
    const moments = groupMoments(node, group, duration, context)
    const stops = moments.map(({ time, easing }) => ({
      time,
      values: valuesOf(node, group.tracks, time, group.properties, context),
      easing
    }))
    return { properties: group.properties, stops: simplified(stops, moments) }
  })
}
