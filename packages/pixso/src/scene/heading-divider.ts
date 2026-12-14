import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage as R, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode as N } from '@open-pencil/scene-graph'
import { GeometryCommand, KAPPA, readGeometryBlob } from '@open-pencil/scene-graph/geometry'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import { provePlainTextRun } from './plain-label'
import { exactRectangle } from './rectangle-cache'
import type { PixsoVariables } from './variables'
import { blob, guid, list, number, record, validPath, type PixsoLayer as L } from './wire'

const positioning = ['guid', 'parentIndex', 'phase', 'name', 'type', 'size', 'transform']
const metadata = [...positioning, 'overlayPositionType']
const padding = ['stackPaddingLeft', 'stackPaddingRight', 'stackPaddingTop', 'stackPaddingBottom']
const stack = [
  'stackMode',
  'stackCounterSizing',
  'stackPrimarySizing',
  'stackCounterSpacing',
  'stackSpacing',
  'stackWrap',
  'frameMaskDisabled',
  'autoLayoutItemReverseDraw',
  ...padding
]
const roots = [...metadata, ...stack, 'stackChildCounterSizing', 'sharedSymbolVersion']
const rowKeys = [
  ...metadata,
  ...stack,
  'stackChildCounterSizing',
  'stackCounterAlignItems',
  'variableConsumptionMap'
]
const radii = [
  'rectangleTopLeftCornerRadius',
  'rectangleTopRightCornerRadius',
  'rectangleBottomLeftCornerRadius',
  'rectangleBottomRightCornerRadius'
]
const badgeKeys = [
  ...metadata,
  ...stack,
  ...radii,
  'stackPrimaryAlignItems',
  'stackCounterAlignItems',
  'rectangleCornerRadiiIndependent',
  'variableConsumptionMap',
  'visible',
  'fillPaints',
  'fillGeometry'
]
const textKeys = [
  ...positioning,
  'fillPaints',
  'strokeAlign',
  'fontName',
  'fontSize',
  'fontVersion',
  'textAutoResize',
  'textData',
  'letterSpacing',
  'lineHeight',
  'inheritTextStyleID',
  'paragraphSpacing'
]
const dividerKeys = [
  ...positioning,
  'fillPaints',
  'horizontalConstraint',
  'verticalConstraint',
  'stackChildCounterSizing'
]
const only = (r: R, keys: readonly string[]) => Object.keys(r).every((k) => keys.includes(k))
const translation = (x: V | undefined, y: V | undefined) => ({
  m00: 1,
  m01: 0,
  m02: x,
  m10: 0,
  m11: 1,
  m12: y
})
const path = (r: R) => ({ guids: [r.guid] })
function isTranslation(r: R) {
  const t = record(r.transform)
  return (
    number(t?.m02) !== undefined &&
    number(t?.m12) !== undefined &&
    isEqual(t, translation(t?.m02, t?.m12))
  )
}
function box(v: V | undefined) {
  const b = record(v),
    x = number(b?.x),
    y = number(b?.y)
  return x !== undefined &&
    y !== undefined &&
    x > 0 &&
    y > 0 &&
    Math.fround(x) === x &&
    Math.fround(y) === y &&
    isEqual(v, { x, y })
    ? { x, y }
    : undefined
}
function stackFlags(r: R, axis: 'HORIZONTAL' | 'VERTICAL', primary: string, counter: string) {
  return (
    r.stackMode === axis &&
    r.stackPrimarySizing === primary &&
    r.stackCounterSizing === counter &&
    r.stackCounterSpacing === 0 &&
    r.stackWrap === 'NO_WRAP' &&
    r.frameMaskDisabled === true &&
    r.autoLayoutItemReverseDraw === false
  )
}
function stableStack(r: R) {
  return padding.every((k) => r[k] === 0)
}

