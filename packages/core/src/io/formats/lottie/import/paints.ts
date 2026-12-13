import type { Fill, Stroke, StrokeCap, StrokeJoin, WindingRule } from '@open-pencil/scene-graph'
import {
  ellipticalGradientTransform,
  linearGradientTransform
} from '@open-pencil/scene-graph/gradient'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { motionAddress, type KeyframeTrack } from '@open-pencil/scene-graph/motion'
import type { Color, Vector, Rect } from '@open-pencil/scene-graph/primitives'
import { isRecord } from '@open-pencil/std/records'

import { BLACK } from '#core/constants'

import type { Container, ImportContext } from './context'
import { asNumber, asNumbers, isAnimated, readProperty, restOf, asPair } from './read'
import { float, trackOf } from './tracks'

/** A Lottie colour, channels from 0 to 1, or 0 to 255 as some files write them. */
export function lottieColor(value: unknown): Color | null {
  const channels = asNumbers(value, 3)
  if (!channels) return null
  const scale = channels.some((channel) => channel > 1) ? 255 : 1
  return { r: channels[0] / scale, g: channels[1] / scale, b: channels[2] / scale, a: 1 }
}

const LINE_CAPS: Record<number, StrokeCap> = { 1: 'NONE', 2: 'ROUND', 3: 'SQUARE' }
const LINE_JOINS: Record<number, StrokeJoin> = { 1: 'MITER', 2: 'ROUND', 3: 'BEVEL' }

/** A paint and the tracks that move it, with its index in its list filled in later. */
export interface Paint {
  kind: 'fill' | 'stroke'
  paint: Fill | Stroke
  winding: WindingRule
  /** Tracks keyed by the paint's field, such as `color`, or a layer field, such as `strokeWeight`. */
  tracks: (index: number) => Record<string, KeyframeTrack>
  /** A gradient's points, in the layer, placed in the vector's box once it is known. */
  gradient?: { linear: boolean; start: Vector; end: Vector }
}

/** Tracks of a paint's opacity, and of its colour for a solid one, as its item animates them. */
function paintTracks(
  container: Container,
  item: Record<string, unknown>,
  list: 'fills' | 'strokes',
  index: number
): Record<string, KeyframeTrack> {
  const tracks: Record<string, KeyframeTrack> = {}
  const solid = item.ty === 'fl' || item.ty === 'st'
  const color =
    solid &&
    trackOf(readProperty(item.c), container.timeOf, (value) => {
      const reached = lottieColor(value)
      return reached ? { type: 'COLOR', value: reached } : null
    })
  if (color) tracks[motionAddress({ kind: 'paint', list, index, field: 'color' })] = color
  const opacity = trackOf(readProperty(item.o), container.timeOf, (value) => {
    const reached = asNumber(value)
    return reached === null ? null : float(reached / 100)
  })
  if (opacity) tracks[motionAddress({ kind: 'paint', list, index, field: 'opacity' })] = opacity
  return tracks
}

/** The stops of a Lottie gradient: colours at their places, then alphas at theirs. */
function gradientStops(item: Record<string, unknown>) {
  const g = isRecord(item.g) ? item.g : {}
  const count = asNumber(g.p) ?? 0
  const values = restOf(g.k, (value) => asNumbers(value, count * 4), [])
  const stops = Array.from({ length: count }, (_, index) => ({
    position: values[index * 4],
    color: { r: values[index * 4 + 1], g: values[index * 4 + 2], b: values[index * 4 + 3], a: 1 }
  }))
  const alphas = values.slice(count * 4)
  for (const stop of stops) {
    // An alpha stop at the colour's place, or the nearest one.
    let best = -1
    for (let index = 0; index + 1 < alphas.length; index += 2)
      if (
        best < 0 ||
        Math.abs(alphas[index] - stop.position) < Math.abs(alphas[best] - stop.position)
      )
        best = index
    if (best >= 0) stop.color.a = alphas[best + 1]
  }
  return stops
}

