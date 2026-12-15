import type { Rect, Vector } from './primitives'
import type { VectorNetwork } from './types'

/** The point at `t` along the cubic from `p0` to `p3` with control points `p1` and `p2`. */
export function cubicPoint(p0: Vector, p1: Vector, p2: Vector, p3: Vector, t: number): Vector {
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return {
    x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    y: a * p0.y + b * p1.y + c * p2.y + d * p3.y
  }
}

/**
 * Where a cubic's coordinate along one axis turns, as curve parameters strictly inside 0 to 1:
 * the roots of its derivative, a·t² + b·t + c with a = -p0 + 3p1 - 3p2 + p3, b = 2(p0 - 2p1 + p2)
 * and c = p1 - p0.
 */
export function cubicExtrema(p0: number, p1: number, p2: number, p3: number): number[] {
  const a = -p0 + 3 * p1 - 3 * p2 + p3
  const b = 2 * (p0 - 2 * p1 + p2)
  const c = -p0 + p1
  const EPS = 1e-12
  const results: number[] = []
  if (Math.abs(a) < EPS) {
    if (Math.abs(b) > EPS) {
      const t = -c / b
      if (t > 0 && t < 1) results.push(t)
    }
    return results
  }
  const disc = b * b - 4 * a * c
  if (disc < 0) return results
  const sq = Math.sqrt(disc)
  const t1 = (-b + sq) / (2 * a)
  const t2 = (-b - sq) / (2 * a)
  if (t1 > 0 && t1 < 1) results.push(t1)
  if (t2 > 0 && t2 < 1 && Math.abs(t2 - t1) > EPS) results.push(t2)
  return results
}

/** The tight box around a vector network: its vertices and how far its curves reach between them. */
export function computeAccurateBounds(network: VectorNetwork): Rect {
  const { vertices, segments } = network
  if (vertices.length === 0) return { x: 0, y: 0, width: 0, height: 0 }
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
  const include = ({ x, y }: Vector) => {
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
  }
  for (const vertex of vertices) include(vertex)
  for (const segment of segments) {
    const p0 = vertices[segment.start]
    const p3 = vertices[segment.end]
    const p1 = { x: p0.x + segment.tangentStart.x, y: p0.y + segment.tangentStart.y }
    const p2 = { x: p3.x + segment.tangentEnd.x, y: p3.y + segment.tangentEnd.y }
    for (const t of [
      ...cubicExtrema(p0.x, p1.x, p2.x, p3.x),
      ...cubicExtrema(p0.y, p1.y, p2.y, p3.y)
    ]) {
      include(cubicPoint(p0, p1, p2, p3, t))
    }
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}
