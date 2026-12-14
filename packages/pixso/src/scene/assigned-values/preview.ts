import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { guid, list, record, string, type PixsoLayer as Layer } from '../wire'

export type Edits = Map<string, Partial<SceneNode>>
export interface Context {
  graph: SceneGraph
  nodeIds: ReadonlyMap<string, string>
  layers: ReadonlyMap<string, Layer>
  children: ReadonlyMap<string, Layer[]>
  replacedPaints: ReadonlySet<string>
}

export function only(row: RuntimeMessage, ...keys: string[]) {
  return Object.keys(row).every((key) => keys.includes(key))
}
export function identity(value: RuntimeValue | undefined) {
  const id = guid(value)
  return id &&
    id !== '0:0' &&
    id !== '4294967295:4294967295' &&
    Object.keys(record(value) ?? {}).length === 2
    ? id
    : undefined
}
export function sourceNode(ctx: Context, layer: Layer) {
  return ctx.graph.getNode(ctx.nodeIds.get(layer.id) ?? '')
}
export function empty(raw: RuntimeMessage, ...keys: string[]) {
  return keys.every((k) => !(k in raw) || isEqual(raw[k], []))
}
export const propertyFields = [
  'componentPropAssignment',
  'componentPropAssignments',
  'componentPropRef'
]

// Snapshot equality alone cannot certify a binding the importer failed to link.
export function resources(ctx: Context, layer: Layer, node: SceneNode) {
  const { raw } = layer
  if (
    ctx.replacedPaints.has(layer.id) ||
    Object.hasOwn(raw, 'variableConsumptionMap') ||
    Object.hasOwn(raw, 'variableModeBySetMap')
  )
    return false
  if (
    (raw.inheritFillStyleID && !node.fillStyleId) ||
    (raw.inheritStrokeStyleID && !node.strokeStyleId) ||
    (raw.inheritTextStyleID && !node.textStyleId) ||
    raw.inheritEffectStyleID ||
    raw.inheritGridStyleID
  )
    return false
  for (const [key, field] of [
    ['fillPaints', 'fills'],
    ['strokePaints', 'strokes']
  ] as const)
    if (
      list(raw[key]).some(
        (p, i) => record(p)?.colorVar && !node.boundVariables[`${field}/${i}/color`]
      )
    )
      return false
  return true
}

export function translation(value: RuntimeValue | undefined, x: number, y: number) {
  return value === undefined
    ? x === 0 && y === 0
    : isEqual(value, { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y })
}
export function rootPlacement(layer: Layer, master: Layer, node: SceneNode, base: SceneNode) {
  const { raw } = layer,
    m = master.raw,
    symbol = record(raw.symbolData)
  if (
    !symbol ||
    !string(raw.name) ||
    !empty(raw, 'componentPropRef', 'componentPropDef') ||
    Object.hasOwn(raw, 'overriddenSymbolID') ||
    !translation(raw.transform, node.x, node.y) ||
    !translation(m.transform, base.x, base.y) ||
    !isEqual(m.size, { x: base.width, y: base.height }) ||
    !isEqual(raw.size, { x: node.width, y: node.height }) ||
    Object.hasOwn(m, 'symbolData') ||
    !empty(m, 'derivedSymbolData')
  )
    return false
  if (
    !only(symbol, 'symbolID', 'symbolOverrides', 'uniformScaleFactor') ||
    (Object.hasOwn(symbol, 'uniformScaleFactor') && symbol.uniformScaleFactor !== 1)
  )
    return false
  const root = { guidPath: { guids: [m.guid] }, name: raw.name }
  if (
    !isEqual(symbol.symbolOverrides, [root]) &&
    !isEqual(symbol.symbolOverrides, [{ ...root, size: raw.size }])
  )
    return false
  // Compare wire as well as decoded fields. E.g. two unresolved variable aliases
  // may yield the same pixels but are not interchangeable bindings.
  const except = [
    'guid',
    'parentIndex',
    'phase',
    'type',
    'name',
    'transform',
    'size',
    'symbolData',
    'derivedSymbolData',
    ...propertyFields,
    'componentPropDef',
    'overlayPositionType',
    'isSymbolPublishable',
    'sharedSymbolVersion',
    'symbolDescription'
  ]
  if (!isEqual(omit(m, except), omit(raw, except))) return false
  if (!empty(m, 'fillGeometry', 'strokeGeometry', 'strokePaddingPath', 'prototypeInteractions'))
    return false
  return sameHugHeight(node, base)
}

function sameHugHeight(node: SceneNode, base: SceneNode) {
  return (
    node.layoutMode === 'HORIZONTAL' &&
    node.primaryAxisSizing === 'HUG' &&
    node.height === base.height &&
    node.width > 0 &&
    base.width > 0
  )
}

