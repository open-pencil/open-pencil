import { isEqual } from 'es-toolkit'

import { VARIABLE_BINDING_FIELDS } from '@open-pencil/fig/node-change'
import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'
import {
  VARIABLE_SCOPES,
  type SceneGraph,
  type SceneNode,
  type Variable,
  type VariableModeMap,
  type VariableScope,
  type VariableType,
  type VariableValue
} from '@open-pencil/scene-graph'
import { solidPaintColor } from '@open-pencil/scene-graph/paints'

import type { NoteLoss } from './fields'
import { linearLayout } from './layout'
import { color, guid, list, number, record, string } from './wire'

const SPACING_FIELDS = [
  'itemSpacing',
  'counterAxisSpacing',
  'paddingLeft',
  'paddingRight',
  'paddingTop',
  'paddingBottom'
] as const

export type VariableModes = ReadonlyMap<string, string>
export const DEFAULT_MODES: VariableModes = new Map()

type Index = ReadonlyMap<string, RuntimeMessage | null>

function collect(records: readonly RuntimeValue[], type: string): Index {
  const index = new Map<string, RuntimeMessage | null>()
  const add = (address: string, raw: RuntimeMessage) =>
    index.set(address, index.has(address) ? null : raw)
  for (const entry of records) {
    const raw = record(entry)
    if (!raw || raw.type !== type || raw.phase === 'REMOVED' || raw.phase === 'DELETED') continue
    const id = guid(raw.guid),
      key = string(raw.key)
    if (id) add(`id:${id}`, raw)
    if (key) {
      add(`key:${key}`, raw)
      const version = string(raw.version)
      if (version) add(revisionKey(key, version), raw)
    }
  }
  return index
}

// Multiple published revisions of a library object can coexist in one file.
// A bare key stays ambiguous; a version selects only that exact local pair.
function revisionKey(key: string, version: string) {
  return `revision:${key.length}:${key}${version}`
}

function asset(index: Index, ref: RuntimeMessage | undefined) {
  const id = guid(ref?.guid)
  if (id) return index.get(`id:${id}`) ?? undefined
  const assetRef = record(ref?.assetRef)
  const key = string(assetRef?.key)
  if (!key) return undefined
  const version = string(assetRef?.version)
  return index.get(version ? revisionKey(key, version) : `key:${key}`) ?? undefined
}

function positionOf(value: RuntimeValue): string {
  return string(record(value)?.sortPosition) || '\uffff'
}

function sortedModes(collection: RuntimeMessage) {
  return list(collection.variableSetModes).toSorted((a, b) => {
    const left = positionOf(a),
      right = positionOf(b)
    if (left === right) return 0
    return left < right ? -1 : 1
  })
}

interface LocalCollection {
  id: string
  modes: Map<string, string>
}

function createCollection(graph: SceneGraph, raw: RuntimeMessage): LocalCollection | undefined {
  const modes = new Map<string, string>()
  for (const entry of sortedModes(raw)) {
    const mode = record(entry)
    const id = guid(mode?.id)
    if (!id || modes.has(id)) return undefined
    modes.set(id, string(mode?.name) ?? '')
  }
  if (!modes.size) return undefined
  const collection = graph.createCollection(string(raw.name) ?? '')
  const ids = new Map<string, string>()
  for (const [source, name] of modes) {
    if (!ids.size) {
      graph.renameMode(collection.id, collection.defaultModeId, name)
      ids.set(source, collection.defaultModeId)
    } else {
      const id = graph.createMode(collection.id, name)
      if (id) ids.set(source, id)
    }
  }
  return { id: collection.id, modes: ids }
}

function variableType(raw: RuntimeMessage, entries: RuntimeValue[]) {
  // v10.04 can omit COLOR on the variable; its values still declare the type.
  const first = record(record(entries[0])?.variableData)
  const declared = first && 'resolvedDataType' in first ? first.resolvedDataType : first?.dataType
  const type = 'variableResolvedType' in raw ? raw.variableResolvedType : declared
  if (type === 'COLOR' || type === 'STRING' || type === 'FLOAT' || type === 'BOOLEAN') return type
  return undefined
}

