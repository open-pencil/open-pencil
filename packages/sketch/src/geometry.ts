import type { VectorNetwork, VectorSegment, WindingRule } from '@open-pencil/scene-graph'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { lookup } from './enums'
import type { FileFormat } from './model'

const POINT = /^\{\s*([-+\d.eE]+)\s*,\s*([-+\d.eE]+)\s*\}$/u

/** Sketch's `"{x, y}"` point string; the origin for one that is not a point. */
export function parsePoint(value: string | undefined): Vector {
  const match = value ? POINT.exec(value.trim()) : null
  if (!match) return { x: 0, y: 0 }
  const x = Number(match[1])
  const y = Number(match[2])
  return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 }
}

const WINDING_RULES = { 0: 'NONZERO', 1: 'EVENODD' } as const satisfies Record<
  FileFormat.WindingRule,
  WindingRule
>

export function windingRule(rule: FileFormat.WindingRule | undefined): WindingRule {
  return lookup<FileFormat.WindingRule, WindingRule>(WINDING_RULES, rule, 'NONZERO')
}

/** A point's handle on one side, as an offset from it; none unless the point says it has one. */
function handle(
  point: FileFormat.CurvePoint,
  side: 'from' | 'to',
  at: Vector,
  box: { width: number; height: number }
): Vector {
  const has = side === 'from' ? point.hasCurveFrom : point.hasCurveTo
  if (!has) return { x: 0, y: 0 }
  const control = parsePoint(side === 'from' ? point.curveFrom : point.curveTo)
  return { x: control.x * box.width - at.x, y: control.y * box.height - at.y }
}

/**
 * A shape's points as a vector network in its `width` × `height` box. Sketch writes each point and
 * its handles in the box's unit square; a segment leaves a point through its `curveFrom` and
 * reaches the next through that one's `curveTo`. A closed path also joins its last point to its
 * first and fills the loop.
 */
export function pointsNetwork(
  points: readonly FileFormat.CurvePoint[],
  closed: boolean,
  box: { width: number; height: number },
  rule: WindingRule
): VectorNetwork {
  const vertices = points.map((point) => {
    const at = parsePoint(point.point)
    const vertex = { x: at.x * box.width, y: at.y * box.height }
    return point.cornerRadius > 0 ? { ...vertex, cornerRadius: point.cornerRadius } : vertex
  })
  const segments: VectorSegment[] = []
  const count = closed ? points.length : points.length - 1
  for (let index = 0; index < count; index++) {
    const next = (index + 1) % points.length
    segments.push({
      start: index,
      end: next,
      tangentStart: handle(points[index], 'from', vertices[index], box),
      tangentEnd: handle(points[next], 'to', vertices[next], box)
    })
  }
  const regions =
    closed && segments.length > 0
      ? [{ windingRule: rule, loops: [segments.map((_, index) => index)] }]
      : []
  return { vertices, segments, regions }
}

/**
 * A network moved through `matrix`: its points mapped, and its handles, which are offsets from
 * their points, through the matrix's linear part.
 */
export function transformNetwork(network: VectorNetwork, matrix: Mat3): VectorNetwork {
  const linear: Mat3 = [matrix[0], matrix[1], 0, matrix[3], matrix[4], 0, 0, 0, 1]
  return {
    vertices: network.vertices.map((vertex) => ({ ...vertex, ...Matrix.mapPoint(matrix, vertex) })),
    segments: network.segments.map((segment) => ({
      ...segment,
      tangentStart: Matrix.mapPoint(linear, segment.tangentStart),
      tangentEnd: Matrix.mapPoint(linear, segment.tangentEnd)
    })),
    regions: network.regions
  }
}

/**
 * Networks drawn as one path: their points and segments side by side, and their loops one region
 * filled by `rule`, as Sketch fills shapes that combine with no operation.
 */
export function joinNetworks(networks: readonly VectorNetwork[], rule: WindingRule): VectorNetwork {
  const joined: VectorNetwork = { vertices: [], segments: [], regions: [] }
  const loops: number[][] = []
  for (const network of networks) {
    const vertexOffset = joined.vertices.length
    const segmentOffset = joined.segments.length
    for (const vertex of network.vertices) joined.vertices.push(vertex)
    for (const segment of network.segments) {
      joined.segments.push({
        ...segment,
        start: segment.start + vertexOffset,
        end: segment.end + vertexOffset
      })
    }
    for (const region of network.regions) {
      for (const loop of region.loops) loops.push(loop.map((index) => index + segmentOffset))
    }
  }
  if (loops.length > 0) joined.regions.push({ windingRule: rule, loops })
  return joined
}
