import { isEqual } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue as V } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode as N } from '@open-pencil/scene-graph'

import { assignedDefinitions, assignedVariantScope } from '../assigned-values'
import type { Context } from '../fixed-control'
import { guid, list, record, type PixsoLayer as L } from '../wire'
import { actual, only } from './snapshot'

function isLiteralType(type: V | undefined) {
  return type === 'TEXT' || type === 'BOOL'
}

export function definitions(owner: L) {
  const declarations = list(owner.raw.componentPropDef),
    keys = new Set<string>(),
    swaps = new Map<string, string>()
  for (const row of declarations) {
    const r = record(row),
      id = guid(r?.id)
    if (!id || !r || keys.has(id) || r.isDeleted) return undefined
    keys.add(id)
    if (r.type === 'VARIANT') {
      if (
        Object.hasOwn(r, 'initialValue') ||
        !isEqual(r.preferredValues, {}) ||
        !isEqual(r.varValue, {
          value: { textValue: '' },
          dataType: 'STRING',
          resolvedDataType: 'STRING'
        })
      )
        return undefined
    } else if (r.type === 'INSTANCE_SWAP') {
      const target = record(r.initialValue)?.guidValue,
        k = guid(target)
      if (
        !k ||
        !isEqual(r.varValue, {
          value: { symbolIdValue: { guid: target } },
          dataType: 'SYMBOL_ID',
          resolvedDataType: 'SYMBOL_ID'
        })
      )
        return undefined
      swaps.set(id, k)
    } else if (!isLiteralType(r.type)) return undefined
  }
  const defs = assignedDefinitions({
    ...owner,
    raw: {
      ...owner.raw,
      componentPropDef: declarations.filter((x) => isLiteralType(record(x)?.type))
    }
  })
  if (!defs) return undefined
  return { defs, swaps, keys }
}
type NumericDefinitions = NonNullable<ReturnType<typeof definitions>>
type Scope = NonNullable<ReturnType<typeof assignedVariantScope>>
type References = Map<string, N['componentPropertyReferences']>

function variantShape(ctx: Context, n: N, v: L) {
  const m = actual(ctx, v),
    aliases = list(v.raw.componentPropDef),
    children = ctx.children.get(v.id)
  if (
    m?.type !== 'COMPONENT' ||
    m.parentId !== n.id ||
    m.componentPropertyDefinitions.length ||
    v.raw.componentPropRef ||
    v.raw.componentPropAssignment ||
    aliases.length !== 4 ||
    !children ||
    children.length !== m.childIds.length
  )
    return undefined
  return { m, aliases, children }
}

// Alias identities must be unique before separating literals from icon claims.
function variantAliases(v: L, aliases: V[], { keys, swaps, defs }: NumericDefinitions) {
  const local = new Set<string>(),
    parents = new Set<string>(),
    icons = new Map<string, string>()
  for (const raw of aliases) {
    const r = record(raw),
      id = guid(r?.id),
      parent = guid(r?.parentPropDefId)
    if (
      !r ||
      !id ||
      !parent ||
      keys.has(id) ||
      local.has(id) ||
      parents.has(parent) ||
      r.isDeleted ||
      !only(r, 'id', 'parentPropDefId', 'isDeleted')
    )
      return undefined
    local.add(id)
    parents.add(parent)
    const swap = swaps.get(parent)
    if (swap) icons.set(id, swap)
    else if (!defs.has(parent)) return undefined
  }
  const scope = assignedVariantScope(
    {
      ...v,
      raw: {
        ...v.raw,
        componentPropDef: aliases.filter((x) => defs.has(guid(record(x)?.parentPropDefId) ?? ''))
      }
    },
    defs
  )
  if (!scope) return undefined
  return { scope, icons }
}

function decorativeSubtree(ctx: Context, child: L) {
  const inspect = [...(ctx.children.get(child.id) ?? [])]
  for (const sub of inspect) {
    if (list(sub.raw.componentPropRef).length) return false
    for (const item of ctx.children.get(sub.id) ?? []) inspect.push(item)
  }
  return true
}

function directReference(ctx: Context, m: N, child: L) {
  const c = actual(ctx, child),
    rows = list(child.raw.componentPropRef),
    r = record(rows[0]),
    id = guid(r?.defID)
  if (!c || c.parentId !== m.id || c.componentPropertyReferences.length) return undefined
  if (!rows.length && ['FRAME', 'RECTANGLE'].includes(child.kind))
    return decorativeSubtree(ctx, child) ? ('none' as const) : undefined
  if (
    !r ||
    !id ||
    rows.length !== 1 ||
    r.isDeleted ||
    r.zombieFallbackName ||
    !only(r, 'defID', 'componentPropNodeField', 'isDeleted', 'zombieFallbackName')
  )
    return undefined
  return { c, id, r }
}

// A wire reference can only become a literal property when its decoded default agrees.
function literalReference(
  child: L,
  c: N,
  r: RuntimeMessage,
  def: N['componentPropertyDefinitions'][number]
) {
  if (def.type === 'TEXT') {
    if (
      c.type !== 'TEXT' ||
      r.componentPropNodeField !== 'TEXT_DATA' ||
      c.text !== def.defaultValue ||
      child.raw.componentPropAssignment
    )
      return undefined
    return 'TEXT' as const
  }
  if (
    def.type !== 'BOOLEAN' ||
    child.kind !== 'INSTANCE' ||
    c.type !== 'FRAME' ||
    r.componentPropNodeField !== 'VISIBLE' ||
    String(c.visible) !== def.defaultValue ||
    !c.visible
  )
    return undefined
  return 'VISIBLE' as const
}

function variantReferences(
  ctx: Context,
  m: N,
  children: L[],
  { scope, icons }: NonNullable<ReturnType<typeof variantAliases>>,
  refs: References
) {
  const used = new Set<string>()
  for (const child of children) {
    const found = directReference(ctx, m, child)
    if (!found) return undefined
    if (found === 'none') continue
    const { c, r, id } = found
    if (icons.has(id)) {
      if (
        child.kind !== 'INSTANCE' ||
        guid(record(child.raw.symbolData)?.symbolID) !== icons.get(id) ||
        r.componentPropNodeField !== 'OVERRIDDEN_SYMBOL_ID'
      )
        return undefined
      continue
    }
    const def = scope.get(id)
    if (!def || used.has(id)) return undefined
    used.add(id)
    const field = literalReference(child, c, r, def)
    if (!field) return undefined
    refs.set(c.id, [{ field, propertyId: def.id }])
  }
  if (
    used.size !== 2 &&
    !(children.length === 1 && children[0].kind === 'RECTANGLE' && used.size === 0)
  )
    return undefined
  return true
}

// A set's definitions are installed only after every variant passes this proof.
export function declarations(ctx: Context, set: L) {
  const n = actual(ctx, set),
    schema = definitions(set),
    variants = ctx.children.get(set.id)
  if (
    n?.type !== 'COMPONENT_SET' ||
    n.componentPropertyDefinitions.length ||
    schema?.swaps.size !== 2 ||
    schema.defs.size !== 2 ||
    !variants?.length ||
    variants.length !== n.childIds.length
  )
    return undefined
  const { defs } = schema
  const refs: References = new Map()
  const scopes = new Map<string, Scope>()
  for (const v of variants) {
    const shape = variantShape(ctx, n, v)
    if (!shape) return undefined
    const alias = variantAliases(v, shape.aliases, schema)
    if (!alias || !variantReferences(ctx, shape.m, shape.children, alias, refs)) return undefined
    scopes.set(v.id, alias.scope)
  }
  return { n, defs, refs, scopes }
}
