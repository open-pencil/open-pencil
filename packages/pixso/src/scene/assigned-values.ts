import { isEqual, omit } from 'es-toolkit'

import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { assignments } from './properties'
import { guid, list, record, string, type PixsoLayer as Layer } from './wire'

type Definition = SceneNode['componentPropertyDefinitions'][number]
type References = SceneNode['componentPropertyReferences']
type Edits = Map<string, Partial<SceneNode>>
type Scope = ReadonlyMap<string, Definition>
interface Context {
  graph: SceneGraph
  nodeIds: ReadonlyMap<string, string>
  layers: ReadonlyMap<string, Layer>
  children: ReadonlyMap<string, Layer[]>
  replacedPaints: ReadonlySet<string>
}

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
function only(row: RuntimeMessage, ...keys: string[]) {
  return Object.keys(row).every((key) => keys.includes(key))
}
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
  const ids = data.characterStyleIDs
  return (
    only(data, ...textFields) &&
    (ids === undefined ||
      (Array.isArray(ids) &&
        (!ids.length || (ids.length === text.length && ids.every((id) => id === 0))))) &&
    (data.paragraphStyle === undefined ||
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
    (data.truncationStartIndex === undefined || data.truncationStartIndex === -1) &&
    (data.truncatedHeight === undefined || data.truncatedHeight === -1)
  )
}

// PIX duplicates a typed literal in the legacy value. Require agreement of the
// complete payloads. In particular a resolved alias is *not* a literal.
function literal(row: RuntimeMessage, type: Definition['type'], field: 'initialValue' | 'value') {
  const raw = record(row[field]),
    typed = record(row.varValue)
  if (!raw || !typed) return
  if (type === 'BOOLEAN') {
    const b = raw.boolValue
    if (
      typeof b === 'boolean' &&
      isEqual(raw, { boolValue: b }) &&
      isEqual(typed, { dataType: 'BOOLEAN', resolvedDataType: 'BOOLEAN', value: raw })
    )
      return String(b)
    return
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
    return
  if (!plainStyles(data, text)) return
  if (neutralData(data, textDefaults.layoutSize)) return text
}

function identity(value: RuntimeValue | undefined) {
  const id = guid(value)
  return id &&
    id !== '0:0' &&
    id !== '4294967295:4294967295' &&
    Object.keys(record(value) ?? {}).length === 2
    ? id
    : undefined
}
function active(row: RuntimeMessage) {
  return row.isDeleted === undefined || row.isDeleted === false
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
      return
    if (row.preferredValues !== undefined) {
      const preferred = record(row.preferredValues)
      if (
        !preferred ||
        !only(preferred, 'stringValues', 'instanceSwapValues') ||
        Object.values(preferred).some((values) => !isEqual(values, []))
      )
        return
    }
    if (row.type !== 'BOOL' && row.type !== 'TEXT') return
    const type = row.type === 'BOOL' ? 'BOOLEAN' : 'TEXT'
    const initial = literal(row, type, 'initialValue')
    if (initial === undefined) return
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
      return
    if (!only(row, 'id', 'parentPropDefId', 'isDeleted')) return
    aliases.set(id, def)
    seen.add(def.id)
  }
  return aliases.size === defs.size ? aliases : undefined
}
export function ownValues(raw: RuntimeMessage, scope: Scope) {
  if (raw.componentPropAssignment !== undefined && raw.componentPropAssignments !== undefined)
    return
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
      return
    const text = literal(row, def.type, 'value')
    if (text === undefined) return
    result[def.id] = text
  }
  return Object.keys(result).length ? result : undefined
}

function sourceNode(ctx: Context, layer: Layer) {
  return ctx.graph.getNode(ctx.nodeIds.get(layer.id) ?? '')
}
function empty(raw: RuntimeMessage, ...keys: string[]) {
  return keys.every((k) => !(k in raw) || isEqual(raw[k], []))
}
const propertyFields = ['componentPropAssignment', 'componentPropAssignments', 'componentPropRef']

