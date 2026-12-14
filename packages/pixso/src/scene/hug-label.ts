// Isolated writer experiment only. A fixed sequence of two optional icon wrappers
// surrounding a HUG text wrapper. No icon swaps; the two icon previews remain frames.
import { isEqual, omit } from 'es-toolkit'

import type { RuntimeValue, RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import { anchorLinks } from './anchor/index'
import {
  assignedDefinitions,
  assignedVariantScope,
  ownValues,
  plainStyles
} from './assigned-values'
import { redundantCapsule } from './capsule'
import { fixedControls } from './fixed-control'
import { labelClaims, detachedMetrics } from './label-claims'
import { labelledFields } from './labelled'
import { numericRows } from './numeric'
import { indexTemplateUses, isolatedConsumer, slotWitness } from './slot-proof'
import { tokenWitnesses } from './token-witness'
import type { PixsoVariables } from './variables'
import { blob, guid, list, record, validPath, type PixsoLayer as Layer } from './wire'

type Definition = SceneNode['componentPropertyDefinitions'][number]
type Edits = Map<string, Partial<SceneNode>>
type Ref = SceneNode['componentPropertyReferences']
type Scope = {
  aliases: ReadonlyMap<string, Definition>
  wrappers: Layer[]
  items: Layer[]
  leading?: boolean
}
type Group = { edits: Edits; variants: Map<string, Scope> }
interface Context {
  variables: PixsoVariables
  graph: SceneGraph
  nodeIds: ReadonlyMap<string, string>
  layers: ReadonlyMap<string, Layer>
  children: ReadonlyMap<string, Layer[]>
  blobs: readonly RuntimeValue[]
  replacedPaints: ReadonlySet<string>
}
const actual = (ctx: Context, l: Layer) => ctx.graph.getNode(ctx.nodeIds.get(l.id) ?? '')
const only = (v: RuntimeMessage, keys: string[]) => Object.keys(v).every((k) => keys.includes(k))
const noExtra = (l: Layer) =>
  !l.raw.componentPropAssignments &&
  !l.raw.componentPropAssignment &&
  !l.raw.componentPropDef &&
  !l.raw.overriddenSymbolID
// This profile has a direct icon preview, not a second wrapper or a swap property.
// Install set definitions only after validating every variant and every consumer.
function leadingGroup(ctx: Context, set: Layer, basic: RuntimeValue[]): Group | undefined {
  const roots = assignedDefinitions({ ...set, raw: { ...set.raw, componentPropDef: basic } })
  const variants = new Map<string, Scope>(),
    edits: Edits = new Map(),
    owner = actual(ctx, set)
  if (
    !owner ||
    !roots ||
    roots.size !== 2 ||
    new Set([...roots.values()].map((d) => d.type)).size !== 2
  )
    return
  edits.set(owner.id, { componentPropertyDefinitions: [...roots.values()] })
  for (const m of ctx.children.get(set.id) ?? []) {
    const base = actual(ctx, m),
      aliases = assignedVariantScope(m, roots),
      wrappers = ctx.children.get(m.id)
    if (
      !base ||
      base.type !== 'COMPONENT' ||
      m.kind !== 'SYMBOL' ||
      base.componentPropertyDefinitions.length ||
      !aliases ||
      m.raw.componentPropRef ||
      m.raw.componentPropAssignment ||
      m.raw.componentPropAssignments ||
      wrappers?.length !== 2 ||
      base.childIds.length !== 2
    )
      return
    const [icon, box] = wrappers,
      items = ctx.children.get(box.id),
      frame = actual(ctx, box)
    if (
      icon.kind !== 'INSTANCE' ||
      box.kind !== 'FRAME' ||
      !frame ||
      frame.type !== 'FRAME' ||
      frame.id !== base.childIds[1] ||
      box.raw.componentPropRef ||
      !noExtra(box) ||
      !items ||
      ![1, 2].includes(items.length) ||
      items[0].kind !== 'TEXT' ||
      frame.childIds.length !== items.length
    )
      return
    const [text, ring] = items
    // Another variant can decorate the label with a passive focus border. Validate
    // it has no property consumers, but never treat it as a 5-child placement.
    if (
      ring &&
      (ring.kind !== 'RECTANGLE' ||
        ring.raw.autoLayoutAbsolutePos !== true ||
        ring.raw.componentPropRef ||
        !noExtra(ring) ||
        ctx.children.get(ring.id)?.length ||
        actual(ctx, ring)?.id !== frame.childIds[1])
    )
      return
    for (const layer of [icon, text]) {
      const node = actual(ctx, layer),
        visible = layer === icon,
        rows = list(layer.raw.componentPropRef),
        r = record(rows[0]),
        id = guid(r?.defID),
        def = id && aliases.get(id)
      if (
        !node ||
        !def ||
        rows.length !== 1 ||
        !r ||
        !noExtra(layer) ||
        ctx.children.get(layer.id)?.length ||
        node.componentPropertyReferences.length ||
        node.id !== (visible ? base.childIds[0] : frame.childIds[0])
      )
        return
      if (
        !only(r, ['defID', 'componentPropNodeField', 'zombieFallbackName', 'isDeleted']) ||
        r.zombieFallbackName ||
        r.isDeleted ||
        r.componentPropNodeField !== (visible ? 'VISIBLE' : 'TEXT_DATA')
      )
        return
      if (visible) {
        if (
          def.type !== 'BOOLEAN' ||
          node.type !== 'FRAME' ||
          !node.visible ||
          def.defaultValue !== 'true' ||
          node.childIds.length !== 1
        )
          return
      } else if (
        def.type !== 'TEXT' ||
        node.type !== 'TEXT' ||
        node.text !== def.defaultValue ||
        node.childIds.length
      )
        return
      edits.set(node.id, {
        componentPropertyReferences: [{ field: visible ? 'VISIBLE' : 'TEXT', propertyId: def.id }]
      })
    }
    if (!ring) variants.set(m.id, { aliases, wrappers, items: [icon, text], leading: true })
  }
  return { variants, edits }
}
function leadingClaims(raw: RuntimeMessage, master: RuntimeMessage, source: RuntimeMessage) {
  const overrides = list(record(raw.symbolData)?.symbolOverrides)
  const expected = { guidPath: { guids: [master.guid] }, size: raw.size, name: raw.name }
  if (overrides.filter((x) => isEqual(x, expected)).length !== 1 || overrides.length > 2) return
  const marker = {
    guidPath: { guids: [source.guid] },
    ...(source.textUserLayoutVersion === 3 ? { textUserLayoutVersion: 5 } : {})
  }
  if (overrides.length === 2 && !overrides.some((x) => isEqual(x, marker))) return
  return { rootFields: ['name'], fontFields: [], style: undefined }
}
function declarations(ctx: Context, set: Layer): Group | undefined {
  const owner = actual(ctx, set),
    variants = new Map<string, Scope>(),
    edits: Edits = new Map()
  if (
    set.kind !== 'FRAME' ||
    set.raw.isStateGroup !== true ||
    owner?.type !== 'COMPONENT_SET' ||
    owner.componentPropertyDefinitions.length
  )
    return
  // Independent archives may keep metadata-only variant axes. They are
  // not values assigned by this occurrence. Reject collisions and bindings.
  const rows = list(set.raw.componentPropDef),
    all = rows.filter((v) => record(v)?.type !== 'VARIANT')
  if (
    new Set(rows.map((v) => guid(record(v)?.id))).size !== rows.length ||
    new Set(rows.map((v) => record(v)?.name)).size !== rows.length
  )
    return
  for (const entry of rows) {
    const row = record(entry)
    if (row?.type !== 'VARIANT') continue
    if (
      !guid(row.id) ||
      row.isDeleted ||
      !(isEqual(row.initialValue, {}) || (all.length === 2 && row.initialValue === undefined)) ||
      !isEqual(row.preferredValues, {}) ||
      !isEqual(row.varValue, {
        value: { textValue: '' },
        dataType: 'STRING',
        resolvedDataType: 'STRING'
      })
    )
      return
  }
  const basic = all.filter((v) => record(v)?.type !== 'INSTANCE_SWAP')
  if (all.length === 2 && basic.length === 2) return leadingGroup(ctx, set, basic)
  if (all.length !== 5 || basic.length !== 3) return
  const roots = assignedDefinitions({ ...set, raw: { ...set.raw, componentPropDef: basic } })
  if (!roots || [...roots.values()].filter((d) => d.type === 'TEXT').length !== 1) return
  const swap = new Map<string, string>()
  for (const row of all) {
    const v = record(row)
    if (v?.type !== 'INSTANCE_SWAP') continue
    const key = guid(v.id),
      initial = record(v.initialValue),
      id = guid(initial?.guidValue)
    if (
      !key ||
      !id ||
      roots.has(key) ||
      swap.has(key) ||
      v.isDeleted ||
      ctx.layers.get(id)?.kind !== 'SYMBOL' ||
      !isEqual(v.varValue, {
        dataType: 'SYMBOL_ID',
        resolvedDataType: 'SYMBOL_ID',
        value: { symbolIdValue: { guid: initial?.guidValue } }
      })
    )
      return
    swap.set(key, id)
  }
  edits.set(owner.id, { componentPropertyDefinitions: [...roots.values()] })
  for (const m of ctx.children.get(set.id) ?? []) {
    const base = actual(ctx, m),
      wrappers = ctx.children.get(m.id),
      items: Layer[] = []
    if (
      m.kind !== 'SYMBOL' ||
      base?.type !== 'COMPONENT' ||
      base.componentPropertyDefinitions.length ||
      m.raw.componentPropRef ||
      m.raw.componentPropAssignment ||
      m.raw.componentPropAssignments ||
      wrappers?.length !== 3 ||
      base.childIds.length !== 3
    )
      return
    const local = list(m.raw.componentPropDef),
      aliases = assignedVariantScope(
        {
          ...m,
          raw: {
            ...m.raw,
            componentPropDef: local.filter((v) => roots.has(guid(record(v)?.parentPropDefId) ?? ''))
          }
        },
        roots
      )
    if (local.length !== 5 || !aliases || new Set(local.map((v) => guid(record(v)?.id))).size !== 5)
      return
    const used = new Set<string>(),
      swaps = new Set<string>()
    for (const [i, w] of wrappers.entries()) {
      const kids = ctx.children.get(w.id),
        box = actual(ctx, w)
      if (
        w.kind !== 'FRAME' ||
        kids?.length !== 1 ||
        !noExtra(w) ||
        box?.type !== 'FRAME' ||
        box.childIds.length !== 1 ||
        box.id !== base.childIds[i]
      )
        return
      const item = kids[0],
        node = actual(ctx, item),
        text = i === 1
      if (
        !node ||
        box.childIds[0] !== node.id ||
        !noExtra(item) ||
        ctx.children.get(item.id)?.length ||
        item.kind !== (text ? 'TEXT' : 'INSTANCE') ||
        node.type !== (text ? 'TEXT' : 'FRAME')
      )
        return
      items.push(item)
      const parentRefs = list(w.raw.componentPropRef),
        childRefs = list(item.raw.componentPropRef),
        ref = record(childRefs[0]),
        id = guid(ref?.defID)
      const d = id && aliases.get(id)
      if (
        !ref ||
        !d ||
        used.has(d.id) ||
        ref.isDeleted ||
        ref.componentPropNodeField !== (text ? 'TEXT_DATA' : 'VISIBLE') ||
        d.type !== (text ? 'TEXT' : 'BOOLEAN') ||
        box.componentPropertyReferences.length ||
        node.componentPropertyReferences.length
      )
        return
      if (
        !only(ref, ['defID', 'componentPropNodeField', 'isDeleted', 'zombieFallbackName']) ||
        ref.zombieFallbackName
      )
        return
      used.add(d.id)
      if (text) {
        if (
          parentRefs.length ||
          childRefs.length !== 1 ||
          node.text !== d.defaultValue ||
          node.textAutoResize !== 'WIDTH_AND_HEIGHT'
        )
          return
      } else {
        const s = record(childRefs[1]),
          alias = local.map(record).find((x) => guid(x?.id) === guid(s?.defID)),
          parent = guid(alias?.parentPropDefId)
        if (
          !isEqual(parentRefs, [ref]) ||
          childRefs.length !== 2 ||
          !s ||
          s.componentPropNodeField !== 'OVERRIDDEN_SYMBOL_ID' ||
          s.isDeleted ||
          !alias ||
          alias.isDeleted ||
          !parent ||
          swaps.has(parent) ||
          !swap.has(parent) ||
          swap.get(parent) !== guid(record(item.raw.symbolData)?.symbolID)
        )
          return
        if (!box.visible || !node.visible || d.defaultValue !== 'true') return
        swaps.add(parent)
        edits.set(box.id, { componentPropertyReferences: [{ field: 'VISIBLE', propertyId: d.id }] })
      }
      edits.set(node.id, {
        componentPropertyReferences: [{ field: text ? 'TEXT' : 'VISIBLE', propertyId: d.id }]
      })
    }
    variants.set(m.id, { aliases, wrappers, items })
  }
  return { edits, variants }
}
function geometry(raw: RuntimeMessage, ctx: Context) {
  for (const k of ['fillGeometry', 'strokeGeometry', 'strokePaddingPath']) {
    if (!(k in raw)) continue
    if (!Array.isArray(raw[k])) return false
    for (const shape of list(raw[k])) {
      const v = record(shape),
        bytes = blob(ctx.blobs, v?.blobIndex)
      if (
        !v ||
        !only(v, ['blobIndex', 'windingRule']) ||
        !['ODD', 'NONZERO'].includes(String(v.windingRule)) ||
        !bytes ||
        !validPath(bytes)
      )
        return false
    }
  }
  return true
}
// Root caches may repeat the placed outline in compact and expanded form.
// Compare both to the same explicit rrect, never to the master at another width.
export function matchesRootCache(
  raw: RuntimeMessage,
  row: RuntimeMessage,
  blobs: readonly RuntimeValue[]
) {
  if (
    !only(row, ['guidPath', 'fillGeometry', 'strokeGeometry']) ||
    !row.fillGeometry ||
    !isEqual(record(row.guidPath)?.guids, [record(raw.symbolData)?.symbolID])
  )
    return false
  if (row.strokeGeometry !== undefined && !isEqual(row.strokeGeometry, raw.strokeGeometry))
    return false
  if (isEqual(row.fillGeometry, raw.fillGeometry)) return true
  const radius = raw.rectangleTopLeftCornerRadius
  if (
    raw.rectangleCornerRadiiIndependent !== true ||
    typeof radius !== 'number' ||
    raw.cornerSmoothing ||
    raw.vectorData ||
    [
      raw.rectangleTopRightCornerRadius,
      raw.rectangleBottomLeftCornerRadius,
      raw.rectangleBottomRightCornerRadius
    ].some((x) => x !== radius)
  )
    return false
  const box = { size: raw.size, cornerRadius: radius }
  return redundantCapsule(box, raw.fillGeometry, row.fillGeometry, blobs)
}

type SlotWitness = NonNullable<ReturnType<typeof slotWitness>>

function templateRoot(ctx: Context, layer: Layer): Layer | undefined {
  const seen = new Set<string>()
  let owner = ctx.layers.get(layer.parent ?? '')
  while (owner && !seen.has(owner.id)) {
    if (owner.kind === 'SYMBOL') return owner
    if (owner.kind !== 'FRAME') return
    seen.add(owner.id)
    owner = ctx.layers.get(owner.parent ?? '')
  }
}

function closedTemplate(
  ctx: Context,
  l: Layer,
  used: ReadonlyMap<string, unknown>,
  witness?: SlotWitness
) {
  let owner = ctx.layers.get(l.parent ?? '')
  const seen = new Set<string>()
  while (owner) {
    if (
      seen.has(owner.id) ||
      (used.has(owner.id) && witness?.parent !== owner.id) ||
      !noExtra(owner) ||
      owner.raw.componentPropRef ||
      owner.raw.isStateGroup ||
      owner.raw.propsAreBubbled ||
      owner.raw.isExposedInstance
    )
      return false
    seen.add(owner.id)
    const parent = ctx.layers.get(owner.parent ?? '')
    if (owner.kind === 'SYMBOL')
      return parent?.kind === 'CANVAS' && actual(ctx, owner)?.type === 'COMPONENT'
    if (owner.kind !== 'FRAME') return false
    owner = parent
  }
  return false
}
// Compare each nested cache with the icon occurrence at this precise path.
// A scaled glyph's source component uses a different coordinate space.
function repeatsIcon(ctx: Context, icon: Layer, row: RuntimeMessage) {
  const path = list(record(row.guidPath)?.guids)
  if (!isEqual(path[0], icon.raw.guid) || !geometry(row, ctx)) return false
  if (path.length === 1) return only(row, ['guidPath'])
  const inherited = list(icon.raw.derivedSymbolData)
    .map(record)
    .filter((x) => isEqual(x?.guidPath, { guids: [path[1]] }))
  const base = inherited[0]
  if (
    !base ||
    inherited.length !== 1 ||
    path.length !== 2 ||
    !only(row, [
      'guidPath',
      'size',
      'transform',
      'fillGeometry',
      'strokeGeometry',
      'strokePaddingPath'
    ])
  )
    return false
  return Object.entries(row).every(
    ([key, v]) =>
      key === 'guidPath' ||
      isEqual(v, base[key]) ||
      (key === 'strokePaddingPath' && base[key] === undefined && isEqual(v, []))
  )
}
function caches(ctx: Context, variant: Scope, n: Layer, text: SceneNode, wrapper: SceneNode) {
  const paths = new Map<string, 'text' | 'box' | 'icon' | 'side'>()
  variant.items.forEach((item, i) => {
    paths.set(variant.wrappers[i].id, i === 1 ? 'box' : 'side')
    paths.set(item.id, i === 1 ? 'text' : 'icon')
    if (i === 1) return
    const m = guid(record(item.raw.symbolData)?.symbolID),
      kids = ctx.children.get(m ?? '')
    if (kids?.length !== 1 || kids[0].kind !== 'BOOLEAN_OPERATION') return
    const ops = ctx.children.get(kids[0].id)
    if (ops?.length !== 1 || ops[0].kind !== 'VECTOR') return
    for (const x of [kids[0], ops[0]]) paths.set(item.id + '/' + x.id, 'icon')
  })
  if (paths.size !== (variant.leading ? 5 : 10)) return false
  const root = guid(record(n.raw.symbolData)?.symbolID)
  const seen = new Set<string>()
  for (const val of list(n.raw.derivedSymbolData)) {
    const row = record(val),
      path = record(row?.guidPath),
      p = list(path?.guids),
      id = p.map(guid).join('/'),
      type = id === root ? 'self' : paths.get(id)
    if (
      !type ||
      !row ||
      !path ||
      !only(path, ['guids']) ||
      p.some((x) => !isEqual(ctx.layers.get(guid(x) ?? '')?.raw.guid, x)) ||
      seen.has(id)
    )
      return false
    seen.add(id)
    if (type === 'self') {
      if (!matchesRootCache(n.raw, row, ctx.blobs)) return false
    } else if (type === 'text') {
      const data = record(row.textData)
      if (
        !data ||
        !only(row, ['guidPath', 'size', 'textData']) ||
        !plainStyles(data, text.text) ||
        (data.characters !== undefined && data.characters !== text.text) ||
        !isEqual(data.layoutSize, { x: text.width, y: text.height }) ||
        !isEqual(row.size, data.layoutSize) ||
        !text.derivedTextGlyphs?.length ||
        text.derivedTextGlyphs.length !== list(data.glyphs).length
      )
        return false
    } else if (type === 'box') {
      if (
        !only(row, ['guidPath', 'size', 'transform']) ||
        !isEqual(row.size, { x: wrapper.width, y: wrapper.height }) ||
        (!(
          variant.leading &&
          row.transform === undefined &&
          isEqual(record(variant.wrappers[1].raw.transform), {
            m00: 1,
            m01: 0,
            m02: wrapper.x,
            m10: 0,
            m11: 1,
            m12: wrapper.y
          })
        ) &&
          !isEqual(row.transform, {
            m00: 1,
            m01: 0,
            m02: wrapper.x,
            m10: 0,
            m11: 1,
            m12: wrapper.y
          }))
      )
        return false
    } else if (type === 'side') {
      if (!only(row, ['guidPath'])) return false
    } else if (variant.leading) {
      if (!repeatsIcon(ctx, variant.items[0], row)) return false
    } else if (
      !only(row, ['guidPath', 'fillGeometry', 'strokeGeometry', 'strokePaddingPath']) ||
      !geometry(row, ctx)
    )
      return false
  }
  return seen.has(variant.items[1].id) && seen.has(variant.wrappers[1].id)
}
const omitRoot = [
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
  'type',
  'source',
  'instanceOverrides',
  'derivedLayout',
  'boundVariables',
  'variableBindingScales'
])
function plan(ctx: Context, group: Group, m: Layer, n: Layer, node: SceneNode, count: number) {
  const variant = group.variants.get(m.id),
    base = actual(ctx, m),
    raw = n.raw,
    s = record(raw.symbolData)
  if (
    !variant ||
    !base ||
    count !== (variant.leading ? 5 : 10) ||
    node.type !== 'FRAME' ||
    node.childIds.length !== (variant.leading ? 2 : 3) ||
    node.layoutMode !== 'HORIZONTAL' ||
    node.primaryAxisSizing !== 'HUG' ||
    node.counterAxisSizing !== 'HUG' ||
    !node.visible ||
    node.height !== base.height ||
    node.width <= 0 ||
    !s ||
    raw.componentPropDef ||
    raw.componentPropRef ||
    raw.overriddenSymbolID ||
    ctx.replacedPaints.has(n.id) ||
    ctx.replacedPaints.has(m.id)
  )
    return undefined
  const claims = variant.leading
    ? leadingClaims(raw, m.raw, variant.items[1].raw)
    : labelClaims(raw, m.raw, variant.items[1].raw, (id) => {
        const layer = ctx.layers.get(id),
          node = layer && actual(ctx, layer)
        return layer && node ? { raw: layer.raw, node } : undefined
      })
  if (
    !only(s, ['symbolID', 'symbolOverrides', 'uniformScaleFactor']) ||
    (s.uniformScaleFactor ?? 1) !== 1 ||
    !claims ||
    // A published definition may carry a library key. It is not a second
    // candidate for local placement paths, and cannot be supplied by a copy.
    raw.overrideKey !== undefined ||
    (raw.derivedSymbolDataLayoutVersion !== undefined &&
      raw.derivedSymbolDataLayoutVersion !== 3) ||
    !isEqual(
      omit(m.raw, [
        ...omitRoot,
        'componentKey',
        'sourceLibraryKey',
        'overrideKey',
        'publishID',
        'userFacingVersion'
      ]),
      omit(raw, [...omitRoot, 'editInfo', 'derivedSymbolDataLayoutVersion'])
    ) ||
    !geometry(raw, ctx) ||
    !geometry(m.raw, ctx)
  )
    return undefined
  const assignments = ownValues(raw, variant.aliases)
  if (!assignments || Object.keys(assignments).length !== (variant.leading ? 2 : 3))
    return undefined
  const values = assignments
  const leading = !!variant.leading
  const edits: Edits = new Map(),
    { graph } = ctx
  function compare(a: SceneNode, b: SceneNode, depth: number, which: number): boolean {
    const refs: Ref = group.edits.get(a.id)?.componentPropertyReferences ?? []
    if (
      (depth && a.type !== b.type) ||
      depth > 4 ||
      a.childIds.length !== b.childIds.length ||
      b.componentId ||
      b.componentPropertyReferences.length
    )
      return false
    if (
      refs.length &&
      refs.some((r) =>
        r.field === 'TEXT'
          ? values[r.propertyId] !== b.text
          : values[r.propertyId] !== String(b.visible) || (!leading && b.visible)
      )
    )
      return false
    const detached = refs[0]?.field === 'TEXT' && claims?.style
    if (detached && !detachedMetrics(a, b, detached)) return false
    for (const field of Object.keys(a) as (keyof SceneNode)[]) {
      if (detached && ['fontFamily', 'fontStyle', 'textStyleId'].includes(field)) continue
      if (ignored.has(field) || isEqual(a[field], b[field])) continue
      if (!depth && ['name', 'x', 'y', 'width', 'fillGeometry', 'strokeGeometry'].includes(field))
        continue
      if (
        !leading &&
        which !== 1 &&
        depth > 0 &&
        field === 'fillGeometry' &&
        (b.type === 'BOOLEAN_OPERATION' || depth === 2)
      )
        continue
      if (which === 1 && depth === 1 && ['x', 'width'].includes(field)) continue
      if (refs.length && field === 'visible' && refs[0].field === 'VISIBLE') continue
      if (
        refs.length &&
        refs[0].field === 'TEXT' &&
        ['text', 'width', 'derivedTextGlyphs'].includes(field)
      )
        continue
      // A previous sibling may have installed this same validated group already.
      if (
        field === 'componentPropertyReferences' &&
        refs.length &&
        isEqual(a.componentPropertyReferences, refs)
      )
        continue
      return false
    }
    const extra: Record<string, string> = {}
    for (const [k, v] of Object.entries(b.boundVariables))
      if (a.boundVariables[k] !== v) return false
    for (const [k, v] of Object.entries(a.boundVariables))
      if (b.boundVariables[k] !== v) {
        if (
          !['itemSpacing', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom'].includes(
            k
          ) ||
          a.variableBindingScales[k] !== 1 ||
          graph.resolveNumberVariableForNode(b.id, v) !== b[k as keyof SceneNode]
        )
          return false
        extra[k] = v
      }
    const fields: Partial<SceneNode> = { componentId: a.id }
    if (Object.keys(extra).length) {
      fields.boundVariables = { ...b.boundVariables, ...extra }
      fields.variableBindingScales = { ...a.variableBindingScales }
    }
    if (refs.length) fields.componentPropertyReferences = structuredClone(refs)
    edits.set(b.id, fields)
    const children = graph.getChildren(b.id)
    return graph
      .getChildren(a.id)
      .every((c, i) => compare(c, children[i], depth + 1, depth ? which : i))
  }
  if (!compare(base, node, 0, -1) || edits.size !== count + 1) return undefined
  const [left, wrapper, right] = graph.getChildren(node.id),
    label = graph.getChildren(wrapper.id)[0]
  if (
    (!leading && (left.visible || right.visible)) ||
    (leading &&
      (label.textAutoResize !== 'WIDTH_AND_HEIGHT' ||
        wrapper.primaryAxisSizing !== 'HUG' ||
        wrapper.counterAxisSizing !== 'HUG' ||
        left.x !== node.paddingLeft ||
        left.y !== node.paddingTop ||
        left.height !== wrapper.height ||
        label.y !== wrapper.paddingTop ||
        label.height + label.y + wrapper.paddingBottom !== wrapper.height)) ||
    !wrapper.visible ||
    !label.visible ||
    label.text === graph.getChildren(base.childIds[1])[0].text ||
    wrapper.x !==
      node.paddingLeft + (leading && left.visible ? left.width + node.itemSpacing : 0) ||
    wrapper.width + wrapper.x + node.paddingRight !== node.width ||
    wrapper.y !== node.paddingTop ||
    wrapper.height + wrapper.y + node.paddingBottom !== node.height ||
    label.x !== wrapper.paddingLeft ||
    label.width + label.x + wrapper.paddingRight !== wrapper.width ||
    !caches(ctx, variant, n, label, wrapper)
  )
    return undefined
  edits.set(node.id, {
    ...edits.get(node.id),
    type: 'INSTANCE',
    componentPropertyAssignments: assignments
  })
  return { edits, claims, label }
}
export function attachHugLabels(
  ctx: Context,
  candidates: { node: SceneNode; layer: Layer; count: number; template?: boolean }[],
  budget: number,
  recoverSlots: boolean
) {
  const anchors = anchorLinks(ctx),
    controls = fixedControls(ctx),
    labelled = labelledFields(ctx),
    numeric = numericRows({
      ...ctx,
      witnessed: tokenWitnesses(
        ctx.graph,
        ctx.nodeIds,
        ctx.layers,
        new Set(candidates.map((x) => x.node.id))
      )
    })
  const groups = new Map<string, Group | undefined>(),
    installed = new Set<Group>(),
    linked = new Set<string>()
  const templates = candidates.filter(({ template }) => template)
  const used = templates.length
    ? indexTemplateUses(ctx.layers, new Set(templates.map(({ layer }) => layer.id)))
    : new Map()
  const witnesses = new Map<string, SlotWitness>()
  const candidatesById = new Set(candidates.map(({ layer }) => layer.id))
  if (recoverSlots)
    for (const { layer, count } of templates) {
      // The existing ten-layer profile still proves all fields on the placed label and icons.
      if (count !== 10) continue
      const root = templateRoot(ctx, layer)
      const witness = root && slotWitness(ctx.layers, used, root, layer)
      if (witness && !candidatesById.has(witness.consumer)) witnesses.set(layer.id, witness)
    }
  const ordered = witnesses.size
    ? [...candidates].sort(
        (a, b) => Number(witnesses.has(a.layer.id)) - Number(witnesses.has(b.layer.id))
      )
    : candidates
  for (const { node, layer, count, template } of ordered) {
    if (count > budget) continue
    const witness = witnesses.get(layer.id)
    const resolved =
      witness && isolatedConsumer(ctx.graph, ctx.nodeIds.get(witness.consumer) ?? '')
        ? witness
        : undefined
    const closed = !template || closedTemplate(ctx, layer, used, resolved)
    const m = ctx.layers.get(guid(record(layer.raw.symbolData)?.symbolID) ?? ''),
      set = ctx.layers.get(m?.parent ?? '')
    if (!closed || !m || !set) continue

    let scopedProof
    if (count === 9) scopedProof = () => anchors(set, m, layer, node)
    else if (count === 3) scopedProof = () => numeric(set, m, layer, node)
    else if (count === 23) scopedProof = () => labelled(m, layer, node)
    else if (count === 5 && list(layer.raw.componentPropAssignment).length === 1)
      scopedProof = () => controls(set, m, layer, node)
    if (scopedProof) {
      if (!template && scopedProof()) {
        linked.add(layer.id)
        budget -= count
      }
      continue
    }

    if (!groups.has(set.id)) groups.set(set.id, declarations(ctx, set))
    const group = groups.get(set.id)
    if (!group) continue
    const planned = plan(ctx, group, m, layer, node, count)
    if (!planned) continue
    const { edits, claims, label } = planned
    if (!installed.has(group)) {
      for (const [id, edit] of group.edits) ctx.graph.updateNode(id, edit)
      installed.add(group)
    }
    for (const [id, edit] of edits) ctx.graph.updateNode(id, edit)
    recordInstanceOverride(ctx.graph, node.id, claims.rootFields)
    if (claims.style) recordInstanceOverride(ctx.graph, label.id, claims.fontFields)
    linked.add(layer.id)
    budget -= count
  }
  return linked
}