// The badge is a genuine rounded rectangle (not a capsule). Its two encodings
// start at different corners and use different winding rules. Compare both
// independently to the parametric shape, not just to its bounding box.
function badgeOutline(r: R, geometry: V | undefined, blobs: readonly V[]) {
  const size = box(r.size),
    radius = number(r[radii[0]]),
    paths = list(geometry),
    p = record(paths[0])
  if (
    !size ||
    !radius ||
    radius <= 0 ||
    2 * radius >= Math.min(size.x, size.y) ||
    r.rectangleCornerRadiiIndependent !== true ||
    radii.some((k) => r[k] !== radius) ||
    paths.length !== 1 ||
    !p ||
    !only(p, ['blobIndex', 'windingRule'])
  )
    return false
  const bytes = blob(blobs, p.blobIndex)
  if (!bytes || !validPath(bytes, true)) return false
  const { x: w, y: h } = size,
    a = radius,
    b = radius * KAPPA
  const tr = [w - a + b, 0, w, a - b, w, a],
    br = [w, h - a + b, w - a + b, h, w - a, h]
  const bl = [a - b, h, 0, h - a + b, 0, h - a],
    tl = [0, a - b, a - b, 0, a, 0]
  let sequence: number[][]
  if (p.windingRule === 'ODD')
    sequence = [[w - a, 0], tr, [w, h - a], br, [a, h], bl, [0, a], tl, [w - a, 0], []]
  else if (p.windingRule === 'NONZERO')
    sequence = [[0, a], tl, [w - a, 0], tr, [w, h - a], br, [a, h], bl, [0, a], []]
  else return false
  const epsilon = Math.min(2 ** (Math.floor(Math.log2(w)) - 23), a * 1e-6)
  let i = 0,
    ok = true,
    start: number[] = []
  readGeometryBlob(bytes, (op, xy) => {
    const expected = sequence[i]
    if (!i) start = [...xy]
    if (i === 8) ok &&= isEqual(xy, start)
    let cmd: number = GeometryCommand.CLOSE
    if (i === 0) cmd = GeometryCommand.MOVE
    else if (expected?.length === 6) cmd = GeometryCommand.CUBIC
    else if (expected?.length === 2) cmd = GeometryCommand.LINE
    ok &&=
      !!expected &&
      op === cmd &&
      xy.length === expected.length &&
      xy.every((x, j) => {
        const target = expected[j]
        return target === 0 || target === (j % 2 ? h : w)
          ? x === target
          : Math.abs(x - Math.fround(target)) <= epsilon
      })
    i++
  })
  return ok && i === sequence.length
}

const inheritSpacing = (r: R) => {
  const m = record(r.variableConsumptionMap),
    es = list(m?.entries),
    e = record(es[0]),
    d = record(e?.variableData)
  const value = record(d?.value),
    alias = record(value?.alias)
  return !!(
    m &&
    only(m, ['entries']) &&
    es.length === 1 &&
    e &&
    only(e, ['variableField', 'variableData']) &&
    e.variableField === 'STACK_SPACING' &&
    d &&
    only(d, ['value', 'dataType', 'resolvedDataType']) &&
    d.dataType === 'ALIAS' &&
    d.resolvedDataType === 'FLOAT' &&
    value &&
    only(value, ['alias']) &&
    alias &&
    only(alias, ['guid']) &&
    guid(alias.guid)
  )
}

function patches(v: V | undefined, sources: readonly R[]) {
  if (!Array.isArray(v) || v.length !== sources.length) return
  const rows: R[] = []
  for (const source of sources) {
    const matches = v.map(record).filter((row) => isEqual(row?.guidPath, path(source)))
    const [match] = matches
    if (matches.length !== 1 || !match) return
    rows.push(match)
  }
  return rows
}

type Context = {
  graph: SceneGraph
  nodeIds: ReadonlyMap<string, string>
  layers: ReadonlyMap<string, L>
  children: ReadonlyMap<string, L[]>
  blobs: readonly V[]
  replacedPaints: ReadonlySet<string>
  variables: PixsoVariables
  badgeSourceBindings: Map<string, () => void>
}
const ignored = new Set(['id', 'type', 'parentId', 'childIds', 'source', 'instanceOverrides'])
const share = (a: N, b: N, extras: readonly string[] = []) =>
  (Object.keys(a) as (keyof N)[]).every(
    (k) => ignored.has(k) || extras.includes(k) || isEqual(a[k], b[k])
  )
