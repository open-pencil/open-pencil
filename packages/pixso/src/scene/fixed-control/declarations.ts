import { isEqual } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'

import { assignedDefinitions, assignedVariantScope } from '../assigned-values'
import type { Context } from '../fixed-control'
import { record, list, guid, type PixsoLayer as L } from '../wire'
import { actual, only, type Edits } from './wire-proof'

type Def = N['componentPropertyDefinitions'][number]

// The set authorizes literals and exactly one unbound icon swap.
function ownerDefinitions(set: L, rows: V[]) {
  const basic = rows.filter((v) => {
      const type = record(v)?.type
      return type === 'BOOL' || type === 'TEXT'
    }),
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
    return undefined
  const all = ownerIdentities(rows, basic, swap)
  if (!all) return undefined
  const defs = assignedDefinitions({ ...set, raw: { ...set.raw, componentPropDef: basic } })
  if (defs?.size !== 4 || [...defs.values()].filter((d) => d.type === 'TEXT').length !== 2)
    return undefined
  return { defs, all, swapKey, target }
}

function ownerIdentities(rows: V[], basic: V[], swap: V) {
  const all = new Set<string>()
  for (const row of rows) {
    const r = record(row),
      id = guid(r?.id)
    if (!r || !id || all.has(id) || r.isDeleted) return undefined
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
        return undefined
    } else if (!basic.includes(row) && row !== swap) return undefined
  }
  return all
}

type OwnerDefinitions = NonNullable<ReturnType<typeof ownerDefinitions>>

function variantAliases(variant: L, aliases: V[], { swapKey, defs, all }: OwnerDefinitions) {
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
    return undefined
  return { local, swapId }
}

// Only a directly exposed consumer or the single text inside a frame is supported.
function variantConsumers(ctx: Context, children: L[]) {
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
        return undefined
      for (const item of nested) consumers.push(item)
    }
  }
  return consumers
}

function consumerReference(ctx: Context, l: L) {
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
    return undefined
  if (!r.componentPropRef && ['FRAME', 'RECTANGLE', 'INSTANCE'].includes(l.kind))
    return 'none' as const
  if (
    !ref ||
    refs.length !== 1 ||
    !id ||
    ref.isDeleted ||
    ref.zombieFallbackName ||
    !only(ref, 'defID', 'isDeleted', 'zombieFallbackName', 'componentPropNodeField')
  )
    return undefined
  return { n, ref, id }
}

type VariantAliases = NonNullable<ReturnType<typeof variantAliases>>
interface VariantRoles {
  label?: string
  border?: string
}

function matchesTextReference(l: L, n: N, ref: RuntimeMessage, def: Def) {
  return (
    l.kind === 'TEXT' &&
    n.type === 'TEXT' &&
    ref.componentPropNodeField === 'TEXT_DATA' &&
    n.text === def.defaultValue
  )
}

function matchesBorderReference(l: L, n: N, ref: RuntimeMessage, def: Def) {
  return (
    l.kind === 'RECTANGLE' &&
    n.type === 'RECTANGLE' &&
    n.layoutPositioning === 'ABSOLUTE' &&
    !n.visible &&
    def.defaultValue === 'false' &&
    ref.componentPropNodeField === 'VISIBLE'
  )
}

function matchesSwapReference(layer: L, ref: RuntimeMessage, target: V | undefined) {
  return (
    layer.kind === 'INSTANCE' &&
    ref.componentPropNodeField === 'OVERRIDDEN_SYMBOL_ID' &&
    isEqual(record(layer.raw.symbolData)?.symbolID, target)
  )
}

function consumerEdits(
  ctx: Context,
  variant: L,
  children: L[],
  { local, swapId }: VariantAliases,
  target: V | undefined,
  roles: VariantRoles,
  edits: Edits
) {
  let icons = 0,
    texts = 0,
    errors = 0
  const consumers = variantConsumers(ctx, children)
  if (!consumers) return false
  for (const l of consumers) {
    const found = consumerReference(ctx, l)
    if (!found) return false
    if (found === 'none') continue
    const { n, ref, id } = found
    if (id === swapId) {
      if (!matchesSwapReference(l, ref, target)) return false
      icons++
      continue
    }
    const def = local.get(id)
    if (!def) return false
    if (def.type === 'TEXT') {
      if (!matchesTextReference(l, n, ref, def)) return false
      if (l.parent === variant.id) {
        roles.label ??= def.id
        if (roles.label !== def.id) return false
        texts++
      }
    } else {
      if (!matchesBorderReference(l, n, ref, def)) return false
      if (children.length === 3) {
        roles.border ??= def.id
        if (roles.border !== def.id) return false
      }
      errors++
    }
    edits.set(n.id, {
      componentPropertyReferences: [
        { field: def.type === 'TEXT' ? 'TEXT' : 'VISIBLE', propertyId: def.id }
      ]
    })
  }
  return hasRequiredConsumers(icons, texts, errors)
}

function hasRequiredConsumers(icons: number, labels: number, borders: number) {
  return icons === 1 && labels === 1 && borders > 0
}

function variantChildren(ctx: Context, owner: N, variant: L) {
  const base = actual(ctx, variant),
    children = ctx.children.get(variant.id),
    aliases = list(variant.raw.componentPropDef)
  if (
    base?.type !== 'COMPONENT' ||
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
    return undefined
  return { children, aliases }
}

// Every variant must agree on which literal references are safe to install.
export function declarations(ctx: Context, set: L) {
  const owner = actual(ctx, set),
    rows = list(set.raw.componentPropDef),
    variants = ctx.children.get(set.id)
  if (
    owner?.type !== 'COMPONENT_SET' ||
    owner.componentPropertyDefinitions.length ||
    !variants?.length ||
    owner.childIds.length !== variants.length
  )
    return undefined
  const schema = ownerDefinitions(set, rows)
  if (!schema) return undefined
  const edits: Edits = new Map([
    [owner.id, { componentPropertyDefinitions: [...schema.defs.values()] }]
  ])
  const scopes = new Map<string, Map<string, Def>>()
  const roles: VariantRoles = {}
  for (const variant of variants) {
    const shape = variantChildren(ctx, owner, variant)
    if (!shape) return undefined
    const { children, aliases } = shape
    const scope = variantAliases(variant, aliases, schema)
    if (!scope || !consumerEdits(ctx, variant, children, scope, schema.target, roles, edits))
      return undefined
    scopes.set(variant.id, scope.local)
  }
  const { label, border } = roles
  if (!label || !border) return undefined
  for (const m of variants) {
    const used = (ctx.children.get(m.id) ?? []).filter((l) => {
      const node = actual(ctx, l)
      return node && edits.get(node.id)?.componentPropertyReferences?.[0].propertyId === border
    })
    if (used.length !== 1) return undefined
  }
  return { edits, scopes, label, border }
}
