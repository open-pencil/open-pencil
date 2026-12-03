import { clamp } from 'es-toolkit/math'

import { segmentProgress } from '../segment'
import {
  presetDirection,
  flagOf,
  numberOf,
  presetEasing,
  textOf,
  type MotionPreset
} from './settings'

/** What a text stagger moves as one piece: a character, a word, a line, or a paragraph. */
export type StaggerGrouping =
  | 'CHARACTER'
  | 'CHARACTER_NO_WHITESPACE'
  | 'WORD'
  | 'LINE'
  | 'PARAGRAPH'

const GROUPINGS: readonly StaggerGrouping[] = [
  'CHARACTER',
  'CHARACTER_NO_WHITESPACE',
  'WORD',
  'LINE',
  'PARAGRAPH'
]

/** How one piece of a staggered text is drawn at a moment, away from where it rests. */
export interface StaggerPieceMotion {
  x: number
  y: number
  /** Degrees, clockwise, about the piece's origin. */
  rotation: number
  /** About the piece's origin. */
  scale: number
  opacity: number
  /** A layer blur's radius. */
  blur: number
}

export const STAGGER_PIECE_REST: StaggerPieceMotion = {
  x: 0,
  y: 0,
  rotation: 0,
  scale: 1,
  opacity: 1,
  blur: 0
}

function groupingOf(preset: MotionPreset, name: string): StaggerGrouping | undefined {
  const value = textOf(preset, name)
  return GROUPINGS.find((grouping) => grouping === value)
}

/** What a text stagger moves as one piece. */
export function staggerGrouping(preset: MotionPreset): StaggerGrouping {
  return groupingOf(preset, 'textDelayGrouping') ?? 'CHARACTER'
}

/**
 * Where a text stagger turns and scales each piece about: a point in the piece's own box, or,
 * with `grouping`, in the box of the word, line or paragraph the piece is part of. The point is
 * a fraction of the box's size.
 */
export function staggerOrigin(preset: MotionPreset): {
  grouping: StaggerGrouping | null
  x: number
  y: number
} {
  return {
    grouping: groupingOf(preset, 'elementTransformOriginMode') ?? null,
    x: numberOf(preset, 'elementTransformOriginX') / 100,
    y: numberOf(preset, 'elementTransformOriginY') / 100
  }
}

/** Whether a text stagger draws each piece only inside its own box. */
export function staggerClips(preset: MotionPreset): boolean {
  return flagOf(preset, 'clipContent')
}

const isSpace = (text: string) => /^\s+$/u.test(text)
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/**
 * The piece each code unit of `text` belongs to when a text stagger moves `grouping` pieces, and
 * how many pieces there are. A space no piece holds is drawn with the piece before it. Lines are
 * known only once the text is laid out, so `LINE` gives every code unit the first piece.
 */
export function staggerPieces(
  text: string,
  grouping: StaggerGrouping
): { pieceOf: Int32Array; count: number } {
  const pieceOf = new Int32Array(text.length)
  let count = 0
  let open = false
  for (const { segment, index } of graphemes.segment(text)) {
    const space = isSpace(segment)
    const paragraphEnd = segment === '\n' || segment === '\r\n'
    let piece: number
    if (grouping === 'CHARACTER') piece = count++
    else if (grouping === 'PARAGRAPH') {
      if (!open) count++
      open = !paragraphEnd
      piece = count - 1
    } else if (space) {
      if (grouping === 'WORD') open = false
      piece = Math.max(count - 1, 0)
    } else if (grouping === 'WORD') {
      if (!open) count++
      open = true
      piece = count - 1
    } else if (grouping === 'LINE') {
      count = 1
      piece = 0
    } else piece = count++
    pieceOf.fill(piece, index, index + segment.length)
  }
  return { pieceOf, count }
}

/** A number from 0 to 1 that `seed` and `index` always give, for a stable random order. */
function hashed(seed: string, index: number): number {
  let hash = 2166136261 ^ index
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619)
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507)
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296
}

/**
 * When each of `count` pieces starts, as the step it plays in, and how many steps there are, in
 * the preset's order: left to right, right to left, from the centre out with two pieces sharing
 * each step, or in an order `seed` fixes. Figma's own random order is not known; ours stays the
 * same for a layer from one frame to the next.
 */
