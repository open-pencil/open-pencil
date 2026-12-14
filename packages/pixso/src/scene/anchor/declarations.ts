import { isEqual } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'

import { assignedDefinitions, assignedVariantScope } from '../assigned-values'
import type { Context } from '../fixed-control'
import { guid, list, record, type PixsoLayer as Layer } from '../wire'
import { actual, only } from './wire'

type Definitions = NonNullable<ReturnType<typeof assignedDefinitions>>
type Edits = Map<string, Partial<SceneNode>>
type Scope = NonNullable<ReturnType<typeof assignedVariantScope>>

const refs = (x: Layer) => list(x.raw.componentPropRef)

function swapDefaults(ctx: Context, rows: RuntimeValue[], basic: RuntimeValue[]) {
  const published = new Set<string>()
  const swaps = new Map<string, string>()
  for (const v of rows) {
    const r = record(v)
    const id = guid(r?.id)
    if (!r || !id || published.has(id) || r.isDeleted) return undefined
    published.add(id)
    if (r.type === 'VARIANT') {
      if (
        !isEqual(r.initialValue, {}) ||
        !isEqual(r.varValue, {
          value: { textValue: '' },
          dataType: 'STRING',
          resolvedDataType: 'STRING'
        }) ||
        !isEqual(r.preferredValues, {})
      )
        return undefined
    } else if (r.type === 'INSTANCE_SWAP') {
      const target = record(r.initialValue)?.guidValue
      const key = guid(target)
      if (
        !key ||
        ctx.layers.get(key)?.kind !== 'SYMBOL' ||
        !isEqual(r.varValue, {
          value: { symbolIdValue: { guid: target } },
          dataType: 'SYMBOL_ID',
          resolvedDataType: 'SYMBOL_ID'
        })
      )
        return undefined
      swaps.set(id, key)
    } else if (!basic.includes(v)) return undefined
  }
  return swaps.size === 2 ? swaps : undefined
}

function variantAliases(
  m: Layer,
  aliases: RuntimeValue[],
  defs: Definitions,
  swaps: ReadonlyMap<string, string>
) {
  const local = new Map<string, string>()
  for (const a of aliases) {
    const r = record(a)
    const id = guid(r?.id)
    const key = guid(r?.parentPropDefId)
    if (
      !r ||
      !id ||
      !key ||
      local.has(id) ||
      (!defs.has(key) && !swaps.has(key)) ||
      r.isDeleted ||
      !only(r, 'id', 'parentPropDefId', 'isDeleted')
    )
      return undefined
    local.set(id, key)
  }
  if (new Set(local.values()).size !== 5) return undefined
  const scope = assignedVariantScope(
    {
      ...m,
      raw: {
        ...m.raw,
        componentPropDef: aliases.filter((v) => defs.has(guid(record(v)?.parentPropDefId) ?? ''))
      }
    },
    defs
  )
  return scope ? { local, scope } : undefined
}

interface Consumers {
  labels: Set<string>
  boxes: Set<string>
  icons: Set<string>
  targets: Set<string>
}

interface PropertyProof {
  defs: Definitions
  swaps: ReadonlyMap<string, string>
  edits: Edits
  used: Set<string>
  pairing: Map<string, string>
}

function visibleConsumer(
  item: Layer,
  child: Layer,
  nested: Layer[],
  entry: RuntimeValue,
  count: number
) {
  return item.kind === 'FRAME'
    ? item === child && nested[0]?.kind === 'INSTANCE' && count === 1
    : item !== child && count === 2 && isEqual(refs(child), [entry])
}

function assignedReference(
  item: Layer,
  node: SceneNode,
  d: SceneNode['componentPropertyDefinitions'][number],
  field: RuntimeValue | undefined,
  count: number
) {
  if (field === 'TEXT_DATA')
    return item.kind === 'TEXT' && d.type === 'TEXT' && node.text === d.defaultValue && count === 1
  return (
    field === 'VISIBLE' &&
    d.type === 'BOOLEAN' &&
    d.defaultValue === 'true' &&
    node.visible &&
    ['FRAME', 'INSTANCE'].includes(item.kind)
  )
}

function swapConsumer(
  proof: PropertyProof,
  targets: Set<string>,
  item: Layer,
  key: string,
  flag: string | undefined
) {
  if (
    item.kind !== 'INSTANCE' ||
    targets.has(key) ||
    !proof.swaps.has(key) ||
    guid(record(item.raw.symbolData)?.symbolID) !== proof.swaps.get(key)
  )
    return false
  targets.add(key)
  if (flag) {
    if (proof.pairing.has(flag) && proof.pairing.get(flag) !== key) return false
    proof.pairing.set(flag, key)
  }
  return true
}

function consumerNode(ctx: Context, item: Layer, direct: boolean) {
  const n = actual(ctx, item)
  const references = refs(item)
  if (
    !n ||
    item.raw.componentPropDef ||
    item.raw.componentPropAssignment ||
    item.raw.componentPropAssignments ||
    item.raw.overriddenSymbolID ||
    n.componentPropertyReferences.length ||
    (!direct && ctx.children.get(item.id)?.length)
  )
    return undefined
  return { n, references }
}