function literal(type: VariableType, data: RuntimeMessage) {
  const value = record(data.value)
  if (type !== data.dataType) return undefined
  if (type === 'COLOR') return color(value?.colorValue)
  if (type === 'FLOAT') return number(value?.floatValue)
  if (type === 'STRING') return string(value?.textValue)
  if (type === 'BOOLEAN' && typeof value?.boolValue === 'boolean') return value.boolValue
  return undefined
}

function variableScope(value: RuntimeValue): value is VariableScope {
  return typeof value === 'string' && (VARIABLE_SCOPES as readonly string[]).includes(value)
}

function exactLengthAlias(entry: RuntimeMessage | undefined) {
  const data = record(entry?.variableData),
    value = record(data?.value),
    alias = record(value?.alias)
  if (
    entry &&
    Object.keys(entry).length === 2 &&
    data &&
    Object.keys(data).length === 3 &&
    data.dataType === 'ALIAS' &&
    data.resolvedDataType === 'FLOAT' &&
    value &&
    Object.keys(value).length === 1 &&
    alias &&
    Object.keys(alias).length === 1 &&
    guid(alias.guid)
  )
    return alias
  return undefined
}

/** Resolve only values present in this archive; no external library fetch. */
export class PixsoVariables {
  private readonly variables: Index
  private readonly collections: Index
  private readonly defaults = new Map<string, string | undefined>()
  private readonly localSets = new Map<RuntimeMessage, LocalCollection>()
  private readonly localVariables = new Map<RuntimeMessage, Variable | null>()
  private readonly resolved = new WeakMap<
    VariableModes,
    Map<RuntimeMessage, RuntimeValue | undefined>
  >()

  constructor(records: readonly RuntimeValue[]) {
    this.variables = collect(records, 'VARIABLE')
    this.collections = collect(records, 'VARIABLE_SET')
  }

  install(graph: SceneGraph, note: (kind: string, id: string) => void) {
    for (const [key, raw] of this.collections) {
      if (!raw || !key.startsWith('id:')) continue
      const local = createCollection(graph, raw)
      if (local) this.localSets.set(raw, local)
      else note('variable-collection-unresolved', key.slice(3))
    }
    for (const [key, raw] of this.variables) {
      if (!raw || !key.startsWith('id:')) continue
      if (!this.installVariable(graph, raw, 0)) note('variable-unresolved', key.slice(3))
    }
  }

  // Build dependencies first. Null marks a visit in progress or an unresolved
  // record, so cycles and missing modes never turn into invented default values.
  private installVariable(
    graph: SceneGraph,
    raw: RuntimeMessage,
    depth: number
  ): Variable | undefined {
    if (this.localVariables.has(raw)) return this.localVariables.get(raw) ?? undefined
    if (depth >= 64) return undefined
    this.localVariables.set(raw, null)
    const collection = asset(this.collections, record(raw.variableSetID))
    const target = collection && this.localSets.get(collection)
    const entries = list(record(raw.variableDataValues)?.entries)
    const type = variableType(raw, entries)
    if (!target || !type || entries.length !== target.modes.size) return undefined
    const valuesByMode: Record<string, VariableValue> = {}
    for (const item of entries) {
      const entry = record(item)
      const mode = target.modes.get(guid(entry?.modeID) ?? '')
      const data = record(entry?.variableData)
      if (!mode || !data || Object.hasOwn(valuesByMode, mode)) return undefined
      const value = this.localValue(graph, type, data, depth)
      if (value === undefined) return undefined
      valuesByMode[mode] = value
    }
    const variable = graph.createVariable(string(raw.name) ?? '', type, target.id)
    variable.valuesByMode = valuesByMode
    variable.description = string(raw.description) ?? ''
    const scopes = list(raw.variableScopes).filter(variableScope)
    if (scopes.length) variable.scopes = scopes
    this.localVariables.set(raw, variable)
    return variable
  }

  private localValue(
    graph: SceneGraph,
    type: VariableType,
    data: RuntimeMessage,
    depth: number
  ): VariableValue | undefined {
    if ('resolvedDataType' in data && data.resolvedDataType !== type) return undefined
    if (data.dataType !== 'ALIAS') return literal(type, data)
    const target = asset(this.variables, record(record(data.value)?.alias))
    const local = target && this.installVariable(graph, target, depth + 1)
    return local?.type === type ? { aliasId: local.id } : undefined
  }