// The only allowed layout delta is an explicitly saved horizontal HUG flow:
// toggling a child changes the positions of following siblings, and a resized
// auto-width text changes the width of its enclosing wrappers.
export function fits(graph: SceneGraph, node: SceneNode) {
  if (
    node.layoutMode !== 'HORIZONTAL' ||
    node.primaryAxisSizing !== 'HUG' ||
    node.primaryAxisAlign !== 'MIN' ||
    node.layoutWrap !== 'NO_WRAP'
  )
    return false
  let end = node.paddingLeft,
    first = true
  for (const child of graph.getChildren(node.id)) {
    if (
      child.layoutPositioning === 'ABSOLUTE' ||
      child.layoutGrow ||
      child.rotation ||
      child.flipX ||
      child.flipY
    )
      return false
    if (!child.visible) continue
    if (!first) end += node.itemSpacing
    if (child.x !== end) return false
    end += child.width
    first = false
  }
  return end + node.paddingRight === node.width
}

export function cacheIndex(values: RuntimeValue | undefined) {
  if (!Array.isArray(values)) return undefined
  const result = new Map<string, RuntimeMessage>()
  for (const value of values) {
    const row = record(value),
      path = record(row?.guidPath),
      ids = list(path?.guids).map(identity)
    if (
      !row ||
      !path ||
      Object.keys(path).length !== 1 ||
      !ids.length ||
      ids.length > 2 ||
      ids.some((id) => !id)
    )
      return undefined
    const key = ids.join('/')
    if (result.has(key)) return undefined
    result.set(key, row)
  }
  return result
}

export function matchingFields(base: SceneNode, copy: SceneNode, allowed: string[]) {
  return (Object.keys(base) as (keyof SceneNode)[]).every(
    (k) =>
      [
        'id',
        'childIds',
        'parentId',
        'source',
        'componentPropertyReferences',
        'componentPropertyDefinitions'
      ].includes(k) ||
      allowed.includes(k) ||
      isEqual(base[k], copy[k])
  )
}

// Both the template icon and its copy were expanded by the existing evaluator.
// Do not infer a nested symbol link: the icon remains a FRAME on both sides.
// Only identical geometry echoes at explicit [instance, layer] paths are safe.
export function iconCopies(
  ctx: Context,
  layer: Layer,
  base: SceneNode,
  copy: SceneNode,
  cache: Map<string, RuntimeMessage>,
  edits: Edits
) {
  const symbol = record(layer.raw.symbolData),
    target = ctx.layers.get(identity(symbol?.symbolID) ?? '')
  const inner = cacheIndex(layer.raw.derivedSymbolData)
  if (
    target?.kind !== 'SYMBOL' ||
    !inner ||
    base.type !== 'FRAME' ||
    !base.childIds.length ||
    !empty(target.raw, ...propertyFields, 'componentPropDef') ||
    ctx.children.get(layer.id)?.length
  )
    return false
  if (
    !symbol ||
    !only(symbol, 'symbolID', 'symbolOverrides', 'uniformScaleFactor') ||
    !Array.isArray(symbol.symbolOverrides) ||
    (Object.hasOwn(symbol, 'uniformScaleFactor') && symbol.uniformScaleFactor !== 1)
  )
    return false
  const nodes = new Set<string>()
  const visit = (parent: Layer, a: SceneNode, b: SceneNode): boolean => {
    const raw = ctx.children.get(parent.id) ?? [],
      left = ctx.graph.getChildren(a.id),
      right = ctx.graph.getChildren(b.id)
    if (raw.length !== left.length || left.length !== right.length) return false
    for (const [i, child] of raw.entries()) {
      const source = left[i],
        placed = right[i],
        key = layer.id + '/' + child.id,
        row = cache.get(key),
        original = inner.get(child.id)
      if (
        !['VECTOR', 'RECTANGLE', 'BOOLEAN_OPERATION', 'FRAME'].includes(child.kind) ||
        source.type !== child.kind ||
        !empty(child.raw, ...propertyFields, 'componentPropDef', 'prototypeInteractions') ||
        !resources(ctx, child, source) ||
        !matchingFields(source, placed, [])
      )
        return false
      if (
        !row ||
        !original ||
        !empty(row, 'strokePaddingPath') ||
        !only(original, 'guidPath', 'size', 'transform', 'fillGeometry', 'strokeGeometry')
      )
        return false
      for (const k of Object.keys(row))
        if (
          k !== 'guidPath' &&
          k !== 'strokePaddingPath' &&
          (!['fillGeometry', 'strokeGeometry'].includes(k) || !isEqual(row[k], original[k]))
        )
          return false
      cache.delete(key)
      inner.delete(child.id)
      nodes.add(child.id)
      edits.set(placed.id, { componentId: source.id })
      if (!visit(child, source, placed)) return false
    }
    return true
  }
  if (!visit(target, base, copy) || inner.size) return false
  const seen = new Set<string>()
  return symbol.symbolOverrides.every((entry) => {
    const row = record(entry),
      id = identity(list(record(row?.guidPath)?.guids)[0])
    if (
      !row ||
      !id ||
      seen.has(id) ||
      !isEqual(row.guidPath, { guids: [ctx.layers.get(id)?.raw.guid] })
    )
      return false
    seen.add(id)
    if (id === target.id)
      return isEqual(row, { guidPath: row.guidPath, name: layer.raw.name, size: layer.raw.size })
    return (
      nodes.has(id) &&
      !!identity(row.inheritFillStyleID) &&
      isEqual(row, { guidPath: row.guidPath, inheritFillStyleID: row.inheritFillStyleID })
    )
  })
}
