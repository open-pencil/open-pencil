import type { SceneNode } from '#scene-graph/types'

import type { KeyframeOperation, KeyframeTrack, KeyframeValue } from '../types'
import {
  presetDirection,
  numberOf,
  presetEasing,
  textOf,
  type MotionPreset,
  type MotionPresetKind
} from './settings'

export * from './stagger'
export {
  MOTION_PRESET_KINDS,
  MOTION_PRESET_STYLE_IDS,
  motionPresetSettings,
  presetDirection,
  presetEasing,
  presetSetting,
  type MotionPreset,
  type MotionPresetKind,
  type MotionPresetSetting,
  type MotionPresetSettingSpec,
  type MotionPresetSettingType
} from './settings'

/** A track from `from` to `to` over the preset's duration, starting at its offset. */
function span(
  preset: MotionPreset,
  operation: KeyframeOperation,
  from: KeyframeValue,
  to: KeyframeValue
): KeyframeTrack {
  const easing = presetEasing(preset)
  const start = preset.offset
  return {
    operation,
    keyframes: [
      { time: start, value: from, easing },
      { time: start + numberOf(preset, 'duration'), value: to, easing }
    ]
  }
}

const float = (value: number): KeyframeValue => ({ type: 'FLOAT', value })
const vector = (x: number, y: number): KeyframeValue => ({ type: 'VECTOR', value: { x, y } })

function positionTracks(preset: MotionPreset): Record<string, KeyframeTrack> {
  const type = textOf(preset, 'type')
  if (type === 'custom') {
    const axis = textOf(preset, 'axis')
    const start = vector(
      axis === 'y' ? 0 : numberOf(preset, 'startX'),
      axis === 'x' ? 0 : numberOf(preset, 'startY')
    )
    const end = vector(
      axis === 'y' ? 0 : numberOf(preset, 'endX'),
      axis === 'x' ? 0 : numberOf(preset, 'endY')
    )
    return { 'motion/translation': span(preset, 'OFFSET', start, end) }
  }
  const way = presetDirection(textOf(preset, 'direction'))
  const distance = numberOf(preset, 'distance')
  const away = vector(way.x * distance, way.y * distance)
  const home = vector(0, 0)
  const tracks =
    type === 'slide_out' ? span(preset, 'OFFSET', home, away) : span(preset, 'OFFSET', away, home)
  return { 'motion/translation': tracks }
}

/** The opacities a fade goes between: its own for a custom one, else from or to its amount. */
function fadeRange(preset: MotionPreset): [number, number] {
  const type = textOf(preset, 'type')
  if (type === 'custom')
    return [numberOf(preset, 'startFrame') / 100, numberOf(preset, 'endFrame') / 100]
  const amount = numberOf(preset, 'amount') / 100
  return type === 'fadeOut' ? [1, amount] : [amount, 1]
}

function opacityTracks(preset: MotionPreset): Record<string, KeyframeTrack> {
  const [from, to] = fadeRange(preset)
  return { opacity: span(preset, 'SCALE', float(from), float(to)) }
}

/** The scales a custom scale goes between, on the axes it names. */
function customScaleRange(preset: MotionPreset): [KeyframeValue, KeyframeValue] {
  const percent = (name: string) => numberOf(preset, name) / 100
  const axis = textOf(preset, 'axis')
  if (axis === 'w')
    return [vector(percent('wStartWithDivider'), 1), vector(percent('wEndWithoutDivider'), 1)]
  if (axis === 'h')
    return [vector(1, percent('hStartWithDivider')), vector(1, percent('hEndWithoutDivider'))]
  return [
    vector(percent('wStartWithDivider'), percent('hStartWithoutDivider')),
    vector(percent('wEndWithDivider'), percent('hEndWithoutDivider'))
  ]
}

function scaleTracks(preset: MotionPreset): Record<string, KeyframeTrack> {
  const type = textOf(preset, 'type')
  if (type === 'custom') {
    const [from, to] = customScaleRange(preset)
    return { 'motion/scale': span(preset, 'SCALE', from, to) }
  }
  const amount = numberOf(preset, 'amount') / 100
  const scaled = vector(amount, amount)
  const whole = vector(1, 1)
  return {
    'motion/scale':
      type === 'scaleOut'
        ? span(preset, 'SCALE', whole, scaled)
        : span(preset, 'SCALE', scaled, whole)
  }
}

function rotationTracks(preset: MotionPreset): Record<string, KeyframeTrack> {
  const type = textOf(preset, 'type')
  if (type === 'custom')
    return {
      'motion/rotation': span(
        preset,
        'OFFSET',
        float(numberOf(preset, 'start')),
        float(numberOf(preset, 'end'))
      )
    }
  // Figma's angles turn counterclockwise; a clockwise turn comes from a positive one.
  const turn = textOf(preset, 'direction') === 'counterClockwise' ? -1 : 1
  const amount = numberOf(preset, 'amount') * turn
  return {
    'motion/rotation':
      type === 'rotateOut'
        ? span(preset, 'OFFSET', float(0), float(-amount))
        : span(preset, 'OFFSET', float(amount), float(0))
  }
}

