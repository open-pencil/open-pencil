// Standalone vertical field: fill label + independent action/visibility, hint and error.
// Install references as a group. Nested button remains a preview, not a component swap.
import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage as R } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import { assignedDefinitions, ownValues, plainStyles } from './assigned-values'
import { hover, outlinePair, type Context } from './fixed-control'
import { matchesFieldOutline, repeatsFieldGeometry } from './labelled/geometry'
import { fieldValue, guid, list, record, type PixsoLayer as L } from './wire'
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
type Definitions = NonNullable<ReturnType<typeof assignedDefinitions>>

function fieldLayers(ctx: Context, m: L, layers: L[] | undefined) {
  if (layers?.length !== 3 || ctx.layers.get(m.parent ?? '')?.kind !== 'CANVAS') return undefined
  const [box, hint, error] = layers,
    first = ctx.children.get(box.id),
    last = ctx.children.get(error.id)
  if (first?.length !== 2 || last?.length !== 2) return undefined
  const [title, action] = first,
    [message, icon] = last,
    buttonLayer = ctx.children.get(action.id)
  if (buttonLayer?.length !== 1) return undefined
  const button = buttonLayer[0],
    source = ctx.layers.get(guid(record(button.raw.symbolData)?.symbolID) ?? '')
  if (
    source?.kind !== 'SYMBOL' ||
    !isEqual(source.raw.prototypeInteractions, button.raw.prototypeInteractions)
  )
    return undefined
  const event = hover(ctx, source)
  if (!event) return undefined
  return { box, hint, error, title, action, message, icon, button, event }
}

type FieldLayers = NonNullable<ReturnType<typeof fieldLayers>>

function fieldReferences(ctx: Context, defs: Definitions, parts: FieldLayers) {
  const { box, hint, error, title, action, message, icon, button } = parts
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
    const candidate = referenceSource(ctx, l, kind, fields.length)
    if (!candidate) return undefined
    const { n, values } = candidate
    if (l !== button && (l.raw.componentPropAssignment || l.raw.prototypeInteractions))
      return undefined
    const bindings: Refs = []
    for (const field of fields) {
      const def = referencedDefault(values, defs, field, n)
      if (!def) return undefined
      if (l === title && field === 'VISIBLE') {
        const boxNode = actual(ctx, box)
        if (bindings.length || !boxNode || refs.get(boxNode.id)?.[0].propertyId !== def.id)
          return undefined
      } else if (ids.has(def.id)) return undefined
      ids.add(def.id)
      bindings.push({ field, propertyId: def.id })
    }
    refs.set(n.id, bindings)
  }
  return ids.size === defs.size ? refs : undefined
}

function referenceSource(ctx: Context, l: L, kind: string, count: number) {
  const n = actual(ctx, l),
    r = l.raw,
    values = list(r.componentPropRef)
  if (
    l.kind !== kind ||
    !n ||
    n.type !== (kind === 'INSTANCE' ? 'FRAME' : kind) ||
    values.length !== count ||
    n.componentPropertyReferences.length ||
    r.componentPropDef ||
    r.componentPropAssignments ||
    r.overriddenSymbolID ||
    ctx.replacedPaints.has(l.id)
  )
    return undefined
  return { n, values }
}

function referencedDefault(
  values: ReturnType<typeof list>,
  defs: Definitions,
  field: 'TEXT' | 'VISIBLE',
  n: N
) {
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
    return undefined
  if (
    field === 'TEXT'
      ? def.type !== 'TEXT' || n.text !== def.defaultValue
      : def.type !== 'BOOLEAN' || String(n.visible) !== def.defaultValue
  )
    return undefined
  return def
}

function fieldPathIndex(ctx: Context, layers: L[], master: N) {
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
    return undefined
  return index
}

