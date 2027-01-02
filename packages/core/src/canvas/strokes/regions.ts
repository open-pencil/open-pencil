import { clamp } from 'es-toolkit'

import type { Path } from '@open-pencil/canvaskit'
import type { SceneNode, VectorNetwork } from '@open-pencil/scene-graph'
import { isVisibleNonZeroStroke } from '@open-pencil/scene-graph/geometry'
import {
  addStrokeRunToPath,
  leavingDirection,
  segmentsByVertex,
  strokeRuns,
  type PathSink
} from '@open-pencil/scene-graph/paths'

import { unitedPath } from '#core/canvas/paths/union'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'

import { getStrokeCapEntity, getStrokeJoinEntity } from './draw'

type Stroke = SceneNode['strokes'][0]
type Partners = Map<number, Map<number, number>>
type FillTest = (x: number, y: number) => boolean

const GAP_PROBE_DISTANCE = 0.25
const MAX_CELLS_PER_FILL = 16

function regionsPerSegment(network: VectorNetwork): number[] {
  const counts = network.segments.map(() => 0)
  for (const region of network.regions) {
    for (const index of new Set(region.loops.flat())) {
      counts[index]++
    }
  }
  return counts
}

function holdsPoint(bounds: Float32Array, x: number, y: number): boolean {
  return x >= bounds[0] && x <= bounds[2] && y >= bounds[1] && y <= bounds[3]
}

function enclosingBounds(boxes: Float32Array[]): Float32Array {
  const enclosing = Float32Array.of(Infinity, Infinity, -Infinity, -Infinity)
  for (const box of boxes) {
    enclosing[0] = Math.min(enclosing[0], box[0])
    enclosing[1] = Math.min(enclosing[1], box[1])
    enclosing[2] = Math.max(enclosing[2], box[2])
    enclosing[3] = Math.max(enclosing[3], box[3])
  }
  return enclosing
}

/**
 * Whether any of several fills holds a point, asking `holds` only of those whose `bounds`, as
 * left, top, right, and bottom, lie near it.
 */
export function indexedFillTest(
  bounds: Float32Array[],
  holds: (index: number, x: number, y: number) => boolean
): FillTest {
  const enclosing = enclosingBounds(bounds)
  const side = Math.max(1, Math.ceil(Math.sqrt(bounds.length)))
  const cellWidth = (enclosing[2] - enclosing[0]) / side || 1
  const cellHeight = (enclosing[3] - enclosing[1]) / side || 1
  const column = (x: number) => clamp(Math.floor((x - enclosing[0]) / cellWidth), 0, side - 1)
  const row = (y: number) => clamp(Math.floor((y - enclosing[1]) / cellHeight), 0, side - 1)
  const buckets: number[][] = Array.from({ length: side * side }, () => [])
  const rows: number[][] = Array.from({ length: side }, () => [])
  const columns: number[][] = Array.from({ length: side }, () => [])
  const spanning: number[] = []
  for (const [index, box] of bounds.entries()) {
    const [left, top, right, bottom] = [column(box[0]), row(box[1]), column(box[2]), row(box[3])]
    const [across, down] = [right - left + 1, bottom - top + 1]
    if (across * down <= MAX_CELLS_PER_FILL) {
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          buckets[y * side + x].push(index)
        }
      }
    } else if (down <= MAX_CELLS_PER_FILL && down <= across) {
      for (let y = top; y <= bottom; y++) {
        rows[y].push(index)
      }
    } else if (across <= MAX_CELLS_PER_FILL) {
      for (let x = left; x <= right; x++) {
        columns[x].push(index)
      }
    } else {
      spanning.push(index)
    }
  }
  const fillHolds = (index: number, x: number, y: number) =>
    holdsPoint(bounds[index], x, y) && holds(index, x, y)
  return (x, y) => {
    if (!holdsPoint(enclosing, x, y)) {
      return false
    }
    const [atRow, atColumn] = [row(y), column(x)]
    return [buckets[atRow * side + atColumn], rows[atRow], columns[atColumn], spanning].some(
      (candidates) => candidates.some((index) => fillHolds(index, x, y))
    )
  }
}

