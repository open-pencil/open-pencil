import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage as R, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'
import { readGeometryBlob } from '@open-pencil/scene-graph/geometry'

import { plainStyles } from '../assigned-values'
import type { Context } from '../fixed-control'
import { record, list, guid, blob, fieldValue, validPath, type PixsoLayer as L } from '../wire'
import { actual, only } from './wire'

const keys = (r: R) => list(record(r.guidPath)?.guids).map(guid).join('/')
export function commands(ctx: Context, v: V | undefined, winding: string) {
  const row = record(list(v)[0]),
    bytes = blob(ctx.blobs, row?.blobIndex)
  if (
    !row ||
    list(v).length !== 1 ||
    row.windingRule !== winding ||
    !only(row, 'windingRule', 'blobIndex') ||
    !bytes ||
    !validPath(bytes, true)
  )
    return undefined
  const out: number[][] = []
  readGeometryBlob(bytes, (op, args) => out.push([op, ...args]))
  return out
}
function iconCache(ctx: Context, item: L, r: R) {
  const path = list(record(r.guidPath)?.guids)
  if (path.length === 1)
    return (
      only(r, 'guidPath', 'fillGeometry') &&
      !!r.fillGeometry &&
      isEqual(r.fillGeometry, item.raw.fillGeometry) &&
      !!commands(ctx, r.fillGeometry, 'NONZERO')
    )
  const cached = list(item.raw.derivedSymbolData)
      .map(record)
      .filter((x) => isEqual(x?.guidPath, { guids: [path[1]] })),
    base = cached[0]
  if (
    !base ||
    cached.length !== 1 ||
    path.length !== 2 ||
    !only(r, 'guidPath', 'fillGeometry', 'strokeGeometry', 'strokePaddingPath') ||
    !isEqual(fieldValue(r, 'strokePaddingPath') ?? [], []) ||
    !isEqual(fieldValue(r, 'strokeGeometry') ?? [], fieldValue(base, 'strokeGeometry') ?? [])
  )
    return false
  const a = commands(ctx, r.fillGeometry, 'ODD'),
    b = commands(ctx, base.fillGeometry, 'ODD')
  return (
    !!a &&
    !!b &&
    a.length === b.length &&
    a.every(
      (row, i) => row.length === b[i].length && row.every((v, j) => Math.abs(v - b[i][j]) <= 1e-7)
    )
  )
}
function lineBaseline(data: R, t: N) {
  const lines = list(data.baselines),
    line = record(lines[0])
  if (
    !line ||
    lines.length !== 1 ||
    line.firstCharacter !== 0 ||
    line.endCharacter !== t.text.length ||
    line.lineHeight !== 24 ||
    typeof line.width !== 'number' ||
    !Number.isFinite(line.width) ||
    line.width <= 0 ||
    (t.layoutGrow === 1 ? Math.ceil(line.width) > t.width : Math.ceil(line.width) !== t.width) ||
    !isEqual(line.position, { x: 0, y: Math.fround(18.08) })
  )
    return undefined
  return line.width
}
function singleLine(data: R, t: N) {
  const width = lineBaseline(data, t)
  if (width === undefined) return false
  if (t.textDecoration === 'NONE') return plainStyles(data, t.text)
  const last = record(list(data.glyphs).at(-1))
  const x = record(last?.position)?.x
  const advance = last?.advance
  if (
    t.textDecoration !== 'UNDERLINE' ||
    typeof x !== 'number' ||
    typeof advance !== 'number' ||
    !plainStyles(omit(data, ['decorations']), t.text)
  )
    return false
  const w = Math.fround(x + advance * t.fontSize),
    y = Math.fround(19.6),
    h = Math.fround(20.4) - y
  return (
    Math.abs(width - w) <= 1 / 64 &&
    isEqual(data.decorations, [{ styleID: 0, rects: [{ x: 0, y, w, h }] }])
  )
}
function iconOverrides(ctx: Context, item: L, source: L, mark: L) {
  const r = item.raw,
    s = record(r.symbolData),
    overrides = list(s?.symbolOverrides),
    paint = record(overrides[1]),
    brush = ctx.layers.get(guid(paint?.inheritFillStyleID) ?? ''),
    definition = brush && actual(ctx, brush),
    size = { x: 20, y: 20 }
  if (
    !s ||
    !only(s, 'symbolID', 'symbolOverrides', 'uniformScaleFactor') ||
    s.uniformScaleFactor !== 1 ||
    r.prototypeInteractions ||
    !isEqual(r.size, size) ||
    !isEqual(source.raw.size, { x: 32, y: 32 }) ||
    !brush ||
    brush.raw.isSoftDeleted ||
    definition?.sharedStyleType !== 'FILL' ||
    !isEqual(overrides, [
      {
        guidPath: { guids: [source.raw.guid] },
        name: r.name,
        size,
        proportionsConstrained: true,
        frameMaskDisabled: false
      },
      { guidPath: { guids: [mark.raw.guid] }, inheritFillStyleID: brush.raw.guid }
    ])
  )
    return false
  return true
}
function scaledIconPlacement(ctx: Context, item: L, mark: L, path: L) {
  const values = list(item.raw.derivedSymbolData)
  const shape = record(values[0])
  const vector = record(values[1])
  const scale = 20 / 32,
    box = record(mark.raw.size),
    transform = record(mark.raw.transform),
    w = box?.x,
    h = box?.y,
    x = transform?.m02,
    y = transform?.m12
  if (
    typeof w !== 'number' ||
    typeof h !== 'number' ||
    typeof x !== 'number' ||
    typeof y !== 'number' ||
    !isEqual(box, path.raw.size) ||
    !isEqual(transform, { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y })
  )
    return false
  const geometry = { x: w * scale, y: h * scale }
  if (values.length !== 2 || !shape || !vector) return false
  return (
    !!commands(ctx, shape.fillGeometry, 'ODD') &&
    isEqual(shape, {
      guidPath: { guids: [mark.raw.guid] },
      size: geometry,
      transform: { m00: 1, m01: 0, m02: x * scale, m10: 0, m11: 1, m12: y * scale },
      fillGeometry: shape.fillGeometry,
      strokeGeometry: []
    }) &&
    isEqual(vector, {
      guidPath: { guids: [path.raw.guid] },
      size: geometry,
      fillGeometry: vector.fillGeometry,
      strokeGeometry: vector.strokeGeometry
    }) &&
    ((isEqual(vector.fillGeometry, []) && isEqual(vector.strokeGeometry, [])) ||
      (!!commands(ctx, vector.fillGeometry, 'ODD') &&
        !!commands(ctx, vector.strokeGeometry, 'ODD')))
  )
}
function cachePaths(ctx: Context, children: L[]) {
  const paths = new Map<string, L>()
  for (const child of children) {
    paths.set(child.id, child)
    if (child.kind === 'TEXT') continue
    const item = ctx.children.get(child.id)?.[0],
      source = item && guid(record(item.raw.symbolData)?.symbolID),
      boolean = source ? ctx.children.get(source)?.[0] : undefined,
      vector = boolean && ctx.children.get(boolean.id)?.[0],
      target = source && ctx.layers.get(source)
    if (
      item?.kind !== 'INSTANCE' ||
      boolean?.kind !== 'BOOLEAN_OPERATION' ||
      vector?.kind !== 'VECTOR' ||
      !target ||
      !iconOverrides(ctx, item, target, boolean) ||
      !scaledIconPlacement(ctx, item, boolean, vector)
    )
      return undefined
    paths.set(item.id, item)
    paths.set(item.id + '/' + boolean.id, item)
    paths.set(item.id + '/' + vector.id, item)
  }
  return paths
}
function textCache(r: R, t: N) {
  const layout = record(r.textData)
  if (
    !layout ||
    !singleLine(layout, t) ||
    !only(r, 'guidPath', 'textData', 'size', 'transform') ||
    !isEqual(r.size, { x: t.width, y: t.height }) ||
    !isEqual(layout.layoutSize, r.size) ||
    !isEqual(r.transform, { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }) ||
    !t.derivedTextGlyphs?.length ||
    t.derivedTextGlyphs.length !== list(layout.glyphs).length ||
    (fieldValue(layout, 'characters') !== undefined && layout.characters !== t.text)
  )
    return undefined
  return layout
}
function completeCache(
  ctx: Context,
  paths: ReadonlyMap<string, L>,
  seen: ReadonlySet<string>,
  rows: V[],
  layer: L
) {
  for (const [path, x] of paths)
    if (
      !seen.has(path) &&
      !(
        rows.length === 1 ||
        (x.kind === 'FRAME' && rows.length === 5) ||
        (path.includes('/') &&
          ctx.layers.get(path.split('/')[1])?.kind === 'VECTOR' &&
          list(layer.raw.derivedSymbolData).length === 5)
      )
    )
      return false
  return true
}
function passiveIcons(ctx: Context, rows: V[]) {
  return (
    rows.length === 1 ||
    (rows.length === 9 &&
      rows.every((v) => {
        const r = record(v),
          path = list(record(r?.guidPath)?.guids)
        return (
          !!r &&
          (!!r.textData ||
            only(r, 'guidPath') ||
            (path.length === 2 && ctx.layers.get(guid(path[1]) ?? '')?.kind === 'VECTOR'))
        )
      }))
  )
}
function iconCacheRow(ctx: Context, x: L, r: R, key: string, passive: boolean) {
  if (
    x.kind === 'FRAME' ||
    (passive && ctx.layers.get(key.split('/').at(-1) ?? '')?.kind !== 'VECTOR')
  )
    return only(r, 'guidPath')
  return iconCache(ctx, x, r)
}
export function cache(ctx: Context, children: L[], layer: L, t: N) {
  const seen = new Set<string>()
  let layout: R | undefined
  const rows = list(layer.raw.derivedSymbolData)
  const passive = passiveIcons(ctx, rows)
  if (![1, 5, 9].includes(rows.length)) return undefined
  const paths = cachePaths(ctx, children)
  if (!paths) return undefined
  for (const val of list(layer.raw.derivedSymbolData)) {
    const r = record(val),
      key = r && keys(r),
      x = key && paths.get(key)
    if (
      !r ||
      !key ||
      !x ||
      seen.has(key) ||
      !isEqual(r.guidPath, { guids: key.split('/').map((k) => ctx.layers.get(k)?.raw.guid) })
    )
      return undefined
    seen.add(key)
    if (x.kind === 'TEXT') {
      layout = textCache(r, t)
      if (!layout) return undefined
    } else if (!iconCacheRow(ctx, x, r, key, passive)) return undefined
  }
  return completeCache(ctx, paths, seen, rows, layer) ? layout : undefined
}
