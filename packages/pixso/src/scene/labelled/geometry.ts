import { isEqual } from 'es-toolkit'

import type { RuntimeMessage as R, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'
import { readGeometryBlob } from '@open-pencil/scene-graph/geometry'

import { blob, fieldValue, list, record, validPath } from '../wire'

export function matchesFieldOutline(r: R, n: N) {
  const geometry = fieldValue(r, 'fillGeometry')
  if (geometry !== undefined) {
    const paths = list(geometry),
      [entry] = paths,
      x = n.width,
      y = n.height,
      commands: number[][] = []
    if (paths.length !== 1 || record(entry)?.windingRule !== 'ODD' || n.fillGeometry.length !== 1)
      return false
    readGeometryBlob(n.fillGeometry[0].commandsBlob, (op, coords) => commands.push([op, ...coords]))
    return isEqual(commands, [[1, x, 0], [2, x, y], [2, 0, y], [2, 0, 0], [2, x, 0], [0]])
  }
  return true
}

export function repeatsFieldGeometry(
  blobs: readonly V[],
  row: R,
  target: N,
  field: 'fillGeometry' | 'strokeGeometry' | 'strokePaddingPath'
) {
  const paths = list(row[field])
  if (paths.length > 1) return false
  for (const v of paths) {
    const item = record(v),
      bytes = blob(blobs, item?.blobIndex)
    if (
      !item ||
      !bytes ||
      !validPath(bytes) ||
      Object.keys(item).some((key) => key !== 'blobIndex' && key !== 'windingRule')
    )
      return false
    if (item.windingRule !== 'ODD' && item.windingRule !== 'NONZERO') return false
    if (field !== 'strokePaddingPath' && !isEqual(target[field][0]?.commandsBlob, bytes))
      return false
  }
  return true
}
