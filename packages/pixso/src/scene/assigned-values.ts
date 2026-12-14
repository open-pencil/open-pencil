import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'

import {
  cacheIndex,
  empty,
  fits,
  iconCopies,
  identity,
  matchingFields,
  only,
  propertyFields,
  resources,
  rootPlacement,
  sourceNode,
  translation,
  type Context,
  type Edits
} from './assigned-values/preview'
import { assignments } from './properties'
import { fieldValue, list, record, string, type PixsoLayer as Layer } from './wire'

type Definition = SceneNode['componentPropertyDefinitions'][number]
type References = SceneNode['componentPropertyReferences']
type Scope = ReadonlyMap<string, Definition>
const textDefaults: RuntimeMessage = {
  layoutSize: { x: 0, y: 0 },
  layoutVersion: 0,
  baselines: [],
  glyphs: [],
  fontMetaData: [],
  truncationStartIndex: -1,
  truncatedHeight: -1,
  styleOverrideTable: [],
  fallbackFonts: [],
  hyperlinkBoxes: [],
  placeHolders: [],
  glyphPoses: [],
  decorations: []
}
const textFields = [
  'characters',
  'characterStyleIDs',
  'paragraphStyle',
  ...Object.keys(textDefaults)
]
export function neutralData(data: RuntimeMessage, box: RuntimeValue) {
  return Object.keys(data).every((key) =>
    key === 'layoutSize'
      ? isEqual(data[key], box)
      : ['characters', 'characterStyleIDs', 'paragraphStyle'].includes(key) ||
        (Object.hasOwn(textDefaults, key) && isEqual(data[key], textDefaults[key]))
  )
}

const plainParagraph = {
  listType: 'PLAIN',
  indentationLevel: 0,
  listStartOffset: 0,
  isFirstLineOfList: false,
  sourceDirectionality: 'AUTO',
  directionality: 'AUTO'
}
export function plainStyles(data: RuntimeMessage, text: string) {
  const ids = fieldValue(data, 'characterStyleIDs')
  return (
    only(data, ...textFields) &&
    (ids === undefined ||
      (Array.isArray(ids) &&
        (!ids.length || (ids.length === text.length && ids.every((id) => id === 0))))) &&
    (!Object.hasOwn(data, 'paragraphStyle') ||
      isEqual(data.paragraphStyle, []) ||
      isEqual(data.paragraphStyle, [plainParagraph]) ||
      isEqual(data.paragraphStyle, [omit(plainParagraph, ['directionality'])])) &&
    [
      'styleOverrideTable',
      'fallbackFonts',
      'hyperlinkBoxes',
      'placeHolders',
      'glyphPoses',
      'decorations'
    ].every((key) => !(key in data) || isEqual(data[key], [])) &&
    !/[\r\n\u2028\u2029]/.test(text) &&
    !data.isDirty &&
    (!Object.hasOwn(data, 'truncationStartIndex') || data.truncationStartIndex === -1) &&
    (!Object.hasOwn(data, 'truncatedHeight') || data.truncatedHeight === -1)
  )
}

// PIX duplicates a typed literal in the legacy value. Require agreement of the
// complete payloads. In particular a resolved alias is *not* a literal.
function literal(row: RuntimeMessage, type: Definition['type'], field: 'initialValue' | 'value') {
  const raw = record(row[field]),
    typed = record(row.varValue)
  if (!raw || !typed) return undefined
  if (type === 'BOOLEAN') {
    const b = raw.boolValue
    if (
      typeof b === 'boolean' &&
      isEqual(raw, { boolValue: b }) &&
      isEqual(typed, { dataType: 'BOOLEAN', resolvedDataType: 'BOOLEAN', value: raw })
    )
      return String(b)
    return undefined
  }
  const data = record(raw.textValue),
    text = string(data?.characters)
  if (
    type !== 'TEXT' ||
    !data ||
    text === undefined ||
    !isEqual(raw, { textValue: data }) ||
    !isEqual(typed, {
      dataType: 'TEXT_DATA',
      resolvedDataType: 'TEXT_DATA',
      value: { textDataValue: data }
    })
  )
    return undefined
  if (!plainStyles(data, text)) return undefined
  return neutralData(data, textDefaults.layoutSize) ? text : undefined
}

function active(row: RuntimeMessage) {
  return !Object.hasOwn(row, 'isDeleted') || row.isDeleted === false
}

