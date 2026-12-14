// An opt-in fixed row with a filling text label and a stretched, initially hidden border.
// This profile does not bind icon swaps or infer a destination from a display name.
import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage as R, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N, SceneGraph } from '@open-pencil/scene-graph'
import { readGeometryBlob } from '@open-pencil/scene-graph/geometry'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import {
  assignedDefinitions,
  assignedVariantScope,
  ownValues,
  plainStyles
} from './assigned-values'
import { record, list, guid, blob, validPath, type PixsoLayer as L } from './wire'

type Def = N['componentPropertyDefinitions'][number]
type Edits = Map<string, Partial<N>>
export type Context = {
  graph: SceneGraph
  nodeIds: ReadonlyMap<string, string>
  layers: ReadonlyMap<string, L>
  children: ReadonlyMap<string, L[]>
  blobs: readonly V[]
  replacedPaints: ReadonlySet<string>
}
const actual = (ctx: Context, l: L) => ctx.graph.getNode(ctx.nodeIds.get(l.id) ?? '')
const only = (r: R, ...keys: string[]) => Object.keys(r).every((k) => keys.includes(k))
const path = (r: R) => list(record(r.guidPath)?.guids).map(guid).join('/')
function declarations(ctx: Context, set: L) {
  const owner = actual(ctx, set),
    rows = list(set.raw.componentPropDef),
    variants = ctx.children.get(set.id)
  if (
    owner?.type !== 'COMPONENT_SET' ||
    owner.componentPropertyDefinitions.length ||
    !variants?.length ||
    owner.childIds.length !== variants.length
  )
    return
  const basic = rows.filter((v) => ['BOOL', 'TEXT'].includes(String(record(v)?.type))),
    swaps = rows.filter((v) => record(v)?.type === 'INSTANCE_SWAP'),
    swap = record(swaps[0]),
    swapKey = guid(swap?.id),
    target = record(swap?.initialValue)?.guidValue
  if (
    basic.length !== 4 ||
    swaps.length !== 1 ||
    !swap ||
    !swapKey ||
    !guid(target) ||
    swap.isDeleted ||
    !isEqual(swap.varValue, {
      value: { symbolIdValue: { guid: target } },
      dataType: 'SYMBOL_ID',
      resolvedDataType: 'SYMBOL_ID'
    })
  )
    return
  const all = new Set<string>()
  for (const row of rows) {
    const r = record(row),
      id = guid(r?.id)
    if (!r || !id || all.has(id) || r.isDeleted) return
    all.add(id)
    if (r.type === 'VARIANT') {
      if (
        !isEqual(r.initialValue, { textValue: { characters: '' } }) ||
        !isEqual(r.varValue, {
          value: { textValue: '' },
          dataType: 'STRING',
          resolvedDataType: 'STRING'
        }) ||
        !isEqual(r.preferredValues, {})
      )
        return
    } else if (!basic.includes(row) && row !== swap) return
  }
  const defs = assignedDefinitions({ ...set, raw: { ...set.raw, componentPropDef: basic } })
  if (!defs || defs.size !== 4 || [...defs.values()].filter((d) => d.type === 'TEXT').length !== 2)
    return
  const edits: Edits = new Map([[owner.id, { componentPropertyDefinitions: [...defs.values()] }]]),
    scopes = new Map<string, Map<string, Def>>()
  let label: string | undefined, border: string | undefined
  for (const variant of variants) {
    const base = actual(ctx, variant),
      children = ctx.children.get(variant.id),
      aliases = list(variant.raw.componentPropDef)
    if (
      !base ||
      base.type !== 'COMPONENT' ||
      variant.kind !== 'SYMBOL' ||
      base.parentId !== owner.id ||
      base.componentPropertyDefinitions.length ||
      !children ||
      children.length !== base.childIds.length ||
      aliases.length !== 5 ||
      variant.raw.componentPropAssignment ||
      variant.raw.componentPropRef ||
      variant.raw.componentPropAssignments
    )
      return
    const swapAlias = record(aliases.find((v) => guid(record(v)?.parentPropDefId) === swapKey)),
      swapId = guid(swapAlias?.id)
    const local = assignedVariantScope(
      {
        ...variant,
        raw: { ...variant.raw, componentPropDef: aliases.filter((v) => v !== swapAlias) }
      },
      defs
    )
    if (
      !local ||
      !swapAlias ||
      !swapId ||
      swapAlias.isDeleted ||
      !only(swapAlias, 'id', 'parentPropDefId', 'isDeleted') ||
      local.has(swapId) ||
      all.has(swapId) ||
      [...local.keys()].some((k) => all.has(k))
    )
      return
    let icons = 0,
      texts = 0,
      errors = 0
    const consumers = [...children]
    for (const l of children) {
      const nested = ctx.children.get(l.id) ?? []
      if (nested.length) {
        if (
          l.kind !== 'FRAME' ||
          nested.length !== 1 ||
          nested[0].kind !== 'TEXT' ||
          ctx.children.get(nested[0].id)?.length
        )
          return
        for (const item of nested) consumers.push(item)
      }
    }
    for (const l of consumers) {
      const n = actual(ctx, l),
        r = l.raw,
        refs = list(r.componentPropRef),
        ref = record(refs[0]),
        id = guid(ref?.defID)
      if (
        !n ||
        n.componentPropertyReferences.length ||
        r.componentPropDef ||
        r.componentPropAssignment ||
        r.componentPropAssignments ||
        r.overriddenSymbolID
      )
        return
      if (!r.componentPropRef && ['FRAME', 'RECTANGLE', 'INSTANCE'].includes(l.kind)) continue
      if (
        !ref ||
        refs.length !== 1 ||
        !id ||
        ref.isDeleted ||
        ref.zombieFallbackName ||
        !only(ref, 'defID', 'isDeleted', 'zombieFallbackName', 'componentPropNodeField')
      )
        return
      if (id === swapId) {
        if (
          l.kind !== 'INSTANCE' ||
          ref.componentPropNodeField !== 'OVERRIDDEN_SYMBOL_ID' ||
          !isEqual(record(r.symbolData)?.symbolID, target)
        )
          return
        icons++
        continue
      }
      const def = local.get(id)
      if (!def) return
      if (def.type === 'TEXT') {
        if (
          l.kind !== 'TEXT' ||
          n.type !== 'TEXT' ||
          ref.componentPropNodeField !== 'TEXT_DATA' ||
          n.text !== def.defaultValue
        )
          return
        if (l.parent === variant.id) {
          label ??= def.id
          if (label !== def.id) return
          texts++
        }
      } else {
        if (
          l.kind !== 'RECTANGLE' ||
          n.type !== 'RECTANGLE' ||
          n.layoutPositioning !== 'ABSOLUTE' ||
          n.visible ||
          def.defaultValue !== 'false' ||
          ref.componentPropNodeField !== 'VISIBLE'
        )
          return
        if (children.length === 3) {
          border ??= def.id
          if (border !== def.id) return
        }
        errors++
      }
      edits.set(n.id, {
        componentPropertyReferences: [
          { field: def.type === 'TEXT' ? 'TEXT' : 'VISIBLE', propertyId: def.id }
        ]
      })
    }
    if (icons !== 1 || texts !== 1 || !errors) return
    scopes.set(variant.id, local)
  }
  if (!label || !border) return
  for (const m of variants) {
    const used = (ctx.children.get(m.id) ?? []).filter((l) => {
      const node = actual(ctx, l)
      return node && edits.get(node.id)?.componentPropertyReferences?.[0].propertyId === border
    })
    if (used.length !== 1) return
  }
  return { edits, scopes, label, border }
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
    id === '0:0' ||
    e.isDeleted !== false ||
    !only(e, 'id', 'event', 'actions', 'isDeleted') ||
    events.length !== 1 ||
    actions.length !== 1 ||
    !data ||
    !action ||
    !destination ||
    destination.id === m.id ||
    destination.parent !== m.parent ||
    destination.kind !== 'SYMBOL'
  )
    return
  const target = actual(ctx, destination)
  if (!target || target.type !== 'COMPONENT' || !/^\d+:\d+$/.test(target.id)) return
  const event = { interactionType: 'ON_HOVER' },
    a = {
      transitionNodeID: action.transitionNodeID,
      connectionType: 'INTERNAL_NODE',
      navigationType: 'SWAP_STATE'
    },
    zero = { sessionID: 0, localID: 0 }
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
    return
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
    return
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
  const left = node[field][0],
    right = other[field][0]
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
function paths(ctx: Context, r: R, n: N) {
  for (const k of ['fillGeometry', 'strokeGeometry', 'strokePaddingPath'] as const) {
    if (r[k] === undefined) continue
    const entries = list(r[k]),
      row = record(entries[0]),
      bytes = blob(ctx.blobs, row?.blobIndex)
    if (k === 'strokePaddingPath' && isEqual(r[k], [])) continue
    if (
      entries.length !== 1 ||
      !row ||
      !only(row, 'blobIndex', 'windingRule') ||
      !bytes ||
      !validPath(bytes, true) ||
      !['NONZERO', 'ODD'].includes(String(row.windingRule))
    )
      return false
    if (
      k !== 'strokePaddingPath' &&
      !isEqual(n[k], [
        { commandsBlob: bytes, windingRule: row.windingRule === 'ODD' ? 'EVENODD' : 'NONZERO' }
      ])
    )
      return false
  }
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
function placement(
  ctx: Context,
  m: L,
  layer: L,
  n: N,
  group: NonNullable<ReturnType<typeof declarations>>
) {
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
    n.type !== 'FRAME' ||
    !n.visible ||
    n.childIds.length !== 3 ||
    n.layoutMode !== 'HORIZONTAL' ||
    n.primaryAxisSizing !== 'FIXED' ||
    n.counterAxisSizing !== 'HUG' ||
    n.height !== base.height ||
    n.width <= 0 ||
    ctx.replacedPaints.has(m.id) ||
    ctx.replacedPaints.has(layer.id)
  )
    return
  if (
    r.componentPropRef ||
    r.componentPropDef ||
    r.overriddenSymbolID ||
    r.overrideKey ||
    r.componentPropAssignments ||
    !only(symbol, 'symbolID', 'symbolOverrides', 'uniformScaleFactor') ||
    (symbol.uniformScaleFactor ?? 1) !== 1 ||
    (r.derivedSymbolDataLayoutVersion ?? 3) !== 3 ||
    !only(root, 'guidPath', 'name', 'size') ||
    path(root) !== m.id ||
    root.name !== n.name ||
    !isEqual(root.size, { x: n.width, y: n.height }) ||
    !isEqual(r.size, root.size)
  )
    return
  if (
    overrides.length !== 1 &&
    (overrides.length !== 2 ||
      !extra ||
      path(extra) !== children[0].id ||
      !only(extra, 'guidPath', 'textUserLayoutVersion') ||
      (extra.textUserLayoutVersion !== undefined &&
        (extra.textUserLayoutVersion !== 5 || children[0].raw.textUserLayoutVersion !== 4)))
  )
    return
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
    return
  const assignments = ownValues(r, scope),
    [text, icon, error] = ctx.graph.getChildren(n.id),
    [t, i, b] = children
  if (
    !assignments ||
    Object.keys(assignments).length !== 1 ||
    text?.type !== 'TEXT' ||
    !text.text ||
    assignments[group.label] !== text.text ||
    !text.derivedTextGlyphs?.length ||
    t.kind !== 'TEXT' ||
    i.kind !== 'INSTANCE' ||
    b.kind !== 'RECTANGLE' ||
    icon?.type !== 'FRAME' ||
    error?.type !== 'RECTANGLE' ||
    !icon.visible ||
    !text.visible ||
    error.visible ||
    text.layoutGrow !== 1 ||
    text.textAutoResize !== 'NONE' ||
    error.layoutPositioning !== 'ABSOLUTE' ||
    error.horizontalConstraint !== 'STRETCH' ||
    error.verticalConstraint !== 'STRETCH'
  )
    return
  if (
    text.x !== n.paddingLeft ||
    text.width !== n.width - n.paddingLeft - n.paddingRight - icon.width - n.itemSpacing ||
    icon.x !== text.x + text.width + n.itemSpacing ||
    icon.x + icon.width + n.paddingRight !== n.width ||
    error.width !== Math.round(n.width) ||
    error.height !== n.height ||
    error.x ||
    error.y
  )
    return
  if (!paths(ctx, r, n) || !r.fillGeometry || !r.strokeGeometry) return
  const [union] = ctx.graph.getChildren(icon.id)
  if (
    !union ||
    icon.childIds.length !== 1 ||
    union.type !== 'BOOLEAN_OPERATION' ||
    union.childIds.length !== 1
  )
    return
  const [vector] = ctx.graph.getChildren(union.id)
  if (vector?.type !== 'VECTOR' || vector.childIds.length) return
  const rows = new Map<string, R>(),
    inner = new Map<string, R>()
  for (const v of list(i.raw.derivedSymbolData)) {
    const d = record(v)
    if (!d || inner.has(path(d))) return
    inner.set(path(d), d)
  }
  if (inner.size !== 2) return
  const origin = guid(record(i.raw.symbolData)?.symbolID),
    innerNodes = ctx.children.get(origin ?? '')
  if (innerNodes?.length !== 1 || innerNodes[0].kind !== 'BOOLEAN_OPERATION') return
  const u = innerNodes[0].id,
    leaves = ctx.children.get(u)
  if (
    leaves?.length !== 1 ||
    leaves[0].kind !== 'VECTOR' ||
    !inner.has(u) ||
    !inner.has(leaves[0].id)
  )
    return
  const v = leaves[0].id,
    masterIcon = actual(ctx, i),
    masterUnion = masterIcon && ctx.graph.getChildren(masterIcon.id)[0]
  if (
    !masterUnion ||
    !outlinePair(union, masterUnion, 'fillGeometry', true) ||
    !outlinePair(n, error, 'fillGeometry') ||
    !outlinePair(n, error, 'strokeGeometry')
  )
    return
  for (const x of list(r.derivedSymbolData)) {
    const d = record(x)
    if (!d || rows.has(path(d))) return
    rows.set(path(d), d)
  }
  const label = rows.get(t.id),
    mark = rows.get(i.id),
    outline = rows.get(b.id),
    data = record(label?.textData),
    boolean = rows.get(`${i.id}/${u}`),
    leaf = rows.get(`${i.id}/${v}`)
  if (
    !label ||
    !mark ||
    !outline ||
    !boolean ||
    rows.size !== (leaf ? 5 : 4) ||
    !data ||
    !plainStyles(data, text.text) ||
    (data.characters !== undefined && data.characters !== text.text) ||
    !isEqual(data.layoutSize, label.size) ||
    !list(data.glyphs).length ||
    !only(label, 'guidPath', 'textData', 'transform', 'size') ||
    !only(mark, 'guidPath', 'transform') ||
    !only(outline, 'guidPath', 'size', 'fillGeometry', 'strokeGeometry', 'strokePaddingPath') ||
    !outline.fillGeometry ||
    !outline.strokeGeometry ||
    !paths(ctx, outline, error)
  )
    return
  const size = (n: N) => ({ x: n.width, y: n.height }),
    transform = (n: N) => ({ m00: 1, m01: 0, m02: n.x, m10: 0, m11: 1, m12: n.y })
  if (
    !isEqual(label.size, size(text)) ||
    !isEqual(outline.size, size(error)) ||
    !isEqual(mark.transform, transform(icon)) ||
    (label.transform !== undefined && !isEqual(label.transform, transform(text)))
  )
    return
  for (const [row, node, key] of [
    [boolean, union, u],
    [leaf, vector, v]
  ] as const) {
    if (!row) continue
    const match = inner.get(key)
    if (!match) return
    if (
      key === u &&
      (!row.fillGeometry || row.strokePaddingPath !== undefined || row.strokeGeometry !== undefined)
    )
      return
    if (
      !only(
        row,
        'guidPath',
        'transform',
        'size',
        'fillGeometry',
        'strokeGeometry',
        'strokePaddingPath'
      ) ||
      !paths(ctx, row, node) ||
      (row.transform !== undefined && !isEqual(row.transform, match.transform)) ||
      (row.size !== undefined && !isEqual(row.size, match.size)) ||
      !isEqual(row.strokeGeometry, match.strokeGeometry)
    )
      return
  }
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
  if (!pair(base, n) || edits.size !== 6) return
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
