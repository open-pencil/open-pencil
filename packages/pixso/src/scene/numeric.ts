// Fixed navigation row with a filling title and a hidden numeric preview. The badge
// is not a swap: only its visibility is a property of the containing component.
import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage as R, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import * as instanceOverrides from '@open-pencil/scene-graph/instances/overrides'

import { ownValues } from './assigned-values'
import { deletedClicks } from './deleted-click'
import { badgeSource, rowChildren, type RowChildren } from './numeric/badge'
import { matchingCache } from './numeric/cache'
import { declarations } from './numeric/declarations'
import { actual, only, size, path, outline } from './numeric/snapshot'
import { assignedToken, type Context } from './numeric/token'
import { face } from './numeric/typography'
import { fieldValue, guid, list, record, type PixsoLayer as L } from './wire'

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
    target?.sharedStyleType !== 'TEXT' ||
    !target.source.id ||
    target.source.id !== copy.textStyleId ||
    layer.raw.isSoftDeleted ||
    layer.raw.variableConsumptionMap ||
    layer.raw.isOverrideOverTextStyle ||
    !isEqual(layer.raw.guid, override.inheritTextStyleID) ||
    isEqual(source.raw.inheritTextStyleID, override.inheritTextStyleID)
  )
    return undefined
  return sharedMetrics(layer, target, override, source, copy, layout) ? target : undefined
}

