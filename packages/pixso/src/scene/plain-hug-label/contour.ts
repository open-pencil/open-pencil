import { isEqual } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import { GeometryCommand, readGeometryBlob } from '@open-pencil/scene-graph/geometry'

import { blob, list, number, record, validPath } from '../wire'

export function badgeRadius(badge: RuntimeMessage) {
  const radius = number(badge.rectangleTopLeftCornerRadius)
  if (
    badge.rectangleCornerRadiiIndependent !== true ||
    !radius ||
    [
      badge.rectangleTopRightCornerRadius,
      badge.rectangleBottomLeftCornerRadius,
      badge.rectangleBottomRightCornerRadius
    ].some((x) => x !== radius)
  )
    return undefined
  return radius
}

// Compare to the wire's canonical simple rounded rectangle, not arbitrary paths with
// similar bounds. A cyclic change of start point and winding-rule spelling do not
// change its one non-intersecting contour. Float32 control points vary by a few ULPs.
export function roundedBox(
  value: RuntimeValue | undefined,
  blobs: readonly RuntimeValue[],
  w: number,
  h: number,
  r: number
) {
  const path = record(list(value)[0]),
    bytes = blob(blobs, path?.blobIndex)
  if (
    list(value).length !== 1 ||
    !path ||
    !Object.keys(path).every((key) => key === 'blobIndex' || key === 'windingRule') ||
    (path.windingRule !== 'ODD' && path.windingRule !== 'NONZERO') ||
    !bytes ||
    !validPath(bytes, true) ||
    r <= 0 ||
    2 * r >= Math.min(w, h)
  )
    return false
  const { MOVE, LINE, CUBIC, CLOSE } = GeometryCommand
  const k = r * ((4 * (Math.SQRT2 - 1)) / 3),
    d = r - k
  const contour = [
    { from: [0, r], step: [CUBIC, 0, d, d, 0, r, 0] },
    { from: [r, 0], step: [LINE, w - r, 0] },
    { from: [w - r, 0], step: [CUBIC, w - d, 0, w, d, w, r] },
    { from: [w, r], step: [LINE, w, h - r] },
    { from: [w, h - r], step: [CUBIC, w, h - d, w - d, h, w - r, h] },
    { from: [w - r, h], step: [LINE, r, h] },
    { from: [r, h], step: [CUBIC, d, h, 0, h - d, 0, h - r] },
    { from: [0, h - r], step: [LINE, 0, r] }
  ]
  const actual: number[][] = []
  readGeometryBlob(bytes, (cmd, xy) => actual.push([cmd, ...xy]))
  if (actual.length !== 10 || !isEqual(actual.at(-1), [CLOSE])) return false
  const eq = (a: number[], b: number[]) =>
    a.length === b.length &&
    a[0] === b[0] &&
    a.slice(1).every((v, i) => Math.abs(v - b[i + 1]) <= Math.max(1, w, h) * 2e-7)
  return contour.some(
    ({ from }, start) =>
      eq(actual[0], [MOVE, ...from]) &&
      contour.every((_, i) => eq(actual[i + 1], contour[(i + start) % 8].step))
  )
}
