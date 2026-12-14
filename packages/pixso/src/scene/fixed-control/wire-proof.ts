import { isEqual } from 'es-toolkit'

import type { RuntimeMessage as R, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'

import type { Context } from '../fixed-control'
import { record, list, guid, blob, validPath, type PixsoLayer as L } from '../wire'

export type Edits = Map<string, Partial<N>>
export const actual = (ctx: Context, l: L) => ctx.graph.getNode(ctx.nodeIds.get(l.id) ?? '')
export const only = (r: R, ...keys: string[]) => Object.keys(r).every((k) => keys.includes(k))
export const path = (r: R) => list(record(r.guidPath)?.guids).map(guid).join('/')
export function cacheRows(value: V | undefined) {
  const rows = new Map<string, R>()
  for (const entry of list(value)) {
    const row = record(entry)
    if (!row || rows.has(path(row))) return undefined
    rows.set(path(row), row)
  }
  return rows
}

export function paths(ctx: Context, r: R, n: N) {
  for (const k of ['fillGeometry', 'strokeGeometry', 'strokePaddingPath'] as const) {
    if (!Object.hasOwn(r, k)) continue
    const entries = list(r[k]),
      row = record(entries[0]),
      bytes = blob(ctx.blobs, row?.blobIndex)
    if (k === 'strokePaddingPath' && isEqual(r[k], [])) continue
    if (
      entries.length !== 1 ||
      !row ||
      !only(row, 'blobIndex', 'windingRule') ||
      !bytes ||
      !validPath(bytes, true) ||
      (row.windingRule !== 'NONZERO' && row.windingRule !== 'ODD')
    )
      return false
    if (
      k !== 'strokePaddingPath' &&
      !isEqual(n[k], [
        { commandsBlob: bytes, windingRule: row.windingRule === 'ODD' ? 'EVENODD' : 'NONZERO' }
      ])
    )
      return false
  }
  return true
}
