import type { DesignStyleDeclaration } from '#dom-css/types'
import { isEqual, uniq } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  animatedLayer,
  applyKeyframeOperation,
  layerTracks,
  motionBaseValue,
  motionTarget,
  trackValueAt,
  type AnimatedLayer,
  type Keyframe,
  type KeyframeTrack,
  type KeyframeValue,
  type MotionTimeline
} from '@open-pencil/scene-graph/motion'

/** How finely a stretch CSS cannot ease as the timeline does is sampled, in steps a second. */
const SAMPLES_PER_SECOND = 30

/** A layer's projected style with some of its fields changed, for one moment of its motion. */
export type StyleOf = (node: SceneNode) => DesignStyleDeclaration

/** The CSS timing function of the stretch that arrives at `keyframe`. */
export type EasingCSSOf = (keyframe: Keyframe) => string

/** A layer's animation as CSS: its `animation` value and the `@keyframes` rules it names. */
export interface LayerAnimationCSS {
  animation: string
  keyframes: string[]
}

/** Values for properties a projection leaves out at their default, so a keyframe can name them. */
const PROPERTY_REST: Readonly<Partial<Record<string, string>>> = {
  opacity: '1',
  translate: '0px 0px',
  rotate: '0deg',
  scale: '1 1',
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

/** The CSS properties a motion field moves, each one of the transform's own properties. */
function motionProperties(field: string): string[] {
  if (field.startsWith('translation') && field !== 'translationZ') return ['translate']
  if (field === 'rotation') return ['rotate']
  if (field === 'scale' || field === 'scaleX' || field === 'scaleY') return ['scale']
  // Depth, perspective, and path trims have no CSS of their own here.
  return []
}

const round = (value: number, places = 4) => Number(value.toFixed(places))

/** A layer's motion transform as CSS's own transform properties, its own turn included. */
function motionDeclarations(node: SceneNode, layer: AnimatedLayer): DesignStyleDeclaration {
  const { x, y, rotation, scaleX, scaleY } = layer.transform
  return {
    translate: `${round(x)}px ${round(y)}px`,
    rotate: `${round(node.rotation + rotation)}deg`,
    scale: `${round(scaleX)} ${round(scaleY)}`
  }
}

interface Track {
  address: string
  track: KeyframeTrack
}

/** The layer's fields after `tracks` at `time`, each applied to what those before it left. */
function valuesAt(node: SceneNode, tracks: Track[], time: number): Map<string, KeyframeValue> {
  const values = new Map<string, KeyframeValue>()
  for (const { address, track } of tracks) {
    const target = motionTarget(address)
    const base = values.get(address) ?? (target && motionBaseValue(node, target))
    const value = trackValueAt(track, time)
    if (base && value) values.set(address, applyKeyframeOperation(track, base, value))
  }
  return values
}

/** The declarations `properties` take on the layer as `tracks` draw it at `time`. */
function declarationsAt(
  node: SceneNode,
  tracks: Track[],
  time: number,
  properties: string[],
  styleOf: StyleOf,
  rest: DesignStyleDeclaration
): DesignStyleDeclaration {
  const layer = animatedLayer(node, valuesAt(node, tracks, time), time)
  const style: Partial<DesignStyleDeclaration> = {
    ...styleOf({ ...node, ...layer.fields }),
    ...motionDeclarations(node, layer)
  }
  const known: Partial<DesignStyleDeclaration> = rest
  return Object.fromEntries(
    properties.map((property) => [
      property,
      style[property] ?? known[property] ?? PROPERTY_REST[property] ?? 'initial'
    ])
  )
}

/** The CSS properties a track changes: those its motion field moves, or its keyframes change. */
function trackProperties(
  node: SceneNode,
  entry: Track,
  styleOf: StyleOf,
  rest: DesignStyleDeclaration
): string[] {
  const target = motionTarget(entry.address)
  if (!target) return []
  if (target.kind === 'motion') return motionProperties(target.field)
  const changed = new Set<string>()
  for (const keyframe of entry.track.keyframes) {
    const layer = animatedLayer(node, valuesAt(node, [entry], keyframe.time))
    const style = styleOf({ ...node, ...layer.fields })
    for (const property of uniq([...Object.keys(style), ...Object.keys(rest)]))
      if (style[property] !== rest[property]) changed.add(property)
  }
  return [...changed]
}

/** Tracks that write a property in common, played by one `@keyframes`, and what they write. */
interface TrackGroup {
  tracks: Track[]
  properties: string[]
}

function groupTracks(entries: { track: Track; properties: string[] }[]): TrackGroup[] {
  const groups: TrackGroup[] = []
  for (const { track, properties } of entries) {
    const joined = groups.filter((group) =>
      group.properties.some((property) => properties.includes(property))
    )
    const group: TrackGroup = {
      tracks: [...joined.flatMap((each) => each.tracks), track],
      properties: uniq([...joined.flatMap((each) => each.properties), ...properties])
    }
    // Merged groups keep the tracks' own order, which is the order they apply in.
    group.tracks.sort(
      (a, b) => entries.findIndex((e) => e.track === a) - entries.findIndex((e) => e.track === b)
    )
    for (const each of joined) groups.splice(groups.indexOf(each), 1)
    groups.push(group)
  }
  return groups
}

/**
 * The easing CSS can give the stretch from `from` to `to` as the tracks play it, or null when it
 * cannot: a track moving through it whose keyframes are not at both ends, or tracks that ease it
 * differently.
 */
function stretchEasing(tracks: Track[], from: number, to: number): Keyframe | null | 'still' {
  let easing: Keyframe | undefined
  for (const { track } of tracks) {
    const { keyframes } = track
    const first = keyframes.at(0)
    const last = keyframes.at(-1)
    // A track before its first keyframe or after its last holds its value.
    if (!first || !last || to <= first.time || from >= last.time) continue
    const start = keyframes.find((keyframe) => keyframe.time === from)
    const end = keyframes.find((keyframe) => keyframe.time === to)
    if (!start || !end) return null
    if (
      easing &&
      (!isEqual(easing.easing, end.easing) || easing.easingVariableId !== end.easingVariableId)
    )
      return null
    easing = end
  }
  return easing ?? 'still'
}

/** The moments a group's keyframes are written at, and the easing of the stretch after each. */
function groupStops(
  group: TrackGroup,
  duration: number
): { time: number; easing: Keyframe | null }[] {
  const times = uniq([
    0,
    duration,
    ...group.tracks.flatMap(({ track }) => track.keyframes.map((keyframe) => keyframe.time))
  ])
    .filter((time) => time >= 0 && time <= duration)
    .sort((a, b) => a - b)
  const stops: { time: number; easing: Keyframe | null }[] = []
  for (let index = 0; index < times.length; index++) {
    const time = times[index]
    if (index === times.length - 1) {
      stops.push({ time, easing: null })
      continue
    }
    const next = times[index + 1]
    const easing = stretchEasing(group.tracks, time, next)
    if (easing !== null) {
      stops.push({ time, easing: easing === 'still' ? null : easing })
      continue
    }
    // CSS cannot ease this stretch as the timeline does: it is written as samples, straight between.
    const steps = Math.max(2, Math.ceil((next - time) * SAMPLES_PER_SECOND))
    for (let step = 0; step < steps; step++)
      stops.push({ time: time + ((next - time) * step) / steps, easing: null })
  }
  return stops
}

function keyframesRule(
  name: string,
  rules: { offset: number; declarations: DesignStyleDeclaration; easing?: string }[]
): string {
  const body = rules
    .map(({ offset, declarations, easing }) => {
      const lines = Object.entries(declarations).map(([property, value]) => `${property}: ${value}`)
      if (easing) lines.push(`animation-timing-function: ${easing}`)
      return `${round(offset * 100, 3)}% { ${lines.join('; ')} }`
    })
    .join(' ')
  return `@keyframes ${name} { ${body} }`
}

/**
 * A layer's motion as CSS animations over its frame's timeline: tracks writing a property in
 * common are played by one `@keyframes`, each stretch eased by its keyframe's easing, or
 * sampled where CSS cannot ease it as the timeline does. Null for a layer CSS cannot animate.
 */
export function layerAnimationCSS(options: {
  graph: SceneGraph
  node: SceneNode
  timeline: MotionTimeline
  name: string
  styleOf: StyleOf
  easingOf: EasingCSSOf
}): LayerAnimationCSS | null {
  const { node, timeline, name, styleOf, easingOf } = options
  const rest = styleOf(node)
  const entries = layerTracks(node)
    .map(([address, track]) => ({ track: { address, track } }))
    .map(({ track }) => ({ track, properties: trackProperties(node, track, styleOf, rest) }))
    .filter(({ properties }) => properties.length > 0)
  if (entries.length === 0) return null
  const { duration } = timeline
  const groups = groupTracks(entries)
  const animations: string[] = []
  const keyframes: string[] = []
  for (const [index, group] of groups.entries()) {
    const groupName = groups.length === 1 ? name : `${name}-${index + 1}`
    const rules = groupStops(group, duration).map(({ time, easing }) => ({
      offset: time / duration,
      declarations: declarationsAt(node, group.tracks, time, group.properties, styleOf, rest),
      ...(easing && { easing: easingOf(easing) })
    }))
    keyframes.push(keyframesRule(groupName, rules))
    const iterations = timeline.loop ? 'infinite' : '1'
    const paused = timeline.autoplay ? '' : ' paused'
    animations.push(`${groupName} ${round(duration, 3)}s linear ${iterations} both${paused}`)
  }
  return { animation: animations.join(', '), keyframes }
}