/** The paint a style item adds, in the layer it lands in, or null for an item that is no paint. */
export function itemPaint(
  ctx: ImportContext,
  container: Container,
  item: Record<string, unknown>,
  matrix: Mat3
): Paint | null {
  const opacity = restOf(item.o, asNumber, 100) / 100
  const winding: WindingRule = item.r === 2 ? 'EVENODD' : 'NONZERO'
  const base = { opacity, visible: true }
  if (item.ty === 'fl' || item.ty === 'st') {
    const color = restOf(item.c, lottieColor, BLACK)
    const list = item.ty === 'fl' ? 'fills' : 'strokes'
    if (item.ty === 'fl')
      return {
        kind: 'fill',
        paint: { type: 'SOLID', color, ...base },
        winding,
        tracks: (index) => paintTracks(container, item, list, index)
      }
    const weight = restOf(item.w, asNumber, 1) * Math.abs(container.space.scale.x)
    const dashes = Array.isArray(item.d)
      ? item.d.flatMap((dash) =>
          isRecord(dash) && (dash.n === 'd' || dash.n === 'g') ? [restOf(dash.v, asNumber, 0)] : []
        )
      : []
    return {
      kind: 'stroke',
      paint: {
        type: 'SOLID',
        color,
        ...base,
        weight,
        align: 'CENTER',
        cap: LINE_CAPS[asNumber(item.lc) ?? 1] ?? 'NONE',
        join: LINE_JOINS[asNumber(item.lj) ?? 1] ?? 'MITER',
        ...(dashes.length > 0 && { dashPattern: dashes })
      },
      winding,
      tracks: (index) => {
        const tracks = paintTracks(container, item, list, index)
        const width = trackOf(readProperty(item.w), container.timeOf, (value) => {
          const reached = asNumber(value)
          return reached === null ? null : float(reached * Math.abs(container.space.scale.x))
        })
        if (width) tracks.strokeWeight = width
        return tracks
      }
    }
  }
  if (item.ty === 'gf' || item.ty === 'gs') {
    if (isAnimated(item.s) || isAnimated(item.e) || (isRecord(item.g) && isAnimated(item.g.k)))
      ctx.warn(
        container.layerName,
        'gradient',
        'A changing gradient keeps its first stops and place.'
      )
    const linear = item.t !== 2
    const at = (raw: unknown) => {
      const point = restOf(raw, asPair, [0, 0])
      return Matrix.mapPoint(matrix, { x: point[0], y: point[1] })
    }
    const gradient = { linear, start: at(item.s), end: at(item.e) }
    const fill: Fill = {
      type: linear ? 'GRADIENT_LINEAR' : 'GRADIENT_RADIAL',
      color: BLACK,
      gradientStops: gradientStops(item),
      ...base
    }
    if (item.ty === 'gf')
      return {
        kind: 'fill',
        paint: fill,
        winding,
        gradient,
        tracks: (index) => paintTracks(container, item, 'fills', index)
      }
    return {
      kind: 'stroke',
      paint: {
        ...fill,
        weight: restOf(item.w, asNumber, 1) * Math.abs(container.space.scale.x),
        align: 'CENTER'
      },
      winding,
      gradient,
      tracks: (index) => paintTracks(container, item, 'strokes', index)
    }
  }
  return null
}

/**
 * A trim as Motion keeps it, tracks of how much of the paths a layer's strokes draw; null for one
 * that keeps the whole path throughout, which changes nothing.
 */
export function trimTracks(
  container: Container,
  item: Record<string, unknown>
): Record<string, KeyframeTrack> | null {
  const start = readProperty(item.s)
  const end = readProperty(item.e)
  if (!start?.animated && !end?.animated) {
    const whole = restOf(item.s, asNumber, 0) === 0 && restOf(item.e, asNumber, 100) === 100
    if (whole) return null
  }
  const track = (raw: unknown) =>
    trackOf(readProperty(raw), container.timeOf, (value) => {
      const reached = asNumber(value)
      return reached === null ? null : float(reached / 100)
    }) ?? {
      operation: 'SET' as const,
      keyframes: [
        {
          time: 0,
          value: float(restOf(raw, asNumber, 0) / 100),
          easing: { easing: 'LINEAR' as const }
        }
      ]
    }
  return {
    [motionAddress({ kind: 'motion', field: 'trimStart' })]: track(item.s),
    [motionAddress({ kind: 'motion', field: 'trimEnd' })]: track(item.e)
  }
}

/** A gradient's points placed in a vector's box, as its paint's transform. */
export function placedGradient(paint: Paint, box: Rect): Fill {
  if (!paint.gradient) return paint.paint
  const unit = (point: Vector) => ({
    x: box.width > 0 ? (point.x - box.x) / box.width : 0,
    y: box.height > 0 ? (point.y - box.y) / box.height : 0
  })
  const start = unit(paint.gradient.start)
  const end = unit(paint.gradient.end)
  if (paint.gradient.linear)
    return {
      ...paint.paint,
      gradientTransform: linearGradientTransform(start, end, box.width, box.height)
    }
  // A radial gradient is a circle: its second radius as long as the first, square to it on screen.
  const dx = paint.gradient.end.x - paint.gradient.start.x
  const dy = paint.gradient.end.y - paint.gradient.start.y
  const across = unit({ x: paint.gradient.start.x - dy, y: paint.gradient.start.y + dx })
  return { ...paint.paint, gradientTransform: ellipticalGradientTransform(start, end, across) }
}

/**
 * A layer's fills and strokes from a run of paints, bottom first as a layer keeps them though
 * Lottie lists them top first, their gradients placed in `box`, with the tracks that move them
 * and the line its first stroke draws.
 */
export function paintedLists(paints: readonly Paint[], box: Rect) {
  const fills = paints.filter((paint) => paint.kind === 'fill').toReversed()
  const strokes = paints.filter((paint) => paint.kind === 'stroke').toReversed()
  const tracks: Record<string, KeyframeTrack> = {}
  for (const [index, paint] of fills.entries()) Object.assign(tracks, paint.tracks(index))
  for (const [index, paint] of strokes.entries()) Object.assign(tracks, paint.tracks(index))
  const first = strokes.at(0)?.paint
  const line =
    first && 'weight' in first
      ? {
          strokeWeight: first.weight,
          strokeCap: first.cap ?? 'NONE',
          strokeJoin: first.join ?? 'MITER'
        }
      : {}
  return {
    fills: fills.map((paint) => placedGradient(paint, box)),
    strokes: strokes.map((paint) => ({
      ...(paint.paint as Stroke),
      ...placedGradient(paint, box)
    })),
    tracks,
    line
  }
}
