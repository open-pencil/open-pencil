import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import { GeometryCommand, KAPPA, readGeometryBlob } from '@open-pencil/scene-graph/geometry'

import { blob, fieldValue, list, number, record, validPath } from './wire'

// Verify the cached outline of a horizontal, fully rounded box. A frame's
// outline remains parametric on resize: do not copy this blob to its instance.
export function capsule(
  master: RuntimeMessage,
  placed: RuntimeMessage,
  blobs: readonly RuntimeValue[]
) {
  return matchesCapsule(master, placed, blobs, false)
}
// To compare two encodings of the same placed box, require both contours
// independently to meet the radius-relative accuracy ceiling, even on wide boxes.
export function redundantCapsule(
  box: RuntimeMessage,
  a: RuntimeValue,
  b: RuntimeValue,
  blobs: readonly RuntimeValue[]
) {
  return [a, b].every((fillGeometry) => matchesCapsule({ ...box, fillGeometry }, box, blobs, true))
}
function matchesCapsule(
  master: RuntimeMessage,
  placed: RuntimeMessage,
  blobs: readonly RuntimeValue[],
  redundant: boolean
) {
  const size = record(master.size),
    w = number(size?.x),
    h = number(size?.y)
  if (!w || !h || h <= 0 || w <= h || !Number.isInteger(w) || !Number.isInteger(h)) return false
  const radius = number(master.cornerRadius)
  if (
    !radius ||
    radius < h / 2 ||
    placed.cornerRadius !== radius ||
    fieldValue(placed, 'fillGeometry') !== undefined
  )
    return false
  if (!hasUniformCorners(master, radius) || !hasUniformCorners(placed, radius)) return false
  return matchesOutline(master.fillGeometry, blobs, w, h, redundant)
}

function hasUniformCorners(raw: RuntimeMessage, radius: number) {
  if (
    raw.vectorData ||
    raw.rectangleCornerRadiiIndependent ||
    raw.cornerSmoothing ||
    list(raw.strokeGeometry).length
  )
    return false
  return [
    'rectangleTopLeftCornerRadius',
    'rectangleTopRightCornerRadius',
    'rectangleBottomLeftCornerRadius',
    'rectangleBottomRightCornerRadius'
  ].every((field) => {
    const value = fieldValue(raw, field)
    return value === undefined || value === radius
  })
}

function matchesOutline(
  geometry: RuntimeValue | undefined,
  blobs: readonly RuntimeValue[],
  w: number,
  h: number,
  redundant: boolean
) {
  const r = h / 2,
    k = r * KAPPA
  const paths = list(geometry),
    shape = record(paths[0])
  if (paths.length !== 1 || !shape || Object.keys(shape).length !== 2) return false
  const bytes = blob(blobs, shape.blobIndex)
  if (!bytes || !validPath(bytes, true)) return false
  const full = bytes.length === 146 && shape.windingRule === 'NONZERO'
  if (!full && !(bytes.length === 128 && shape.windingRule === 'ODD')) return false
  const topLeft = [0, r - k, r - k, 0, r, 0],
    topRight = [w - r + k, 0, w, r - k, w, r]
  const bottomRight = [w, r + k, w - r + k, h, w - r, h],
    bottomLeft = [r - k, h, 0, r + k, 0, r]
  // The compact encoding starts at the other end of the upper edge and
  // omits the zero-length segments at left and right.
  const sequence = full
    ? [[0, r], topLeft, [w - r, 0], topRight, [w, r], bottomRight, [r, h], bottomLeft, [0, r], []]
    : [[w - r, 0], topRight, bottomRight, [r, h], bottomLeft, topLeft, [w - r, 0], []]
  // One Float32 step at the box scale covers intermediate rounding of the
  // arc controls. The box boundaries and closing point must still be exact.
  const step = 2 ** (Math.floor(Math.log2(w)) - 23)
  if (!redundant && step > r * 1e-6) return false
  const tolerance = Math.min(step, r * 1e-6)
  const proof = { index: 0, ok: true }
  let start: readonly number[] = []
  readGeometryBlob(bytes, (op, coords) => {
    const index = proof.index
    if (!index) start = coords
    if (index === sequence.length - 2) {
      proof.ok &&= coords[0] === start[0] && coords[1] === start[1]
    }
    const expected = sequence.at(index)
    let command: number = GeometryCommand.CLOSE
    if (index === 0) command = GeometryCommand.MOVE
    else if (expected?.length === 6) command = GeometryCommand.CUBIC
    else if (expected?.length === 2) command = GeometryCommand.LINE
    proof.ok &&=
      !!expected &&
      op === command &&
      coords.length === expected.length &&
      coords.every((value, i) => {
        const target = expected[i]
        if (target === 0 || target === (i % 2 ? h : w)) return value === target
        return Math.abs(value - Math.fround(target)) <= tolerance
      })
    proof.index++
  })
  return proof.ok && proof.index === sequence.length
}