  declaredModes(raw: RuntimeMessage, note: NoteLoss): VariableModeMap {
    const result: VariableModeMap = {}
    for (const entry of list(record(raw.variableModeBySetMap)?.entries)) {
      const row = record(entry)
      const collection = asset(this.collections, record(row?.variableSetID))
      const target = collection && this.localSets.get(collection)
      const mode = target?.modes.get(guid(row?.variableModeID) ?? '')
      if (target && mode) result[target.id] = mode
      else note('variable-mode-unresolved')
    }
    return result
  }

  withModes(raw: RuntimeMessage, parent: VariableModes): VariableModes {
    const entries = list(record(raw.variableModeBySetMap)?.entries)
    if (!entries.length) return parent
    const modes = new Map(parent)
    for (const value of entries) {
      const entry = record(value),
        collection = asset(this.collections, record(entry?.variableSetID))
      const id = guid(collection?.guid),
        mode = guid(entry?.variableModeID)
      if (id && mode) modes.set(id, mode)
    }
    return modes
  }

  private valueForMode(variable: RuntimeMessage, modes: VariableModes): RuntimeMessage | undefined {
    const collection = asset(this.collections, record(variable.variableSetID))
    const collectionId = guid(collection?.guid)
    if (!collection || !collectionId) return undefined
    if (!this.defaults.has(collectionId))
      this.defaults.set(collectionId, guid(record(sortedModes(collection)[0])?.id))
    const mode = modes.get(collectionId) ?? this.defaults.get(collectionId)
    if (!mode) return undefined
    const entries = list(record(variable.variableDataValues)?.entries)
    const match = entries.find((value) => guid(record(value)?.modeID) === mode)
    return record(record(match)?.variableData)
  }

  // A TEXT_DATA assignment can reference a STRING, including through other
  // strings. Never use a different published revision in place of its snapshot.
  text(data: RuntimeMessage, modes: VariableModes): string | undefined {
    const seen = new Set<RuntimeMessage>()
    let current: RuntimeMessage | undefined = data
    while (current?.dataType === 'ALIAS' && seen.size < 64) {
      const ref = record(record(current.value)?.alias)
      const target = asset(this.variables, ref)
      if (target?.variableResolvedType !== 'STRING' || seen.has(target)) return undefined
      const version = string(record(ref?.assetRef)?.version)
      if (version && version !== target.version) return undefined
      seen.add(target)
      current = this.valueForMode(target, modes)
      if (current?.resolvedDataType !== undefined && current.resolvedDataType !== 'STRING')
        return undefined
    }
    return current?.dataType === 'STRING' ? string(record(current.value)?.textValue) : undefined
  }

  singleString(key: string, version: string) {
    const source = asset(this.variables, { assetRef: { key, version } })
    if (
      source?.variableResolvedType !== 'STRING' ||
      source.version !== version ||
      source.key !== key ||
      source.isSoftDeleted
    )
      return undefined
    const values = list(record(source.variableDataValues)?.entries),
      value = record(record(values[0])?.variableData)
    const local = this.localVariables.get(source)
    if (
      values.length !== 1 ||
      value?.dataType !== 'STRING' ||
      local?.type !== 'STRING' ||
      Object.keys(local.valuesByMode).length !== 1
    )
      return undefined
    const text = string(record(value.value)?.textValue)
    if (text && Object.values(local.valuesByMode)[0] === text) return { variableId: local.id, text }
    return undefined
  }

  localColorAlias(value: RuntimeValue): string | undefined {
    const data = record(value)
    const source = data && this.colorAlias(data)
    const variable = source && this.localVariables.get(source)
    return variable?.type === 'COLOR' ? variable.id : undefined
  }

  colorAlias(data: RuntimeMessage): RuntimeMessage | undefined {
    if (
      data.dataType !== 'ALIAS' ||
      ('resolvedDataType' in data && data.resolvedDataType !== 'COLOR')
    )
      return undefined
    return asset(this.variables, record(record(data.value)?.alias))
  }

