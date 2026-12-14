import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage as R, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'
import { GeometryCommand, KAPPA, readGeometryBlob } from '@open-pencil/scene-graph/geometry'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { HeadingDividerContext } from '../heading-divider'
import { provePlainTextRun } from '../plain-label'
import { exactRectangle } from '../rectangle-cache'
import {
  blob,
  fieldValue,
  guid,
  list,
  number,
  record,
  validPath,
  type PixsoLayer as L
} from '../wire'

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
  const contour = { index: 0, ok: true }
  let start: number[] = []
  readGeometryBlob(bytes, (op, xy) => {
    const i = contour.index
    const expected = sequence.at(i)
    if (!i) start = [...xy]
    if (i === 8) contour.ok &&= isEqual(xy, start)
    let cmd: number = GeometryCommand.CLOSE
    if (i === 0) cmd = GeometryCommand.MOVE
    else if (expected?.length === 6) cmd = GeometryCommand.CUBIC
    else if (expected?.length === 2) cmd = GeometryCommand.LINE
    contour.ok &&=
      !!expected &&
      op === cmd &&
      xy.length === expected.length &&
      xy.every((x, j) => {
        const target = expected[j]
        return target === 0 || target === (j % 2 ? h : w)
          ? x === target
          : Math.abs(x - Math.fround(target)) <= epsilon
      })
    contour.index++
  })
  return contour.ok && contour.index === sequence.length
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
  if (!Array.isArray(v) || v.length !== sources.length) return undefined
  const rows: R[] = []
  for (const source of sources) {
    const matches = v.map(record).filter((row) => isEqual(row?.guidPath, path(source)))
    const [match] = matches
    if (matches.length !== 1 || !match) return undefined
    rows.push(match)
  }
  return rows
}

function headingMaster(layers: HeadingDividerContext['layers'], l: L, n: N) {
  const placed = l.raw,
    sym = record(placed.symbolData),
    target = guid(sym?.symbolID)
  const m = target ? layers.get(target) : undefined
  if (
    m?.kind !== 'SYMBOL' ||
    !sym ||
    n.type !== 'FRAME' ||
    !only(sym, ['symbolID', 'symbolOverrides', 'uniformScaleFactor']) ||
    (fieldValue(sym, 'uniformScaleFactor') ?? 1) !== 1
  )
    return undefined
  return { m, placed, sym }
}

function headingRootBoxes(base: R, placed: R) {
  const a = box(base.size),
    b = box(placed.size),
    childSizing = fieldValue(placed, 'stackChildCounterSizing')
  if (
    !a ||
    !b ||
    a.y !== b.y ||
    !stackFlags(base, 'VERTICAL', 'RESIZE_TO_FIT', 'FIXED') ||
    !stableStack(base) ||
    base.stackChildCounterSizing !== 'RESIZE_TO_FIT' ||
    (childSizing !== undefined && childSizing !== 'RESIZE_TO_FIT') ||
    !isTranslation(base) ||
    !isTranslation(placed) ||
    !only(base, roots) ||
    !only(placed, [...roots, 'symbolData', 'derivedSymbolData'])
  )
    return undefined
  if (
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
    return undefined
  return { a, b }
}

function headingRoleLayers(children: HeadingDividerContext['children'], m: L) {
  const top = children.get(m.id),
    row = top?.[0],
    div = top?.[1],
    parts = row && children.get(row.id),
    title = parts?.[0],
    badge = parts?.[1],
    content = badge && children.get(badge.id),
    label = content?.[0]
  if (top?.length !== 2 || parts?.length !== 2 || content?.length !== 1) return undefined
  return { row, div, title, badge, label }
}

function headingRoles(children: HeadingDividerContext['children'], m: L) {
  const roles = headingRoleLayers(children, m)
  if (!roles) return undefined
  const { row, div, title, badge, label } = roles
  if (
    row?.kind !== 'FRAME' ||
    div?.kind !== 'RECTANGLE' ||
    title?.kind !== 'TEXT' ||
    badge?.kind !== 'FRAME' ||
    label?.kind !== 'TEXT'
  )
    return undefined
  return { row, div, title, badge, label }
}

type HeadingChildren = NonNullable<ReturnType<typeof headingRoles>>

function headingChildren(ctx: HeadingDividerContext, m: L) {
  const roles = headingRoles(ctx.children, m)
  if (!roles) return undefined
  const { row, div, title, badge, label } = roles
  if ([div, title, label].some((x) => ctx.children.get(x.id)?.length)) return undefined
  if ([m, row, div, title, badge, label].some((x) => ctx.replacedPaints.has(x.id))) return undefined
  return roles
}

function headingSourceBoxes(
  base: R,
  a: Vector,
  { row, div, title, badge, label }: HeadingChildren
) {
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
    a.y !== header.y + gap + 1
  )
    return undefined
  if (!matchesHeaderSource(r) || !matchesDividerSource(d, a, header.y + gap)) return undefined
  if (!matchesTitleSource(t)) return undefined
  return { r, d, t, h, k, header, titleBox, badgeBox }
}

function matchesHeaderSource(r: R) {
  return !(
    !only(r, rowKeys) ||
    !stackFlags(r, 'HORIZONTAL', 'FIXED', 'RESIZE_TO_FIT') ||
    !stableStack(r) ||
    r.stackChildCounterSizing !== 'RESIZE_TO_FIT' ||
    r.stackCounterAlignItems !== 'CENTER' ||
    !inheritSpacing(r) ||
    !isEqual(r.transform, translation(0, 0))
  )
}

