import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import { KAPPA, readGeometryBlob, GeometryCommand } from '@open-pencil/scene-graph/geometry'

import { blob, list, record, number } from './wire'

function isWholeEllipse(child: RuntimeMessage) {
  if (child.type !== 'ELLIPSE' || child.vectorData || list(child.fillGeometry).length) return false
  if (!Object.hasOwn(child, 'arcData')) return true
  const arc = record(child.arcData)
  return (
    !!arc &&
    Object.keys(arc).length === 3 &&
    arc.startingAngle === 0 &&
    arc.endingAngle === Math.fround(2 * Math.PI) &&
    arc.innerRadius === 0
  )
}

// A cache-only shape is not a user override. Verify its complete canonical
// outline, not only its bounding box. On success use an editable ellipse:
// a static path would still render at the old size after a master edit.
export function circleOutline(
  child: RuntimeMessage,
  row: RuntimeMessage,
  blobs: readonly RuntimeValue[]
) {
  if (!isWholeEllipse(child)) return
  if (Object.keys(row).some((k) => k !== 'guidPath' && k !== 'fillGeometry')) return
  const shapes = list(row.fillGeometry),
    shape = record(shapes[0])
  if (shapes.length !== 1 || shape?.windingRule !== 'NONZERO') return
  if (Object.keys(shape).some((k) => k !== 'blobIndex' && k !== 'windingRule')) return
  const size = record(child.size),
    d = number(size?.x),
    bytes = blob(blobs, shape.blobIndex)
  if (!d || d <= 0 || d !== size?.y || !bytes || bytes.length !== 110) return
  const r = d / 2,
    lo = r * (1 - KAPPA),
    hi = r * (1 + KAPPA)
  const expected = [
    [d, r],
    [d, hi, hi, d, r, d],
    [lo, d, 0, hi, 0, r],
    [0, lo, lo, 0, r, 0],
    [hi, 0, d, lo, d, r],
    []
  ]
  let i = 0,
    ok = true
  readGeometryBlob(bytes, (cmd, coords) => {
    const target = expected[i],
      end = i === 5 ? GeometryCommand.CLOSE : GeometryCommand.CUBIC,
      kind = i === 0 ? GeometryCommand.MOVE : end
    ok &&=
      !!target &&
      cmd === kind &&
      coords.length === target.length &&
      coords.every((v, k) => v === Math.fround(target[k]))
    i++
  })
  return ok && i === expected.length ? bytes : undefined
}