const sameLayoutBindings = (
  g: SceneGraph,
  a: N,
  b: N,
  fields: readonly (
    | 'itemSpacing'
    | 'paddingTop'
    | 'paddingBottom'
    | 'paddingLeft'
    | 'paddingRight'
  )[]
) => {
  const bindings = { ...b.boundVariables },
    scales = { ...b.variableBindingScales }
  for (const key of fields) {
    const id = a.boundVariables[key]
    if (
      !id ||
      bindings[key] ||
      a.variableBindingScales[key] !== 1 ||
      a[key] !== b[key] ||
      g.resolveNumberVariableForNode(a.id, id) !== a[key] ||
      g.resolveNumberVariableForNode(b.id, id) !== b[key]
    )
      return
    bindings[key] = id
    scales[key] = 1
  }
  if (isEqual(a.boundVariables, bindings) && isEqual(a.variableBindingScales, scales))
    return { boundVariables: bindings, variableBindingScales: scales }
}

const paddingFields = ['paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom'] as const
const cornerFields = [
  'topLeftRadius',
  'topRightRadius',
  'bottomLeftRadius',
  'bottomRightRadius'
] as const

// Equal numeric radii alone cannot prove inheritance. Match every declaration,
// including the redundant uniform alias, and resolve it in both node contexts.
function visibleRadiusPlan(ctx: Context, raw: R, source: N, copy: N) {
  const aliases = ctx.variables.exactLengthAliases(raw, [
    ...paddingFields,
    ...cornerFields,
    'cornerRadius'
  ])
  if (!aliases || !cornerFields.every((k) => aliases[k] === aliases.cornerRadius)) return
  for (const k of [...paddingFields, ...cornerFields]) {
    if (
      [source, copy].some((n) => ctx.graph.resolveNumberVariableForNode(n.id, aliases[k]) !== n[k])
    )
      return
  }
  if (
    paddingFields.some((k) => source.boundVariables[k] !== aliases[k]) ||
    [...cornerFields, 'cornerRadius'].some(
      (k) => source.boundVariables[k] || copy.boundVariables[k]
    )
  )
    return
  // FIG needs only the independent corners; applying the uniform alias would
  // duplicate the same declaration and risk overriding independent geometry.
  const ids = Object.fromEntries(cornerFields.map((k) => [k, aliases[k]]))
  const scales = Object.fromEntries(cornerFields.map((k) => [k, 1]))
  const binding = (n: N) => ({
    boundVariables: { ...n.boundVariables, ...ids },
    variableBindingScales: { ...n.variableBindingScales, ...scales }
  })
  return { copy: binding(copy), source: () => ctx.graph.updateNode(source.id, binding(source)) }
}