function pairAcrossUnfilledGaps(
  network: VectorNetwork,
  vertex: number,
  meeting: number[],
  isFilled: FillTest
): Map<number, number> {
  const ends = meeting
    .map((segment) => {
      const direction = leavingDirection(network, segment, vertex)
      return {
        segment,
        angle: Math.atan2(direction.y, direction.x),
        reach: Math.hypot(direction.x, direction.y)
      }
    })
    .sort((a, b) => a.angle - b.angle)
  const origin = network.vertices[vertex]
  const partners = new Map<number, number>()
  for (const [index, end] of ends.entries()) {
    const next = ends[(index + 1) % ends.length]
    if (partners.has(end.segment) || partners.has(next.segment)) {
      continue
    }
    const sweep = (next.angle - end.angle + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI
    const middle = end.angle + sweep / 2
    const distance = Math.min(GAP_PROBE_DISTANCE, end.reach / 2, next.reach / 2)
    const gapFilled = isFilled(
      origin.x + Math.cos(middle) * distance,
      origin.y + Math.sin(middle) * distance
    )
    if (!gapFilled) {
      partners.set(end.segment, next.segment)
      partners.set(next.segment, end.segment)
    }
  }
  return partners
}

function outlinePartners(network: VectorNetwork, counts: number[], isFilled: FillTest): Partners {
  const partners: Partners = new Map()
  const bounding = (index: number) =>
    counts[index] > 0 && network.segments[index].start !== network.segments[index].end
  for (const [vertex, meeting] of segmentsByVertex(network.segments, bounding)) {
    if (meeting.length === 2) {
      partners.set(
        vertex,
        new Map([
          [meeting[0], meeting[1]],
          [meeting[1], meeting[0]]
        ])
      )
    } else if (meeting.length > 2) {
      partners.set(vertex, pairAcrossUnfilledGaps(network, vertex, meeting, isFilled))
    }
  }
  return partners
}

function traceSegments(
  sink: PathSink,
  network: VectorNetwork,
  members: number[],
  partners: Partners
): void {
  const local = new Map(members.map((segment, index) => [segment, index]))
  const segments = members.map((index) => network.segments[index])
  const runs = strokeRuns(segments, (vertex, from) => {
    const partner = partners.get(vertex)?.get(members[from])
    return partner === undefined ? undefined : local.get(partner)
  })
  for (const run of runs) addStrokeRunToPath(sink, run, segments, network.vertices)
}

/** Borders of a network's regions stroked together, at `widths` times the stroke's weight. */
export interface RegionBorders {
  widths: 1 | 2
  trace: (sink: PathSink) => void
}

/**
 * The borders a stroke on a network's regions follows, `sided` for one kept inside or outside
 * them. Figma strokes a segment several regions share at its own weight, even on a stroke taking
 * a side.
 */
export function regionBorders(
  network: VectorNetwork,
  sided: boolean,
  isFilled: FillTest
): RegionBorders[] {
  const counts = regionsPerSegment(network)
  const partners = outlinePartners(network, counts, isFilled)
  const indexes = network.segments.map((_, index) => index)
  const bounding = indexes.filter((index) => counts[index] > 0)
  const ownedByOne = indexes.filter((index) => counts[index] === 1)
  const anyShared = ownedByOne.length < bounding.length
  const plain = !sided || anyShared ? bounding : []
  const doubled = sided ? ownedByOne : []
  const borders = (widths: 1 | 2, members: number[]): RegionBorders[] =>
    members.length > 0
      ? [{ widths, trace: (sink) => traceSegments(sink, network, members, partners) }]
      : []
  return [...borders(1, plain), ...borders(2, doubled)]
}

function mergedNonzero(r: SkiaRenderer, outlines: Path[]): Path {
  const merged = new r.ck.PathBuilder()
  for (const outline of outlines) {
    merged.addPath(outline)
    outline.delete()
  }
  const path = merged.detachAndDelete()
  path.setFillType(r.ck.FillType.Winding)
  return path
}

export function regionStrokeOutline(
  r: SkiaRenderer,
  node: SceneNode,
  network: VectorNetwork,
  fills: Path[],
  stroke: Stroke,
  sided: boolean
): Path | null {
  let fillTest: FillTest | null = null
  const isFilled: FillTest = (x, y) => {
    fillTest ??= indexedFillTest(
      fills.map((fill) => fill.getBounds()),
      (index, px, py) => fills[index].contains(px, py)
    )
    return fillTest(x, y)
  }
  const options = {
    miter_limit: node.strokeMiterLimit,
    cap: getStrokeCapEntity(r, 'NONE'),
    join: getStrokeJoinEntity(r, stroke.join ?? 'MITER')
  }
  const outlines = regionBorders(network, sided, isFilled).flatMap(({ widths, trace }) => {
    const builder = new r.ck.PathBuilder()
    trace(builder)
    const centerline = builder.detachAndDelete()
    const outline = centerline.makeStroked({ ...options, width: stroke.weight * widths })
    centerline.delete()
    return outline ?? []
  })
  // Skia's stroke outlines all wind the same way, so one nonzero path fills their overlaps once;
  // a PathOps union of them costs several times the whole render on large networks.
  return outlines.length > 1 ? mergedNonzero(r, outlines) : (outlines[0] ?? null)
}

function regionBandArea(
  r: SkiaRenderer,
  node: SceneNode,
  network: VectorNetwork,
  closed: Path[],
  fill: Path | null,
  stroke: Stroke
): Path | null {
  const keptSide = stroke.align === 'INSIDE' ? r.ck.PathOp.Intersect : r.ck.PathOp.Difference
  const sided = stroke.align !== 'CENTER' && fill !== null
  const band = regionStrokeOutline(r, node, network, closed, stroke, sided)
  if (!band || !sided) {
    return band
  }
  const area = r.ck.Path.MakeFromOp(band, fill, keptSide)
  band.delete()
  return area
}

function openSegmentsArea(r: SkiaRenderer, node: SceneNode, open: Path[], stroke: Stroke): Path[] {
  const options = {
    width: stroke.weight,
    miter_limit: node.strokeMiterLimit,
    cap: getStrokeCapEntity(r, stroke.cap ?? 'NONE'),
    join: getStrokeJoinEntity(r, stroke.join ?? 'MITER')
  }
  return open.flatMap((path) => path.makeStroked(options) ?? [])
}

export function regionStrokeArea(
  r: SkiaRenderer,
  node: SceneNode,
  network: VectorNetwork,
  vectorPaths: Path[]
): Path | null {
  const closed = vectorPaths.slice(0, network.regions.length)
  const open = vectorPaths.slice(network.regions.length)
  const fill = unitedPath(r, closed)
  const pieces: Path[] = []
  for (const stroke of node.strokes.filter(isVisibleNonZeroStroke)) {
    const band = regionBandArea(r, node, network, closed, fill, stroke)
    if (band) {
      pieces.push(band)
    }
    for (const segmentsArea of openSegmentsArea(r, node, open, stroke)) {
      pieces.push(segmentsArea)
    }
  }
  fill?.delete()
  if (pieces.length <= 1) {
    return pieces[0] ?? null
  }
  const united = unitedPath(r, pieces)
  for (const piece of pieces) {
    piece.delete()
  }
  return united
}