function declarations(ctx: Context, m: L) {
  const master = actual(ctx, m),
    defs = assignedDefinitions(m),
    layers = ctx.children.get(m.id)
  if (
    defs?.size !== 8 ||
    master?.type !== 'COMPONENT' ||
    m.kind !== 'SYMBOL' ||
    m.raw.componentPropRef ||
    m.raw.componentPropAssignment ||
    m.raw.componentPropAssignments ||
    master.componentPropertyDefinitions.length
  )
    return undefined
  const parts = fieldLayers(ctx, m, layers)
  if (!parts || !layers) return undefined
  const refs = fieldReferences(ctx, defs, parts)
  if (!refs) return undefined
  const index = fieldPathIndex(ctx, layers, master)
  if (!index) return undefined
  const buttonNode = actual(ctx, parts.button),
    titleNode = actual(ctx, parts.title),
    actionNode = actual(ctx, parts.action)
  if (!buttonNode || !titleNode || !actionNode) return undefined
  return {
    defs,
    master,
    refs,
    index,
    event: parts.event,
    titleKey: parts.title.id,
    button: buttonNode,
    title: titleNode,
    action: actionNode
  }
}
type FieldDeclarations = NonNullable<ReturnType<typeof declarations>>

function plan(ctx: Context, m: L, l: L, n: N, scope: FieldDeclarations) {
  const r = l.raw,
    symbol = record(r.symbolData),
    overrides = list(symbol?.symbolOverrides),
    root = record(overrides[0]),
    parent = ctx.graph.getNode(n.parentId ?? '')
  if (!matchesFieldRootClaim(m, n, r, symbol, overrides.length, root)) return undefined
  if (!matchesFieldPlacement(n, scope.master, parent)) return undefined
  if (!repeatsFieldRoot(ctx, m, l)) return undefined
  const preview = assignedFieldPreview(ctx, n, r, scope)
  if (!preview || !matchesFieldFlow(n, preview)) return undefined
  const comparison = compareFieldTree(ctx, n, scope, preview)
  if (!comparison || !matchesFieldOutline(r, n)) return undefined
  if (!matchesFieldCaches(ctx, r, scope, preview, comparison)) return undefined
  const { edits } = comparison
  edits.set(n.id, {
    type: 'INSTANCE',
    componentId: scope.master.id,
    componentPropertyAssignments: preview.assigned
  })
  return edits
}

function matchesFieldRootClaim(
  m: L,
  n: N,
  r: R,
  symbol: R | undefined,
  count: number,
  root: R | undefined
) {
  if (
    !root ||
    !symbol ||
    count !== 1 ||
    path(root) !== m.id ||
    root.name !== n.name ||
    !isEqual(root.size, size(n)) ||
    !isEqual(root.size, r.size) ||
    !only(root, 'guidPath', 'name', 'size') ||
    !only(symbol, 'symbolID', 'symbolOverrides', 'uniformScaleFactor') ||
    (fieldValue(symbol, 'uniformScaleFactor') ?? 1) !== 1
  )
    return false
  return true
}

