// HUG link, two optional icon wrappers and a direct text child. Validate the entire
// set before installing any definition. Swaps stay static, never inferred from names.
import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage as R, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'
import { readGeometryBlob } from '@open-pencil/scene-graph/geometry'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import { clickArchive } from './anchor-click'
import {
  assignedDefinitions,
  assignedVariantScope,
  ownValues,
  plainStyles
} from './assigned-values'
import { hover, type Context } from './fixed-control'
import { sharedFace } from './numeric'
import { record, list, guid, blob, validPath, type PixsoLayer as L } from './wire'
const actual = (ctx: Context, l: L) => ctx.graph.getNode(ctx.nodeIds.get(l.id) ?? '')
const only = (v: R, ...keys: string[]) => Object.keys(v).every((k) => keys.includes(k))
const refs = (x: L) => list(x.raw.componentPropRef)
const keys = (r: R) => list(record(r.guidPath)?.guids).map(guid).join('/')
function declarations(ctx: Context, set: L) {
  const owner = actual(ctx, set),
    rows = list(set.raw.componentPropDef),
    variants = ctx.children.get(set.id),
    basic = rows.filter((v) => ['TEXT', 'BOOL'].includes(String(record(v)?.type)))
  if (
    !owner ||
    owner.type !== 'COMPONENT_SET' ||
    owner.componentPropertyDefinitions.length ||
    !variants?.length ||
    variants.length !== owner.childIds.length ||
    basic.length !== 3
  )
    return
  const defs = assignedDefinitions({ ...set, raw: { ...set.raw, componentPropDef: basic } }),
    published = new Set<string>(),
    swaps = new Map<string, string>()
  if (!defs || defs.size !== 3 || [...defs.values()].filter((d) => d.type === 'TEXT').length !== 1)
    return
  for (const v of rows) {
    const r = record(v),
      id = guid(r?.id)
    if (!r || !id || published.has(id) || r.isDeleted) return
    published.add(id)
    if (r.type === 'VARIANT') {
      if (
        !isEqual(r.initialValue, {}) ||
        !isEqual(r.varValue, {
          value: { textValue: '' },
          dataType: 'STRING',
          resolvedDataType: 'STRING'
        }) ||
        !isEqual(r.preferredValues, {})
      )
        return
    } else if (r.type === 'INSTANCE_SWAP') {
      const target = record(r.initialValue)?.guidValue,
        key = guid(target)
      if (
        !key ||
        ctx.layers.get(key)?.kind !== 'SYMBOL' ||
        !isEqual(r.varValue, {
          value: { symbolIdValue: { guid: target } },
          dataType: 'SYMBOL_ID',
          resolvedDataType: 'SYMBOL_ID'
        })
      )
        return
      swaps.set(id, key)
    } else if (!basic.includes(v)) return
  }
  if (swaps.size !== 2) return
  const edits = new Map<string, Partial<N>>([
      [owner.id, { componentPropertyDefinitions: [...defs.values()] }]
    ]),
    scopes = new Map<string, NonNullable<ReturnType<typeof assignedVariantScope>>>(),
    used = new Set<string>(),
    pairing = new Map<string, string>()
  for (const m of variants) {
    const base = actual(ctx, m),
      children = ctx.children.get(m.id),
      aliases = list(m.raw.componentPropDef),
      local = new Map<string, string>()
    if (
      !base ||
      base.type !== 'COMPONENT' ||
      base.parentId !== owner.id ||
      base.componentPropertyDefinitions.length ||
      m.kind !== 'SYMBOL' ||
      !children ||
      children.length !== base.childIds.length ||
      aliases.length !== 5 ||
      refs(m).length ||
      m.raw.componentPropAssignment ||
      m.raw.componentPropAssignments
    )
      return
    for (const a of aliases) {
      const r = record(a),
        id = guid(r?.id),
        key = guid(r?.parentPropDefId)
      if (
        !r ||
        !id ||
        !key ||
        local.has(id) ||
        (!defs.has(key) && !swaps.has(key)) ||
        r.isDeleted ||
        !only(r, 'id', 'parentPropDefId', 'isDeleted')
      )
        return
      local.set(id, key)
    }
    if (new Set(local.values()).size !== 5) return
    const scope = assignedVariantScope(
      {
        ...m,
        raw: {
          ...m.raw,
          componentPropDef: aliases.filter((v) => defs.has(guid(record(v)?.parentPropDefId) ?? ''))
        }
      },
      defs
    )
    if (!scope) return
    scopes.set(m.id, scope)
    const labels = new Set<string>(),
      boxes = new Set<string>(),
      icons = new Set<string>(),
      targets = new Set<string>()
    for (const x of children) {
      const nested = ctx.children.get(x.id) ?? []
      if (nested.length > 1 || (nested.length && x.kind !== 'FRAME')) return
      for (const item of [x, ...nested]) {
        const n = actual(ctx, item),
          references = refs(item)
        if (
          !n ||
          item.raw.componentPropDef ||
          item.raw.componentPropAssignment ||
          item.raw.componentPropAssignments ||
          item.raw.overriddenSymbolID ||
          n.componentPropertyReferences.length ||
          (item !== x && ctx.children.get(item.id)?.length)
        )
          return
        let flag: string | undefined
        for (const entry of references) {
          const ref = record(entry),
            key = local.get(guid(ref?.defID) ?? ''),
            field = ref?.componentPropNodeField
          if (
            !ref ||
            !key ||
            ref.isDeleted ||
            ref.zombieFallbackName ||
            !only(ref, 'defID', 'componentPropNodeField', 'isDeleted', 'zombieFallbackName')
          )
            return
          used.add(key)
          if (field === 'OVERRIDDEN_SYMBOL_ID') {
            if (
              item.kind !== 'INSTANCE' ||
              targets.has(key) ||
              !swaps.has(key) ||
              guid(record(item.raw.symbolData)?.symbolID) !== swaps.get(key)
            )
              return
            targets.add(key)
            if (flag) {
              if (pairing.has(flag) && pairing.get(flag) !== key) return
              pairing.set(flag, key)
            }
            continue
          }
          const d = defs.get(key),
            text = field === 'TEXT_DATA',
            nonText = item.kind === 'FRAME' ? boxes : icons,
            seen = text ? labels : nonText
          if (!d || edits.has(n.id) || seen.has(key)) return
          if (text) {
            if (
              item.kind !== 'TEXT' ||
              d.type !== 'TEXT' ||
              n.text !== d.defaultValue ||
              references.length !== 1
            )
              return
          } else {
            if (
              field !== 'VISIBLE' ||
              d.type !== 'BOOLEAN' ||
              d.defaultValue !== 'true' ||
              !n.visible ||
              !['FRAME', 'INSTANCE'].includes(item.kind)
            )
              return
            if (
              item.kind === 'FRAME'
                ? item !== x || nested[0]?.kind !== 'INSTANCE' || references.length !== 1
                : item === x || references.length !== 2 || !isEqual(refs(x), [entry])
            )
              return
            flag = key
          }
          edits.set(n.id, {
            componentPropertyReferences: [{ field: text ? 'TEXT' : 'VISIBLE', propertyId: d.id }]
          })
          seen.add(key)
        }
      }
    }
    if (
      labels.size !== 1 ||
      boxes.size !== icons.size ||
      [...boxes].some((k) => !icons.has(k)) ||
      (boxes.size !== 0 && boxes.size !== 2)
    )
      return
  }
  if (used.size !== 5 || pairing.size !== 2 || new Set(pairing.values()).size !== 2) return
  return { edits, scopes }
}
function commands(ctx: Context, v: V | undefined, winding: string) {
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
    return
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
    !isEqual(r.strokePaddingPath ?? [], []) ||
    !isEqual(r.strokeGeometry ?? [], base.strokeGeometry ?? [])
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
function singleLine(data: R, t: N) {
  const lines = list(data.baselines),
    line = record(lines[0]),
    last = record(list(data.glyphs).at(-1)),
    x = record(last?.position)?.x,
    advance = last?.advance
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
    return false
  if (t.textDecoration === 'NONE') return plainStyles(data, t.text)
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
    Math.abs(line.width - w) <= 1 / 64 &&
    isEqual(data.decorations, [{ styleID: 0, rects: [{ x: 0, y, w, h }] }])
  )
}
function iconPlacement(ctx: Context, item: L, source: L, mark: L, path: L) {
  const r = item.raw,
    s = record(r.symbolData),
    overrides = list(s?.symbolOverrides),
    paint = record(overrides[1]),
    brush = ctx.layers.get(guid(paint?.inheritFillStyleID) ?? ''),
    definition = brush && actual(ctx, brush),
    size = { x: 20, y: 20 },
    values = list(r.derivedSymbolData),
    shape = record(values[0]),
    vector = record(values[1])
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
  return (
    values.length === 2 &&
    !!shape &&
    !!vector &&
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
function cache(ctx: Context, children: L[], layer: L, t: N) {
  const paths = new Map<string, L>(),
    seen = new Set<string>()
  let layout: R | undefined
  const rows = list(layer.raw.derivedSymbolData),
    passive =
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
  if (![1, 5, 9].includes(rows.length)) return
  for (const child of children) {
    paths.set(child.id, child)
    if (child.kind === 'TEXT') continue
    const item = ctx.children.get(child.id)?.[0],
      source = item && guid(record(item.raw.symbolData)?.symbolID),
      boolean = source && ctx.children.get(source)?.[0],
      vector = boolean && ctx.children.get(boolean.id)?.[0],
      target = source && ctx.layers.get(source)
    if (
      !item ||
      item.kind !== 'INSTANCE' ||
      !boolean ||
      boolean.kind !== 'BOOLEAN_OPERATION' ||
      !vector ||
      vector.kind !== 'VECTOR' ||
      !target ||
      !iconPlacement(ctx, item, target, boolean, vector)
    )
      return
    paths.set(item.id, item)
    paths.set(item.id + '/' + boolean.id, item)
    paths.set(item.id + '/' + vector.id, item)
  }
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
      return
    seen.add(key)
    if (x.kind === 'TEXT') {
      layout = record(r.textData)
      if (
        !layout ||
        !singleLine(layout, t) ||
        !only(r, 'guidPath', 'textData', 'size', 'transform') ||
        !isEqual(r.size, { x: t.width, y: t.height }) ||
        !isEqual(layout.layoutSize, r.size) ||
        !isEqual(r.transform, { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }) ||
        !t.derivedTextGlyphs?.length ||
        t.derivedTextGlyphs.length !== list(layout.glyphs).length ||
        (layout.characters !== undefined && layout.characters !== t.text)
      )
        return
    } else if (
      x.kind === 'FRAME' ||
      (passive && ctx.layers.get(key.split('/').at(-1) ?? '')?.kind !== 'VECTOR')
    ) {
      if (!only(r, 'guidPath')) return
    } else if (!iconCache(ctx, x, r)) return
  }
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
      return
  return layout
}
function interactions(ctx: Context, master: L, m: N, r: R, root: R) {
  const events = hover(ctx, master),
    v = record(list(master.raw.prototypeInteractions)[0]),
    a = record(list(v?.actions)[0]),
    e = events?.[0]
  if (
    !events ||
    !e ||
    !a ||
    !v ||
    !isEqual(master.raw.prototypeInteractions, r.prototypeInteractions)
  )
    return
  const minimal = {
      id: e.id,
      actions: [{ transitionNodeID: a.transitionNodeID }],
      isDeleted: false
    },
    dense = {
      ...minimal,
      event: { ...record(v.event), interactionType: 'NONE' },
      actions: [{ ...a, connectionType: 'NONE', navigationType: 'NAVIGATE' }]
    }
  if (
    !isEqual(root.prototypeInteractions, [minimal]) &&
    !isEqual(root.prototypeInteractions, [dense])
  )
    return
  const [sessionID, localID] = m.id.split(':').map(Number)
  return {
    events,
    live: events,
    override: {
      guidPath: { guids: [{ sessionID, localID }] },
      prototypeInteractions: [
        { ...minimal, actions: [{ transitionNodeID: e.actions[0].transitionNodeID }] }
      ]
    }
  }
}
const textFields = [
  'fontFamily',
  'fontStyle',
  'fontSize',
  'fontWeight',
  'italic',
  'textStyleId',
  'lineHeight',
  'letterSpacing',
  'textDecoration',
  'fills',
  'fillStyleId'
] as const
const skip = [
  'type',
  'name',
  'guid',
  'parentIndex',
  'phase',
  'size',
  'transform',
  'componentPropAssignment',
  'componentPropDef',
  'symbolData',
  'derivedSymbolData',
  'fillGeometry',
  'overlayPositionType',
  'isSymbolPublishable',
  'sharedSymbolVersion'
]
function plan(
  ctx: Context,
  group: NonNullable<ReturnType<typeof declarations>>,
  master: L,
  layer: L,
  n: N
) {
  const scope = group.scopes.get(master.id),
    m = actual(ctx, master),
    children = ctx.children.get(master.id),
    r = layer.raw,
    s = record(r.symbolData),
    overrides = list(s?.symbolOverrides),
    root = record(overrides[0]),
    style = record(overrides[1]),
    clicks = list(root?.prototypeInteractions).length === 4,
    fixed = clicks && root?.stackPrimarySizing === 'FIXED',
    g = ctx.graph,
    parent = g.getNode(n.parentId ?? '')
  if (
    fixed &&
    (!parent ||
      parent.type !== 'FRAME' ||
      parent.layoutMode !== 'VERTICAL' ||
      Math.fround(parent.width - parent.paddingLeft - parent.paddingRight) !== n.width ||
      n.layoutAlignSelf !== 'STRETCH' ||
      r.stackChildCounterSizing !== 'RESIZE_TO_FIT' ||
      r.stackPrimarySizing !== 'FIXED' ||
      master.raw.stackPrimarySizing !== 'RESIZE_TO_FIT' ||
      master.raw.stackChildCounterSizing !== undefined)
  )
    return
  if (
    !scope ||
    !m ||
    !children ||
    children.length !== 3 ||
    children[0].kind !== 'FRAME' ||
    children[1].kind !== 'TEXT' ||
    children[2].kind !== 'FRAME' ||
    n.childIds.length !== 3 ||
    n.type !== 'FRAME' ||
    !n.visible ||
    n.layoutMode !== 'HORIZONTAL' ||
    n.primaryAxisSizing !== (fixed ? 'FIXED' : 'HUG') ||
    n.counterAxisSizing !== 'HUG' ||
    n.height !== 24 ||
    n.width <= 0 ||
    ctx.replacedPaints.has(layer.id) ||
    ctx.replacedPaints.has(master.id) ||
    !s ||
    !only(s, 'symbolID', 'symbolOverrides', 'uniformScaleFactor') ||
    (s.uniformScaleFactor ?? 1) !== 1 ||
    overrides.length !== 2 ||
    !root ||
    !style ||
    !only(root, 'guidPath', 'name', 'size', 'stackPrimarySizing', 'prototypeInteractions') ||
    !isEqual(root.guidPath, { guids: [master.raw.guid] }) ||
    root.name !== r.name ||
    root.name !== n.name ||
    !isEqual(root.size, r.size) ||
    !isEqual(root.size, { x: n.width, y: n.height }) ||
    (root.stackPrimarySizing ?? 'RESIZE_TO_FIT') !== (fixed ? 'FIXED' : 'RESIZE_TO_FIT') ||
    n.source.fig.symbolOverrides.length ||
    r.overrideKey ||
    r.componentPropDef ||
    r.componentPropRef ||
    r.overriddenSymbolID ||
    (r.derivedSymbolDataLayoutVersion ?? 3) !== 3
  )
    return
  const placementKeys = [
    ...skip,
    ...(clicks ? ['prototypeInteractions'] : []),
    ...(fixed ? ['stackPrimarySizing', 'stackChildCounterSizing'] : [])
  ]
  if (
    (r.symbolDescription !== undefined && r.symbolDescription !== master.raw.symbolDescription) ||
    !isEqual(
      omit(master.raw, [
        ...placementKeys,
        'componentKey',
        'sourceLibraryKey',
        'overrideKey',
        'publishID',
        'userFacingVersion',
        'symbolDescription'
      ]),
      omit(r, [...placementKeys, 'editInfo', 'derivedSymbolDataLayoutVersion', 'symbolDescription'])
    )
  )
    return
  if (
    r.fillGeometry &&
    !isEqual(commands(ctx, r.fillGeometry, 'ODD'), [
      [1, n.width, 0],
      [2, n.width, 24],
      [2, 0, 24],
      [2, 0, 0],
      [2, n.width, 0],
      [0]
    ])
  )
    return
  const [left, t, right] = g.getChildren(n.id),
    title = children[1],
    source = actual(ctx, title),
    assignments = ownValues(r, scope),
    archive = clicks
      ? clickArchive(ctx, master, m, layer, root)
      : interactions(ctx, master, m, r, root),
    layout = cache(ctx, children, layer, t)
  if (
    !source ||
    !layout ||
    !archive ||
    !assignments ||
    Object.keys(assignments).length !== 3 ||
    left.visible ||
    right.visible ||
    t.type !== 'TEXT' ||
    t.x !== 0 ||
    t.y !== 0 ||
    t.width !== n.width ||
    t.height !== 24 ||
    !t.visible ||
    t.text === source.text ||
    t.textAutoResize !== (fixed ? 'HEIGHT' : 'WIDTH_AND_HEIGHT') ||
    t.layoutGrow !== (fixed ? 1 : 0) ||
    source.textDecoration !== 'UNDERLINE' ||
    !title.authoredText ||
    title.authoredText.variableConsumptionMap ||
    ['fontName', 'fontSize', 'textDecoration', 'letterSpacing', 'lineHeight'].some(
      (k) => !isEqual(title.authoredText?.[k], title.raw[k])
    )
  )
    return
  const paint = ctx.layers.get(guid(style.inheritFillStyleID) ?? ''),
    p = paint && actual(ctx, paint),
    detached = guid(style.inheritTextStyleID) === '4294967295:4294967295',
    shared = !detached && sharedFace(ctx, style, title, t, layout)
  if (
    !paint ||
    !p ||
    p.sharedStyleType !== 'FILL' ||
    !p.source.id ||
    !isEqual(paint.raw.guid, style.inheritFillStyleID) ||
    p.source.id !== t.fillStyleId ||
    p.source.id === source.fillStyleId ||
    paint.raw.isSoftDeleted ||
    paint.raw.variableConsumptionMap ||
    ctx.replacedPaints.has(paint.id) ||
    !t.boundVariables['fills/0/color'] ||
    !isEqual(t.fills, p.fills) ||
    !isEqual(t.boundVariables, p.boundVariables) ||
    t.fills.length !== 1 ||
    t.fontSize !== 16 ||
    t.fontWeight !== 400 ||
    t.italic ||
    !isEqual(t.lineHeight, { value: 24, unit: 'PIXELS' }) ||
    !isEqual(t.letterSpacing, { value: 0, unit: 'PERCENT' })
  )
    return
  const required = {
    guidPath: { guids: [title.raw.guid] },
    fontName: { family: 'Golos Text', style: 'Regular', postscript: '' },
    fontSize: 16,
    fontVersion: '',
    textDecoration: 'UNDERLINE',
    letterSpacing: { value: 0, units: 'PERCENT' },
    lineHeight: { value: 24, units: 'PIXELS' },
    inheritFillStyleID: paint.raw.guid,
    inheritTextStyleID: style.inheritTextStyleID,
    ...(fixed && { textAutoResize: 'HEIGHT', stackChildPrimarySizing: 'RESIZE_TO_FIT' })
  }
  if (
    !isEqual(style, required) &&
    !(
      title.raw.textTracking === 0 &&
      isEqual(title.raw.fontVariations, []) &&
      isEqual(style, {
        ...required,
        textTracking: 0,
        textUserLayoutVersion: 5,
        fontVariations: [],
        variableConsumptionMap: { entries: [] }
      })
    )
  )
    return
  if (
    detached
      ? t.textStyleId !== null ||
        t.fontFamily !== 'Golos Text' ||
        t.fontStyle !== 'Regular' ||
        t.textDecoration !== 'UNDERLINE'
      : !shared || shared.textDecoration !== 'NONE' || t.textDecoration !== 'NONE'
  )
    return
  const edits = new Map<string, Partial<N>>(),
    ignore = [
      'id',
      'parentId',
      'childIds',
      'type',
      'source',
      'instanceOverrides',
      'derivedLayout',
      'componentPropertyReferences'
    ]
  const values = assignments
  function pair(a: N, b: N): boolean {
    const desired = group.edits.get(a.id)?.componentPropertyReferences ?? [],
      ref = desired[0]
    let exceptions: string[] = []
    if (b === n) {
      exceptions = ['name', 'x', 'y', 'width', 'fillGeometry']
      if (fixed) exceptions.push('layoutAlignSelf', 'primaryAxisSizing')
    } else if (b === t) {
      exceptions = ['text', 'x', 'width', 'derivedTextGlyphs', 'boundVariables', ...textFields]
      if (fixed) exceptions.push('layoutGrow', 'textAutoResize')
    } else if (ref) exceptions = ['visible']
    else if (b.type === 'BOOLEAN_OPERATION') exceptions = ['fillGeometry']
    if (
      b.componentId ||
      b.componentPropertyReferences.length ||
      a.childIds.length !== b.childIds.length ||
      (b !== n && a.type !== b.type) ||
      (a.componentPropertyReferences.length && !isEqual(a.componentPropertyReferences, desired)) ||
      (ref && values[ref.propertyId] !== (b === t ? b.text : String(b.visible))) ||
      !isEqual(
        omit(a, [...ignore, ...exceptions] as (keyof N)[]),
        omit(b, [...ignore, ...exceptions] as (keyof N)[])
      )
    )
      return false
    edits.set(b.id, { componentId: a.id, componentPropertyReferences: structuredClone(desired) })
    const kids = g.getChildren(b.id)
    return g.getChildren(a.id).every((c, i) => pair(c, kids[i]))
  }
  if (!pair(m, n) || edits.size !== 10) return
  for (const item of [m, n]) {
    const rawNodeFields = { ...item.source.fig.rawNodeFields }
    if (item === m) rawNodeFields.prototypeInteractions = structuredClone(archive.events)
    else if (archive.live.length)
      rawNodeFields.prototypeInteractions = structuredClone(archive.live)
    edits.set(item.id, {
      ...edits.get(item.id),
      source: {
        ...item.source,
        fig: {
          ...item.source.fig,
          rawNodeFields,
          ...(item === n && { symbolOverrides: [structuredClone(archive.override)] })
        }
      }
    })
  }
  edits.set(n.id, {
    ...edits.get(n.id),
    type: 'INSTANCE',
    componentPropertyAssignments: assignments
  })
  return () => {
    for (const [id, edit] of edits) g.updateNode(id, edit)
    recordInstanceOverride(
      g,
      n.id,
      root.stackPrimarySizing
        ? ['name', 'width', 'height', 'primaryAxisSizing']
        : ['name', 'width', 'height']
    )
    recordInstanceOverride(
      g,
      t.id,
      fixed ? [...textFields, 'layoutGrow', 'textAutoResize'] : [...textFields]
    )
  }
}
export function anchorLinks(ctx: Context) {
  const groups = new Map<string, ReturnType<typeof declarations>>(),
    installed = new Set<string>()
  return (set: L, master: L, layer: L, node: N) => {
    if (!groups.has(set.id)) groups.set(set.id, declarations(ctx, set))
    const group = groups.get(set.id)
    if (!group) return false
    const apply = plan(ctx, group, master, layer, node)
    if (!apply) return false
    if (!installed.has(set.id)) {
      for (const [id, edit] of group.edits) ctx.graph.updateNode(id, edit)
      installed.add(set.id)
    }
    apply()
    return true
  }
}
