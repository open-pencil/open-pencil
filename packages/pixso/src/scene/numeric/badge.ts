import { isEqual } from 'es-toolkit'

import type { RuntimeMessage as R, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'

import { assignedVariantScope, ownValues } from '../assigned-values'
import type { Context } from '../fixed-control'
import { fieldValue, guid, list, record, type PixsoLayer as L } from '../wire'
import { definitions } from './declarations'
import { glyphs, only, path, size } from './snapshot'

export function rowChildren(ctx: Context, m: N, n: N, master: L) {
  const [title, badge] = ctx.graph.getChildren(m.id),
    [t, hidden] = ctx.graph.getChildren(n.id),
    num = ctx.graph.getChildren(hidden.id).at(0),
    original = ctx.graph.getChildren(badge.id).at(0),
    layers = ctx.children.get(master.id),
    titleLayer = layers?.at(0),
    badgeLayer = layers?.at(1)
  if (
    !titleLayer ||
    !badgeLayer ||
    !original ||
    !num ||
    badge.childIds.length !== 1 ||
    hidden.childIds.length !== 1 ||
    t.type !== 'TEXT' ||
    t.childIds.length ||
    num.type !== 'TEXT' ||
    num.childIds.length ||
    hidden.type !== 'FRAME' ||
    !t.visible ||
    !num.visible ||
    hidden.visible
  )
    return undefined
  return { title, badge, t, hidden, num, original, titleLayer, badgeLayer }
}

export type RowChildren = NonNullable<ReturnType<typeof rowChildren>>

function badgeBounds(m: N, title: N, badge: N, original: N) {
  if (
    original.x !== badge.paddingLeft ||
    original.y !== badge.paddingTop ||
    badge.x !== title.x + title.width + m.itemSpacing ||
    badge.y !== m.paddingTop ||
    badge.x + badge.width + m.paddingRight !== m.width
  )
    return false
  return true
}

// Resolve the exact inner symbol and admit only its root and numeric face overrides.
function badgeOverrides(badge: N, badgeLayer: L, nested: L, source: L) {
  const innerSymbol = record(badgeLayer.raw.symbolData),
    innerOverrides = list(innerSymbol?.symbolOverrides),
    [badgeRoot, badgeText] = innerOverrides.map(record)
  const caches = list(badgeLayer.raw.derivedSymbolData),
    position = record(caches[0])
  if (
    !innerSymbol ||
    !only(innerSymbol, 'symbolID', 'symbolOverrides', 'uniformScaleFactor') ||
    (fieldValue(innerSymbol, 'uniformScaleFactor') ?? 1) !== 1 ||
    innerOverrides.length !== 2 ||
    !badgeRoot ||
    !badgeText ||
    path(badgeRoot) !== nested.id ||
    path(badgeText) !== source.id ||
    !only(badgeRoot, 'guidPath', 'name', 'size', 'minSize') ||
    badgeRoot.name !== badge.name ||
    !isEqual(badgeRoot.size, size(badge)) ||
    !isEqual(badgeRoot.minSize, badgeLayer.raw.minSize) ||
    !only(badgeText, 'guidPath', 'inheritTextStyleID', 'textUserLayoutVersion') ||
    !isEqual(badgeText.inheritTextStyleID, source.raw.inheritTextStyleID) ||
    (Object.hasOwn(badgeText, 'textUserLayoutVersion') &&
      (badgeText.textUserLayoutVersion !== 4 || source.raw.textUserLayoutVersion !== 3))
  )
    return undefined
  return { caches, position }
}

function badgePosition(
  m: N,
  title: N,
  badge: N,
  original: N,
  sourceId: string,
  caches: V[],
  position: R | undefined
) {
  if (
    caches.length !== 1 ||
    !position ||
    path(position) !== sourceId ||
    !only(position, 'guidPath', 'transform', 'size', 'textData') ||
    !isEqual(position.size, size(original)) ||
    !badgeBounds(m, title, badge, original) ||
    !isEqual(position.transform, {
      m00: 1,
      m01: 0,
      m02: original.x,
      m10: 0,
      m11: 1,
      m12: original.y
    }) ||
    !glyphs(position.textData, original)
  )
    return undefined
  return position
}

function sameTitleFace(title: N, titleLayer: L, source: L) {
  if (
    titleLayer.raw.autoRename === false ||
    !title.autoRename ||
    title.name !== title.text ||
    !isEqual(source.raw.fontName, titleLayer.raw.fontName)
  )
    return undefined
  return true
}

function numericLiteral(set: L, nested: L, source: L, badgeLayer: L, num: N) {
  const inner = definitions(set),
    local = inner && assignedVariantScope(nested, inner.defs),
    bound = local && ownValues(badgeLayer.raw, local),
    reference = record(list(source.raw.componentPropRef)[0]),
    def = local?.get(guid(reference?.defID) ?? '')
  if (
    !inner ||
    inner.swaps.size ||
    inner.defs.size !== 1 ||
    !bound ||
    !def ||
    def.type !== 'TEXT' ||
    reference?.componentPropNodeField !== 'TEXT_DATA' ||
    reference.isDeleted ||
    reference.zombieFallbackName ||
    !only(reference, 'defID', 'componentPropNodeField', 'isDeleted', 'zombieFallbackName') ||
    list(source.raw.componentPropRef).length !== 1 ||
    bound[def.id] !== num.text ||
    !/^\d+$/.test(num.text)
  )
    return undefined
  return true
}

function badgeTemplate(ctx: Context, badgeLayer: L) {
  const nested = ctx.layers.get(guid(record(badgeLayer.raw.symbolData)?.symbolID) ?? ''),
    set = ctx.layers.get(nested?.parent ?? ''),
    source = nested && ctx.children.get(nested.id)?.[0]
  if (
    !nested ||
    !set ||
    !source ||
    nested.kind !== 'SYMBOL' ||
    source.kind !== 'TEXT' ||
    ctx.children.get(nested.id)?.length !== 1 ||
    source.raw.fontVariantNumericFigure !== 'LINING' ||
    source.raw.fontVariantNumericSpacing !== 'TABULAR' ||
    badgeLayer.raw.prototypeInteractions ||
    source.raw.prototypeInteractions
  )
    return undefined
  return { nested, set, source }
}

export function badgeSource(ctx: Context, m: N, rows: RowChildren) {
  const { badge, badgeLayer, title, titleLayer, original, num } = rows
  const template = badgeTemplate(ctx, badgeLayer)
  if (!template) return undefined
  const { nested, set, source } = template
  const saved = badgeOverrides(badge, badgeLayer, nested, source)
  if (!saved) return undefined
  const position = badgePosition(m, title, badge, original, source.id, saved.caches, saved.position)
  if (
    !position ||
    !sameTitleFace(title, titleLayer, source) ||
    !numericLiteral(set, nested, source, badgeLayer, num)
  )
    return undefined
  return { source, position }
}
