// An opt-in fixed row with a filling text label and a stretched, initially hidden border.
// This profile does not bind icon swaps or infer a destination from a display name.
import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage as R, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N, SceneGraph } from '@open-pencil/scene-graph'
import { readGeometryBlob } from '@open-pencil/scene-graph/geometry'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import { ownValues } from './assigned-values'
import { declarations } from './fixed-control/declarations'
import {
  iconCache,
  placedBounds,
  placedChildren,
  placementCache,
  type PlacedChildren,
  type IconSource
} from './fixed-control/preview'
import { actual, cacheRows, only, path, type Edits } from './fixed-control/wire-proof'
import { fieldValue, record, list, guid, type PixsoLayer as L } from './wire'

export type Context = {
  graph: SceneGraph
  nodeIds: ReadonlyMap<string, string>
  layers: ReadonlyMap<string, L>
  children: ReadonlyMap<string, L[]>
  blobs: readonly V[]
  replacedPaints: ReadonlySet<string>
}
function hoverEvent(data: R) {
  const event = { interactionType: 'ON_HOVER' }
  if (
    !isEqual(data, event) &&
    !isEqual(data, {
      ...event,
      interactionMaintained: false,
      interactionDuration: 0,
      keyTrigger: {},
      voiceEventPhrase: '',
      transitionTimeout: 0,
      delayMs: 0
    })
  )
    return undefined
  return event
}

function swapAction(action: R) {
  const a = {
    transitionNodeID: action.transitionNodeID,
    connectionType: 'INTERNAL_NODE',
    navigationType: 'SWAP_STATE'
  }
  const zero = { sessionID: 0, localID: 0 }
  if (
    !isEqual(action, a) &&
    !isEqual(action, {
      ...a,
      transitionType: 'INSTANT_TRANSITION',
      transitionDuration: 300,
      easingType: 'LINEAR',
      transitionShouldSmartAnimate: false,
      connectionURL: '',
      overlayRelativePosition: { x: 0, y: 0 },
      transitionPreserveScroll: false,
      easingFunction: [0, 0, 1, 1],
      overflowType: 'NONE',
      extraScrollOffset: { x: 0, y: 0 },
      targetVariable: {
        id: { guid: zero },
        nodeFieldAlias: { stablePathToNode: { guids: [] }, nodeField: 'MISSING', indexOrKey: '' }
      },
      targetVariableSetID: { guid: zero },
      targetVariableModeID: zero,
      conditionalActions: [],
      transitionResetVideoPosition: false,
      transitionResetScrollPosition: false,
      transitionResetInteractiveComponents: false,
      mediaSkipToTime: 0,
      mediaSkipByAmount: 3,
      mediaAction: 'TOGGLE_PLAY_PAUSE'
    })
  )
    return undefined
  return a
}

function sameSetDestination(source: L, destination: L) {
  return (
    destination.id !== source.id &&
    destination.parent === source.parent &&
    destination.kind === 'SYMBOL'
  )
}

function isHoverComponent(node: N) {
  return node.type === 'COMPONENT' && /^\d+:\d+$/.test(node.id)
}

function activeHoverRow(row: R, id: string) {
  return id !== '0:0' && row.isDeleted === false && only(row, 'id', 'event', 'actions', 'isDeleted')
}

// PIX may spell out the default event fields; refuse any unaccounted action or timing.
export function hover(ctx: Context, m: L) {
  const events = list(m.raw.prototypeInteractions),
    e = record(events[0]),
    data = record(e?.event),
    actions = list(e?.actions),
    action = record(actions[0]),
    id = guid(e?.id),
    destination = ctx.layers.get(guid(action?.transitionNodeID) ?? '')
  if (
    !e ||
    !id ||
    !activeHoverRow(e, id) ||
    events.length !== 1 ||
    actions.length !== 1 ||
    !data ||
    !action ||
    !destination ||
    !sameSetDestination(m, destination)
  )
    return undefined
  const target = actual(ctx, destination)
  if (!target || !isHoverComponent(target)) return undefined
  const event = hoverEvent(data)
  if (!event) return undefined
  const a = swapAction(action)
  if (!a) return undefined
  const [sessionID, localID] = target.id.split(':').map(Number)
  return [
    {
      id: structuredClone(e.id),
      event,
      actions: [{ ...a, transitionNodeID: { sessionID, localID } }],
      isDeleted: false
    }
  ]
}