  // This strict read-only plan is only used by the plain HUG experiment. Unknown,
  // repeated, or unresolved consumption entries cannot silently disappear.
  exactLengthAliases(
    raw: RuntimeMessage,
    fields: readonly string[]
  ): Record<string, string> | undefined {
    const consumption = record(raw.variableConsumptionMap)
    const entries = list(consumption?.entries).map(record)
    if (!consumption || Object.keys(consumption).length !== 1 || fields.length !== entries.length)
      return undefined
    const result: Record<string, string> = {}
    for (const field of fields) {
      const aliases = entries.filter((row) => row?.variableField === VARIABLE_BINDING_FIELDS[field])
      if (aliases.length !== 1) return undefined
      const alias = exactLengthAlias(aliases[0])
      if (!alias) return undefined
      const source = asset(this.variables, alias),
        variable = source && this.localVariables.get(source)
      if (variable?.type !== 'FLOAT') return undefined
      result[field] = variable.id
    }
    return result
  }

  // On source frames, a direct length alias is safe only when the projected
  // field already has its value. A placed override can also clear a binding;
  // don't copy a template's declarations to materialized instance children.
  bindLayout(graph: SceneGraph, node: SceneNode, raw: RuntimeMessage, note: NoteLoss) {
    const entries = list(record(raw.variableConsumptionMap)?.entries)
    let bound = 0
    if ((raw.type === 'FRAME' || raw.type === 'SYMBOL') && linearLayout(raw.stackMode)) {
      for (const field of SPACING_FIELDS) {
        const matches = entries.filter(
          (item) => record(item)?.variableField === VARIABLE_BINDING_FIELDS[field]
        )
        if (matches.length !== 1) continue
        const data = record(record(matches[0])?.variableData)
        if (data?.dataType !== 'ALIAS' || data.resolvedDataType !== 'FLOAT') continue
        const source = asset(this.variables, record(record(data.value)?.alias))
        const variable = source && this.localVariables.get(source)
        if (variable?.type !== 'FLOAT') continue
        const length = graph.resolveNumberVariableForNode(node.id, variable.id)
        if (length === undefined || node[field] !== length) continue
        graph.bindVariable(node.id, field, variable.id)
        bound++
      }
    }
    if (bound !== entries.length || !entries.length) note('variable-bindings')
  }

  // Binding a paint replaces both color and opacity. Only make a live link
  // when that write would already agree in the graph's effective local mode.
  bindPaints(graph: SceneGraph, node: SceneNode, raw: RuntimeMessage, note: NoteLoss) {
    for (const key of ['fills', 'strokes'] as const) {
      const paints = list(key === 'fills' ? raw.fillPaints : raw.strokePaints)
      if (paints.length !== node[key].length) continue
      for (const [index, value] of paints.entries()) {
        const data = record(record(value)?.colorVar)
        const paint = node[key][index]
        if (paint.type !== 'SOLID' || data?.dataType !== 'ALIAS') continue
        const source = this.colorAlias(data)
        const variable = source && this.localVariables.get(source)
        const c =
          variable?.type === 'COLOR' && graph.resolveColorVariableForNode(node.id, variable.id)
        if (!variable || !c) {
          note('paint-binding-unresolved')
          continue
        }
        const expected = solidPaintColor(c)
        if (paint.opacity !== expected.opacity || !isEqual(paint.color, expected.color)) {
          note('paint-binding-local-value')
          continue
        }
        graph.bindVariable(node.id, `${key}/${index}/color`, variable.id)
      }
    }
  }

  private colorValue(
    data: RuntimeMessage,
    modes: VariableModes,
    seen: Set<RuntimeMessage>
  ): RuntimeValue | undefined {
    const value = record(data.value)
    if (data.dataType === 'COLOR') return value?.colorValue
    const target = this.colorAlias(data)
    if (!target || seen.has(target) || seen.size >= 64) return undefined
    let cache = this.resolved.get(modes)
    if (!cache) {
      cache = new Map()
      this.resolved.set(modes, cache)
    }
    if (cache.has(target)) return cache.get(target)
    seen.add(target)
    const next = this.valueForMode(target, modes)
    const resolved = next ? this.colorValue(next, modes, seen) : undefined
    seen.delete(target)
    cache.set(target, resolved)
    return resolved
  }

  color(data: RuntimeValue | undefined, modes: VariableModes): RuntimeValue | undefined {
    const raw = record(data)
    return raw ? this.colorValue(raw, modes, new Set()) : undefined
  }
}