// A redirected style must describe the exact decoded face and cached font metadata.
function sharedMetrics(
  layer: L,
  target: N,
  override: R,
  source: L,
  copy: N,
  layout: V | undefined
) {
  const font = record(layer.raw.fontName),
    meta = list(record(layer.raw.textData)?.fontMetaData)
  if (
    font?.postscript !== 'GolosText-Regular' ||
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
    return undefined
  return true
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
type Group = NonNullable<ReturnType<typeof declarations>>

// Prove the outer wire shape and all root fields not accounted for by a local edit.
function rootSnapshot(ctx: Context, scope: Group, master: L, layer: L, n: N) {
  const m = actual(ctx, master),
    r = layer.raw,
    alias = scope.scopes.get(master.id),
    symbol = record(r.symbolData),
    [a, b, c] = list(symbol?.symbolOverrides).map(record)
  if (
    m?.type !== 'COMPONENT' ||
    !alias ||
    m.childIds.length !== 2 ||
    n.childIds.length !== 2 ||
    !symbol ||
    !only(symbol, 'symbolID', 'uniformScaleFactor', 'symbolOverrides') ||
    (fieldValue(symbol, 'uniformScaleFactor') ?? 1) !== 1 ||
    list(symbol.symbolOverrides).length !== 3 ||
    !a ||
    !b ||
    !c
  )
    return undefined
  const stretch = r.stackChildCounterSizing === 'RESIZE_TO_FIT',
    neutralKeys = stretch ? [...neutral, 'stackChildCounterSizing'] : neutral
  const missingFill = stretch && compactFillOmission(r, master, a)
  const comparable = missingFill ? { ...r, fillPaints: master.raw.fillPaints } : r
  if (!sameRootSnapshot(ctx, layer, master, comparable, neutralKeys)) return undefined
  return { m, r, alias, a, b, c, stretch, comparable, missingFill }
}

// Synthesize a comparable wire snapshot only provisionally: placementKind still
// requires a tombstone proof before accepting the omitted fill.
function compactFillOmission(r: R, master: L, root: R) {
  return (
    !Object.hasOwn(r, 'fillPaints') &&
    Array.isArray(master.raw.fillPaints) &&
    isEqual(root.fillPaints, []) &&
    Object.hasOwn(root, 'prototypeInteractions')
  )
}

function sameRootSnapshot(ctx: Context, layer: L, master: L, comparable: R, neutralKeys: string[]) {
  const r = layer.raw
  return (
    !ctx.replacedPaints.has(layer.id) &&
    !ctx.replacedPaints.has(master.id) &&
    isEqual(omit(comparable, neutralKeys), omit(master.raw, neutralKeys)) &&
    !r.componentPropDef &&
    !r.overrideKey &&
    !master.raw.prototypeInteractions &&
    (fieldValue(r, 'derivedSymbolDataLayoutVersion') ?? 3) === 3
  )
}

type RootSnapshot = NonNullable<ReturnType<typeof rootSnapshot>>

// Compact placement must be justified by a witnessed token or a verified shared face.
// A missing fill snapshot requires the stronger tombstone proof.
function placementKind(
  ctx: Context,
  scope: Group,
  master: L,
  n: N,
  rows: RowChildren,
  { m, r, alias, a, b, stretch, comparable, missingFill }: RootSnapshot
) {
  const { t, titleLayer } = rows
  const token = stretch ? assignedToken(ctx, r, alias, t) : undefined,
    parent = n.parentId ? ctx.graph.getNode(n.parentId) : undefined
  const [line, mark, value] = list(r.derivedSymbolData).map(record)
  const shared = stretch && !token ? sharedFace(ctx, b, titleLayer, t, line?.textData) : undefined
  const tombstone =
    shared && a.prototypeInteractions ? deletedClicks(ctx, master, m, comparable, n, a) : undefined
  if (missingFill && !tombstone) return undefined
  if (stretch && ((!token && !shared) || !fitsVerticalParent(n, parent))) return undefined
  if (
    token &&
    (n.name !== scope.n.name ||
      n.height !== m.height ||
      r.stackCounterSizing !== 'RESIZE_TO_FIT' ||
      !isEqual(a, { guidPath: a.guidPath, size: a.size }))
  )
    return undefined
  return { token, shared, tombstone, line, mark, value }
}

function fitsVerticalParent(n: N, parent: N | undefined) {
  return (
    parent?.type === 'FRAME' &&
    parent.layoutMode === 'VERTICAL' &&
    n.width === parent.width - parent.paddingLeft - parent.paddingRight
  )
}

type PlacementKind = NonNullable<ReturnType<typeof placementKind>>

function rowAssignments(
  scope: Group,
  r: R,
  alias: RootSnapshot['alias'],
  n: N,
  { title, badge, t, original }: RowChildren,
  token: PlacementKind['token']
) {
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
    return undefined
  return { assigned, textRef, flagRef }
}

// Keep the root and both text overrides scoped to their exact source paths.
function matchingOverrides(
  master: L,
  n: N,
  { a, b, c, r }: RootSnapshot,
  { t, num, titleLayer, badgeLayer }: RowChildren,
  source: L,
  { token, shared, tombstone }: PlacementKind
) {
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
    return undefined
  return true
}

function matchingLayout(
  ctx: Context,
  n: N,
  { m, r, stretch }: RootSnapshot,
  { t, hidden, num }: RowChildren,
  { token, shared, tombstone }: PlacementKind
) {
  if (
    m.layoutMode !== 'HORIZONTAL' ||
    m.primaryAxisSizing !== 'FIXED' ||
    m.counterAxisSizing !== 'HUG' ||
    n.counterAxisSizing !== (token || tombstone ? 'HUG' : 'FIXED') ||
    n.layoutAlignSelf !== (stretch ? 'STRETCH' : 'AUTO') ||
    !fillingTitle(n, t, shared) ||
    hidden.layoutMode !== 'VERTICAL' ||
    hidden.width !== num.width + hidden.paddingLeft + hidden.paddingRight ||
    hidden.height !== num.height ||
    !outline(ctx, r.fillGeometry, n, 8, !!shared)
  )
    return undefined
  return true
}

function fillingTitle(n: N, t: N, shared: N | undefined) {
  if (
    t.layoutGrow !== 1 ||
    t.textAutoResize !== 'HEIGHT' ||
    t.x !== n.paddingLeft ||
    t.y !== n.paddingTop ||
    t.width !== n.width - n.paddingLeft - n.paddingRight ||
    (t.height !== 20 && !(shared && t.height === 40 && n.height === 60)) ||
    n.height < t.height + n.paddingTop + n.paddingBottom
  )
    return false
  return true
}

// Only the explicitly proved overrides and layout differences may survive linking.
function matchingPreview(
  m: N,
  n: N,
  { title, badge, t, hidden, num, original }: RowChildren,
  stretch: boolean,
  shared: N | undefined
) {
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
    return undefined
  return true
}

function plan(
  ctx: Context,
  scope: Group,
  master: L,
  layer: L,
  n: N,
  numericAxes: readonly string[]
) {
  const root = rootSnapshot(ctx, scope, master, layer, n)
  if (!root) return undefined
  const { m, r, alias, c, stretch } = root
  const rows = rowChildren(ctx, m, n, master)
  if (!rows) return undefined
  const badgeProof = badgeSource(ctx, m, rows)
  if (!badgeProof) return undefined
  const variant = placementKind(ctx, scope, master, n, rows, root)
  if (!variant) return undefined
  const { token, shared, tombstone } = variant
  const values = rowAssignments(scope, r, alias, n, rows, token)
  if (!values || !matchingOverrides(master, n, root, rows, badgeProof.source, variant))
    return undefined
  if (!matchingLayout(ctx, n, root, rows, variant)) return undefined
  if (!matchingCache(ctx, r, c, variant, rows, badgeProof, !!shared, !!tombstone)) return undefined
  if (!matchingPreview(m, n, rows, stretch, shared)) return undefined
  const { assigned, textRef, flagRef } = values
  const { title, badge, t, hidden, num, original } = rows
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