// Reject a valid blob from another occurrence: closed paths alone say nothing about size.
export function outlinePair(
  node: N,
  other: N,
  field: 'fillGeometry' | 'strokeGeometry',
  icon = false
) {
  const left = node[field].at(0),
    right = other[field].at(0)
  if (!left || !right || left.windingRule !== right.windingRule) return false
  const commands = (bytes: Uint8Array) => {
    const a: number[][] = []
    readGeometryBlob(bytes, (op, v) => a.push([op, ...v]))
    return a
  }
  const a = commands(left.commandsBlob),
    b = commands(right.commandsBlob)
  if (a.length !== b.length || !a.length) return false
  if (!icon) {
    const pad = field === 'fillGeometry' ? 0 : node.strokeWeight
    for (const [path, n] of [
      [a, node],
      [b, other]
    ] as const) {
      if (
        path.length !== (pad ? 64 : 10) ||
        n.cornerRadius !== 8 ||
        n.width <= 32 ||
        n.height <= 32
      )
        return false
      for (const axis of [0, 1]) {
        const coords = path.flatMap((row) => row.slice(1).filter((_, i) => i % 2 === axis))
        const min = coords.reduce((a, b) => Math.min(a, b), Infinity)
        const max = coords.reduce((a, b) => Math.max(a, b), -Infinity)
        if (
          Math.abs(min + pad) > 0.00005 ||
          Math.abs(max - pad - (axis ? n.height : n.width)) > 0.00005
        )
          return false
      }
    }
  }
  return a.every(
    ([op, ...coords], i) =>
      op === b[i][0] &&
      coords.length + 1 === b[i].length &&
      coords.every((x, j) => {
        const y = b[i][j + 1],
          shift = j % 2 === 0 && x > node.width / 2 ? other.width - node.width : 0
        return Math.abs(y - x - shift) <= (icon ? 0.000002 : 0.00007)
      })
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
  'componentPropAssignment',
  'componentPropDef',
  'symbolData',
  'derivedSymbolData',
  'fillGeometry',
  'strokeGeometry',
  'strokePaddingPath',
  'overlayPositionType',
  'isSymbolPublishable',
  'sharedSymbolVersion'
]
const ignored = new Set([
  'id',
  'childIds',
  'parentId',
  'source',
  'instanceOverrides',
  'derivedLayout'
])
// Only the documented root and optional text-version override may differ on the wire.
function rootOverride(m: L, n: N, r: R, symbol: R, root: R) {
  if (
    r.componentPropRef ||
    r.componentPropDef ||
    r.overriddenSymbolID ||
    r.overrideKey ||
    r.componentPropAssignments ||
    !only(symbol, 'symbolID', 'symbolOverrides', 'uniformScaleFactor') ||
    (fieldValue(symbol, 'uniformScaleFactor') ?? 1) !== 1 ||
    (fieldValue(r, 'derivedSymbolDataLayoutVersion') ?? 3) !== 3 ||
    !only(root, 'guidPath', 'name', 'size') ||
    path(root) !== m.id ||
    root.name !== n.name ||
    !isEqual(root.size, { x: n.width, y: n.height }) ||
    !isEqual(r.size, root.size)
  )
    return undefined
  return true
}

function textVersionOverride(overrides: V[], extra: R | undefined, children: L[]) {
  if (
    overrides.length !== 1 &&
    (overrides.length !== 2 ||
      !extra ||
      path(extra) !== children[0].id ||
      !only(extra, 'guidPath', 'textUserLayoutVersion') ||
      (Object.hasOwn(extra, 'textUserLayoutVersion') &&
        (extra.textUserLayoutVersion !== 5 || children[0].raw.textUserLayoutVersion !== 4)))
  )
    return undefined
  return true
}

function sameRoot(m: L, r: R, n: N) {
  if (
    !isEqual(
      omit(m.raw, [
        ...neutral,
        'componentKey',
        'sourceLibraryKey',
        'overrideKey',
        'publishID',
        'userFacingVersion',
        'horizontalConstraint',
        'verticalConstraint'
      ]),
      omit(r, [...neutral, 'editInfo', 'derivedSymbolDataLayoutVersion'])
    ) ||
    n.horizontalConstraint !== 'MIN' ||
    n.verticalConstraint !== 'MIN'
  )
    return undefined
  return true
}

function expandedIcon(ctx: Context, icon: N) {
  const union = ctx.graph.getChildren(icon.id).at(0)
  if (
    !union ||
    icon.childIds.length !== 1 ||
    union.type !== 'BOOLEAN_OPERATION' ||
    union.childIds.length !== 1
  )
    return undefined
  const vector = ctx.graph.getChildren(union.id).at(0)
  if (vector?.type !== 'VECTOR' || vector.childIds.length) return undefined
  return { union, vector }
}

// Prove the expanded icon against its own source paths before checking outer cache rows.
function iconSource(
  ctx: Context,
  n: N,
  { icon, i, error }: PlacedChildren
): IconSource | undefined {
  const placed = expandedIcon(ctx, icon)
  if (!placed) return undefined
  const { union, vector } = placed
  const inner = cacheRows(i.raw.derivedSymbolData)
  if (inner?.size !== 2) return undefined
  const origin = guid(record(i.raw.symbolData)?.symbolID),
    innerNodes = ctx.children.get(origin ?? '')
  if (innerNodes?.length !== 1 || innerNodes[0].kind !== 'BOOLEAN_OPERATION') return undefined
  const u = innerNodes[0].id,
    leaves = ctx.children.get(u)
  if (
    leaves?.length !== 1 ||
    leaves[0].kind !== 'VECTOR' ||
    !inner.has(u) ||
    !inner.has(leaves[0].id)
  )
    return undefined
  const v = leaves[0].id,
    masterIcon = actual(ctx, i),
    masterUnion = masterIcon && ctx.graph.getChildren(masterIcon.id)[0]
  if (
    !masterUnion ||
    !outlinePair(union, masterUnion, 'fillGeometry', true) ||
    !outlinePair(n, error, 'fillGeometry') ||
    !outlinePair(n, error, 'strokeGeometry')
  )
    return undefined
  return { inner, u, v, union, vector }
}

// Last, compare decoded fields before proposing any links or interaction edits.
function pairedEdits(
  ctx: Context,
  base: N,
  n: N,
  placed: PlacedChildren,
  union: N,
  group: ControlDeclarations
) {
  const { text, icon, error } = placed
  const edits: Edits = new Map()
  function pair(a: N, c: N): boolean {
    let fields: string[] = []
    if (c === n) {
      fields = [
        'type',
        'name',
        'x',
        'y',
        'width',
        'fillGeometry',
        'strokeGeometry',
        'horizontalConstraint',
        'verticalConstraint'
      ]
    } else if (c === text) fields = ['text', 'width', 'derivedTextGlyphs']
    else if (c === icon) fields = ['x']
    else if (c === error) fields = ['width', 'fillGeometry', 'strokeGeometry']
    else if (c === union) fields = ['fillGeometry']
    const refs = group.edits.get(a.id)?.componentPropertyReferences ?? []
    if (
      c.componentPropertyReferences.length ||
      (a.componentPropertyReferences.length && !isEqual(a.componentPropertyReferences, refs))
    )
      return false
    if (
      c.componentId ||
      a.childIds.length !== c.childIds.length ||
      Object.keys(a).some(
        (k) =>
          k !== 'componentPropertyReferences' &&
          !ignored.has(k) &&
          !fields.includes(k) &&
          !isEqual(a[k as keyof N], c[k as keyof N])
      )
    )
      return false
    edits.set(c.id, { componentId: a.id, ...group.edits.get(a.id) })
    return ctx.graph.getChildren(a.id).every((child, index) => {
      const copy = ctx.graph.getNode(c.childIds[index])
      return copy !== undefined && pair(child, copy)
    })
  }
  if (!pair(base, n) || edits.size !== 6) return undefined
  return edits
}

type ControlDeclarations = NonNullable<ReturnType<typeof declarations>>

function fixedFrame(n: N, base: N) {
  return (
    n.type === 'FRAME' &&
    n.visible &&
    n.childIds.length === 3 &&
    n.layoutMode === 'HORIZONTAL' &&
    n.primaryAxisSizing === 'FIXED' &&
    n.counterAxisSizing === 'HUG' &&
    n.height === base.height &&
    !(n.width <= 0)
  )
}

function fixedCandidate(ctx: Context, m: L, layer: L, n: N, group: ControlDeclarations) {
  const r = layer.raw,
    base = actual(ctx, m),
    scope = group.scopes.get(m.id),
    children = ctx.children.get(m.id),
    symbol = record(r.symbolData),
    overrides = list(symbol?.symbolOverrides),
    root = record(overrides[0]),
    extra = record(overrides[1]),
    events = hover(ctx, m)
  if (
    !base ||
    !scope ||
    !events ||
    children?.length !== 3 ||
    !symbol ||
    !root ||
    !fixedFrame(n, base) ||
    ctx.replacedPaints.has(m.id) ||
    ctx.replacedPaints.has(layer.id)
  )
    return undefined
  return { r, base, scope, children, symbol, overrides, root, extra, events }
}

function placement(ctx: Context, m: L, layer: L, n: N, group: ControlDeclarations) {
  const candidate = fixedCandidate(ctx, m, layer, n, group)
  if (!candidate) return undefined
  const { r, base, scope, children, symbol, overrides, root, extra, events } = candidate
  if (!rootOverride(m, n, r, symbol, root) || !textVersionOverride(overrides, extra, children))
    return undefined
  if (!sameRoot(m, r, n)) return undefined
  const assignments = ownValues(r, scope)
  const placed = placedChildren(ctx, n, children, assignments, group.label)
  if (!assignments || !placed || !placedBounds(ctx, r, n, placed)) return undefined
  const source = iconSource(ctx, n, placed)
  if (!source) return undefined
  const cache = placementCache(ctx, r, placed, source)
  if (!cache || !iconCache(ctx, source, cache)) return undefined
  const edits = pairedEdits(ctx, base, n, placed, source.union, group)
  if (!edits) return undefined
  for (const node of [base, n]) {
    const source = node.source
    edits.set(node.id, {
      ...edits.get(node.id),
      source: {
        ...source,
        fig: {
          ...source.fig,
          rawNodeFields: {
            ...source.fig.rawNodeFields,
            prototypeInteractions: structuredClone(events)
          }
        }
      }
    })
  }
  edits.set(n.id, {
    ...edits.get(n.id),
    type: 'INSTANCE',
    componentPropertyAssignments: assignments
  })
  return edits
}
export function fixedControls(ctx: Context) {
  const groups = new Map<string, ReturnType<typeof declarations>>(),
    installed = new Set<string>()
  return (set: L, m: L, layer: L, node: N) => {
    if (!groups.has(set.id)) groups.set(set.id, declarations(ctx, set))
    const group = groups.get(set.id)
    if (!group) return false
    const edits = placement(ctx, m, layer, node, group)
    if (!edits) return false
    if (!installed.has(set.id)) {
      for (const [id, edit] of group.edits) ctx.graph.updateNode(id, edit)
      installed.add(set.id)
    }
    for (const [id, edit] of edits) ctx.graph.updateNode(id, edit)
    recordInstanceOverride(ctx.graph, node.id, ['name', 'width', 'height'])
    return true
  }
}