function consumerKey(ref: RuntimeMessage | undefined, local: ReadonlyMap<string, string>) {
  const key = local.get(guid(ref?.defID) ?? '')
  if (
    !ref ||
    !key ||
    ref.isDeleted ||
    ref.zombieFallbackName ||
    !only(ref, 'defID', 'componentPropNodeField', 'isDeleted', 'zombieFallbackName')
  )
    return undefined
  return key
}

function proveChildConsumers(
  ctx: Context,
  proof: PropertyProof,
  local: ReadonlyMap<string, string>,
  seen: Consumers,
  child: Layer
) {
  const nested = ctx.children.get(child.id) ?? []
  if (nested.length > 1 || (nested.length && child.kind !== 'FRAME')) return false
  return [child, ...nested].every((item) =>
    proveNodeConsumers(ctx, proof, local, seen, child, nested, item)
  )
}

function proveNodeConsumers(
  ctx: Context,
  proof: PropertyProof,
  local: ReadonlyMap<string, string>,
  seen: Consumers,
  child: Layer,
  nested: Layer[],
  item: Layer
) {
  const consumer = consumerNode(ctx, item, item === child)
  if (!consumer) return false
  const { n, references } = consumer
  let flag: string | undefined
  for (const entry of references) {
    const ref = record(entry)
    const key = consumerKey(ref, local)
    if (!key) return false
    proof.used.add(key)
    const field = ref?.componentPropNodeField
    if (field === 'OVERRIDDEN_SYMBOL_ID') {
      if (!swapConsumer(proof, seen.targets, item, key, flag)) return false
      continue
    }
    const d = proof.defs.get(key)
    const text = field === 'TEXT_DATA'
    const visibility = item.kind === 'FRAME' ? seen.boxes : seen.icons
    const consumers = text ? seen.labels : visibility
    if (!d || proof.edits.has(n.id) || consumers.has(key)) return false
    if (!assignedReference(item, n, d, field, references.length)) return false
    if (!text && !visibleConsumer(item, child, nested, entry, references.length)) return false
    if (!text) flag = key
    proof.edits.set(n.id, {
      componentPropertyReferences: [{ field: text ? 'TEXT' : 'VISIBLE', propertyId: d.id }]
    })
    consumers.add(key)
  }
  return true
}

function proveVariant(ctx: Context, owner: SceneNode, m: Layer, proof: PropertyProof) {
  const base = actual(ctx, m)
  const children = ctx.children.get(m.id)
  const aliases = list(m.raw.componentPropDef)
  if (
    base?.type !== 'COMPONENT' ||
    base.parentId !== owner.id ||
    base.componentPropertyDefinitions.length ||
    m.kind !== 'SYMBOL' ||
    !children ||
    children.length !== base.childIds.length ||
    aliases.length !== 5 ||
    refs(m).length ||
    m.raw.componentPropAssignment ||
    m.raw.componentPropAssignments
  )
    return undefined
  const aliasesProof = variantAliases(m, aliases, proof.defs, proof.swaps)
  if (!aliasesProof) return undefined
  const { local, scope } = aliasesProof
  const seen: Consumers = {
    labels: new Set(),
    boxes: new Set(),
    icons: new Set(),
    targets: new Set()
  }
  for (const child of children)
    if (!proveChildConsumers(ctx, proof, local, seen, child)) return undefined
  const { labels, boxes, icons } = seen
  if (
    labels.size !== 1 ||
    boxes.size !== icons.size ||
    [...boxes].some((k) => !icons.has(k)) ||
    (boxes.size !== 0 && boxes.size !== 2)
  )
    return undefined
  return scope
}

export function declarations(ctx: Context, set: Layer) {
  const owner = actual(ctx, set)
  const rows = list(set.raw.componentPropDef)
  const variants = ctx.children.get(set.id)
  const basic = rows.filter((v) => {
    const type = record(v)?.type
    return type === 'TEXT' || type === 'BOOL'
  })
  if (
    owner?.type !== 'COMPONENT_SET' ||
    owner.componentPropertyDefinitions.length ||
    !variants?.length ||
    variants.length !== owner.childIds.length ||
    basic.length !== 3
  )
    return undefined
  const defs = assignedDefinitions({ ...set, raw: { ...set.raw, componentPropDef: basic } })
  if (defs?.size !== 3 || [...defs.values()].filter((d) => d.type === 'TEXT').length !== 1)
    return undefined
  const swaps = swapDefaults(ctx, rows, basic)
  if (!swaps) return undefined
  const proof: PropertyProof = {
    defs,
    swaps,
    edits: new Map([[owner.id, { componentPropertyDefinitions: [...defs.values()] }]]),
    used: new Set(),
    pairing: new Map()
  }
  const scopes = new Map<string, Scope>()
  for (const m of variants) {
    const scope = proveVariant(ctx, owner, m, proof)
    if (!scope) return undefined
    scopes.set(m.id, scope)
  }
  if (
    proof.used.size !== 5 ||
    proof.pairing.size !== 2 ||
    new Set(proof.pairing.values()).size !== 2
  )
    return undefined
  return { edits: proof.edits, scopes }
}