/** Promote only the proved shape; all GUID comparisons are relationships within this archive. */
export function linkHeadingDivider(ctx: Context, l: L, n: N): string {
  const { graph: g, children, layers, blobs } = ctx
  const placed = l.raw,
    sym = record(placed.symbolData),
    target = guid(sym?.symbolID)
  const m = target ? layers.get(target) : undefined
  if (
    !m ||
    m.kind !== 'SYMBOL' ||
    !sym ||
    n.type !== 'FRAME' ||
    !only(sym, ['symbolID', 'symbolOverrides', 'uniformScaleFactor']) ||
    (sym.uniformScaleFactor ?? 1) !== 1
  )
    return 'root'
  const base = m.raw,
    a = box(base.size),
    b = box(placed.size)
  if (
    !a ||
    !b ||
    a.y !== b.y ||
    !stackFlags(base, 'VERTICAL', 'RESIZE_TO_FIT', 'FIXED') ||
    !stableStack(base) ||
    base.stackChildCounterSizing !== 'RESIZE_TO_FIT' ||
    (placed.stackChildCounterSizing !== undefined &&
      placed.stackChildCounterSizing !== 'RESIZE_TO_FIT') ||
    !isTranslation(base) ||
    !isTranslation(placed) ||
    !only(base, roots) ||
    !only(placed, [...roots, 'symbolData', 'derivedSymbolData']) ||
    !isEqual(
      omit(base, [
        'type',
        'guid',
        'parentIndex',
        'size',
        'transform',
        'overlayPositionType',
        'sharedSymbolVersion',
        'stackChildCounterSizing'
      ]),
      omit(placed, [
        'type',
        'guid',
        'parentIndex',
        'size',
        'transform',
        'overlayPositionType',
        'sharedSymbolVersion',
        'stackChildCounterSizing',
        'symbolData',
        'derivedSymbolData'
      ])
    )
  )
    return 'root'
  const top = children.get(m.id),
    row = top?.[0],
    div = top?.[1],
    parts = row && children.get(row.id),
    title = parts?.[0],
    badge = parts?.[1],
    content = badge && children.get(badge.id),
    label = content?.[0]
  if (
    top?.length !== 2 ||
    parts?.length !== 2 ||
    content?.length !== 1 ||
    row?.kind !== 'FRAME' ||
    div?.kind !== 'RECTANGLE' ||
    title?.kind !== 'TEXT' ||
    badge?.kind !== 'FRAME' ||
    label?.kind !== 'TEXT' ||
    [div, title, label].some((x) => children.get(x.id)?.length) ||
    [m, row, div, title, badge, label].some((x) => ctx.replacedPaints.has(x.id))
  )
    return 'structure'
  const r = row.raw,
    d = div.raw,
    t = title.raw,
    h = badge.raw,
    k = label.raw
  const header = box(r.size),
    titleBox = box(t.size),
    badgeBox = box(h.size),
    gap = number(base.stackSpacing)
  if (
    !header ||
    !titleBox ||
    !badgeBox ||
    gap === undefined ||
    gap < 0 ||
    header.x !== a.x ||
    header.y !== titleBox.y ||
    a.y !== header.y + gap + 1 ||
    !only(r, rowKeys) ||
    !stackFlags(r, 'HORIZONTAL', 'FIXED', 'RESIZE_TO_FIT') ||
    !stableStack(r) ||
    r.stackChildCounterSizing !== 'RESIZE_TO_FIT' ||
    r.stackCounterAlignItems !== 'CENTER' ||
    !inheritSpacing(r) ||
    !isEqual(r.transform, translation(0, 0)) ||
    !only(d, dividerKeys) ||
    d.horizontalConstraint !== 'SCALE' ||
    d.verticalConstraint !== 'SCALE' ||
    d.stackChildCounterSizing !== 'RESIZE_TO_FIT' ||
    !isEqual(d.size, { x: a.x, y: 1 }) ||
    !isEqual(d.transform, translation(0, header.y + gap)) ||
    !only(t, textKeys) ||
    t.textAutoResize !== 'WIDTH_AND_HEIGHT' ||
    !guid(t.inheritTextStyleID) ||
    !isEqual(t.transform, translation(0, 0)) ||
    !only(h, badgeKeys) ||
    h.visible !== false ||
    !isTranslation(h) ||
    !only(k, textKeys) ||
    !badgeOutline(h, h.fillGeometry, blobs)
  )
    return 'sources'
  const hiddenAuthored = patches(sym.symbolOverrides, [base, t])
  const authored = hiddenAuthored ?? patches(sym.symbolOverrides, [base, t, h]),
    cache = patches(placed.derivedSymbolData, [r, d, t, h, k])
  if (!authored || !cache) return 'paths'
  const [sizeClaim, textClaim, visibilityClaim] = authored,
    shown = visibilityClaim !== undefined,
    [rowCache, divCache, textCache, badgeCache, labelCache] = cache
  if (
    !isEqual(sizeClaim, { guidPath: path(base), size: b }) ||
    (shown && !isEqual(visibilityClaim, { guidPath: path(h), visible: true })) ||
    !only(textClaim, ['guidPath', 'textData', 'fillPaints']) ||
    (Object.hasOwn(textClaim, 'fillPaints') &&
      !isEqual(textClaim.fillPaints, (title.authoredText ?? t).fillPaints))
  )
    return 'claims'
  const line = box(textCache.size)
  if (
    !line ||
    line.y !== header.y ||
    line.x > b.x ||
    !only(textCache, ['guidPath', 'size', 'textData'])
  )
    return 'text-box'
  const proof = provePlainTextRun(textClaim.textData, textCache.textData, line, t)
  if (!proof) return 'text-wire'
  const rectangle = { x: b.x, y: 1 }
  const spacing = number(r.stackSpacing)
  const badgeX = line.x + (spacing ?? 0)
  const badgeY = (header.y - badgeBox.y) / 2
  if (shown) {
    const inner = box(k.size),
      left = number(h.stackPaddingLeft),
      right = number(h.stackPaddingRight),
      top = number(h.stackPaddingTop),
      bottom = number(h.stackPaddingBottom)
    if (
      !inner ||
      left === undefined ||
      right === undefined ||
      top === undefined ||
      bottom === undefined ||
      [left, right, top, bottom].some((value) => value < 0) ||
      spacing === undefined ||
      spacing < 0 ||
      badgeY < 0 ||
      badgeX + badgeBox.x > b.x ||
      badgeBox.x !== inner.x + left + right ||
      badgeBox.y !== inner.y + top + bottom ||
      !stackFlags(h, 'HORIZONTAL', 'RESIZE_TO_FIT', 'RESIZE_TO_FIT') ||
      h.stackSpacing !== 0 ||
      h.stackPrimaryAlignItems !== 'CENTER' ||
      h.stackCounterAlignItems !== 'CENTER' ||
      !isEqual(h.transform, translation(titleBox.x + spacing, badgeY)) ||
      !isEqual(k.transform, translation(left, top)) ||
      k.textAutoResize !== 'WIDTH_AND_HEIGHT'
    )
      return 'visible-layout'
  }
  if (
    !isEqual(rowCache, { guidPath: path(r), size: { x: b.x, y: header.y } }) ||
    !only(divCache, ['guidPath', 'size', 'fillGeometry']) ||
    (!isEqual(divCache.size, rectangle) && !(divCache.size === undefined && a.x === b.x)) ||
    !exactRectangle(divCache.fillGeometry, rectangle, blobs) ||
    !isEqual(badgeCache, {
      guidPath: path(h),
      size: badgeBox,
      fillGeometry: badgeCache.fillGeometry,
      ...(shown ? { transform: translation(badgeX, badgeY) } : {})
    }) ||
    !badgeOutline(h, badgeCache.fillGeometry, blobs) ||
    !isEqual(labelCache, { guidPath: path(k) })
  )
    return 'cache'

  const master = g.getNode(ctx.nodeIds.get(m.id) ?? '')
  const [rn, dn] = g.getChildren(n.id),
    [tn, hn] = rn ? g.getChildren(rn.id) : [],
    [kn] = hn ? g.getChildren(hn.id) : []
  const sources = [row, div, title, badge, label].map((layer) =>
    g.getNode(ctx.nodeIds.get(layer.id) ?? '')
  )
  const [rs, ds, ts, hs, ks] = sources
  if (
    master?.type !== 'COMPONENT' ||
    !rs ||
    !ds ||
    !ts ||
    !hs ||
    !ks ||
    !rn ||
    !dn ||
    !tn ||
    !hn ||
    !kn ||
    master.childIds.length !== 2 ||
    n.childIds.length !== 2 ||
    rs.childIds.length !== 2 ||
    rn.childIds.length !== 2 ||
    hs.childIds.length !== 1 ||
    hn.childIds.length !== 1 ||
    !isEqual(master.childIds, [rs.id, ds.id]) ||
    !isEqual(rs.childIds, [ts.id, hs.id]) ||
    !isEqual(hs.childIds, [ks.id]) ||
    [
      [rs, rn, 'FRAME'],
      [ds, dn, 'RECTANGLE'],
      [ts, tn, 'TEXT'],
      [hs, hn, 'FRAME'],
      [ks, kn, 'TEXT']
    ].some(
      ([s, c, type]) => (s as N).type !== type || (c as N).type !== type || (c as N).componentId
    )
  )
    return 'scene-structure'
  if (
    n.layoutMode !== 'VERTICAL' ||
    n.primaryAxisSizing !== 'HUG' ||
    n.counterAxisSizing !== 'FIXED' ||
    n.width !== b.x ||
    n.height !== b.y ||
    !share(master, n, ['x', 'y', 'width', 'layoutAlignSelf']) ||
    n.layoutAlignSelf !==
      (placed.stackChildCounterSizing === 'RESIZE_TO_FIT' ? 'STRETCH' : 'AUTO') ||
    rn.layoutAlignSelf !== 'STRETCH' ||
    dn.layoutAlignSelf !== 'STRETCH' ||
    rn.width !== b.x ||
    dn.width !== b.x ||
    !share(rs, rn, ['width', 'boundVariables', 'variableBindingScales']) ||
    !share(ds, dn, ['width', 'fillGeometry']) ||
    ds.fillGeometry.length ||
    dn.fillGeometry.length !== 1 ||
    !share(hs, hn, [
      'fillGeometry',
      'boundVariables',
      'variableBindingScales',
      ...(shown ? ['visible', 'x', 'y', 'derivedLayout'] : [])
    ]) ||
    hs.fillGeometry.length !== 1 ||
    hn.fillGeometry.length !== 1 ||
    hn.visible !== shown ||
    (shown &&
      (hn.x !== badgeX ||
        hn.y !== badgeY ||
        !tn.visible ||
        !kn.visible ||
        !ks.derivedTextGlyphs?.length ||
        !isEqual(hn.derivedLayout, {
          x: badgeX,
          y: badgeY,
          width: badgeBox.x,
          height: badgeBox.y
        }))) ||
    !share(ks, kn)
  )
    return 'scene-layout'
  const rowBinding = sameLayoutBindings(g, rs, rn, ['itemSpacing'])
  const badgeBindings = sameLayoutBindings(g, hs, hn, paddingFields)
  const radii = shown ? visibleRadiusPlan(ctx, h, hs, hn) : undefined
  if (!rowBinding || !badgeBindings || (shown && !radii)) return 'scene-bindings'
  if (
    !ts.textStyleId ||
    ts.textStyleId !== tn.textStyleId ||
    tn.text !== proof.text ||
    tn.width !== proof.width ||
    tn.height !== proof.height ||
    tn.derivedTextGlyphs?.length !== proof.glyphs ||
    !ts.derivedTextGlyphs?.length ||
    ts.styleRuns.length ||
    tn.styleRuns.length ||
    ts.textParagraphs.length ||
    tn.textParagraphs.length ||
    ts.boundVariables.text ||
    tn.boundVariables.text ||
    !share(ts, tn, ['width', 'text', 'autoRename', 'derivedLayout', 'derivedTextGlyphs'])
  )
    return 'scene-text'

  g.updateNode(rn.id, { componentId: rs.id, ...rowBinding })
  g.updateNode(dn.id, { componentId: ds.id, fillGeometry: [] })
  g.updateNode(tn.id, { componentId: ts.id })
  const badgeEdit: Partial<N> = { componentId: hs.id, ...badgeBindings }
  if (radii) {
    badgeEdit.derivedLayout = null
    badgeEdit.boundVariables = { ...radii.copy.boundVariables, ...badgeBindings.boundVariables }
    badgeEdit.variableBindingScales = {
      ...radii.copy.variableBindingScales,
      ...badgeBindings.variableBindingScales
    }
  }
  g.updateNode(hn.id, badgeEdit)
  // Defer the single shared master's new bindings until all previews have
  // compared against the old state, including existing hidden variants.
  if (radii) ctx.badgeSourceBindings.set(hs.id, radii.source)
  g.updateNode(kn.id, { componentId: ks.id })
  g.updateNode(n.id, { type: 'INSTANCE', componentId: master.id })
  recordInstanceOverride(g, n.id, ['width', 'height'])
  recordInstanceOverride(g, tn.id, ['text'])
  if (shown) recordInstanceOverride(g, hn.id, ['visible'])
  return 'linked'
}
