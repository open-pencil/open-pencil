import type { Mat3 } from '@open-pencil/scene-graph/matrix'
import { motionAddress, type KeyframeTrack } from '@open-pencil/scene-graph/motion'
import { maxOf, minOf } from '@open-pencil/std/arrays'

import type { Container, ImportContext } from './context'
import { paintedLists, type Paint } from './paints'
import { movesAlongCurve, straightenedPath } from './path'
import { asNumber, asPair, readProperty, restValue, type Property } from './read'
import { float, holdEnds, sampledTrack, trackOf, valueAt } from './tracks'

/** One axis of a box: where its space lands along it, and the box's centre and size at rest. */
interface Axis {
  dimension: 0 | 1
  /** How the box's space scales and moves along this axis, into the layer it lands in. */
  factor: number
  offset: number
  restCentre: number
  restSize: number
  size: 'width' | 'height'
  move: 'translationX' | 'translationY'
}

const STILL = { animated: false as const, value: [0, 0] }

const along = (dimension: number) => (value: unknown) => asPair(value)?.[dimension] ?? null

/** A track of the box's size along `axis`; null when it does not change. */
function sizeTrack(size: Property, axis: Axis, container: Container): KeyframeTrack | null {
  const extent = Math.abs(axis.factor)
  return trackOf(
    size,
    container.timeOf,
    (value) => {
      const reached = along(axis.dimension)(value)
      return reached === null ? null : float(reached * extent)
    },
    axis.dimension
  )
}

/**
 * A track of how far the box's corner moves along `axis`: as far as its centre does, less half of
 * what its size grows by, as Lottie sizes a box about its centre and a layer grows from its
 * corner. Sampled when both change, as one track then follows two properties.
 */
function cornerTrack(
  position: Property,
  size: Property,
  axis: Axis,
  container: Container
): KeyframeTrack | null {
  const extent = Math.abs(axis.factor)
  const read = along(axis.dimension)
  if (position.animated && size.animated) {
    const frames = [...position.keys, ...size.keys].map((key) => key.frame)
    const moved = (frame: number) =>
      axis.factor * valueAt(position, frame, read, axis.dimension) +
      axis.offset -
      axis.restCentre -
      (valueAt(size, frame, read, axis.dimension) * extent - axis.restSize) / 2
    return sampledTrack(
      { start: minOf(frames), end: maxOf(frames), rate: container.frameRate },
      container.timeOf,
      moved,
      [...holdEnds(position), ...holdEnds(size)]
    )
  }
  const moving = position.animated ? position : size
  return trackOf(
    moving,
    container.timeOf,
    (value) => {
      const reached = read(value)
      if (reached === null) return null
      return float(
        position.animated
          ? axis.factor * reached + axis.offset - axis.restCentre
          : -(reached * extent - axis.restSize) / 2
      )
    },
    axis.dimension
  )
}

/** How far apart two axes' scales may be and still round corners alike. */
const EVEN = 1e-9

/** A rectangle's corner radius at rest, or any radius it animates to. */
const restRadius = (item: Record<string, unknown>) => {
  const property = readProperty(item.r)
  if (!property) return 0
  if (property.animated) return 1
  return asNumber(restValue(property)) ?? 0
}

const moves = (track: KeyframeTrack | null): track is KeyframeTrack =>
  track?.keyframes.some((key) => key.value.type === 'FLOAT' && key.value.value !== 0) ?? false

/**
 * A Lottie rectangle or ellipse that changes as a layer of that kind, sized, rounded, and moved by
 * tracks, so it stays a box to edit. False when the space it lands in turns or skews, which a box
 * cannot follow; it is drawn as a path then.
 */
export function changingShape(
  ctx: ImportContext,
  container: Container,
  source: { item: Record<string, unknown>; matrix: Mat3 },
  paints: Paint[],
  opacity: number
): boolean {
  const { item, matrix } = source
  const [a, b, tx, c, d, ty] = matrix
  if (b !== 0 || c !== 0) return false
  // A rectangle has one corner radius, which an uneven scale would make two.
  if (item.ty === 'rc' && Math.abs(Math.abs(a) - Math.abs(d)) > EVEN && restRadius(item) !== 0)
    return false
  // A position along a curve is sampled along it, as Motion moves a layer straight.
  const read = readProperty(item.p)
  const position =
    read && movesAlongCurve(read) ? straightenedPath(read, container.frameRate) : (read ?? STILL)
  const size = readProperty(item.s) ?? STILL
  const roundness = item.ty === 'rc' ? readProperty(item.r) : null
  const rest = (property: Property, dimension: number) => along(dimension)(restValue(property)) ?? 0
  const axis = (dimension: 0 | 1, factor: number, offset: number): Axis => ({
    dimension,
    factor,
    offset,
    restCentre: factor * rest(position, dimension) + offset,
    restSize: rest(size, dimension) * Math.abs(factor),
    size: dimension === 0 ? 'width' : 'height',
    move: dimension === 0 ? 'translationX' : 'translationY'
  })
  const axes = [axis(0, a, tx), axis(1, d, ty)]
  const tracks: Record<string, KeyframeTrack> = {}
  for (const each of axes) {
    const grows = sizeTrack(size, each, container)
    if (grows) tracks[each.size] = grows
    const corner = cornerTrack(position, size, each, container)
    if (moves(corner)) tracks[motionAddress({ kind: 'motion', field: each.move })] = corner
  }
  const corners =
    roundness &&
    trackOf(roundness, container.timeOf, (value) => {
      const reached = asNumber(value)
      return reached === null ? null : float(reached * Math.abs(a))
    })
  if (corners) tracks.cornerRadius = corners
  const [x, y] = axes
  const box = {
    x: x.restCentre - x.restSize / 2,
    y: y.restCentre - y.restSize / 2,
    width: x.restSize,
    height: y.restSize
  }
  const painted = paintedLists(paints, box)
  ctx.graph.createNode(item.ty === 'rc' ? 'RECTANGLE' : 'ELLIPSE', container.nodeId, {
    name: item.ty === 'rc' ? 'Rectangle' : 'Ellipse',
    ...box,
    ...(roundness && { cornerRadius: (asNumber(restValue(roundness)) ?? 0) * Math.abs(a) }),
    fills: painted.fills,
    strokes: painted.strokes,
    ...painted.line,
    opacity,
    keyframeTracks: { ...tracks, ...painted.tracks }
  })
  return true
}
