import { isEqual } from 'es-toolkit'

import type { RuntimeMessage as R } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'

import { plainStyles, type ownValues } from '../assigned-values'
import type { Context } from '../fixed-control'
import { record, list, type PixsoLayer as L } from '../wire'
import { cacheRows, only, paths } from './wire-proof'

export interface IconSource {
  inner: Map<string, R>
  u: string
  v: string
  union: N
  vector: N
}

export function placedChildren(
  ctx: Context,
  n: N,
  children: L[],
  assignments: ReturnType<typeof ownValues>,
  label: string
) {
  const placed = ctx.graph.getChildren(n.id),
    text = placed.at(0),
    icon = placed.at(1),
    error = placed.at(2),
    [t, i, b] = children
  if (
    !assignments ||
    Object.keys(assignments).length !== 1 ||
    text?.type !== 'TEXT' ||
    !text.text ||
    assignments[label] !== text.text ||
    !text.derivedTextGlyphs?.length ||
    t.kind !== 'TEXT' ||
    i.kind !== 'INSTANCE' ||
    b.kind !== 'RECTANGLE' ||
    icon?.type !== 'FRAME' ||
    error?.type !== 'RECTANGLE' ||
    !icon.visible ||
    !text.visible ||
    error.visible ||
    !fillingTitleAndBorder(text, error)
  )
    return undefined
  return { text, icon, error, t, i, b }
}

function fillingTitleAndBorder(text: N, error: N) {
  return (
    text.layoutGrow === 1 &&
    text.textAutoResize === 'NONE' &&
    error.layoutPositioning === 'ABSOLUTE' &&
    error.horizontalConstraint === 'STRETCH' &&
    error.verticalConstraint === 'STRETCH'
  )
}

export type PlacedChildren = NonNullable<ReturnType<typeof placedChildren>>

// The title fills the remaining row; the hidden border only follows the row bounds.
export function placedBounds(ctx: Context, r: R, n: N, { text, icon, error }: PlacedChildren) {
  if (
    text.x !== n.paddingLeft ||
    text.width !== n.width - n.paddingLeft - n.paddingRight - icon.width - n.itemSpacing ||
    icon.x !== text.x + text.width + n.itemSpacing ||
    icon.x + icon.width + n.paddingRight !== n.width ||
    error.width !== Math.round(n.width) ||
    error.height !== n.height ||
    error.x ||
    error.y
  )
    return undefined
  if (!paths(ctx, r, n) || !r.fillGeometry || !r.strokeGeometry) return undefined
  return true
}

export function placementCache(ctx: Context, r: R, placed: PlacedChildren, source: IconSource) {
  const { t, i, b, text, error } = placed
  const { u, v } = source
  const rows = cacheRows(r.derivedSymbolData)
  if (!rows) return undefined
  const label = rows.get(t.id),
    mark = rows.get(i.id),
    outline = rows.get(b.id),
    data = record(label?.textData),
    boolean = rows.get(`${i.id}/${u}`),
    leaf = rows.get(`${i.id}/${v}`)
  if (
    !label ||
    !mark ||
    !outline ||
    !boolean ||
    rows.size !== (leaf ? 5 : 4) ||
    !labelCache(label, data, text) ||
    !only(mark, 'guidPath', 'transform') ||
    !only(outline, 'guidPath', 'size', 'fillGeometry', 'strokeGeometry', 'strokePaddingPath') ||
    !outline.fillGeometry ||
    !outline.strokeGeometry ||
    !paths(ctx, outline, error)
  )
    return undefined
  if (!cachePlacement(placed, label, mark, outline)) return undefined
  return { boolean, leaf }
}

function labelCache(label: R, data: R | undefined, text: N) {
  return (
    !!data &&
    plainStyles(data, text.text) &&
    (!Object.hasOwn(data, 'characters') || data.characters === text.text) &&
    isEqual(data.layoutSize, label.size) &&
    !!list(data.glyphs).length &&
    only(label, 'guidPath', 'textData', 'transform', 'size')
  )
}

function cachePlacement({ text, icon, error }: PlacedChildren, label: R, mark: R, outline: R) {
  const size = (n: N) => ({ x: n.width, y: n.height }),
    transform = (n: N) => ({ m00: 1, m01: 0, m02: n.x, m10: 0, m11: 1, m12: n.y })
  if (
    !isEqual(label.size, size(text)) ||
    !isEqual(outline.size, size(error)) ||
    !isEqual(mark.transform, transform(icon)) ||
    (Object.hasOwn(label, 'transform') && !isEqual(label.transform, transform(text)))
  )
    return undefined
  return true
}

// Any geometry echo must match the imported outline and source placement.
export function iconCache(
  ctx: Context,
  { inner, u, v, union, vector }: IconSource,
  { boolean, leaf }: NonNullable<ReturnType<typeof placementCache>>
) {
  for (const [row, node, key] of [
    [boolean, union, u],
    [leaf, vector, v]
  ] as const) {
    if (!row) continue
    const match = inner.get(key)
    if (!match) return undefined
    if (
      key === u &&
      (!row.fillGeometry ||
        Object.hasOwn(row, 'strokePaddingPath') ||
        Object.hasOwn(row, 'strokeGeometry'))
    )
      return undefined
    if (
      !only(
        row,
        'guidPath',
        'transform',
        'size',
        'fillGeometry',
        'strokeGeometry',
        'strokePaddingPath'
      ) ||
      !paths(ctx, row, node) ||
      (Object.hasOwn(row, 'transform') && !isEqual(row.transform, match.transform)) ||
      (Object.hasOwn(row, 'size') && !isEqual(row.size, match.size)) ||
      !isEqual(row.strokeGeometry, match.strokeGeometry)
    )
      return undefined
  }
  return true
}
