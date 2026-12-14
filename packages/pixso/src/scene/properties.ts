import type { RuntimeMessage, RuntimeValue } from '@open-pencil/kiwi/schema-runtime'

import { guid, list, record, string, type PixsoLayer } from './wire'

type Property = boolean | string | { symbol: RuntimeValue }
export type PropertyScope = ReadonlyMap<string, Property | undefined>
type Note = (kind: string) => void
type ResolveText = (variable: RuntimeMessage) => string | undefined

// Empty slots beside real property bindings have no definition or fallback.
// Count them once on their source, not as a failed lookup on every placement.
export function withoutPropertyPlaceholders(raw: RuntimeMessage, note: Note) {
  const refs = list(raw.componentPropRef)
  if (!refs.length) return raw
  const active = refs.filter((value) => {
    const ref = record(value)
    if (
      ref?.componentPropNodeField !== 'INHERIT_FILL_STYLE_ID' ||
      ref.zombieFallbackName !== '' ||
      guid(ref.defID) !== '0:0'
    )
      return true
    note('component-property-placeholder')
    return false
  })
  return active.length === refs.length ? raw : { ...raw, componentPropRef: active }
}

function nonzeroGuid(value: RuntimeValue | undefined) {
  const id = guid(value)
  return id === '0:0' ? undefined : id
}

function symbol(value: RuntimeValue | undefined): Property | undefined {
  return value !== undefined && guid(value) ? { symbol: value } : undefined
}

function literalVariable(variable: RuntimeMessage): Property | undefined {
  const value = record(variable.value),
    type = variable.dataType
  if (!value || (Object.hasOwn(variable, 'resolvedDataType') && variable.resolvedDataType !== type))
    return undefined
  switch (type) {
    case 'BOOLEAN':
      return typeof value.boolValue === 'boolean' ? value.boolValue : undefined
    case 'TEXT_DATA':
      return string(record(value.textDataValue)?.characters)
    case 'STRING':
      return string(value.textValue)
    case 'SYMBOL_ID': {
      const target = record(value.symbolIdValue)
      return target?.assetRef === undefined ? symbol(target?.guid) : undefined
    }
    default:
      return undefined
  }
}

function propertyValue(raw: RuntimeMessage) {
  return record(Object.hasOwn(raw, 'initialValue') ? raw.initialValue : raw.value)
}

function readProperty(
  raw: RuntimeMessage,
  kind: RuntimeValue | undefined,
  note: Note,
  resolveText: ResolveText
): Property | undefined {
  if (Object.hasOwn(raw, 'varValue')) {
    const variable = record(raw.varValue)
    if (
      kind === 'TEXT' &&
      variable?.dataType === 'ALIAS' &&
      variable.resolvedDataType === 'TEXT_DATA'
    ) {
      const text = resolveText(variable)
      if (text !== undefined) return text
      // Unresolved aliases still own their fallback, even when it is empty.
      const snapshot = string(record(propertyValue(raw)?.textValue)?.characters)
      if (snapshot !== undefined) note('instance-text-snapshot')
      return snapshot
    }
    const result = variable && literalVariable(variable)
    if (kind === 'BOOL' && typeof result !== 'boolean') return undefined
    if (kind === 'TEXT' && typeof result !== 'string') return undefined
    if (kind === 'INSTANCE_SWAP' && typeof result !== 'object') return undefined
    return result
  }
  return literalProperty(propertyValue(raw), kind)
}

function literalProperty(
  value: RuntimeMessage | undefined,
  kind: RuntimeValue | undefined
): Property | undefined {
  if (!value) return undefined
  if (kind === 'BOOL') return typeof value.boolValue === 'boolean' ? value.boolValue : undefined
  if (kind === 'TEXT') return string(record(value.textValue)?.characters)
  if (kind === 'INSTANCE_SWAP') return symbol(value.guidValue)
  return undefined
}

export function assignments(raw: RuntimeMessage): RuntimeValue[] {
  return list(
    Array.isArray(raw.componentPropAssignment)
      ? raw.componentPropAssignment
      : raw.componentPropAssignments
  )
}

