import { isEqual } from 'es-toolkit'

import type { RuntimeMessage } from '@open-pencil/kiwi/schema-runtime'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { fieldValue, guid, list, record, string, type PixsoLayer as Layer } from './wire'

type Definition = SceneNode['componentPropertyDefinitions'][number]
type Layers = ReadonlyMap<string, Layer>
type Link = { set: string; source: string; field: 'VISIBLE' | 'TEXT'; definition: Definition }

function referencedAlias(source: Layer, owner: Layer, field: Link['field']) {
  const refs = list(source.raw.componentPropRef),
    ref = record(refs[0]),
    id = guid(ref?.defID)
  if (
    refs.length !== 1 ||
    !ref ||
    !id ||
    id === '0:0' ||
    ref.isDeleted ||
    ref.componentPropNodeField !== (field === 'TEXT' ? 'TEXT_DATA' : 'VISIBLE')
  )
    return undefined
  const local = list(owner.raw.componentPropDef)
    .map(record)
    .filter((x) => guid(x?.id) === id)
  const alias = local[0],
    root = guid(alias?.parentPropDefId)
  if (
    local.length !== 1 ||
    !alias ||
    alias.isDeleted ||
    !root ||
    root === '0:0' ||
    root === id ||
    alias.initialValue ||
    alias.varValue
  )
    return undefined
  return root
}

function setDefinition(set: Layer, root: string, field: Link['field']) {
  const all = list(set.raw.componentPropDef).map(record),
    defs = all.filter((d) => guid(d?.id) === root),
    d = defs[0]
  const name = string(d?.name)
  if (
    defs.length !== 1 ||
    !d ||
    !name ||
    d.isDeleted ||
    all.filter((x) => x?.name === name).length !== 1
  )
    return undefined
  if (d.type !== (field === 'TEXT' ? 'TEXT' : 'BOOL')) return undefined
  return { name, raw: d }
}

function repeatedDefault(d: RuntimeMessage, source: Layer, field: Link['field']) {
  const initial = record(d.initialValue),
    typed = record(d.varValue),
    value = record(typed?.value)
  const kind = field === 'TEXT' ? 'TEXT_DATA' : 'BOOLEAN'
  if (typed && (typed.dataType !== kind || typed.resolvedDataType !== kind)) return undefined
  if (field === 'TEXT') return repeatedCharacters(source, initial, typed, value)
  const flag = initial?.boolValue
  if (
    typeof flag !== 'boolean' ||
    flag !== (fieldValue(source.raw, 'visible') ?? true) ||
    (typed && flag !== value?.boolValue)
  )
    return undefined
  return String(flag)
}

function repeatedCharacters(
  source: Layer,
  initial: RuntimeMessage | undefined,
  typed: RuntimeMessage | undefined,
  value: RuntimeMessage | undefined
) {
  const text = string(record(initial?.textValue)?.characters)
  if (
    text === undefined ||
    text !== record(source.raw.textData)?.characters ||
    (typed && text !== record(value?.textDataValue)?.characters)
  )
    return undefined
  return text
}

// A variant references a local alias; the property belongs to the enclosing set.
// Never search globally by label, which repeats across unrelated sets.
function reference(
  source: Layer,
  owner: Layer,
  layers: Layers,
  field: Link['field']
): Link | undefined {
  if (owner.kind !== 'SYMBOL' || source.parent !== owner.id || !owner.parent) return undefined
  const set = layers.get(owner.parent)
  if (set?.kind !== 'FRAME' || set.raw.isStateGroup !== true) return undefined
  const root = referencedAlias(source, owner, field)
  if (!root) return undefined
  const definition = setDefinition(set, root, field)
  if (!definition) return undefined
  const defaultValue = repeatedDefault(definition.raw, source, field)
  if (defaultValue === undefined) return undefined
  return {
    source: source.id,
    set: set.id,
    field,
    definition: {
      id: `pixso:${set.id}:${root}`,
      name: definition.name,
      type: field === 'TEXT' ? 'TEXT' : 'BOOLEAN',
      defaultValue
    }
  }
}

// A derived shape cache may omit the source paragraph and base style indices.
// Accept only the explicit empty pair for a single, unstyled default paragraph.
function repeatsText(data: RuntimeMessage, cache: RuntimeMessage) {
  const changed = Object.keys(cache).filter((k) => !isEqual(data[k], cache[k]))
  if (!changed.length) return true
  if (!isEqual(changed.sort(), ['characterStyleIDs', 'paragraphStyle'])) return false
  const text = string(data.characters),
    ids = list(data.characterStyleIDs)
  if (
    !text ||
    /[\r\n\u2028\u2029]/.test(text) ||
    ids.length !== text.length ||
    ids.some((i) => i !== 0)
  )
    return false
  if (
    !isEqual(cache.characterStyleIDs, []) ||
    !isEqual(cache.paragraphStyle, []) ||
    !isEqual(data.styleOverrideTable, []) ||
    !isEqual(cache.styleOverrideTable, [])
  )
    return false
  return isEqual(data.paragraphStyle, [
    {
      listType: 'PLAIN',
      indentationLevel: 0,
      listStartOffset: 0,
      isFirstLineOfList: false,
      sourceDirectionality: 'AUTO',
      directionality: 'AUTO'
    }
  ])
}

