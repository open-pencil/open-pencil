import { isEqual } from 'es-toolkit'

import type { RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'

import { assignedDefinitions, assignedVariantScope } from '../assigned-values'
import { fieldValue, guid, list, record, type PixsoLayer as Layer } from '../wire'
import { actual, noExtra, only, type Context, type Edits, type Group, type Scope } from './wire'

type Definition = SceneNode['componentPropertyDefinitions'][number]
type Definitions = NonNullable<ReturnType<typeof assignedDefinitions>>

function leadingLayout(ctx: Context, base: SceneNode, wrappers: Layer[]) {
  const [icon, box] = wrappers,
    items = ctx.children.get(box.id),
    frame = actual(ctx, box)
  if (
    icon.kind !== 'INSTANCE' ||
    box.kind !== 'FRAME' ||
    frame?.type !== 'FRAME' ||
    frame.id !== base.childIds[1] ||
    box.raw.componentPropRef ||
    !noExtra(box) ||
    !items ||
    ![1, 2].includes(items.length) ||
    items[0].kind !== 'TEXT' ||
    frame.childIds.length !== items.length
  )
    return undefined
  return { frame, items }
}
function passiveBorder(ctx: Context, ring: Layer | undefined, frame: SceneNode) {
  // Another variant can decorate the label with a passive focus border. Validate
  // it has no property consumers, but never treat it as a 5-child placement.
  return !(
    ring &&
    (ring.kind !== 'RECTANGLE' ||
      ring.raw.autoLayoutAbsolutePos !== true ||
      ring.raw.componentPropRef ||
      !noExtra(ring) ||
      ctx.children.get(ring.id)?.length ||
      actual(ctx, ring)?.id !== frame.childIds[1])
  )
}
function leadingDefault(node: SceneNode, def: Definition, visible: boolean) {
  if (visible)
    return (
      def.type === 'BOOLEAN' &&
      node.type === 'FRAME' &&
      node.visible &&
      def.defaultValue === 'true' &&
      node.childIds.length === 1
    )
  return (
    def.type === 'TEXT' &&
    node.type === 'TEXT' &&
    node.text === def.defaultValue &&
    !node.childIds.length
  )
}
function leadingReference(
  ctx: Context,
  layer: Layer,
  visible: boolean,
  expectedId: string,
  aliases: Definitions,
  edits: Edits
) {
  const node = actual(ctx, layer),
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
    node.id !== expectedId
  )
    return false
  if (
    !only(r, ['defID', 'componentPropNodeField', 'zombieFallbackName', 'isDeleted']) ||
    r.zombieFallbackName ||
    r.isDeleted ||
    r.componentPropNodeField !== (visible ? 'VISIBLE' : 'TEXT_DATA')
  )
    return false
  if (!leadingDefault(node, def, visible)) return false
  edits.set(node.id, {
    componentPropertyReferences: [{ field: visible ? 'VISIBLE' : 'TEXT', propertyId: def.id }]
  })
  return true
}
function leadingVariant(
  ctx: Context,
  m: Layer,
  roots: Definitions,
  variants: Map<string, Scope>,
  edits: Edits
) {
  const base = actual(ctx, m),
    aliases = assignedVariantScope(m, roots),
    wrappers = ctx.children.get(m.id)
  if (
    base?.type !== 'COMPONENT' ||
    m.kind !== 'SYMBOL' ||
    base.componentPropertyDefinitions.length ||
    !aliases ||
    m.raw.componentPropRef ||
    m.raw.componentPropAssignment ||
    m.raw.componentPropAssignments ||
    wrappers?.length !== 2 ||
    base.childIds.length !== 2
  )
    return false
  const layout = leadingLayout(ctx, base, wrappers)
  if (!layout) return false
  const { frame, items } = layout
  const [icon] = wrappers
  const [text] = items
  const ring = items.at(1)
  if (!passiveBorder(ctx, ring, frame)) return false
  if (
    !leadingReference(ctx, icon, true, base.childIds[0], aliases, edits) ||
    !leadingReference(ctx, text, false, frame.childIds[0], aliases, edits)
  )
    return false
  if (!ring) variants.set(m.id, { aliases, wrappers, items: [icon, text], leading: true })
  return [m.id, icon.id, text.id]
}
// This profile has a direct icon preview, not a second wrapper or a swap property.
// Install set definitions only after validating every variant and every consumer.
function leadingGroup(ctx: Context, set: Layer, basic: RuntimeValue[]): Group | undefined {
  const roots = assignedDefinitions({ ...set, raw: { ...set.raw, componentPropDef: basic } })
  const variants = new Map<string, Scope>(),
    edits: Edits = new Map(),
    owner = actual(ctx, set)
  if (!owner || roots?.size !== 2 || new Set([...roots.values()].map((d) => d.type)).size !== 2)
    return undefined
  edits.set(owner.id, { componentPropertyDefinitions: [...roots.values()] })
  // Metadata-only variant axes and any references on the set itself are not installed.
  const restoredProperties: string[] = []
  if (
    list(set.raw.componentPropDef).length === roots.size &&
    !list(set.raw.componentPropRef).length
  )
    restoredProperties.push(set.id)
  for (const m of ctx.children.get(set.id) ?? []) {
    const restored = leadingVariant(ctx, m, roots, variants, edits)
    if (!restored) return undefined
    for (const id of restored) restoredProperties.push(id)
  }
  return { variants, edits, restoredProperties }
}
function declaredAxes(set: Layer) {
  // Independent archives may keep metadata-only variant axes. They are
  // not values assigned by this occurrence. Reject collisions and bindings.
  const rows = list(set.raw.componentPropDef),
    all = rows.filter((v) => record(v)?.type !== 'VARIANT')
  if (
    new Set(rows.map((v) => guid(record(v)?.id))).size !== rows.length ||
    new Set(rows.map((v) => record(v)?.name)).size !== rows.length
  )
    return undefined
  for (const entry of rows) {
    const row = record(entry)
    if (row?.type !== 'VARIANT') continue
    if (
      !guid(row.id) ||
      row.isDeleted ||
      !(
        isEqual(row.initialValue, {}) ||
        (all.length === 2 && fieldValue(row, 'initialValue') === undefined)
      ) ||
      !isEqual(row.preferredValues, {}) ||
      !isEqual(row.varValue, {
        value: { textValue: '' },
        dataType: 'STRING',
        resolvedDataType: 'STRING'
      })
    )
      return undefined
  }
  return all
}
function swapDefaults(ctx: Context, all: RuntimeValue[], roots: Definitions) {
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
      return undefined
    swap.set(key, id)
  }
  return swap
}
function wrapperItem(ctx: Context, base: SceneNode, w: Layer, i: number) {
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
    return undefined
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
    return undefined
  return { box, item, node, text }
}
function wrapperReference(
  w: Layer,
  placed: NonNullable<ReturnType<typeof wrapperItem>>,
  aliases: Definitions,
  used: Set<string>
) {
  const { box, item, node, text } = placed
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
    return undefined
  if (
    !only(ref, ['defID', 'componentPropNodeField', 'isDeleted', 'zombieFallbackName']) ||
    ref.zombieFallbackName
  )
    return undefined
  used.add(d.id)
  return { parentRefs, childRefs, ref, d }
}
function wrapperSwap(
  placed: NonNullable<ReturnType<typeof wrapperItem>>,
  reference: NonNullable<ReturnType<typeof wrapperReference>>,
  local: RuntimeValue[],
  swap: ReadonlyMap<string, string>,
  swaps: Set<string>
) {
  const { box, item, node } = placed
  const { childRefs, parentRefs, ref, d: def } = reference
  const s = record(childRefs[1]),
    alias = local.map(record).find((x) => guid(x?.id) === guid(s?.defID)),
    parent = guid(alias?.parentPropDefId)
  if (
    !isEqual(parentRefs, [ref]) ||
    childRefs.length !== 2 ||
    s?.componentPropNodeField !== 'OVERRIDDEN_SYMBOL_ID' ||
    s.isDeleted ||
    !alias ||
    alias.isDeleted ||
    !parent ||
    swaps.has(parent) ||
    !swap.has(parent) ||
    swap.get(parent) !== guid(record(item.raw.symbolData)?.symbolID)
  )
    return false
  if (!box.visible || !node.visible || def.defaultValue !== 'true') return false
  swaps.add(parent)
  return true
}
function wrappedVariantAliases(m: Layer, roots: Definitions) {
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
    return undefined
  return { local, aliases }
}
function wrappedVariant(
  ctx: Context,
  m: Layer,
  roots: Definitions,
  swap: ReadonlyMap<string, string>,
  edits: Edits
) {
  const base = actual(ctx, m)
  const wrappers = ctx.children.get(m.id)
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
    return undefined
  const scope = wrappedVariantAliases(m, roots)
  if (!scope) return undefined
  const { local, aliases } = scope
  const items = wrappedConsumers(ctx, base, wrappers, local, aliases, swap, edits)
  return items ? { aliases, wrappers, items } : undefined
}
function wrappedConsumers(
  ctx: Context,
  base: SceneNode,
  wrappers: Layer[],
  local: RuntimeValue[],
  aliases: Definitions,
  swap: ReadonlyMap<string, string>,
  edits: Edits
) {
  const items: Layer[] = []
  const used = new Set<string>(),
    swaps = new Set<string>()
  for (const [i, w] of wrappers.entries()) {
    const placed = wrapperItem(ctx, base, w, i)
    if (!placed) return undefined
    const { item, box, node, text } = placed
    items.push(item)
    const reference = wrapperReference(w, placed, aliases, used)
    if (!reference) return undefined
    const { d, parentRefs, childRefs } = reference
    if (text) {
      if (
        parentRefs.length ||
        childRefs.length !== 1 ||
        node.text !== d.defaultValue ||
        node.textAutoResize !== 'WIDTH_AND_HEIGHT'
      )
        return undefined
    } else {
      if (!wrapperSwap(placed, reference, local, swap, swaps)) return undefined
      edits.set(box.id, { componentPropertyReferences: [{ field: 'VISIBLE', propertyId: d.id }] })
    }
    edits.set(node.id, {
      componentPropertyReferences: [{ field: text ? 'TEXT' : 'VISIBLE', propertyId: d.id }]
    })
  }
  return items
}
export function declarations(ctx: Context, set: Layer): Group | undefined {
  const owner = actual(ctx, set),
    variants = new Map<string, Scope>(),
    edits: Edits = new Map()
  if (
    set.kind !== 'FRAME' ||
    set.raw.isStateGroup !== true ||
    owner?.type !== 'COMPONENT_SET' ||
    owner.componentPropertyDefinitions.length
  )
    return undefined
  const all = declaredAxes(set)
  if (!all) return undefined
  const basic = all.filter((v) => record(v)?.type !== 'INSTANCE_SWAP')
  if (all.length === 2 && basic.length === 2) return leadingGroup(ctx, set, basic)
  if (all.length !== 5 || basic.length !== 3) return undefined
  const roots = assignedDefinitions({ ...set, raw: { ...set.raw, componentPropDef: basic } })
  if (!roots || [...roots.values()].filter((d) => d.type === 'TEXT').length !== 1) return undefined
  const swap = swapDefaults(ctx, all, roots)
  if (!swap) return undefined
  edits.set(owner.id, { componentPropertyDefinitions: [...roots.values()] })
  for (const m of ctx.children.get(set.id) ?? []) {
    const variant = wrappedVariant(ctx, m, roots, swap, edits)
    if (!variant) return undefined
    variants.set(m.id, variant)
  }
  return { edits, variants }
}