function declarations(master: PixsoLayer, layers: ReadonlyMap<string, PixsoLayer>) {
  const result = new Map<string, RuntimeMessage>()
  const set = master.parent ? layers.get(master.parent) : undefined
  const inherited = set?.raw.isStateGroup === true ? list(set.raw.componentPropDef) : []
  for (const value of [...inherited, ...list(master.raw.componentPropDef)]) {
    const raw = record(value),
      id = guid(raw?.id)
    if (raw && id && raw.isDeleted !== true) result.set(id, raw)
  }
  return result
}

// Aliases in a Pixso variant carry placeholder BOOL type metadata even when
// their nonzero parent declaration is TEXT or INSTANCE_SWAP.
function definitionKind(id: string, definitions: ReadonlyMap<string, RuntimeMessage>) {
  const seen = new Set<string>()
  while (seen.size < 64 && !seen.has(id)) {
    seen.add(id)
    const definition = definitions.get(id)
    const parent = nonzeroGuid(definition?.parentPropDefId)
    if (!parent) return definition?.type
    id = parent
  }
  return undefined
}

export function componentScope(
  master: PixsoLayer,
  layers: ReadonlyMap<string, PixsoLayer>,
  raw: RuntimeMessage,
  outer: PropertyScope,
  note: Note,
  resolveText: ResolveText
): PropertyScope {
  const definitions = declarations(master, layers)
  const assigned = new Map<string, RuntimeMessage>()
  for (const value of assignments(raw)) {
    const assignment = record(value),
      id = guid(assignment?.defID)
    if (assignment && id && assignment.isDeleted !== true) assigned.set(id, assignment)
  }
  const scope = new Map<string, Property | undefined>()
  const visiting = new Set<string>()
  function resolve(id: string): Property | undefined {
    if (scope.has(id)) return scope.get(id)
    if (visiting.size >= 64 || visiting.has(id)) {
      note('instance-property-cycle')
      return undefined
    }
    const definition = definitions.get(id),
      assignment = assigned.get(id)
    if (!definition && !assignment) return outer.get(id)
    const parent = nonzeroGuid(definition?.parentPropDefId)
    visiting.add(id)
    let value: Property | undefined
    if (assignment) {
      const kind = definitionKind(id, definitions)
      if (kind !== undefined || !definition)
        value = readProperty(assignment, kind, note, resolveText)
    } else if (parent) value = resolve(parent)
    else if (definition) value = readProperty(definition, definition.type, note, resolveText)
    if (assignment && value === undefined) note('instance-dynamic-property')
    visiting.delete(id)
    scope.set(id, value)
    return value
  }
  for (const id of definitions.keys()) resolve(id)
  for (const id of assigned.keys()) resolve(id)
  return scope
}

export function bindProperties(
  raw: RuntimeMessage,
  scope: PropertyScope,
  note: Note
): RuntimeMessage {
  const changes: RuntimeMessage = {}
  for (const value of list(raw.componentPropRef)) {
    const ref = record(value),
      id = guid(ref?.defID)
    if (!ref || !id || ref.isDeleted === true) continue
    const prop = scope.get(id),
      field = ref.componentPropNodeField
    if (field === 'VISIBLE' && typeof prop === 'boolean') changes.visible = prop
    else if (field === 'TEXT_DATA' && typeof prop === 'string') {
      const data = record(raw.textData)
      if (data?.characters !== prop) {
        if (list(data?.characterStyleIDs).some((value) => value !== 0))
          note('instance-text-style-ranges-replaced')
        changes.textData = {
          ...data,
          characters: prop,
          glyphs: [],
          characterStyleIDs: [],
          styleOverrideTable: []
        }
      }
    } else if (field === 'OVERRIDDEN_SYMBOL_ID' && typeof prop === 'object')
      changes.overriddenSymbolID = prop.symbol
    else note('instance-unresolved-property')
  }
  return Object.keys(changes).length ? { ...raw, ...changes } : raw
}
