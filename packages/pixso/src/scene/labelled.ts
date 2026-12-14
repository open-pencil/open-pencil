// Standalone vertical field: fill label + independent action/visibility, hint and error.
// Install references as a group. Nested button remains a preview, not a component swap.
import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage as R } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'
import { readGeometryBlob } from '@open-pencil/scene-graph/geometry'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import { assignedDefinitions, ownValues, plainStyles } from './assigned-values'
import { hover, outlinePair, type Context } from './fixed-control'
import { guid, blob, validPath, list, record, type PixsoLayer as L } from './wire'
const only = (r: R, ...keys: string[]) => Object.keys(r).every((k) => keys.includes(k))
const actual = (ctx: Context, l: L) => ctx.graph.getNode(ctx.nodeIds.get(l.id) ?? '')
const path = (r: R) => list(record(r.guidPath)?.guids).map(guid).join('/')
const size = (n: N) => ({ x: n.width, y: n.height })
const translate = (n: N) => ({ m00: 1, m01: 0, m02: n.x, m10: 0, m11: 1, m12: n.y })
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
  'overlayPositionType',
  'isSymbolPublishable',
  'sharedSymbolVersion'
]
const ignored = new Set([
  'source',
  'parentId',
  'childIds',
  'componentId',
  'componentPropertyDefinitions',
  'componentPropertyReferences',
  'componentPropertyAssignments',
  'instanceOverrides',
  'derivedLayout',
  'id'
])
type Refs = N['componentPropertyReferences']
function declarations(ctx: Context, m: L) {
  const master = actual(ctx, m),
    defs = assignedDefinitions(m),
    layers = ctx.children.get(m.id)
  if (
    !defs ||
    defs.size !== 8 ||
    master?.type !== 'COMPONENT' ||
    m.kind !== 'SYMBOL' ||
    m.raw.componentPropRef ||
    m.raw.componentPropAssignment ||
    m.raw.componentPropAssignments ||
    master.componentPropertyDefinitions.length ||
    !layers ||
    layers.length !== 3 ||
    ctx.layers.get(m.parent ?? '')?.kind !== 'CANVAS'
  )
    return
  const [box, hint, error] = layers,
    first = ctx.children.get(box.id),
    last = ctx.children.get(error.id)
  if (first?.length !== 2 || last?.length !== 2) return
  const [title, action] = first,
    [message, icon] = last,
    buttonLayer = ctx.children.get(action.id)
  if (buttonLayer?.length !== 1) return
  const button = buttonLayer[0],
    source = ctx.layers.get(guid(record(button.raw.symbolData)?.symbolID) ?? '')
  if (
    !source ||
    source.kind !== 'SYMBOL' ||
    !isEqual(source.raw.prototypeInteractions, button.raw.prototypeInteractions)
  )
    return
  const event = hover(ctx, source)
  if (!event) return
  const refs = new Map<string, Refs>(),
    ids = new Set<string>()
  for (const [l, kind, fields] of [
    [box, 'FRAME', ['VISIBLE']],
    [title, 'TEXT', ['VISIBLE', 'TEXT']],
    [action, 'FRAME', ['VISIBLE']],
    [button, 'INSTANCE', ['VISIBLE']],
    [hint, 'TEXT', ['VISIBLE', 'TEXT']],
    [error, 'FRAME', ['VISIBLE']],
    [message, 'TEXT', ['TEXT']],
    [icon, 'INSTANCE', []]
  ] as const) {
    const n = actual(ctx, l),
      r = l.raw,
      values = list(r.componentPropRef),
      bindings: Refs = []
    if (
      l.kind !== kind ||
      !n ||
      n.type !== (kind === 'INSTANCE' ? 'FRAME' : kind) ||
      values.length !== fields.length ||
      n.componentPropertyReferences.length ||
      r.componentPropDef ||
      r.componentPropAssignments ||
      r.overriddenSymbolID ||
      ctx.replacedPaints.has(l.id)
    )
      return
    if (l !== button && (r.componentPropAssignment || r.prototypeInteractions)) return
    for (const field of fields) {
      const wire = field === 'TEXT' ? 'TEXT_DATA' : 'VISIBLE',
        ref = record(values.find((v) => record(v)?.componentPropNodeField === wire)),
        id = guid(ref?.defID),
        def = id && defs.get(id)
      if (
        !ref ||
        !def ||
        ref.isDeleted ||
        ref.zombieFallbackName ||
        !only(ref, 'defID', 'componentPropNodeField', 'isDeleted', 'zombieFallbackName')
      )
        return
      if (
        field === 'TEXT'
          ? def.type !== 'TEXT' || n.text !== def.defaultValue
          : def.type !== 'BOOLEAN' || String(n.visible) !== def.defaultValue
      )
        return
      if (l === title && field === 'VISIBLE') {
        const boxNode = actual(ctx, box)
        if (bindings.length || !boxNode || refs.get(boxNode.id)?.[0].propertyId !== def.id) return
      } else if (ids.has(def.id)) return
      ids.add(def.id)
      bindings.push({ field, propertyId: def.id })
    }
    refs.set(n.id, bindings)
  }
  if (ids.size !== defs.size) return
  const index = new Map<string, string>()
  function visit(l: L, node: N, prefix: string, depth: number): boolean {
    if (depth > 6 || index.size >= 23) return false
    const key = prefix + l.id
    if (index.has(key)) return false
    index.set(key, node.id)
    const nested = l.kind === 'INSTANCE',
      target = nested ? guid(record(l.raw.symbolData)?.symbolID) : l.id
    if (!target || (nested && ctx.layers.get(target)?.kind !== 'SYMBOL')) return false
    const layers = ctx.children.get(target) ?? [],
      nodes = ctx.graph.getChildren(node.id)
    return (
      layers.length === nodes.length &&
      layers.every((item, i) => visit(item, nodes[i], nested ? key + '/' : prefix, depth + 1))
    )
  }
  if (
    !layers.every((l, j) => visit(l, ctx.graph.getChildren(master.id)[j], '', 0)) ||
    index.size !== 23
  )
    return
  const buttonNode = actual(ctx, button),
    titleNode = actual(ctx, title),
    actionNode = actual(ctx, action)
  if (!buttonNode || !titleNode || !actionNode) return
  return {
    defs,
    master,
    refs,
    index,
    event,
    titleKey: title.id,
    button: buttonNode,
    title: titleNode,
    action: actionNode
  }
}
function plan(ctx: Context, m: L, l: L, n: N, scope: NonNullable<ReturnType<typeof declarations>>) {
  const r = l.raw,
    { master, refs, defs } = scope,
    symbol = record(r.symbolData),
    overrides = list(symbol?.symbolOverrides),
    root = record(overrides[0]),
    parent = ctx.graph.getNode(n.parentId ?? '')
  if (
    !root ||
    !symbol ||
    overrides.length !== 1 ||
    path(root) !== m.id ||
    root.name !== n.name ||
    !isEqual(root.size, size(n)) ||
    !isEqual(root.size, r.size) ||
    !only(root, 'guidPath', 'name', 'size') ||
    !only(symbol, 'symbolID', 'symbolOverrides', 'uniformScaleFactor') ||
    (symbol.uniformScaleFactor ?? 1) !== 1
  )
    return
  if (
    !parent ||
    parent.type !== 'FRAME' ||
    parent.layoutMode !== 'VERTICAL' ||
    n.type !== 'FRAME' ||
    !n.visible ||
    n.width <= 0 ||
    n.height !== master.height ||
    n.layoutMode !== 'VERTICAL' ||
    n.primaryAxisSizing !== 'HUG' ||
    n.counterAxisSizing !== 'FIXED' ||
    n.layoutAlignSelf !== 'STRETCH' ||
    n.width !== Math.fround(parent.width - parent.paddingLeft - parent.paddingRight) ||
    n.x !== parent.paddingLeft
  )
    return
  if (
    r.componentPropDef ||
    r.componentPropRef ||
    r.componentPropAssignments ||
    r.overriddenSymbolID ||
    r.overrideKey ||
    ctx.replacedPaints.has(l.id) ||
    ctx.replacedPaints.has(m.id) ||
    r.stackChildCounterSizing !== 'RESIZE_TO_FIT' ||
    (r.derivedSymbolDataLayoutVersion ?? 3) !== 3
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
        'userFacingVersion'
      ]),
      omit(r, [...neutral, 'stackChildCounterSizing', 'editInfo', 'derivedSymbolDataLayoutVersion'])
    )
  )
    return
  const assigned = ownValues(r, defs),
    kids = (node: N) => ctx.graph.getChildren(node.id),
    [box, hint, error] = kids(n),
    [title, action] = kids(box),
    [button] = kids(action),
    [message, icon] = kids(error)
  if (
    !assigned ||
    Object.keys(assigned).length !== 3 ||
    !box.visible ||
    !title.visible ||
    hint.visible ||
    error.visible ||
    !button ||
    !message ||
    !icon ||
    button.visible !== action.visible
  )
    return
  const titleRef = refs.get(scope.title.id)?.[1],
    actionRef = refs.get(scope.action.id)?.[0],
    buttonRef = refs.get(scope.button.id)?.[0]
  if (
    !titleRef ||
    !actionRef ||
    !buttonRef ||
    assigned[titleRef.propertyId] !== title.text ||
    assigned[actionRef.propertyId] !== String(action.visible) ||
    assigned[buttonRef.propertyId] !== String(button.visible)
  )
    return
  if (
    box.width !== n.width ||
    box.height !== n.height ||
    box.x ||
    box.y ||
    title.x ||
    title.y ||
    title.width !==
      Math.fround(box.width - (action.visible ? action.width + box.itemSpacing : 0)) ||
    title.height !== box.height ||
    title.layoutGrow !== 1 ||
    !title.text ||
    !title.derivedTextGlyphs?.length
  )
    return
  if (
    action.visible &&
    (action.x !== Math.fround(box.width - action.width) ||
      button.width !== action.width ||
      button.height !== action.height)
  )
    return
  const edits = new Map<string, Partial<N>>(),
    copies = new Map<string, N>(),
    buttonText = kids(button)[2]
  function compare(a: N, b: N): boolean {
    if (
      !a ||
      !b ||
      b.componentId ||
      b.componentPropertyReferences.length ||
      b.componentPropertyDefinitions.length ||
      a.childIds.length !== b.childIds.length ||
      copies.has(a.id) ||
      copies.size >= 24
    )
      return false
    const available = refs.get(a.id) ?? []
    if (a.componentPropertyReferences.length && !isEqual(a.componentPropertyReferences, available))
      return false
    let allowed: string[] = []
    if (b === n) allowed = ['type', 'name', 'x', 'y', 'width', 'layoutAlignSelf', 'fillGeometry']
    else if (b === box) allowed = ['width']
    else if (b === title) allowed = ['width', 'text', 'derivedTextGlyphs']
    else if (b === action) allowed = ['x', 'visible']
    else if (b === button) allowed = ['width', 'visible', 'fillGeometry']
    else if (b === buttonText && action.visible) allowed = ['x', 'y']
    if (a.type === 'BOOLEAN_OPERATION' && !isEqual(a.fillGeometry, b.fillGeometry)) {
      if (!outlinePair(a, b, 'fillGeometry', true)) return false
      allowed.push('fillGeometry')
    }
    if (
      Object.keys(a).some(
        (k) => !ignored.has(k) && !allowed.includes(k) && !isEqual(a[k as keyof N], b[k as keyof N])
      )
    )
      return false
    copies.set(a.id, b)
    edits.set(b.id, { componentId: a.id, componentPropertyReferences: available })
    return kids(a).every((child, index) => compare(child, kids(b)[index]))
  }
  if (!compare(master, n) || copies.size !== 24) return
  if (r.fillGeometry !== undefined) {
    const [entry] = list(r.fillGeometry),
      x = n.width,
      y = n.height,
      commands: number[][] = []
    if (
      list(r.fillGeometry).length !== 1 ||
      record(entry)?.windingRule !== 'ODD' ||
      n.fillGeometry.length !== 1
    )
      return
    readGeometryBlob(n.fillGeometry[0].commandsBlob, (op, coords) => commands.push([op, ...coords]))
    if (!isEqual(commands, [[1, x, 0], [2, x, y], [2, 0, y], [2, 0, 0], [2, x, 0], [0]])) return
  }
  const seen = new Set<string>()
  for (const value of list(r.derivedSymbolData)) {
    const row = record(value)
    if (
      !row ||
      !only(
        row,
        'guidPath',
        'transform',
        'size',
        'textData',
        'fillGeometry',
        'strokeGeometry',
        'strokePaddingPath'
      )
    )
      return
    const key = path(row),
      source = scope.index.get(key),
      target = source && copies.get(source)
    if (!target || seen.has(key)) return
    seen.add(key)
    if (
      row.transform &&
      (![box, title, action, buttonText].includes(target) ||
        !isEqual(row.transform, translate(target)))
    )
      return
    if (row.size && (![box, title, button].includes(target) || !isEqual(row.size, size(target))))
      return
    if (row.strokePaddingPath !== undefined && target !== button && target.type !== 'VECTOR') return
    if (row.strokeGeometry !== undefined && target.type !== 'VECTOR') return
    if (row.textData) {
      const data = record(row.textData)
      if (
        !data ||
        ![title, hint, message].includes(target) ||
        !plainStyles(data, target.text) ||
        (data.characters !== undefined && data.characters !== target.text) ||
        !isEqual(data.layoutSize, size(target)) ||
        list(data.glyphs).length !== target.derivedTextGlyphs?.length
      )
        return
    }
    if (target === title && (!row.size || !row.textData)) return
    for (const field of ['fillGeometry', 'strokeGeometry', 'strokePaddingPath'] as const) {
      if (!row[field]) continue
      if (
        !Array.isArray(row[field]) ||
        ![button, 'BOOLEAN_OPERATION', 'VECTOR', 'ELLIPSE', 'FRAME'].some(
          (k) => target === k || target.type === k
        ) ||
        target === box ||
        target === action ||
        target === error ||
        target === icon
      )
        return
      const paths = list(row[field])
      if (paths.length > 1) return
      for (const v of paths) {
        const item = record(v),
          bytes = blob(ctx.blobs, item?.blobIndex)
        if (!item || !bytes || !validPath(bytes) || !only(item, 'blobIndex', 'windingRule')) return
        if (item.windingRule !== 'ODD' && item.windingRule !== 'NONZERO') return
        if (field !== 'strokePaddingPath' && !isEqual(target[field][0]?.commandsBlob, bytes)) return
      }
    }
  }
  if (!seen.has(scope.titleKey)) return
  edits.set(n.id, {
    type: 'INSTANCE',
    componentId: master.id,
    componentPropertyAssignments: assigned
  })
  return edits
}
export function labelledFields(ctx: Context) {
  const groups = new Map<string, ReturnType<typeof declarations>>(),
    installed = new Set<string>()
  return (m: L, l: L, n: N) => {
    if (!groups.has(m.id)) groups.set(m.id, declarations(ctx, m))
    const scope = groups.get(m.id)
    if (!scope) return false
    const edits = plan(ctx, m, l, n, scope)
    if (!edits) return false
    if (!installed.has(m.id)) {
      ctx.graph.updateNode(scope.master.id, {
        componentPropertyDefinitions: [...scope.defs.values()]
      })
      for (const [id, refs] of scope.refs)
        ctx.graph.updateNode(id, { componentPropertyReferences: refs })
      const source = scope.button.source
      ctx.graph.updateNode(scope.button.id, {
        source: {
          ...source,
          fig: {
            ...source.fig,
            rawNodeFields: {
              ...source.fig.rawNodeFields,
              prototypeInteractions: structuredClone(scope.event)
            }
          }
        }
      })
      installed.add(m.id)
    }
    for (const [id, edit] of edits) ctx.graph.updateNode(id, edit)
    recordInstanceOverride(ctx.graph, n.id, ['name', 'width', 'height'])
    return true
  }
}