export function staggerSteps(
  preset: MotionPreset,
  count: number,
  seed: string
): { stepOf: number[]; steps: number } {
  const order = textOf(preset, 'textDelayOrder')
  const indices = Array.from({ length: count }, (_, index) => index)
  if (order === 'RIGHT_LEFT') return { stepOf: indices.map((i) => count - 1 - i), steps: count }
  if (order === 'CENTER_OUT') {
    const stepOf = indices.map((i) => Math.floor(Math.abs(i - (count - 1) / 2)))
    return { stepOf, steps: Math.floor((count - 1) / 2) + 1 }
  }
  if (order === 'RANDOM') {
    const shuffled = indices.toSorted((a, b) => hashed(seed, a) - hashed(seed, b))
    const stepOf: number[] = Array.from({ length: count }, () => 0)
    shuffled.forEach((piece, step) => (stepOf[piece] = step))
    return { stepOf, steps: count }
  }
  return { stepOf: indices, steps: count }
}

/**
 * When the piece playing at `step` of `steps` moves, in seconds into the timeline: the whole text
 * plays over the preset's duration, each step starting the overlap's share of a piece's time
 * before the one before it ends.
 */
export function staggerPieceSpan(
  preset: MotionPreset,
  step: number,
  steps: number
): { start: number; end: number } {
  const gap = 1 - clamp(numberOf(preset, 'presetStaggerOverlap') / 100, 0, 1)
  const each = numberOf(preset, 'duration') / (1 + Math.max(steps - 1, 0) * gap)
  const start = preset.offset + step * each * gap
  return { start, end: start + each }
}

/**
 * How far a piece playing at `step` of `steps` is through a text stagger at `time`, eased. The
 * whole text plays over the preset's duration, and each step starts the overlap's share of a
 * piece's time before the one before it ends (live 2026-12-01).
 */
function pieceProgress(preset: MotionPreset, step: number, steps: number, time: number): number {
  const { start, end } = staggerPieceSpan(preset, step, steps)
  const each = end - start
  // A stagger with no duration has played at its start.
  if (time >= end) return 1
  if (time <= start) return 0
  return segmentProgress(presetEasing(preset), time - start, each)
}

/**
 * How a text stagger draws the piece playing at `step` of `steps` at `time`: moved toward its
 * direction, turned, scaled, faded and blurred by the share of each that is switched on, coming
 * to rest as it plays in or leaving rest as it plays out.
 */
export function staggerPieceAt(
  preset: MotionPreset,
  step: number,
  steps: number,
  time: number
): StaggerPieceMotion {
  const progress = pieceProgress(preset, step, steps, time)
  const out = textOf(preset, 'animationDirection') === 'out'
  const away = out ? progress : 1 - progress
  const way = presetDirection(textOf(preset, 'direction'))
  const distance = flagOf(preset, 'positionEnabled') ? numberOf(preset, 'distance') * away : 0
  // A clockwise turn comes in from the other way round and goes out the same way round, as the
  // rotation preset's does.
  const clockwise = textOf(preset, 'rotationDirection') !== 'counterClockwise'
  const turn = clockwise === out ? 1 : -1
  const towards = (name: string, rest: number) =>
    flagOf(preset, `${name}Enabled`)
      ? rest + (numberOf(preset, `${name}Amount`) / 100 - rest) * away
      : rest
  return {
    x: way.x * distance,
    y: way.y * distance,
    rotation: flagOf(preset, 'rotationEnabled')
      ? numberOf(preset, 'rotationAmount') * turn * away
      : 0,
    scale: towards('scale', 1),
    opacity: towards('opacity', 1),
    blur: flagOf(preset, 'blurEnabled') ? numberOf(preset, 'blurAmount') * away : 0
  }
}

/** Two motions of one piece drawn together, as two staggers on one text play. */
export function combinedPieceMotion(
  a: StaggerPieceMotion,
  b: StaggerPieceMotion
): StaggerPieceMotion {
  return {
    x: a.x + b.x,
    y: a.y + b.y,
    rotation: a.rotation + b.rotation,
    scale: a.scale * b.scale,
    opacity: a.opacity * b.opacity,
    blur: a.blur + b.blur
  }
}

/** When a text stagger's last piece comes to rest, in seconds into the timeline. */
export function staggerEnd(preset: MotionPreset): number {
  return preset.offset + numberOf(preset, 'duration')
}