// Snapshot equality alone cannot certify a binding the importer failed to link.
function resources(ctx: Context, layer: Layer, node: SceneNode) {
  const { raw } = layer
  if (
    ctx.replacedPaints.has(layer.id) ||
    raw.variableConsumptionMap !== undefined ||
    raw.variableModeBySetMap !== undefined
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
        raw.overriddenSymbolID !== undefined ||
        !resources(ctx, layer, node) ||
        (layer.kind !== 'INSTANCE' && layer.kind !== node.type)
      )
        return false
      const refs: References = []
      if (raw.componentPropRef !== undefined && !Array.isArray(raw.componentPropRef)) return false
      for (const value of list(raw.componentPropRef)) {
        const ref = record(value),
          id = identity(ref?.defID),
          def = id && scope.get(id)
        if (
          !ref ||
          !def ||
          !active(ref) ||
          !only(ref, 'defID', 'componentPropNodeField', 'isDeleted', 'zombieFallbackName') ||
          (ref.zombieFallbackName !== undefined && ref.zombieFallbackName !== '')
        )
          return false
        const field = def.type === 'TEXT' ? 'TEXT' : 'VISIBLE'
        if (
          ref.componentPropNodeField !== (field === 'TEXT' ? 'TEXT_DATA' : 'VISIBLE') ||
          refs.some((r) => r.field === field)
        )
          return false
        if (field === 'TEXT') {
          const data = record(raw.textData)
          if (
            node.type !== 'TEXT' ||
            !data ||
            node.text !== def.defaultValue ||
            data.characters !== node.text ||
            !plainStyles(data, node.text) ||
            node.styleRuns.length ||
            node.boundVariables.text
          )
            return false
        } else if (String(node.visible) !== def.defaultValue || node.boundVariables.visible)
          return false
        refs.push({ field, propertyId: def.id })
        seen.add(def.id)
      }
      if (
        node.componentPropertyReferences.length &&
        !isEqual(node.componentPropertyReferences, refs)
      )
        return false
      if (refs.length) edits.set(node.id, { componentPropertyReferences: refs })
      if (!walk(layer, depth + 1)) return false
    }
    return true
  }
  return walk(master, 0) && seen.size === scope.size
}

function definitions(ctx: Context, master: Layer, edits: Edits) {
  const parent = master.parent ? ctx.layers.get(master.parent) : undefined
  const owner = parent?.raw.isStateGroup === true ? parent : master
  const node = sourceNode(ctx, owner),
    defs = assignedDefinitions(owner)
  if (!node || !defs || node.type !== (owner === master ? 'COMPONENT' : 'COMPONENT_SET')) return
  const declared = [...defs.values()]
  if (node.componentPropertyDefinitions.some((old) => !declared.some((def) => isEqual(old, def))))
    return
  edits.set(node.id, { componentPropertyDefinitions: declared })
  const variants = owner === master ? [master] : (ctx.children.get(owner.id) ?? [])
  let selected: Scope | undefined
  for (const variant of variants) {
    const source = sourceNode(ctx, variant)
    if (
      variant.kind !== 'SYMBOL' ||
      source?.type !== 'COMPONENT' ||
      !empty(variant.raw, ...propertyFields) ||
      variant.raw.overriddenSymbolID !== undefined ||
      (variant !== owner && source.componentPropertyDefinitions.length)
    )
      return
    const scope = variant === owner ? defs : assignedVariantScope(variant, defs)
    if (!scope || !references(ctx, variant, scope, edits)) return
    if (variant === master) selected = scope
  }
  return selected
}

