import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage as R } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import { ownValues } from '../assigned-values'
import { hover, type Context } from '../fixed-control'
import { sharedFace } from '../numeric'
import { record, list, guid, fieldValue, type PixsoLayer as L } from '../wire'
import { cache, commands } from './cache'
import { clickArchive } from './click'
import type { declarations } from './declarations'
import { actual, only } from './wire'

type Group = NonNullable<ReturnType<typeof declarations>>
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
    return undefined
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
    return undefined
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
function fixedPlacement(parent: N | undefined, n: N, r: R, master: R) {
  return !(
    parent?.type !== 'FRAME' ||
    parent.layoutMode !== 'VERTICAL' ||
    Math.fround(parent.width - parent.paddingLeft - parent.paddingRight) !== n.width ||
    n.layoutAlignSelf !== 'STRETCH' ||
    r.stackChildCounterSizing !== 'RESIZE_TO_FIT' ||
    r.stackPrimarySizing !== 'FIXED' ||
    master.stackPrimarySizing !== 'RESIZE_TO_FIT' ||
    fieldValue(master, 'stackChildCounterSizing') !== undefined
  )
}
function anchorFrame(ctx: Context, n: N, layer: L, master: L, fixed: boolean) {
  return !(
    n.childIds.length !== 3 ||
    n.type !== 'FRAME' ||
    !n.visible ||
    n.layoutMode !== 'HORIZONTAL' ||
    n.primaryAxisSizing !== (fixed ? 'FIXED' : 'HUG') ||
    n.counterAxisSizing !== 'HUG' ||
    n.height !== 24 ||
    n.width <= 0 ||
    ctx.replacedPaints.has(layer.id) ||
    ctx.replacedPaints.has(master.id)
  )
}
function rootOverride(root: R, r: R, master: L, n: N, fixed: boolean) {
  return !(
    !only(root, 'guidPath', 'name', 'size', 'stackPrimarySizing', 'prototypeInteractions') ||
    !isEqual(root.guidPath, { guids: [master.raw.guid] }) ||
    root.name !== r.name ||
    root.name !== n.name ||
    !isEqual(root.size, r.size) ||
    !isEqual(root.size, { x: n.width, y: n.height }) ||
    (fieldValue(root, 'stackPrimarySizing') ?? 'RESIZE_TO_FIT') !==
      (fixed ? 'FIXED' : 'RESIZE_TO_FIT')
  )
}
function placementParity(ctx: Context, n: N, r: R, master: L, clicks: boolean, fixed: boolean) {
  const placementKeys = [
    ...skip,
    ...(clicks ? ['prototypeInteractions'] : []),
    ...(fixed ? ['stackPrimarySizing', 'stackChildCounterSizing'] : [])
  ]
  const description = fieldValue(r, 'symbolDescription')
  if (
    (description !== undefined && description !== master.raw.symbolDescription) ||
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
    return false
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
    return false
  return true
}
function titlePlacement(left: N, t: N, right: N, n: N, title: L, source: N, fixed: boolean) {
  return !(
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
}
function titlePaint(ctx: Context, style: R, t: N, source: N, paint: L, p: N | undefined) {
  return !(
    p?.sharedStyleType !== 'FILL' ||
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
    t.fills.length !== 1
  )
}
function titleMetrics(t: N) {
  return !(
    t.fontSize !== 16 ||
    t.fontWeight !== 400 ||
    t.italic ||
    !isEqual(t.lineHeight, { value: 24, unit: 'PIXELS' }) ||
    !isEqual(t.letterSpacing, { value: 0, unit: 'PERCENT' })
  )
}
function titleStyle(style: R, title: L, fixed: boolean, paint: L) {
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
    return false
  return true
}
function titleFace(t: N, detached: boolean, shared: ReturnType<typeof sharedFace> | false) {
  return !(detached
    ? t.textStyleId !== null ||
      t.fontFamily !== 'Golos Text' ||
      t.fontStyle !== 'Regular' ||
      t.textDecoration !== 'UNDERLINE'
    : !shared || shared.textDecoration !== 'NONE' || t.textDecoration !== 'NONE')
}
function pairPlacement(
  ctx: Context,
  group: Group,
  m: N,
  n: N,
  t: N,
  fixed: boolean,
  values: NonNullable<ReturnType<typeof ownValues>>
) {
  const g = ctx.graph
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
  function pair(a: N, b: N): boolean {
    const desired = group.edits.get(a.id)?.componentPropertyReferences ?? [],
      ref = desired.at(0)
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
  return pair(m, n) && edits.size === 10 ? edits : undefined
}
function anchorChildren(children: L[] | undefined): children is L[] {
  return (
    !!children &&
    children.length === 3 &&
    children[0].kind === 'FRAME' &&
    children[1].kind === 'TEXT' &&
    children[2].kind === 'FRAME'
  )
}
function placementOverrides(s: R | undefined, length: number) {
  return (
    !!s &&
    only(s, 'symbolID', 'symbolOverrides', 'uniformScaleFactor') &&
    (fieldValue(s, 'uniformScaleFactor') ?? 1) === 1 &&
    length === 2
  )
}
function cleanPlacementFields(n: N, r: R) {
  return !(
    n.source.fig.symbolOverrides.length ||
    r.overrideKey ||
    r.componentPropDef ||
    r.componentPropRef ||
    r.overriddenSymbolID ||
    (fieldValue(r, 'derivedSymbolDataLayoutVersion') ?? 3) !== 3
  )
}
function placementEnvelope(ctx: Context, group: Group, master: L, layer: L, n: N) {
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
  if (fixed && !fixedPlacement(parent, n, r, master.raw)) return undefined
  if (!scope || !m || !anchorChildren(children)) return undefined
  if (!anchorFrame(ctx, n, layer, master, fixed)) return undefined
  if (
    !placementOverrides(s, overrides.length) ||
    !root ||
    !style ||
    !rootOverride(root, r, master, n, fixed)
  )
    return undefined
  if (!cleanPlacementFields(n, r)) return undefined
  if (!placementParity(ctx, n, r, master, clicks, fixed)) return undefined
  return { scope, m, children, root, style, clicks, fixed }
}
function placementTitle(
  ctx: Context,
  master: L,
  layer: L,
  n: N,
  envelope: NonNullable<ReturnType<typeof placementEnvelope>>
) {
  const { scope, m, children, root, style, clicks, fixed } = envelope
  const r = layer.raw
  const [left, t, right] = ctx.graph.getChildren(n.id),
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
    !titlePlacement(left, t, right, n, title, source, fixed)
  )
    return undefined
  const paint = ctx.layers.get(guid(style.inheritFillStyleID) ?? ''),
    p = paint && actual(ctx, paint),
    detached = guid(style.inheritTextStyleID) === '4294967295:4294967295',
    shared = !detached && sharedFace(ctx, style, title, t, layout)
  if (
    !paint ||
    !titlePaint(ctx, style, t, source, paint, p) ||
    !titleMetrics(t) ||
    !titleStyle(style, title, fixed, paint) ||
    !titleFace(t, detached, shared)
  )
    return undefined
  return { t, assignments, archive }
}
export function provePlacement(ctx: Context, group: Group, master: L, layer: L, n: N) {
  const envelope = placementEnvelope(ctx, group, master, layer, n)
  if (!envelope) return undefined
  const title = placementTitle(ctx, master, layer, n, envelope)
  if (!title) return undefined
  const { m, root, fixed } = envelope
  const { t, assignments, archive } = title
  const g = ctx.graph
  const edits = pairPlacement(ctx, group, m, n, t, fixed, assignments)
  if (!edits) return undefined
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