function matchesDividerSource(d: R, a: Vector, y: number) {
  return !(
    !only(d, dividerKeys) ||
    d.horizontalConstraint !== 'SCALE' ||
    d.verticalConstraint !== 'SCALE' ||
    d.stackChildCounterSizing !== 'RESIZE_TO_FIT' ||
    !isEqual(d.size, { x: a.x, y: 1 }) ||
    !isEqual(d.transform, translation(0, y))
  )
}

function matchesTitleSource(t: R) {
  return !(
    !only(t, textKeys) ||
    t.textAutoResize !== 'WIDTH_AND_HEIGHT' ||
    !guid(t.inheritTextStyleID) ||
    !isEqual(t.transform, translation(0, 0))
  )
}

function matchesBadgeSource(h: R, k: R, blobs: readonly V[]) {
  return !(
    !only(h, badgeKeys) ||
    h.visible !== false ||
    !isTranslation(h) ||
    !only(k, textKeys) ||
    !badgeOutline(h, h.fillGeometry, blobs)
  )
}

type HeadingSources = NonNullable<ReturnType<typeof headingSourceBoxes>>

function matchesVisibleBadgeLayout(
  sources: HeadingSources,
  b: Vector,
  spacing: number | undefined,
  badgeX: number,
  badgeY: number
) {
  const { h, k, badgeBox, titleBox } = sources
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
    badgeBox.y !== inner.y + top + bottom
  )
    return false
  if (
    !stackFlags(h, 'HORIZONTAL', 'RESIZE_TO_FIT', 'RESIZE_TO_FIT') ||
    h.stackSpacing !== 0 ||
    h.stackPrimaryAlignItems !== 'CENTER' ||
    h.stackCounterAlignItems !== 'CENTER' ||
    !isEqual(h.transform, translation(titleBox.x + spacing, badgeY)) ||
    !isEqual(k.transform, translation(left, top)) ||
    k.textAutoResize !== 'WIDTH_AND_HEIGHT'
  )
    return false
  return true
}

function matchesHeadingCache(
  blobs: readonly V[],
  sources: HeadingSources,
  cache: R[],
  a: Vector,
  b: Vector,
  shown: boolean,
  badgeX: number,
  badgeY: number
) {
  const { r, h, k, header, badgeBox } = sources
  const [rowCache, divCache, , badgeCache, labelCache] = cache
  const rectangle = { x: b.x, y: 1 }
  if (
    !isEqual(rowCache, { guidPath: path(r), size: { x: b.x, y: header.y } }) ||
    !only(divCache, ['guidPath', 'size', 'fillGeometry']) ||
    (!isEqual(divCache.size, rectangle) &&
      !(fieldValue(divCache, 'size') === undefined && a.x === b.x)) ||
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
    return false
  return true
}

function headingTextClaim(base: R, b: Vector, title: L, sources: HeadingSources, authored: R[]) {
  const { t, h } = sources
  const [sizeClaim, textClaim] = authored
  const visibilityClaim = authored.at(2)
  const shown = visibilityClaim !== undefined
  if (
    !isEqual(sizeClaim, { guidPath: path(base), size: b }) ||
    (shown && !isEqual(visibilityClaim, { guidPath: path(h), visible: true })) ||
    !only(textClaim, ['guidPath', 'textData', 'fillPaints']) ||
    (Object.hasOwn(textClaim, 'fillPaints') &&
      !isEqual(textClaim.fillPaints, (title.authoredText ?? t).fillPaints))
  )
    return undefined
  return { textClaim, shown }
}

export function headingWireProof(ctx: HeadingDividerContext, l: L, n: N) {
  const root = headingMaster(ctx.layers, l, n)
  if (!root) return 'root'
  const { m, placed, sym } = root
  const base = m.raw
  const boxes = headingRootBoxes(base, placed)
  if (!boxes) return 'root'
  const { a, b } = boxes
  const children = headingChildren(ctx, m)
  if (!children) return 'structure'
  const sources = headingSourceBoxes(base, a, children)
  if (!sources || !matchesBadgeSource(sources.h, sources.k, ctx.blobs)) return 'sources'
  const { r, d, t, h, k, header, badgeBox } = sources
  const hiddenAuthored = patches(sym.symbolOverrides, [base, t])
  const authored = hiddenAuthored ?? patches(sym.symbolOverrides, [base, t, h]),
    cache = patches(placed.derivedSymbolData, [r, d, t, h, k])
  if (!authored || !cache) return 'paths'
  const claim = headingTextClaim(base, b, children.title, sources, authored)
  if (!claim) return 'claims'
  const { shown, textClaim } = claim
  const textCache = cache[2]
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
  const spacing = number(r.stackSpacing)
  const badgeX = line.x + (spacing ?? 0)
  const badgeY = (header.y - badgeBox.y) / 2
  if (shown && !matchesVisibleBadgeLayout(sources, b, spacing, badgeX, badgeY))
    return 'visible-layout'
  if (!matchesHeadingCache(ctx.blobs, sources, cache, a, b, shown, badgeX, badgeY)) return 'cache'
  return { m, children, placed, b, shown, proof, badgeBox, badgeX, badgeY }
}

export type HeadingWireProof = Exclude<ReturnType<typeof headingWireProof>, string>