// Use the same external identity as nested-text, scoped by the *owning* set
// (or standalone component), not by the variant, assignment or display name.
export function assignedDefinitions(owner: Layer): Scope | undefined {
  const defs = new Map<string, Definition>(),
    names = new Set<string>()
  for (const value of list(owner.raw.componentPropDef)) {
    const row = record(value),
      id = identity(row?.id),
      name = string(row?.name)
    if (
      !id ||
      !row ||
      !name ||
      defs.has(id) ||
      names.has(name) ||
      !active(row) ||
      !only(
        row,
        'id',
        'name',
        'type',
        'initialValue',
        'sortPosition',
        'preferredValues',
        'isDeleted',
        'varValue'
      )
    )
      return undefined
    if (Object.hasOwn(row, 'preferredValues')) {
      const preferred = record(row.preferredValues)
      if (
        !preferred ||
        !only(preferred, 'stringValues', 'instanceSwapValues') ||
        Object.values(preferred).some((values) => !isEqual(values, []))
      )
        return undefined
    }
    if (row.type !== 'BOOL' && row.type !== 'TEXT') return undefined
    const type = row.type === 'BOOL' ? 'BOOLEAN' : 'TEXT'
    const initial = literal(row, type, 'initialValue')
    if (initial === undefined) return undefined
    defs.set(id, { id: `pixso:${owner.id}:${id}`, name, type, defaultValue: initial })
    names.add(name)
  }
  return defs.size ? defs : undefined
}

export function assignedVariantScope(variant: Layer, defs: Scope) {
  const aliases = new Map<string, Definition>(),
    seen = new Set<string>()
  for (const entry of list(variant.raw.componentPropDef)) {
    const row = record(entry),
      id = identity(row?.id),
      parent = identity(row?.parentPropDefId),
      def = parent && defs.get(parent)
    if (!id || !row || !def || defs.has(id) || aliases.has(id) || seen.has(def.id) || !active(row))
      return undefined
    if (!only(row, 'id', 'parentPropDefId', 'isDeleted')) return undefined
    aliases.set(id, def)
    seen.add(def.id)
  }
  return aliases.size === defs.size ? aliases : undefined
}
export function ownValues(raw: RuntimeMessage, scope: Scope) {
  if (
    Object.hasOwn(raw, 'componentPropAssignment') &&
    Object.hasOwn(raw, 'componentPropAssignments')
  )
    return undefined
  const result: SceneNode['componentPropertyAssignments'] = {}
  for (const value of assignments(raw)) {
    const row = record(value),
      id = identity(row?.defID),
      def = id && scope.get(id)
    if (
      !row ||
      !def ||
      Object.hasOwn(result, def.id) ||
      !active(row) ||
      !only(row, 'defID', 'value', 'varValue', 'isDeleted')
    )
      return undefined
    const text = literal(row, def.type, 'value')
    if (text === undefined) return undefined
    result[def.id] = text
  }
  return Object.keys(result).length ? result : undefined
}

// Prove that the wire reference is representable by the node's decoded default.
function referenceDefault(node: SceneNode, raw: RuntimeMessage, def: Definition) {
  if (def.type !== 'TEXT') {
    return String(node.visible) === def.defaultValue && !node.boundVariables.visible
  }
  const data = record(raw.textData)
  return (
    node.type === 'TEXT' &&
    !!data &&
    node.text === def.defaultValue &&
    data.characters === node.text &&
    plainStyles(data, node.text) &&
    !node.styleRuns.length &&
    !node.boundVariables.text
  )
}

function childReferences(layer: Layer, node: SceneNode, scope: Scope, seen: Set<string>) {
  const { raw } = layer
  const refs: References = []
  if (Object.hasOwn(raw, 'componentPropRef') && !Array.isArray(raw.componentPropRef))
    return undefined
  for (const value of list(raw.componentPropRef)) {
    const ref = record(value),
      id = identity(ref?.defID),
      def = id && scope.get(id)
    if (
      !ref ||
      !def ||
      !active(ref) ||
      !only(ref, 'defID', 'componentPropNodeField', 'isDeleted', 'zombieFallbackName') ||
      (Object.hasOwn(ref, 'zombieFallbackName') && ref.zombieFallbackName !== '')
    )
      return undefined
    const field = def.type === 'TEXT' ? 'TEXT' : 'VISIBLE'
    if (
      ref.componentPropNodeField !== (field === 'TEXT' ? 'TEXT_DATA' : 'VISIBLE') ||
      refs.some((r) => r.field === field) ||
      !referenceDefault(node, raw, def)
    )
      return undefined
    refs.push({ field, propertyId: def.id })
    seen.add(def.id)
  }
  if (node.componentPropertyReferences.length && !isEqual(node.componentPropertyReferences, refs))
    return undefined
  return refs
}

