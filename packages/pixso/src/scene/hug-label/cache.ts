import { isEqual } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'

import { plainStyles } from '../assigned-values'
import { redundantCapsule } from '../capsule'
import { blob, fieldValue, guid, list, record, validPath, type PixsoLayer as Layer } from '../wire'
import { only, type Context, type Scope } from './wire'

export function geometry(raw: RuntimeMessage, ctx: Context) {
  for (const k of ['fillGeometry', 'strokeGeometry', 'strokePaddingPath']) {
    if (!(k in raw)) continue
    if (!Array.isArray(raw[k])) return false
    for (const shape of list(raw[k])) {
      const v = record(shape),
        bytes = blob(ctx.blobs, v?.blobIndex)
      if (
        !v ||
        !only(v, ['blobIndex', 'windingRule']) ||
        (v.windingRule !== 'ODD' && v.windingRule !== 'NONZERO') ||
        !bytes ||
        !validPath(bytes)
      )
        return false
    }
  }
  return true
}
// Root caches may repeat the placed outline in compact and expanded form.
// Compare both to the same explicit rrect, never to the master at another width.
export function matchesRootCache(
  raw: RuntimeMessage,
  row: RuntimeMessage,
  blobs: readonly RuntimeValue[]
) {
  if (
    !only(row, ['guidPath', 'fillGeometry', 'strokeGeometry']) ||
    !row.fillGeometry ||
    !isEqual(record(row.guidPath)?.guids, [record(raw.symbolData)?.symbolID])
  )
    return false
  if (
    fieldValue(row, 'strokeGeometry') !== undefined &&
    !isEqual(row.strokeGeometry, raw.strokeGeometry)
  )
    return false
  if (isEqual(row.fillGeometry, raw.fillGeometry)) return true
  const radius = raw.rectangleTopLeftCornerRadius
  if (
    raw.rectangleCornerRadiiIndependent !== true ||
    typeof radius !== 'number' ||
    raw.cornerSmoothing ||
    raw.vectorData ||
    [
      raw.rectangleTopRightCornerRadius,
      raw.rectangleBottomLeftCornerRadius,
      raw.rectangleBottomRightCornerRadius
    ].some((x) => x !== radius)
  )
    return false
  const box = { size: raw.size, cornerRadius: radius }
  return redundantCapsule(box, raw.fillGeometry, row.fillGeometry, blobs)
}

// Compare each nested cache with the icon occurrence at this precise path.
// A scaled glyph's source component uses a different coordinate space.
function repeatsIcon(ctx: Context, icon: Layer, row: RuntimeMessage) {
  const path = list(record(row.guidPath)?.guids)
  if (!isEqual(path[0], icon.raw.guid) || !geometry(row, ctx)) return false
  if (path.length === 1) return only(row, ['guidPath'])
  const inherited = list(icon.raw.derivedSymbolData)
    .map(record)
    .filter((x) => isEqual(x?.guidPath, { guids: [path[1]] }))
  const base = inherited[0]
  if (
    !base ||
    inherited.length !== 1 ||
    path.length !== 2 ||
    !only(row, [
      'guidPath',
      'size',
      'transform',
      'fillGeometry',
      'strokeGeometry',
      'strokePaddingPath'
    ])
  )
    return false
  return Object.entries(row).every(
    ([key, v]) =>
      key === 'guidPath' ||
      isEqual(v, base[key]) ||
      (key === 'strokePaddingPath' && fieldValue(base, key) === undefined && isEqual(v, []))
  )
}
type CachePath = 'text' | 'box' | 'icon' | 'side'

