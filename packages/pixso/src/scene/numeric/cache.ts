import { isEqual } from 'es-toolkit'

import type { RuntimeMessage as R } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'

import type { Context } from '../fixed-control'
import { list, record } from '../wire'
import type { RowChildren, badgeSource } from './badge'
import { glyphs, only, outline, path, size } from './snapshot'

type BadgeSource = NonNullable<ReturnType<typeof badgeSource>>
interface CachedRows {
  line?: R
  mark?: R
  value?: R
}

function sharedBaselines(line: R | undefined, t: N) {
  const baselines = list(record(line?.textData)?.baselines).map(record)
  let next = 0
  if (baselines.length !== t.height / 20) return undefined
  for (const [j, l] of baselines.entries()) {
    const p = record(l?.position)
    if (
      !l ||
      l.firstCharacter !== next ||
      typeof l.endCharacter !== 'number' ||
      l.endCharacter <= next ||
      p?.x !== 0 ||
      p.y !== Math.fround(16.08 + j * 20)
    )
      return undefined
    next = l.endCharacter
  }
  if (next !== t.text.length) return undefined
  return true
}

function numericGlyphs(
  r: R,
  c: R,
  { line, value }: CachedRows,
  { original, num }: RowChildren,
  { source, position }: BadgeSource,
  shared: boolean
) {
  const count = list(r.derivedSymbolData).length
  if (count !== 2 && count !== 3) return undefined
  if (count === 3 && (!value || path(value) !== path(c) || !only(value, 'guidPath', 'textData')))
    return undefined
  if (value?.textData !== undefined) {
    if (!glyphs(value.textData, num)) return undefined
  } else if (
    !shared ||
    record(source.raw.fontName)?.postscript !== 'GolosText-Regular' ||
    !glyphs(position.textData, num) ||
    !isEqual(original.derivedTextGlyphs, num.derivedTextGlyphs) ||
    !isEqual(record(position.textData)?.fontMetaData, record(line?.textData)?.fontMetaData)
  )
    return undefined
  return true
}

function outerRows(
  ctx: Context,
  { line, mark }: CachedRows,
  { titleLayer, badgeLayer, t, hidden }: RowChildren,
  shared: boolean,
  tombstone: boolean
) {
  if (
    !line ||
    !mark ||
    path(line) !== titleLayer.id ||
    path(mark) !== badgeLayer.id ||
    !only(line, 'guidPath', 'size', 'textData', ...(shared ? ['transform'] : [])) ||
    (shared &&
      (!tombstone || Object.hasOwn(line, 'transform')) &&
      !isEqual(line.transform, { m00: 1, m01: 0, m02: t.x, m10: 0, m11: 1, m12: t.y })) ||
    !isEqual(line.size, size(t)) ||
    !only(mark, 'guidPath', 'fillGeometry') ||
    !glyphs(line.textData, t) ||
    !outline(ctx, mark.fillGeometry, hidden, 10)
  )
    return undefined
  return true
}

export function matchingCache(
  ctx: Context,
  r: R,
  c: R,
  cache: CachedRows,
  rows: RowChildren,
  badge: BadgeSource,
  shared: boolean,
  tombstone: boolean
) {
  if (shared && !sharedBaselines(cache.line, rows.t)) return false
  if (!numericGlyphs(r, c, cache, rows, badge, shared)) return false
  return outerRows(ctx, cache, rows, shared, tombstone)
}