function sizeTracks(preset: MotionPreset): Record<string, KeyframeTrack> {
  const type = textOf(preset, 'type')
  if (type === 'custom') {
    const axis = textOf(preset, 'axis')
    const percent = (name: string) => float(numberOf(preset, name) / 100)
    const tracks: Record<string, KeyframeTrack> = {}
    if (axis !== 'y')
      tracks.width = span(preset, 'SCALE', percent('startWidth'), percent('endWidth'))
    if (axis !== 'x')
      tracks.height = span(preset, 'SCALE', percent('startHeight'), percent('endHeight'))
    return tracks
  }
  const amount = float(numberOf(preset, 'amount'))
  const none = float(0)
  const grow = (from: KeyframeValue, to: KeyframeValue) => span(preset, 'OFFSET', from, to)
  return type === 'resize_out'
    ? { width: grow(none, amount), height: grow(none, amount) }
    : { width: grow(amount, none), height: grow(amount, none) }
}

/** The trims a custom path preset goes between, on the ends its axis names, in percent. */
function customTrims(preset: MotionPreset): Record<string, KeyframeTrack> {
  const percent = (name: string) => float(numberOf(preset, name) / 100)
  const axis = textOf(preset, 'axis')
  if (axis === 'pathTrimEnd')
    return {
      'motion/trimEnd': span(
        preset,
        'SET',
        percent('pathEndStartWithDivider'),
        percent('pathEndEndFrame')
      )
    }
  if (axis === 'combined')
    return {
      'motion/trimStart': span(
        preset,
        'SET',
        percent('pathStartStartFrame'),
        percent('pathStartEndWithDivider')
      ),
      'motion/trimEnd': span(
        preset,
        'SET',
        percent('pathEndStartWithoutDivider'),
        percent('pathEndEndFrame')
      )
    }
  return {
    'motion/trimStart': span(
      preset,
      'SET',
      percent('pathStartStartFrame'),
      percent('pathStartEndWithoutDivider')
    )
  }
}

/**
 * How a path preset trims a layer's strokes, as Figma's do (live 2026-12-01): drawing reveals
 * the path from its start, or its end in reverse; erasing hides it the same ways; travelling
 * moves a `segment` percent of it along.
 */
function pathTracks(preset: MotionPreset): Record<string, KeyframeTrack> {
  const type = textOf(preset, 'type')
  if (type === 'custom') return customTrims(preset)
  const reverse = textOf(preset, 'direction') === 'reverse'
  const move = (from: number, to: number) => span(preset, 'SET', float(from), float(to))
  if (type === 'travel') {
    const segment = numberOf(preset, 'segment') / 100
    return reverse
      ? { 'motion/trimStart': move(1 - segment, 0), 'motion/trimEnd': move(1, segment) }
      : { 'motion/trimStart': move(0, 1 - segment), 'motion/trimEnd': move(segment, 1) }
  }
  if (type === 'erase')
    return reverse ? { 'motion/trimEnd': move(1, 0) } : { 'motion/trimStart': move(0, 1) }
  return reverse ? { 'motion/trimStart': move(1, 0) } : { 'motion/trimEnd': move(0, 1) }
}

const GENERATORS: Partial<
  Record<MotionPresetKind, (preset: MotionPreset) => Record<string, KeyframeTrack>>
> = {
  position: positionTracks,
  opacity: opacityTracks,
  scale: scaleTracks,
  rotation: rotationTracks,
  size: sizeTracks,
  path: pathTracks
}

/**
 * The keyframe tracks a preset plays on a layer, by the address each animates, as Figma's
 * presets move, fade, scale, turn, resize, and trim paths (live 2026-12-01). A text stagger
 * plays no track: it moves a text's pieces one after another (`staggerPieceAt`).
 */
export function presetTracks(preset: MotionPreset): Record<string, KeyframeTrack> {
  return GENERATORS[preset.kind]?.(preset) ?? {}
}

/** The tracks a layer plays, by address: its own first, then each preset's, in order. */
export function layerTracks(
  node: Pick<SceneNode, 'keyframeTracks' | 'motionPresets'>
): [string, KeyframeTrack][] {
  return [
    ...Object.entries(node.keyframeTracks),
    ...node.motionPresets.flatMap((preset) => Object.entries(presetTracks(preset)))
  ]
}

/**
 * Whether a layer's timeline trims its strokes, by a track or a preset: the canvas then strokes
 * the part of its path the trim keeps, centred on the path, rather than any outline saved for
 * the whole stroke.
 */
export function trimsPath(node: Pick<SceneNode, 'keyframeTracks' | 'motionPresets'>): boolean {
  return layerTracks(node).some(
    ([address, track]) => address.startsWith('motion/trim') && track.keyframes.length > 0
  )
}
