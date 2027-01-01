import Matrix, { type Mat3 } from '../matrix'
import type { Vector } from '../primitives'

/** How near the viewer a point may come and still be drawn, where Skia cuts a layer too. */
const NEAREST_DEPTH = 1 / (1 << 14)

/** Whether a matrix keeps parallel lines parallel, as every one without perspective does. */
export function isAffine(matrix: Mat3): boolean {
  return matrix[6] === 0 && matrix[7] === 0 && matrix[8] === 1
}

const depthAt = (matrix: Mat3, { x, y }: Vector) => matrix[6] * x + matrix[7] * y + matrix[8]

/** Where `matrix` draws a point, or null for one beside or behind the viewer, which is not drawn. */
export function projectedPoint(matrix: Mat3, point: Vector): Vector | null {
  return depthAt(matrix, point) >= NEAREST_DEPTH ? Matrix.mapPoint(matrix, point) : null
}

/** The part of a polygon in front of the viewer, in the polygon's own axes; empty when none is. */
export const inFrontOfViewer = (matrix: Mat3, polygon: readonly Vector[]): Vector[] =>
  keptSide(polygon, (point) => depthAt(matrix, point) - NEAREST_DEPTH)

/** The part of a polygon where `sideOf`, which is even across the plane, is not negative. */
export function keptSide(polygon: readonly Vector[], sideOf: (point: Vector) => number): Vector[] {
  const kept: Vector[] = []
  for (const [index, from] of polygon.entries()) {
    const to = polygon[(index + 1) % polygon.length]
    const [start, end] = [sideOf(from), sideOf(to)]
    if (start >= 0) kept.push(from)
    if (start >= 0 !== end >= 0) {
      const share = start / (start - end)
      kept.push({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share })
    }
  }
  return kept
}

/** A polygon as `matrix` draws it, cut where it passes the viewer; empty when all of it is behind. */
export function projectedPolygon(matrix: Mat3, polygon: readonly Vector[]): Vector[] {
  return inFrontOfViewer(matrix, polygon).map((point) => Matrix.mapPoint(matrix, point))
}

/**
 * `matrix` without its perspective, placing and stretching what is right around `point` as it
 * does: the nearest a drawing without perspective can come. Null for a point behind the viewer.
 */
export function withoutPerspective(matrix: Mat3, point: Vector): Mat3 | null {
  if (isAffine(matrix)) return matrix
  const placed = projectedPoint(matrix, point)
  if (!placed) return null
  const around = stretchAt(matrix, point)
  return Matrix.multiply(
    Matrix.translated(placed.x, placed.y),
    around,
    Matrix.translated(-point.x, -point.y)
  )
}

/** How `matrix` stretches and turns what is right around `point`, where perspective varies it. */
export function stretchAt(matrix: Mat3, point: Vector): Mat3 {
  if (isAffine(matrix)) return [matrix[0], matrix[1], 0, matrix[3], matrix[4], 0, 0, 0, 1]
  const depth = depthAt(matrix, point)
  const { x, y } = Matrix.mapPoint(matrix, point)
  return [
    (matrix[0] - x * matrix[6]) / depth,
    (matrix[1] - x * matrix[7]) / depth,
    0,
    (matrix[3] - y * matrix[6]) / depth,
    (matrix[4] - y * matrix[7]) / depth,
    0,
    0,
    0,
    1
  ]
}
