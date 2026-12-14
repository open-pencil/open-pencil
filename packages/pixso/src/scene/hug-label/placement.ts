import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { ownValues } from '../assigned-values'
import { labelClaims, detachedMetrics } from '../label-claims'
import { fieldValue, list, record, type PixsoLayer as Layer } from '../wire'
import { caches, geometry } from './cache'
import { actual, only, type Context, type Edits, type Group, type Ref, type Scope } from './wire'

function leadingClaims(raw: RuntimeMessage, master: RuntimeMessage, source: RuntimeMessage) {
  const overrides = list(record(raw.symbolData)?.symbolOverrides)
  const expected = { guidPath: { guids: [master.guid] }, size: raw.size, name: raw.name }
  if (overrides.filter((x) => isEqual(x, expected)).length !== 1 || overrides.length > 2)
    return undefined
  const marker = {
    guidPath: { guids: [source.guid] },
    ...(source.textUserLayoutVersion === 3 ? { textUserLayoutVersion: 5 } : {})
  }
  if (overrides.length === 2 && !overrides.some((x) => isEqual(x, marker))) return undefined
  return { rootFields: ['name'], fontFields: [], style: undefined }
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
function hugFrame(variant: Scope, base: SceneNode, node: SceneNode) {
  return !(
    node.type !== 'FRAME' ||
    node.childIds.length !== (variant.leading ? 2 : 3) ||
    node.layoutMode !== 'HORIZONTAL' ||
    node.primaryAxisSizing !== 'HUG' ||
    node.counterAxisSizing !== 'HUG' ||
    !node.visible ||
    node.height !== base.height ||
    node.width <= 0
  )
}
function claimsParity(ctx: Context, raw: RuntimeMessage, master: RuntimeMessage) {
  if (
    // A published definition may carry a library key. It is not a second
    // candidate for local placement paths, and cannot be supplied by a copy.
    fieldValue(raw, 'overrideKey') !== undefined ||
    (fieldValue(raw, 'derivedSymbolDataLayoutVersion') !== undefined &&
      raw.derivedSymbolDataLayoutVersion !== 3) ||
    !isEqual(
      omit(master, [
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
    !geometry(master, ctx)
  )
    return false
  return true
}
function structuralDifference(
  field: keyof SceneNode,
  b: SceneNode,
  depth: number,
  which: number,
  leading: boolean
) {
  if (!depth && ['name', 'x', 'y', 'width', 'fillGeometry', 'strokeGeometry'].includes(field))
    return true
  if (
    !leading &&
    which !== 1 &&
    depth > 0 &&
    field === 'fillGeometry' &&
    (b.type === 'BOOLEAN_OPERATION' || depth === 2)
  )
    return true
  if (which === 1 && depth === 1 && ['x', 'width'].includes(field)) return true
  return false
}
function referenceDifference(field: keyof SceneNode, a: SceneNode, refs: Ref) {
  if (refs.length && field === 'visible' && refs[0].field === 'VISIBLE') return true
  if (
    refs.length &&
    refs[0].field === 'TEXT' &&
    ['text', 'width', 'derivedTextGlyphs'].includes(field)
  )
    return true
  // A previous sibling may have installed this same validated group already.
  if (
    field === 'componentPropertyReferences' &&
    refs.length &&
    isEqual(a.componentPropertyReferences, refs)
  )
    return true
  return false
}
function samePreviewFields(
  a: SceneNode,
  b: SceneNode,
  refs: Ref,
  detached: boolean,
  leading: boolean,
  depth: number,
  which: number
) {
  for (const field of Object.keys(a) as (keyof SceneNode)[]) {
    if (detached && ['fontFamily', 'fontStyle', 'textStyleId'].includes(field)) continue
    if (ignored.has(field) || isEqual(a[field], b[field])) continue
    if (structuralDifference(field, b, depth, which, leading)) continue
    if (referenceDifference(field, a, refs)) continue
    return false
  }
  return true
}
function previewBindings(graph: SceneGraph, a: SceneNode, b: SceneNode) {
  const extra: Record<string, string> = {}
  for (const [k, v] of Object.entries(b.boundVariables))
    if (a.boundVariables[k] !== v) return undefined
  for (const [k, v] of Object.entries(a.boundVariables))
    if (b.boundVariables[k] !== v) {
      if (
        !['itemSpacing', 'paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom'].includes(
          k
        ) ||
        a.variableBindingScales[k] !== 1 ||
        graph.resolveNumberVariableForNode(b.id, v) !== b[k as keyof SceneNode]
      )
        return undefined
      extra[k] = v
    }
  return extra
}
type Claims = NonNullable<ReturnType<typeof leadingClaims> | ReturnType<typeof labelClaims>>
function pairPreviews(
  graph: SceneGraph,
  group: Group,
  base: SceneNode,
  node: SceneNode,
  leading: boolean,
  claims: Claims,
  values: NonNullable<ReturnType<typeof ownValues>>,
  count: number
) {
  const edits: Edits = new Map()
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
    const detached = refs[0]?.field === 'TEXT' && claims.style
    if (detached && !detachedMetrics(a, b, detached)) return false
    if (!samePreviewFields(a, b, refs, !!detached, leading, depth, which)) return false
    const extra = previewBindings(graph, a, b)
    if (!extra) return false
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
  return compare(base, node, 0, -1) && edits.size === count + 1 ? edits : undefined
}
function leadingLayout(node: SceneNode, left: SceneNode, wrapper: SceneNode, label: SceneNode) {
  return !(
    label.textAutoResize !== 'WIDTH_AND_HEIGHT' ||
    wrapper.primaryAxisSizing !== 'HUG' ||
    wrapper.counterAxisSizing !== 'HUG' ||
    left.x !== node.paddingLeft ||
    left.y !== node.paddingTop ||
    left.height !== wrapper.height ||
    label.y !== wrapper.paddingTop ||
    label.height + label.y + wrapper.paddingBottom !== wrapper.height
  )
}
function placedLabel(ctx: Context, variant: Scope, n: Layer, node: SceneNode, base: SceneNode) {
  const { graph } = ctx
  const leading = !!variant.leading
  const [left, wrapper, right] = graph.getChildren(node.id),
    label = graph.getChildren(wrapper.id)[0]
  if (
    (!leading && (left.visible || right.visible)) ||
    (leading && !leadingLayout(node, left, wrapper, label)) ||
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
  return label
}
function placementClaims(
  ctx: Context,
  variant: Scope,
  s: RuntimeMessage,
  raw: RuntimeMessage,
  master: RuntimeMessage
) {
  const source = variant.items[1].raw
  const claims = variant.leading
    ? leadingClaims(raw, master, source)
    : labelClaims(raw, master, source, (id) => {
        const layer = ctx.layers.get(id),
          node = layer && actual(ctx, layer)
        return layer && node ? { raw: layer.raw, node } : undefined
      })
  if (
    !only(s, ['symbolID', 'symbolOverrides', 'uniformScaleFactor']) ||
    (fieldValue(s, 'uniformScaleFactor') ?? 1) !== 1 ||
    !claims ||
    !claimsParity(ctx, raw, master)
  )
    return undefined
  return claims
}
export function provePlacement(
  ctx: Context,
  group: Group,
  m: Layer,
  n: Layer,
  node: SceneNode,
  count: number
) {
  const variant = group.variants.get(m.id),
    base = actual(ctx, m),
    raw = n.raw,
    s = record(raw.symbolData)
  if (
    !variant ||
    !base ||
    count !== (variant.leading ? 5 : 10) ||
    !hugFrame(variant, base, node) ||
    !s ||
    raw.componentPropDef ||
    raw.componentPropRef ||
    raw.overriddenSymbolID ||
    ctx.replacedPaints.has(n.id) ||
    ctx.replacedPaints.has(m.id)
  )
    return undefined
  const claims = placementClaims(ctx, variant, s, raw, m.raw)
  if (!claims) return undefined
  const assignments = ownValues(raw, variant.aliases)
  if (!assignments || Object.keys(assignments).length !== (variant.leading ? 2 : 3))
    return undefined
  const edits = pairPreviews(
    ctx.graph,
    group,
    base,
    node,
    !!variant.leading,
    claims,
    assignments,
    count
  )
  if (!edits) return undefined
  const label = placedLabel(ctx, variant, n, node, base)
  if (!label) return undefined
  edits.set(node.id, {
    ...edits.get(node.id),
    type: 'INSTANCE',
    componentPropertyAssignments: assignments
  })
  return { edits, claims, label }
}