function placementOverride(raw: RuntimeMessage, master: RuntimeMessage) {
  const symbol = record(raw.symbolData)
  // A property-backed placement must not silently lose a local resource selection,
  // even when a different token happens to resolve to the same visible value.
  for (const field of [
    'fillPaints',
    'strokePaints',
    'inheritFillStyleID',
    'inheritStrokeStyleID',
    'variableConsumptionMap',
    'variableModeBySetMap'
  ]) {
    if (!isEqual(raw[field], master[field])) return undefined
  }
  if (!isEqual(raw.size, master.size) || !string(raw.name)) return undefined
  const claim = record(list(symbol?.symbolOverrides)[0])
  const opacity = claim?.opacity
  if (
    opacity !== undefined &&
    (typeof opacity !== 'number' ||
      !(opacity >= 0 && opacity <= 1) ||
      opacity !== raw.opacity ||
      raw.variableConsumptionMap ||
      master.variableConsumptionMap)
  )
    return undefined
  const edit = opacity === undefined ? { name: raw.name } : { name: raw.name, opacity }
  if (!isEqual(symbol?.symbolOverrides, [{ guidPath: { guids: [master.guid] }, ...edit }]))
    return undefined
  return { opacity }
}

function mirrorsInheritedSize(raw: RuntimeMessage, master: RuntimeMessage, child: RuntimeMessage) {
  // Some placements explicitly repeat both the root's minimum and the
  // child's dimensions instead of copying a paragraph. Neither is a claim.
  const min = record(master.minSize),
    box = record(master.size)
  return (
    !!min &&
    !!box &&
    isEqual(raw.minSize, min) &&
    ['x', 'y'].every((k) => {
      const a = min[k],
        b = box[k]
      return (
        typeof a === 'number' &&
        typeof b === 'number' &&
        Number.isFinite(a) &&
        Number.isFinite(b) &&
        a >= 0 &&
        b > 0 &&
        a <= b
      )
    }) &&
    isEqual(raw.derivedSymbolData, [
      { guidPath: { guids: [master.guid] }, size: box, minSize: min },
      { guidPath: { guids: [child.guid] }, size: child.size }
    ])
  )
}

function hasInheritedLayout(child: RuntimeMessage, data: RuntimeMessage) {
  const size = record(child.size)
  return (
    !!size &&
    typeof size.x === 'number' &&
    typeof size.y === 'number' &&
    Number.isFinite(size.x) &&
    Number.isFinite(size.y) &&
    size.x > 0 &&
    size.y > 0 &&
    isEqual(data.layoutSize, size) &&
    !child.variableConsumptionMap &&
    !child.parameterConsumptionMap
  )
}

function textCache(raw: RuntimeMessage, master: RuntimeMessage, child: RuntimeMessage) {
  const rows = list(raw.derivedSymbolData),
    row = record(rows[0]),
    cache = record(row?.textData),
    data = record(child.textData)
  if (!data) return undefined
  const address = { guids: [child.guid] }
  // An empty collection or address-only record cannot change a single inherited
  // text layer. Require its own complete layout size and no competing binding.
  const inherited =
    mirrorsInheritedSize(raw, master, child) ||
    isEqual(raw.derivedSymbolData, []) ||
    isEqual(raw.derivedSymbolData, [{ guidPath: address }])
  if (inherited) {
    if (!hasInheritedLayout(child, data)) return undefined
  } else {
    if (
      rows.length !== 1 ||
      !row ||
      !cache ||
      Object.keys(row).length !== 2 ||
      !isEqual(row.guidPath, address)
    )
      return undefined
    if (!cache.layoutSize || !repeatsText(data, cache)) return undefined
  }
  return { inherited }
}

export function nestedText(
  layer: Layer,
  master: Layer | undefined,
  layers: Layers,
  children: ReadonlyMap<string, Layer[]>
) {
  if (
    !master ||
    !layer.parent ||
    master.raw.stackMode !== 'VERTICAL' ||
    layer.raw.stackMode !== 'VERTICAL'
  )
    return undefined
  const outer = layers.get(layer.parent),
    items = children.get(master.id)
  if (
    !outer ||
    items?.length !== 1 ||
    items[0].kind !== 'TEXT' ||
    children.get(items[0].id)?.length
  )
    return undefined
  const child = items[0]
  const placement = placementOverride(layer.raw, master.raw)
  if (!placement) return undefined
  const cache = textCache(layer.raw, master.raw, child.raw)
  if (!cache) return undefined
  const visible = reference(layer, outer, layers, 'VISIBLE'),
    text = reference(child, master, layers, 'TEXT')
  if (!visible || !text || visible.set === text.set) return undefined
  return { visible, text, opacity: placement.opacity, inherited: cache.inherited }
}
export type NestedText = NonNullable<ReturnType<typeof nestedText>>

// Validate the full plan before changing either property owner.
export function propertyPlan(
  plan: NestedText,
  graph: SceneGraph,
  nodeIds: ReadonlyMap<string, string>,
  pending: SceneNode
) {
  const edits = new Map<string, Partial<SceneNode>>()
  for (const link of [plan.visible, plan.text]) {
    const set = graph.getNode(nodeIds.get(link.set) ?? ''),
      source = graph.getNode(nodeIds.get(link.source) ?? '')
    if (set?.type !== 'COMPONENT_SET' || !source) return undefined
    if (
      link.field === 'TEXT' ? source.type !== 'TEXT' : source !== pending || source.type !== 'FRAME'
    )
      return undefined
    const ref = { field: link.field, propertyId: link.definition.id }
    const defs = set.componentPropertyDefinitions,
      refs = source.componentPropertyReferences
    const existing = defs.find(
      (x) => x.id === link.definition.id || x.name === link.definition.name
    )
    if ((existing && !isEqual(existing, link.definition)) || (refs.length && !isEqual(refs, [ref])))
      return undefined
    if (!existing) edits.set(set.id, { componentPropertyDefinitions: [...defs, link.definition] })
    if (!refs.length) edits.set(source.id, { componentPropertyReferences: [ref] })
  }
  return edits
}
