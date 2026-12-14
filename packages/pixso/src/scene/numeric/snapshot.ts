import { isEqual } from 'es-toolkit'

import type { RuntimeMessage as R, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'
import { KAPPA, readGeometryBlob } from '@open-pencil/scene-graph/geometry'

import { plainStyles } from '../assigned-values'
import type { Context } from '../fixed-control'
import { guid, blob, validPath, list, record, type PixsoLayer as L } from '../wire'

export const actual = (ctx: Pick<Context, 'graph' | 'nodeIds'>, l: L) =>
  ctx.graph.getNode(ctx.nodeIds.get(l.id) ?? '')
export const only = (r: R, ...keys: string[]) => Object.keys(r).every((k) => keys.includes(k))
export const size = (n: N) => ({ x: n.width, y: n.height })
export const path = (r: R) => list(record(r.guidPath)?.guids).map(guid).join('/')
export function outline(ctx: Context, v: V | undefined, n: N, r: number, compact = false) {
  const row = record(list(v)[0]),
    bytes = blob(ctx.blobs, row?.blobIndex),
    w = n.width,
    h = n.height,
    k = r * KAPPA
  if (
    !row ||
    list(v).length !== 1 ||
    !only(row, 'blobIndex', 'windingRule') ||
    (row.windingRule !== 'NONZERO' && !(compact && row.windingRule === 'ODD')) ||
    !bytes ||
    !validPath(bytes, true) ||
    n.fillGeometry.length !== 1 ||
    !isEqual(n.fillGeometry[0].commandsBlob, bytes) ||
    n.fillGeometry[0].windingRule !== (row.windingRule === 'ODD' ? 'EVENODD' : 'NONZERO') ||
    Math.min(n.cornerRadius, w / 2, h / 2) !== r
  )
    return false
  const expected = [
    [1, 0, r],
    [4, 0, r - k, r - k, 0, r, 0],
    [2, w - r, 0],
    [4, w - r + k, 0, w, r - k, w, r],
    [2, w, h - r],
    [4, w, h - r + k, w - r + k, h, w - r, h],
    [2, r, h],
    [4, r - k, h, 0, h - r + k, 0, h - r],
    [2, 0, r],
    [0]
  ]
  if (row.windingRule === 'ODD') {
    // Same simple loop; the ODD encoding starts at the top-right tangent.
    expected[0] = [1, w - r, 0]
    const start = expected.slice(1, 3)
    expected.splice(1, 2)
    for (const [i, command] of start.entries()) expected.splice(7 + i, 0, command)
  }
  const got: number[][] = []
  readGeometryBlob(bytes, (op, values) => got.push([op, ...values]))
  return (
    got.length === expected.length &&
    got.every(
      ([code, ...v], i) =>
        code === expected[i][0] &&
        v.length === expected[i].length - 1 &&
        v.every((x, j) => Math.abs(x - expected[i][j + 1]) <= r * 1e-6)
    )
  )
}
export function glyphs(v: V | undefined, n: N) {
  const d = record(v)
  return (
    !!d &&
    !!n.derivedTextGlyphs?.length &&
    list(d.glyphs).length === n.derivedTextGlyphs.length &&
    plainStyles(d, n.text) &&
    (!Object.hasOwn(d, 'characters') || d.characters === n.text) &&
    isEqual(d.layoutSize, size(n))
  )
}