function translation(value: RuntimeValue | undefined, x: number, y: number) {
  return value === undefined
    ? x === 0 && y === 0
    : isEqual(value, { m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y })
}
function rootPlacement(layer: Layer, master: Layer, node: SceneNode, base: SceneNode) {
  const { raw } = layer,
    m = master.raw,
    symbol = record(raw.symbolData)
  if (
    !symbol ||
    !string(raw.name) ||
    !empty(raw, 'componentPropRef', 'componentPropDef') ||
    raw.overriddenSymbolID !== undefined ||
    !translation(raw.transform, node.x, node.y) ||
    !translation(m.transform, base.x, base.y) ||
    !isEqual(m.size, { x: base.width, y: base.height }) ||
    !isEqual(raw.size, { x: node.width, y: node.height }) ||
    m.symbolData !== undefined ||
    !empty(m, 'derivedSymbolData')
  )
    return false
  if (
    !only(symbol, 'symbolID', 'symbolOverrides', 'uniformScaleFactor') ||
    (symbol.uniformScaleFactor !== undefined && symbol.uniformScaleFactor !== 1)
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
function fits(graph: SceneGraph, node: SceneNode) {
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

function cacheIndex(values: RuntimeValue | undefined) {
  if (!Array.isArray(values)) return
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
      return
    const key = ids.join('/')
    if (result.has(key)) return
    result.set(key, row)
  }
  return result
}

function textCache(child: Layer, row: RuntimeMessage, copy: SceneNode, base: SceneNode) {
  const data = record(row.textData)
  if (
    !data ||
    !plainStyles(data, copy.text) ||
    !isEqual(data.layoutSize, { x: copy.width, y: copy.height }) ||
    (data.characters !== undefined && data.characters !== copy.text)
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
        isEqual(data[k] ?? textDefaults[k], source[k] ?? textDefaults[k])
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

function matchingFields(base: SceneNode, copy: SceneNode, allowed: string[]) {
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
function iconCopies(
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
    !target ||
    target.kind !== 'SYMBOL' ||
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
    (symbol.uniformScaleFactor !== undefined && symbol.uniformScaleFactor !== 1)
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

/** Read-only proposal. Call after pending templates have expanded, before
 * charging the instance budget. Reuse the preview nodes and all their caches. */
export function assignedValues(ctx: Context, layer: Layer, node: SceneNode, count: number) {
  const target = identity(record(layer.raw.symbolData)?.symbolID),
    master = target && ctx.layers.get(target)
  if (!master || master.kind !== 'SYMBOL' || node.type !== 'FRAME' || !count) return
  const base = sourceNode(ctx, master)
  if (
    !base ||
    !rootPlacement(layer, master, node, base) ||
    !resources(ctx, master, base) ||
    !resources(ctx, layer, node) ||
    !matchingFields(base, node, ['type', 'name', 'x', 'y', 'width'])
  )
    return
  const edits: Edits = new Map(),
    scope = definitions(ctx, master, edits)
  if (!scope) return
  const values = ownValues(layer.raw, scope),
    cache = cacheIndex(layer.raw.derivedSymbolData)
  if (!values || !cache || cache.size !== count) return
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
      if (
        !translation(row.transform ?? child.raw.transform, b.x, b.y) ||
        !isEqual(row.size ?? child.raw.size, { x: b.width, y: b.height }) ||
        a.height !== b.height ||
        a.y !== b.y ||
        (!b.visible && a.x !== b.x)
      )
        return false
      const refs = edits.get(a.id)?.componentPropertyReferences ?? []
      const assigned = (field: 'VISIBLE' | 'TEXT') =>
        values[refs.find((ref) => ref.field === field)?.propertyId ?? '']
      if (
        String(b.visible) !== (assigned('VISIBLE') ?? String(a.visible)) ||
        b.text !== (assigned('TEXT') ?? a.text)
      )
        return false
      if (
        !matchingFields(a, b, [
          'visible',
          'text',
          'width',
          'x',
          'derivedLayout',
          'derivedTextGlyphs'
        ])
      )
        return false
      if (child.kind === 'TEXT') {
        if (!textCache(child, row, b, a) || b.childIds.length) return false
      } else {
        if (row.textData !== undefined || !isEqual(a.derivedLayout, b.derivedLayout)) return false
        if (child.kind === 'FRAME') {
          if (!visit(child, a, b)) return false
        } else if (child.kind === 'INSTANCE') {
          if (a.width !== b.width || !iconCopies(ctx, child, a, b, cache, edits)) return false
        } else if (a.width !== b.width || a.childIds.length || b.childIds.length) return false
      }
      edits.set(b.id, { componentId: a.id, componentPropertyReferences: structuredClone(refs) })
    }
    return true
  }
  if (!visit(master, base, node) || cache.size) return
  edits.set(node.id, {
    type: 'INSTANCE',
    componentId: base.id,
    componentPropertyAssignments: values
  })
  return edits
}