// A set definition affects all variants, even ones that were never placed.
// Install it only if *each* variant can expose exactly these properties.
function references(ctx: Context, master: Layer, scope: Scope, edits: Edits) {
  const seen = new Set<string>()
  const walk = (parent: Layer, depth: number): boolean => {
    if (depth >= 64) return false
    for (const layer of ctx.children.get(parent.id) ?? []) {
      const { raw } = layer,
        node = sourceNode(ctx, layer)
      if (
        !node ||
        !['TEXT', 'INSTANCE', 'FRAME', 'RECTANGLE'].includes(layer.kind) ||
        !empty(
          raw,
          'componentPropAssignment',
          'componentPropAssignments',
          'componentPropDef',
          'prototypeInteractions'
        ) ||
        Object.hasOwn(raw, 'overriddenSymbolID') ||
        !resources(ctx, layer, node) ||
        (layer.kind !== 'INSTANCE' && layer.kind !== node.type)
      )
        return false
      const refs = childReferences(layer, node, scope, seen)
      if (!refs) return false
      if (refs.length) edits.set(node.id, { componentPropertyReferences: refs })
      if (!walk(layer, depth + 1)) return false
    }
    return true
  }
  return walk(master, 0) && seen.size === scope.size
}

function ownsVariantProperties(variant: Layer, owner: Layer, source: SceneNode | undefined) {
  return (
    variant.kind === 'SYMBOL' &&
    source?.type === 'COMPONENT' &&
    empty(variant.raw, ...propertyFields) &&
    !Object.hasOwn(variant.raw, 'overriddenSymbolID') &&
    (variant === owner || !source.componentPropertyDefinitions.length)
  )
}

function definitions(ctx: Context, master: Layer, edits: Edits) {
  const parent = master.parent ? ctx.layers.get(master.parent) : undefined
  const owner = parent?.raw.isStateGroup === true ? parent : master
  const node = sourceNode(ctx, owner),
    defs = assignedDefinitions(owner)
  if (!node || !defs || node.type !== (owner === master ? 'COMPONENT' : 'COMPONENT_SET'))
    return undefined
  const declared = [...defs.values()]
  if (node.componentPropertyDefinitions.some((old) => !declared.some((def) => isEqual(old, def))))
    return undefined
  edits.set(node.id, { componentPropertyDefinitions: declared })
  const variants = owner === master ? [master] : (ctx.children.get(owner.id) ?? [])
  let selected: Scope | undefined
  for (const variant of variants) {
    const source = sourceNode(ctx, variant)
    if (!ownsVariantProperties(variant, owner, source)) return undefined
    const scope = variant === owner ? defs : assignedVariantScope(variant, defs)
    if (!scope || !references(ctx, variant, scope, edits)) return undefined
    if (variant === master) selected = scope
  }
  return selected
}

function textCache(child: Layer, row: RuntimeMessage, copy: SceneNode, base: SceneNode) {
  const data = record(row.textData)
  if (
    !data ||
    !plainStyles(data, copy.text) ||
    !isEqual(data.layoutSize, { x: copy.width, y: copy.height }) ||
    (Object.hasOwn(data, 'characters') && data.characters !== copy.text)
  )
    return false
  if (['glyphs', 'fontMetaData', 'baselines'].some((k) => k in data && !Array.isArray(data[k])))
    return false
  if (list(data.glyphs).length !== (copy.derivedTextGlyphs?.length ?? 0)) return false
  if (copy.text === base.text) {
    const source = record(child.raw.textData)
    return (
      !!source &&
      copy.width === base.width &&
      isEqual(copy.derivedTextGlyphs, base.derivedTextGlyphs) &&
      ['baselines', 'fontMetaData', 'layoutVersion'].every((k) =>
        isEqual(fieldValue(data, k) ?? textDefaults[k], fieldValue(source, k) ?? textDefaults[k])
      )
    )
  }
  // FIG snapshots size and transform on copies, not new glyph runs. A changed
  // string cannot borrow the component's outlines on reopen (bindSourceProperties).
  return (
    neutralData(data, data.layoutSize) &&
    copy.textAutoResize === 'WIDTH_AND_HEIGHT' &&
    !!copy.derivedLayout
  )
}