function matchesFieldPlacement(n: N, master: N, parent: N | undefined) {
  if (
    parent?.type !== 'FRAME' ||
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
    return false
  return true
}

function repeatsFieldRoot(ctx: Context, m: L, l: L) {
  const r = l.raw
  if (
    r.componentPropDef ||
    r.componentPropRef ||
    r.componentPropAssignments ||
    r.overriddenSymbolID ||
    r.overrideKey ||
    ctx.replacedPaints.has(l.id) ||
    ctx.replacedPaints.has(m.id) ||
    r.stackChildCounterSizing !== 'RESIZE_TO_FIT' ||
    (fieldValue(r, 'derivedSymbolDataLayoutVersion') ?? 3) !== 3
  )
    return false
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
    return false
  return true
}

function assignedFieldPreview(
  ctx: Context,
  n: N,
  r: R,
  {
    defs,
    refs,
    title: originalTitle,
    action: originalAction,
    button: originalButton
  }: FieldDeclarations
) {
  const assigned = ownValues(r, defs),
    kids = (node: N) => ctx.graph.getChildren(node.id),
    [box, hint, error] = kids(n),
    [title, action] = kids(box),
    button = kids(action).at(0),
    errorChildren = kids(error),
    message = errorChildren.at(0),
    icon = errorChildren.at(1)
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
    return undefined
  const titleRef = refs.get(originalTitle.id)?.[1],
    actionRef = refs.get(originalAction.id)?.[0],
    buttonRef = refs.get(originalButton.id)?.[0]
  if (
    !titleRef ||
    !actionRef ||
    !buttonRef ||
    assigned[titleRef.propertyId] !== title.text ||
    assigned[actionRef.propertyId] !== String(action.visible) ||
    assigned[buttonRef.propertyId] !== String(button.visible)
  )
    return undefined
  return { assigned, box, title, action, button, hint, error, message, icon }
}

type FieldPreview = NonNullable<ReturnType<typeof assignedFieldPreview>>

function matchesFieldFlow(n: N, { box, title, action, button }: FieldPreview) {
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
    return false
  if (
    action.visible &&
    (action.x !== Math.fround(box.width - action.width) ||
      button.width !== action.width ||
      button.height !== action.height)
  )
    return false
  return true
}

function compareFieldTree(
  ctx: Context,
  n: N,
  { master, refs }: FieldDeclarations,
  preview: FieldPreview
) {
  const { box, title, action, button } = preview
  const kids = (node: N) => ctx.graph.getChildren(node.id)
  const edits = new Map<string, Partial<N>>(),
    copies = new Map<string, N>(),
    buttonText = kids(button).at(2)
  function compare(a: N, candidate: N | undefined): boolean {
    const b = unlinkedFieldCopy(a, candidate)
    if (!b || copies.has(a.id) || copies.size >= 24) return false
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
    return kids(a).every((child, index) => compare(child, kids(b).at(index)))
  }
  if (!compare(master, n) || copies.size !== 24) return undefined
  return { edits, copies, buttonText }
}

function unlinkedFieldCopy(a: N | undefined, b: N | undefined) {
  return a &&
    b &&
    !b.componentId &&
    !b.componentPropertyReferences.length &&
    !b.componentPropertyDefinitions.length &&
    a.childIds.length === b.childIds.length
    ? b
    : undefined
}

type FieldComparison = NonNullable<ReturnType<typeof compareFieldTree>>

function matchesFieldCaches(
  ctx: Context,
  r: R,
  scope: FieldDeclarations,
  preview: FieldPreview,
  comparison: FieldComparison
) {
  const { copies, buttonText } = comparison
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
      return false
    const key = path(row),
      source = scope.index.get(key),
      target = source && copies.get(source)
    if (!target || seen.has(key)) return false
    seen.add(key)
    if (!matchesFieldCacheLayout(row, target, preview, buttonText)) return false
    if (!matchesFieldCacheText(row, target, preview)) return false
    if (!matchesFieldCacheGeometry(ctx, row, target, preview)) return false
  }
  return seen.has(scope.titleKey)
}

function matchesFieldCacheLayout(
  row: R,
  target: N,
  { box, title, action, button }: FieldPreview,
  buttonText: N | undefined
) {
  if (
    row.transform &&
    (![box, title, action, buttonText].includes(target) ||
      !isEqual(row.transform, translate(target)))
  )
    return false
  if (row.size && (![box, title, button].includes(target) || !isEqual(row.size, size(target))))
    return false
  if (
    fieldValue(row, 'strokePaddingPath') !== undefined &&
    target !== button &&
    target.type !== 'VECTOR'
  )
    return false
  if (fieldValue(row, 'strokeGeometry') !== undefined && target.type !== 'VECTOR') return false
  return true
}

function matchesFieldCacheText(row: R, target: N, { title, hint, message }: FieldPreview) {
  if (row.textData) {
    const data = record(row.textData)
    if (
      !data ||
      ![title, hint, message].includes(target) ||
      !plainStyles(data, target.text) ||
      (fieldValue(data, 'characters') !== undefined && data.characters !== target.text) ||
      !isEqual(data.layoutSize, size(target)) ||
      list(data.glyphs).length !== target.derivedTextGlyphs?.length
    )
      return false
  }
  if (target === title && (!row.size || !row.textData)) return false
  return true
}

function matchesFieldCacheGeometry(
  ctx: Context,
  row: R,
  target: N,
  { button, box, action, error, icon }: FieldPreview
) {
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
      return false
    if (!repeatsFieldGeometry(ctx.blobs, row, target, field)) return false
  }
  return true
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
