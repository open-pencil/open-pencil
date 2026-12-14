// Fixed navigation row with a filling title and a hidden numeric preview. The badge
// is not a swap: only its visibility is a property of the containing component.
import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage as R, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'
import { KAPPA, readGeometryBlob } from '@open-pencil/scene-graph/geometry'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import * as instanceOverrides from '@open-pencil/scene-graph/instances/overrides'

import {
  assignedDefinitions,
  assignedVariantScope,
  ownValues,
  neutralData,
  plainStyles
} from './assigned-values'
import { deletedClicks } from './deleted-click'
import type { Context as BaseContext } from './fixed-control'
import type { PixsoVariables } from './variables'
type Context = BaseContext & { variables: PixsoVariables; witnessed: (n: N) => boolean }
import { guid, blob, validPath, list, record, type PixsoLayer as L } from './wire'
const actual = (ctx: Pick<Context, 'graph' | 'nodeIds'>, l: L) =>
  ctx.graph.getNode(ctx.nodeIds.get(l.id) ?? '')
const only = (r: R, ...keys: string[]) => Object.keys(r).every((k) => keys.includes(k))
const size = (n: N) => ({ x: n.width, y: n.height })
const path = (r: R) => list(record(r.guidPath)?.guids).map(guid).join('/')
const metrics: (keyof N)[] = [
  'fontFamily',
  'fontStyle',
  'fontWeight',
  'italic',
  'textStyleId',
  'fontSize',
  'letterSpacing',
  'lineHeight'
]
const ignored: (keyof N)[] = [
  'id',
  'childIds',
  'parentId',
  'source',
  'instanceOverrides',
  'derivedLayout',
  'componentPropertyReferences'
]
function definitions(owner: L) {
  const declarations = list(owner.raw.componentPropDef),
    keys = new Set<string>(),
    swaps = new Map<string, string>()
  for (const row of declarations) {
    const r = record(row),
      id = guid(r?.id)
    if (!id || !r || keys.has(id) || r.isDeleted) return
    keys.add(id)
    if (r.type === 'VARIANT') {
      if (
        r.initialValue !== undefined ||
        !isEqual(r.preferredValues, {}) ||
        !isEqual(r.varValue, {
          value: { textValue: '' },
          dataType: 'STRING',
          resolvedDataType: 'STRING'
        })
      )
        return
    } else if (r.type === 'INSTANCE_SWAP') {
      const target = record(r.initialValue)?.guidValue,
        k = guid(target)
      if (
        !k ||
        !isEqual(r.varValue, {
          value: { symbolIdValue: { guid: target } },
          dataType: 'SYMBOL_ID',
          resolvedDataType: 'SYMBOL_ID'
        })
      )
        return
      swaps.set(id, k)
    } else if (!['TEXT', 'BOOL'].includes(String(r.type))) return
  }
  const defs = assignedDefinitions({
    ...owner,
    raw: {
      ...owner.raw,
      componentPropDef: declarations.filter((x) =>
        ['TEXT', 'BOOL'].includes(String(record(x)?.type))
      )
    }
  })
  if (!defs) return
  return { defs, swaps, keys }
}
function declarations(ctx: Context, set: L) {
  const n = actual(ctx, set),
    schema = definitions(set),
    variants = ctx.children.get(set.id)
  if (
    !n ||
    n.type !== 'COMPONENT_SET' ||
    n.componentPropertyDefinitions.length ||
    !schema ||
    schema.swaps.size !== 2 ||
    schema.defs.size !== 2 ||
    !variants?.length ||
    variants.length !== n.childIds.length
  )
    return
  const { defs, keys, swaps } = schema,
    refs = new Map<string, N['componentPropertyReferences']>(),
    scopes = new Map<string, NonNullable<ReturnType<typeof assignedVariantScope>>>()
  for (const v of variants) {
    const m = actual(ctx, v),
      aliases = list(v.raw.componentPropDef),
      children = ctx.children.get(v.id)
    if (
      m?.type !== 'COMPONENT' ||
      m.parentId !== n.id ||
      m.componentPropertyDefinitions.length ||
      v.raw.componentPropRef ||
      v.raw.componentPropAssignment ||
      aliases.length !== 4 ||
      !children ||
      children.length !== m.childIds.length
    )
      return
    const local = new Set<string>(),
      parents = new Set<string>(),
      icons = new Map<string, string>()
    for (const raw of aliases) {
      const r = record(raw),
        id = guid(r?.id),
        parent = guid(r?.parentPropDefId)
      if (
        !r ||
        !id ||
        !parent ||
        keys.has(id) ||
        local.has(id) ||
        parents.has(parent) ||
        r.isDeleted ||
        !only(r, 'id', 'parentPropDefId', 'isDeleted')
      )
        return
      local.add(id)
      parents.add(parent)
      const swap = swaps.get(parent)
      if (swap) icons.set(id, swap)
      else if (!defs.has(parent)) return
    }
    const scope = assignedVariantScope(
      {
        ...v,
        raw: {
          ...v.raw,
          componentPropDef: aliases.filter((x) => defs.has(guid(record(x)?.parentPropDefId) ?? ''))
        }
      },
      defs
    )
    if (!scope) return
    const used = new Set<string>()
    for (const child of children) {
      const c = actual(ctx, child),
        rows = list(child.raw.componentPropRef),
        r = record(rows[0]),
        id = guid(r?.defID)
      if (!c || c.parentId !== m.id || c.componentPropertyReferences.length) return
      if (!rows.length && ['FRAME', 'RECTANGLE'].includes(child.kind)) {
        const inspect = [...(ctx.children.get(child.id) ?? [])]
        for (const sub of inspect) {
          if (list(sub.raw.componentPropRef).length) return
          for (const item of ctx.children.get(sub.id) ?? []) inspect.push(item)
        }
        continue
      }
      if (
        !r ||
        !id ||
        rows.length !== 1 ||
        r.isDeleted ||
        r.zombieFallbackName ||
        !only(r, 'defID', 'componentPropNodeField', 'isDeleted', 'zombieFallbackName')
      )
        return
      if (icons.has(id)) {
        if (
          child.kind !== 'INSTANCE' ||
          guid(record(child.raw.symbolData)?.symbolID) !== icons.get(id) ||
          r.componentPropNodeField !== 'OVERRIDDEN_SYMBOL_ID'
        )
          return
        continue
      }
      const def = scope.get(id)
      if (!def || used.has(id)) return
      used.add(id)
      if (def.type === 'TEXT') {
        if (
          c.type !== 'TEXT' ||
          r.componentPropNodeField !== 'TEXT_DATA' ||
          c.text !== def.defaultValue ||
          child.raw.componentPropAssignment
        )
          return
        refs.set(c.id, [{ field: 'TEXT', propertyId: def.id }])
      } else {
        if (
          def.type !== 'BOOLEAN' ||
          child.kind !== 'INSTANCE' ||
          c.type !== 'FRAME' ||
          r.componentPropNodeField !== 'VISIBLE' ||
          String(c.visible) !== def.defaultValue ||
          !c.visible
        )
          return
        refs.set(c.id, [{ field: 'VISIBLE', propertyId: def.id }])
      }
    }
    if (
      used.size !== 2 &&
      !(children.length === 1 && children[0].kind === 'RECTANGLE' && used.size === 0)
    )
      return
    scopes.set(v.id, scope)
  }
  return { n, defs, refs, scopes }
}
function outline(ctx: Context, v: V | undefined, n: N, r: number, compact = false) {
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
export function sharedFace(
  ctx: Pick<Context, 'layers' | 'graph' | 'nodeIds'>,
  override: R,
  source: L,
  copy: N,
  layout: V | undefined
) {
  const key = guid(override.inheritTextStyleID),
    layer = key ? ctx.layers.get(key) : undefined,
    target = layer && actual(ctx, layer)
  if (
    !layer ||
    !target ||
    target.sharedStyleType !== 'TEXT' ||
    !target.source.id ||
    target.source.id !== copy.textStyleId ||
    layer.raw.isSoftDeleted ||
    layer.raw.variableConsumptionMap ||
    layer.raw.isOverrideOverTextStyle ||
    !isEqual(layer.raw.guid, override.inheritTextStyleID) ||
    isEqual(source.raw.inheritTextStyleID, override.inheritTextStyleID)
  )
    return
  const font = record(layer.raw.fontName),
    meta = list(record(layer.raw.textData)?.fontMetaData)
  if (
    !font ||
    font.postscript !== 'GolosText-Regular' ||
    !isEqual(font, source.raw.fontName) ||
    meta.length !== 1 ||
    !isEqual(record(layout)?.fontMetaData, meta) ||
    !isEqual(layer.raw.letterSpacing, override.letterSpacing) ||
    !isEqual(layer.raw.lineHeight, override.lineHeight) ||
    target.fontSize !== override.fontSize ||
    target.fontFamily !== copy.fontFamily ||
    target.fontStyle !== copy.fontStyle ||
    target.fontWeight !== copy.fontWeight ||
    target.italic !== copy.italic
  )
    return
  return target
}
function face(
  override: R,
  source: L,
  copy: N,
  numeric: boolean,
  style?: N,
  repeatedVersion = false
) {
  const authored = source.authoredText
  if (!authored || authored.variableConsumptionMap || authored.variableModeBySetMap) return false
  for (const key of [
    'fontName',
    'fontSize',
    'letterSpacing',
    'lineHeight',
    'fontVariantNumericFigure',
    'fontVariantNumericSpacing'
  ]) {
    if (authored[key] !== undefined && !isEqual(authored[key], source.raw[key])) return false
  }
  const extra = numeric
    ? { fontVariantNumericFigure: 'LINING', fontVariantNumericSpacing: 'TABULAR' }
    : {}
  const common = {
    guidPath: override.guidPath,
    fontName: { family: 'Golos Text', style: 'Regular', postscript: '' },
    fontSize: numeric ? 14 : 16,
    fontVersion: '',
    letterSpacing: { value: 0, units: 'PERCENT' },
    lineHeight: { value: 20, units: 'PIXELS' },
    inheritTextStyleID: style
      ? override.inheritTextStyleID
      : { sessionID: 4294967295, localID: 4294967295 },
    ...extra
  }
  const sparse = {
    ...common,
    textTracking: 0,
    fontVariations: [],
    variableConsumptionMap: { entries: [] },
    ...(numeric || repeatedVersion ? { textUserLayoutVersion: 5 } : {})
  }
  if (
    !isEqual(override, common) &&
    !(
      isEqual(override, sparse) &&
      source.raw.textTracking === 0 &&
      isEqual(source.raw.fontVariations, []) &&
      source.raw.textUserLayoutVersion === (numeric ? 3 : 5)
    )
  )
    return false
  return (
    copy.textStyleId === (style?.source.id ?? null) &&
    copy.fontFamily === (style ? 'Golos' : 'Golos Text') &&
    copy.fontStyle === (style ? 'Text Regular' : 'Regular') &&
    copy.fontSize === common.fontSize &&
    copy.fontWeight === 400 &&
    !copy.italic &&
    isEqual(copy.letterSpacing, { value: 0, unit: 'PERCENT' }) &&
    isEqual(copy.lineHeight, { value: 20, unit: 'PIXELS' }) &&
    isEqual(
      copy.fontFeatures,
      numeric
        ? [
            { tag: 'LNUM', enabled: true },
            { tag: 'TNUM', enabled: true }
          ]
        : []
    )
  )
}
function glyphs(v: V | undefined, n: N) {
  const d = record(v)
  return (
    !!d &&
    !!n.derivedTextGlyphs?.length &&
    list(d.glyphs).length === n.derivedTextGlyphs.length &&
    plainStyles(d, n.text) &&
    (d.characters === undefined || d.characters === n.text) &&
    isEqual(d.layoutSize, size(n))
  )
}
const neutral = [
  'guid',
  'parentIndex',
  'phase',
  'type',
  'name',
  'size',
  'transform',
  'visible',
  'fillGeometry',
  'stackCounterSizing',
  'symbolData',
  'derivedSymbolData',
  'componentPropAssignment',
  'componentPropDef',
  'overlayPositionType',
  'isSymbolPublishable',
  'sharedSymbolVersion',
  'componentKey',
  'overrideKey',
  'publishID',
  'userFacingVersion',
  'sourceLibraryKey',
  'derivedSymbolDataLayoutVersion',
  'editInfo'
]
function assignedToken(
  ctx: Context,
  r: R,
  scope: NonNullable<ReturnType<typeof assignedVariantScope>>,
  t: N
) {
  const rows = list(r.componentPropAssignment),
    [text, flag] = rows.map(record)
  if (
    rows.length !== 2 ||
    !text ||
    !flag ||
    r.componentPropAssignments ||
    text.isDeleted ||
    !only(text, 'defID', 'value', 'varValue', 'isDeleted')
  )
    return
  const def = scope.get(guid(text.defID) ?? ''),
    data = record(text.varValue),
    blank = record(record(text.value)?.textValue)
  if (
    def?.type !== 'TEXT' ||
    !blank ||
    blank.characters !== '' ||
    !isEqual(text.value, { textValue: blank }) ||
    !plainStyles(blank, '') ||
    !neutralData(blank, { x: 0, y: 0 })
  )
    return
  const asset = record(record(record(data?.value)?.alias)?.assetRef),
    key = asset?.key,
    version = asset?.version
  if (
    typeof key !== 'string' ||
    !key ||
    typeof version !== 'string' ||
    !version ||
    !isEqual(data, {
      dataType: 'ALIAS',
      resolvedDataType: 'TEXT_DATA',
      value: { alias: { assetRef: { key, version } } }
    })
  )
    return
  const token = ctx.variables.singleString(key, version),
    literal = ownValues({ componentPropAssignment: [flag] }, scope)
  if (
    !token ||
    !literal ||
    !ctx.witnessed(t) ||
    token.text !== t.text ||
    ctx.graph.resolveStringVariableForNode(t.id, token.variableId) !== t.text ||
    t.boundVariables.text
  )
    return
  return {
    id: def.id,
    variableId: token.variableId,
    assetRef: { key, version },
    assignments: { ...literal, [def.id]: '' }
  }
}
function plan(
  ctx: Context,
  scope: NonNullable<ReturnType<typeof declarations>>,
  master: L,
  layer: L,
  n: N,
  numericAxes: readonly string[]
) {
  const m = actual(ctx, master),
    r = layer.raw,
    alias = scope.scopes.get(master.id),
    symbol = record(r.symbolData),
    [a, b, c] = list(symbol?.symbolOverrides).map(record)
  if (
    !m ||
    m.type !== 'COMPONENT' ||
    !alias ||
    m.childIds.length !== 2 ||
    n.childIds.length !== 2 ||
    !symbol ||
    !only(symbol, 'symbolID', 'uniformScaleFactor', 'symbolOverrides') ||
    (symbol.uniformScaleFactor ?? 1) !== 1 ||
    list(symbol.symbolOverrides).length !== 3 ||
    !a ||
    !b ||
    !c
  )
    return undefined
  const stretch = r.stackChildCounterSizing === 'RESIZE_TO_FIT',
    neutralKeys = stretch ? [...neutral, 'stackChildCounterSizing'] : neutral
  // A compact record can omit the paint snapshot; only the full root style proof below
  // can establish that this omission has the same meaning as the master's snapshot.
  const missingFill =
    stretch &&
    r.fillPaints === undefined &&
    Array.isArray(master.raw.fillPaints) &&
    isEqual(a.fillPaints, []) &&
    a.prototypeInteractions !== undefined
  const comparable = missingFill ? { ...r, fillPaints: master.raw.fillPaints } : r
  if (
    ctx.replacedPaints.has(layer.id) ||
    ctx.replacedPaints.has(master.id) ||
    !isEqual(omit(comparable, neutralKeys), omit(master.raw, neutralKeys)) ||
    r.componentPropDef ||
    r.overrideKey ||
    master.raw.prototypeInteractions ||
    (r.derivedSymbolDataLayoutVersion ?? 3) !== 3
  )
    return undefined
  const [title, badge] = ctx.graph.getChildren(m.id),
    [t, hidden] = ctx.graph.getChildren(n.id),
    [num] = ctx.graph.getChildren(hidden.id),
    [original] = ctx.graph.getChildren(badge.id),
    [titleLayer, badgeLayer] = ctx.children.get(master.id) ?? []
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
  const innerSymbol = record(badgeLayer.raw.symbolData),
    innerOverrides = list(innerSymbol?.symbolOverrides),
    [badgeRoot, badgeText] = innerOverrides.map(record)
  const caches = list(badgeLayer.raw.derivedSymbolData),
    position = record(caches[0])
  if (
    !innerSymbol ||
    !only(innerSymbol, 'symbolID', 'symbolOverrides', 'uniformScaleFactor') ||
    (innerSymbol.uniformScaleFactor ?? 1) !== 1 ||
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
    (badgeText.textUserLayoutVersion !== undefined &&
      (badgeText.textUserLayoutVersion !== 4 || source.raw.textUserLayoutVersion !== 3)) ||
    caches.length !== 1 ||
    !position ||
    path(position) !== source.id ||
    !only(position, 'guidPath', 'transform', 'size', 'textData') ||
    !isEqual(position.size, size(original)) ||
    original.x !== badge.paddingLeft ||
    original.y !== badge.paddingTop ||
    badge.x !== title.x + title.width + m.itemSpacing ||
    badge.y !== m.paddingTop ||
    badge.x + badge.width + m.paddingRight !== m.width ||
    !isEqual(position.transform, {
      m00: 1,
      m01: 0,
      m02: original.x,
      m10: 0,
      m11: 1,
      m12: original.y
    }) ||
    !glyphs(position.textData, original) ||
    titleLayer.raw.autoRename === false ||
    !title.autoRename ||
    title.name !== title.text ||
    !isEqual(source.raw.fontName, titleLayer.raw.fontName)
  )
    return undefined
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
    return
  const token = stretch ? assignedToken(ctx, r, alias, t) : undefined,
    parent = n.parentId ? ctx.graph.getNode(n.parentId) : undefined
  const [line, mark, value] = list(r.derivedSymbolData).map(record)
  const shared = stretch && !token ? sharedFace(ctx, b, titleLayer, t, line?.textData) : undefined
  const tombstone =
    shared && a.prototypeInteractions ? deletedClicks(ctx, master, m, comparable, n, a) : undefined
  if (missingFill && !tombstone) return undefined
  if (
    stretch &&
    ((!token && !shared) ||
      parent?.type !== 'FRAME' ||
      parent.layoutMode !== 'VERTICAL' ||
      n.width !== parent.width - parent.paddingLeft - parent.paddingRight)
  )
    return
  if (
    token &&
    (n.name !== scope.n.name ||
      n.height !== m.height ||
      r.stackCounterSizing !== 'RESIZE_TO_FIT' ||
      !isEqual(a, { guidPath: a.guidPath, size: a.size }))
  )
    return
  const assigned = token?.assignments ?? ownValues(r, alias),
    textRef = scope.refs.get(title.id),
    flagRef = scope.refs.get(badge.id)
  if (
    !assigned ||
    !textRef ||
    !flagRef ||
    (token ? token.id !== textRef[0].propertyId : assigned[textRef[0].propertyId] !== t.text) ||
    assigned[flagRef[0].propertyId] !== 'false' ||
    !t.text ||
    (!token && t.text !== n.name) ||
    !title.textStyleId ||
    !original.textStyleId
  )
    return
  if (
    path(a) !== master.id ||
    path(b) !== titleLayer.id ||
    path(c) !== badgeLayer.id + '/' + source.id ||
    (!tombstone && !only(a, 'guidPath', 'name', 'size', 'stackCounterSizing')) ||
    (!token && !tombstone && (a.name !== n.name || a.stackCounterSizing !== 'FIXED')) ||
    !isEqual(a.size, size(n)) ||
    !isEqual(r.size, a.size) ||
    !face(b, titleLayer, t, false, shared, !!tombstone) ||
    !face(c, source, num, true)
  )
    return
  if (
    m.layoutMode !== 'HORIZONTAL' ||
    m.primaryAxisSizing !== 'FIXED' ||
    m.counterAxisSizing !== 'HUG' ||
    n.counterAxisSizing !== (token || tombstone ? 'HUG' : 'FIXED') ||
    n.layoutAlignSelf !== (stretch ? 'STRETCH' : 'AUTO') ||
    t.layoutGrow !== 1 ||
    t.textAutoResize !== 'HEIGHT' ||
    t.x !== n.paddingLeft ||
    t.y !== n.paddingTop ||
    t.width !== n.width - n.paddingLeft - n.paddingRight ||
    (t.height !== 20 && !(shared && t.height === 40 && n.height === 60)) ||
    n.height < t.height + n.paddingTop + n.paddingBottom ||
    hidden.layoutMode !== 'VERTICAL' ||
    hidden.width !== num.width + hidden.paddingLeft + hidden.paddingRight ||
    hidden.height !== num.height ||
    !outline(ctx, r.fillGeometry, n, 8, !!shared)
  )
    return
  if (shared) {
    const baselines = list(record(line?.textData)?.baselines).map(record)
    let next = 0
    if (baselines.length !== t.height / 20) return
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
        return
      next = l.endCharacter
    }
    if (next !== t.text.length) return
  }
  const count = list(r.derivedSymbolData).length
  if (count !== 2 && count !== 3) return
  if (count === 3 && (!value || path(value) !== path(c) || !only(value, 'guidPath', 'textData')))
    return
  if (value?.textData !== undefined) {
    if (!glyphs(value.textData, num)) return
  } else if (
    !shared ||
    record(source.raw.fontName)?.postscript !== 'GolosText-Regular' ||
    !glyphs(position.textData, num) ||
    !isEqual(original.derivedTextGlyphs, num.derivedTextGlyphs) ||
    !isEqual(record(position.textData)?.fontMetaData, record(line?.textData)?.fontMetaData)
  )
    return
  if (
    !line ||
    !mark ||
    path(line) !== titleLayer.id ||
    path(mark) !== badgeLayer.id ||
    !only(line, 'guidPath', 'size', 'textData', ...(shared ? ['transform'] : [])) ||
    (shared &&
      (!tombstone || line.transform !== undefined) &&
      !isEqual(line.transform, { m00: 1, m01: 0, m02: t.x, m10: 0, m11: 1, m12: t.y })) ||
    !isEqual(line.size, size(t)) ||
    !only(mark, 'guidPath', 'fillGeometry') ||
    !glyphs(line.textData, t) ||
    !outline(ctx, mark.fillGeometry, hidden, 10)
  )
    return
  const same = (source: N, dest: N, ...keys: (keyof N)[]) =>
    isEqual(omit(source, [...ignored, ...keys]), omit(dest, [...ignored, ...keys]))
  if (
    !same(
      m,
      n,
      'type',
      'name',
      'x',
      'y',
      'visible',
      'width',
      'height',
      'counterAxisSizing',
      ...(stretch ? ['layoutAlignSelf' as const] : []),
      'fillGeometry'
    ) ||
    !same(
      title,
      t,
      'width',
      ...(shared ? ['height' as const] : []),
      'text',
      'autoRename',
      'derivedTextGlyphs',
      ...metrics
    ) ||
    !same(badge, hidden, 'visible') ||
    !same(original, num, 'derivedTextGlyphs', ...metrics)
  )
    return
  return () => {
    for (const [src, copy, ref] of [
      [title, t, textRef],
      [badge, hidden, flagRef],
      [original, num, []]
    ] as const)
      ctx.graph.updateNode(copy.id, { componentId: src.id, componentPropertyReferences: [...ref] })
    // A materialized preview was created with the source name and different characters.
    // Once linked, its name follows the actual source's text naming policy.
    ctx.graph.updateNode(t.id, { autoRename: title.autoRename, name: title.name })
    ctx.graph.updateNode(n.id, {
      type: 'INSTANCE',
      componentId: m.id,
      componentPropertyAssignments: assigned,
      ...(tombstone && {
        source: { ...n.source, fig: { ...n.source.fig, symbolOverrides: [tombstone] } }
      }),
      ...(token && {
        componentPropertyTextAliases: {
          [token.id]: {
            variableId: token.variableId,
            assetRef: token.assetRef,
            fallback: 'literal' as const
          }
        }
      })
    })
    if (token)
      ctx.graph.updateNode(t.id, {
        boundVariables: { ...t.boundVariables, text: token.variableId }
      })
    const placementFields = tombstone
      ? ['name', 'width', 'height', 'fillStyleId', 'fills']
      : ['name', 'width', 'height', 'counterAxisSizing']
    recordInstanceOverride(ctx.graph, n.id, token ? ['width', 'height'] : placementFields)
    for (const child of [t, num]) recordInstanceOverride(ctx.graph, child.id, metrics)
    for (const axis of numericAxes)
      instanceOverrides.setInstanceOverride(n.instanceOverrides, n.id, num.id, axis)
  }
}
export function numericRows(ctx: Context) {
  // Without per-axis FIG read/write and instance sync support, retaining the
  // placed frame is safer than making the entire feature array a local override.
  const figure: unknown = Reflect.get(instanceOverrides, 'FIGURE_OVERRIDE')
  const spacing: unknown = Reflect.get(instanceOverrides, 'SPACING_OVERRIDE')
  if (typeof figure !== 'string' || typeof spacing !== 'string')
    return (_set: L, _master: L, _layer: L, _node: N) => false
  const groups = new Map<string, ReturnType<typeof declarations>>(),
    installed = new Set<string>()
  return (set: L, master: L, layer: L, n: N) => {
    if (!groups.has(set.id)) groups.set(set.id, declarations(ctx, set))
    const scope = groups.get(set.id)
    if (!scope) return false
    const apply = plan(ctx, scope, master, layer, n, [figure, spacing])
    if (!apply) return false
    if (!installed.has(set.id)) {
      ctx.graph.updateNode(scope.n.id, { componentPropertyDefinitions: [...scope.defs.values()] })
      for (const [id, refs] of scope.refs)
        ctx.graph.updateNode(id, { componentPropertyReferences: refs })
      installed.add(set.id)
    }
    apply()
    return true
  }
}