function cachePaths(ctx: Context, variant: Scope) {
  const paths = new Map<string, CachePath>()
  variant.items.forEach((item, i) => {
    paths.set(variant.wrappers[i].id, i === 1 ? 'box' : 'side')
    paths.set(item.id, i === 1 ? 'text' : 'icon')
    if (i === 1) return
    const m = guid(record(item.raw.symbolData)?.symbolID),
      kids = ctx.children.get(m ?? '')
    if (kids?.length !== 1 || kids[0].kind !== 'BOOLEAN_OPERATION') return
    const ops = ctx.children.get(kids[0].id)
    if (ops?.length !== 1 || ops[0].kind !== 'VECTOR') return
    for (const x of [kids[0], ops[0]]) paths.set(item.id + '/' + x.id, 'icon')
  })
  return paths
}
function textCache(row: RuntimeMessage, text: SceneNode) {
  const data = record(row.textData)
  if (
    !data ||
    !only(row, ['guidPath', 'size', 'textData']) ||
    !plainStyles(data, text.text) ||
    (fieldValue(data, 'characters') !== undefined && data.characters !== text.text) ||
    !isEqual(data.layoutSize, { x: text.width, y: text.height }) ||
    !isEqual(row.size, data.layoutSize) ||
    !text.derivedTextGlyphs?.length ||
    text.derivedTextGlyphs.length !== list(data.glyphs).length
  )
    return false
  return true
}
function wrapperCache(row: RuntimeMessage, variant: Scope, wrapper: SceneNode) {
  if (
    !only(row, ['guidPath', 'size', 'transform']) ||
    !isEqual(row.size, { x: wrapper.width, y: wrapper.height }) ||
    (!(
      variant.leading &&
      fieldValue(row, 'transform') === undefined &&
      isEqual(record(variant.wrappers[1].raw.transform), {
        m00: 1,
        m01: 0,
        m02: wrapper.x,
        m10: 0,
        m11: 1,
        m12: wrapper.y
      })
    ) &&
      !isEqual(row.transform, {
        m00: 1,
        m01: 0,
        m02: wrapper.x,
        m10: 0,
        m11: 1,
        m12: wrapper.y
      }))
  )
    return false
  return true
}
function cacheAddress(
  ctx: Context,
  val: RuntimeValue,
  paths: ReadonlyMap<string, CachePath>,
  root: string | undefined,
  seen: ReadonlySet<string>
) {
  const row = record(val),
    path = record(row?.guidPath),
    p = list(path?.guids),
    id = p.map(guid).join('/'),
    type = id === root ? 'self' : paths.get(id)
  if (
    !type ||
    !row ||
    !path ||
    !only(path, ['guids']) ||
    p.some((x) => !isEqual(ctx.layers.get(guid(x) ?? '')?.raw.guid, x)) ||
    seen.has(id)
  )
    return undefined
  return { row, id, type }
}
export function caches(
  ctx: Context,
  variant: Scope,
  n: Layer,
  text: SceneNode,
  wrapper: SceneNode
) {
  const paths = cachePaths(ctx, variant)
  if (paths.size !== (variant.leading ? 5 : 10)) return false
  const root = guid(record(n.raw.symbolData)?.symbolID)
  const seen = new Set<string>()
  for (const val of list(n.raw.derivedSymbolData)) {
    const address = cacheAddress(ctx, val, paths, root, seen)
    if (!address) return false
    const { row, id, type } = address
    seen.add(id)
    if (type === 'self') {
      if (!matchesRootCache(n.raw, row, ctx.blobs)) return false
    } else if (type === 'text') {
      if (!textCache(row, text)) return false
    } else if (type === 'box') {
      if (!wrapperCache(row, variant, wrapper)) return false
    } else if (type === 'side') {
      if (!only(row, ['guidPath'])) return false
    } else if (variant.leading) {
      if (!repeatsIcon(ctx, variant.items[0], row)) return false
    } else if (
      !only(row, ['guidPath', 'fillGeometry', 'strokeGeometry', 'strokePaddingPath']) ||
      !geometry(row, ctx)
    )
      return false
  }
  return seen.has(variant.items[1].id) && seen.has(variant.wrappers[1].id)
}