// Placement may move children in the HUG flow, but cannot reposition hidden ones.
function childPlacement(child: Layer, row: RuntimeMessage, source: SceneNode, copy: SceneNode) {
  return (
    translation(fieldValue(row, 'transform') ?? child.raw.transform, copy.x, copy.y) &&
    isEqual(fieldValue(row, 'size') ?? child.raw.size, { x: copy.width, y: copy.height }) &&
    source.height === copy.height &&
    source.y === copy.y &&
    (copy.visible || source.x === copy.x)
  )
}

// Only the declared literal values may account for differences in text or visibility.
function matchesAssignedFields(
  source: SceneNode,
  placed: SceneNode,
  refs: References,
  values: SceneNode['componentPropertyAssignments']
) {
  const assigned = (field: 'VISIBLE' | 'TEXT'): string | undefined =>
    values[refs.find((ref) => ref.field === field)?.propertyId ?? '']
  return (
    String(placed.visible) === (assigned('VISIBLE') ?? String(source.visible)) &&
    placed.text === (assigned('TEXT') ?? source.text) &&
    matchingFields(source, placed, [
      'visible',
      'text',
      'width',
      'x',
      'derivedLayout',
      'derivedTextGlyphs'
    ])
  )
}

/** Read-only proposal. Call after pending templates have expanded, before
 * charging the instance budget. Reuse the preview nodes and all their caches. */
export function assignedValues(ctx: Context, layer: Layer, node: SceneNode, count: number) {
  const target = identity(record(layer.raw.symbolData)?.symbolID),
    master = target && ctx.layers.get(target)
  if (!master || master.kind !== 'SYMBOL' || node.type !== 'FRAME' || !count) return undefined
  const base = sourceNode(ctx, master)
  if (
    !base ||
    !rootPlacement(layer, master, node, base) ||
    !resources(ctx, master, base) ||
    !resources(ctx, layer, node) ||
    !matchingFields(base, node, ['type', 'name', 'x', 'y', 'width'])
  )
    return undefined
  const edits: Edits = new Map(),
    scope = definitions(ctx, master, edits)
  if (!scope) return undefined
  const values = ownValues(layer.raw, scope),
    cache = cacheIndex(layer.raw.derivedSymbolData)
  if (!values || !cache || cache.size !== count) return undefined
  // Geometry caches are consumed only by the matching child (or its expanded icon).
  const childCache = (
    child: Layer,
    row: RuntimeMessage,
    source: SceneNode,
    placed: SceneNode
  ): boolean => {
    if (child.kind === 'TEXT')
      return textCache(child, row, placed, source) && !placed.childIds.length
    if (Object.hasOwn(row, 'textData') || !isEqual(source.derivedLayout, placed.derivedLayout))
      return false
    if (child.kind === 'FRAME') return visit(child, source, placed)
    if (child.kind === 'INSTANCE')
      return source.width === placed.width && iconCopies(ctx, child, source, placed, cache, edits)
    return source.width === placed.width && !source.childIds.length && !placed.childIds.length
  }
  const visit = (parent: Layer, source: SceneNode, placed: SceneNode): boolean => {
    const children = ctx.children.get(parent.id) ?? [],
      left = ctx.graph.getChildren(source.id),
      right = ctx.graph.getChildren(placed.id)
    if (
      children.length !== left.length ||
      left.length !== right.length ||
      !fits(ctx.graph, source) ||
      !fits(ctx.graph, placed)
    )
      return false
    for (const [i, child] of children.entries()) {
      const a = left[i],
        b = right[i],
        row = cache.get(child.id)
      if (
        !row ||
        sourceNode(ctx, child) !== a ||
        !only(row, 'guidPath', 'size', 'transform', 'textData')
      )
        return false
      cache.delete(child.id)
      if (!childPlacement(child, row, a, b)) return false
      const refs = edits.get(a.id)?.componentPropertyReferences ?? []
      if (!matchesAssignedFields(a, b, refs, values) || !childCache(child, row, a, b)) return false
      edits.set(b.id, { componentId: a.id, componentPropertyReferences: structuredClone(refs) })
    }
    return true
  }
  if (!visit(master, base, node) || cache.size) return undefined
  edits.set(node.id, {
    type: 'INSTANCE',
    componentId: base.id,
    componentPropertyAssignments: values
  })
  return edits
}
