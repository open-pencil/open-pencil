import { isDeepStrictEqual } from 'node:util'

import { guidToString } from '@open-pencil/kiwi/fig/guid'

const has = Object.hasOwn
const uint32 = (value) => Number.isInteger(value) && value >= 0 && value <= 0xffffffff
const guid = (value) => value && uint32(value.sessionID) && uint32(value.localID)

const LITERAL_MEMBERS = {
  SYMBOL_ID: ['symbolIdValue', 'guidValue'],
  BOOLEAN: ['boolValue', 'boolValue'],
  TEXT_DATA: ['textDataValue', 'textValue']
}
const GROUPS = [
  ['componentPropAssignments', 'value'],
  ['componentPropDefs', 'initialValue']
]

function visitRecords(value, visit, path = 'Message') {
  if (
    !value ||
    typeof value !== 'object' ||
    ArrayBuffer.isView(value) ||
    value instanceof ArrayBuffer
  )
    return
  if (Array.isArray(value)) {
    value.forEach((item, index) => visitRecords(item, visit, `${path}[${index}]`))
    return
  }
  visit(value, path)
  for (const [key, child] of Object.entries(value)) visitRecords(child, visit, `${path}.${key}`)
}

function literalValue(type, value) {
  if (type === 'BOOLEAN') return typeof value === 'boolean' ? value : undefined
  if (type === 'TEXT_DATA') {
    return typeof value?.characters === 'string' && !Array.isArray(value)
      ? structuredClone(value)
      : undefined
  }
  if (!value || has(value, 'assetRef') || !guid(value.guid)) return undefined
  const { sessionID, localID } = value.guid
  return { sessionID, localID }
}

function planLiteral(record, container, path) {
  const variable = record?.varValue
  const type = variable?.dataType
  if (!has(LITERAL_MEMBERS, type)) return undefined
  const [arm, member] = LITERAL_MEMBERS[type]
  const value = variable.value
  if (!value || !has(value, arm)) return undefined
  if (Object.keys(value).some((key) => key !== arm)) {
    throw new Error(`Competing FIG component value arms at ${path}`)
  }
  if (variable.resolvedDataType !== undefined && variable.resolvedDataType !== type)
    return undefined
  const legacy = record[container]
  if (
    has(record, container) &&
    (!legacy || typeof legacy !== 'object' || Array.isArray(legacy) || has(legacy, member))
  )
    return undefined
  const literal = literalValue(type, value[arm])
  if (literal === undefined) return undefined
  return { record, container, member, literal }
}

// FusionCore still reads legacy typed members. Install only absent members from
// single-arm literals, and verify all candidates before writing any fallback.
function materializeComponentValues(message) {
  const changes = []
  visitRecords(message, (value, path) => {
    for (const [group, container] of GROUPS) {
      const rows = value[group]
      if (!Array.isArray(rows)) continue
      for (const [index, row] of rows.entries()) {
        const change = planLiteral(row, container, `${path}.${group}[${index}]`)
        if (change) changes.push(change)
      }
    }
  })
  for (const { record, container, member, literal } of changes) {
    record[container] ??= {}
    record[container][member] = literal
  }
  return { changedValues: changes.length }
}

const REFERENCE_TYPES = {
  VISIBLE: 'BOOLEAN',
  TEXT_DATA: 'TEXT_DATA',
  OVERRIDDEN_SYMBOL_ID: 'SYMBOL_ID',
  SLOT_CONTENT_ID: 'SLOT_CONTENT_ID'
}

function localRecords(nodes) {
  const local = new Map()
  for (const node of nodes) {
    if (!guid(node?.guid)) continue
    const id = guidToString(node.guid)
    local.set(id, local.has(id) ? null : node)
  }
  return local
}

function stringAlias(data) {
  const alias = data?.value?.alias
  if (
    data?.dataType !== 'ALIAS' ||
    data.resolvedDataType !== 'STRING' ||
    !guid(alias?.guid) ||
    Object.keys(alias).length !== 1 ||
    Object.keys(data.value).length !== 1
  )
    return undefined
  const id = guidToString(alias.guid)
  return id === '0:0' ? undefined : id
}

// A TEXT parameter can repeat a direct string binding instead of a property
// reference. Keep it as a variable binding only when both maps agree.
function mirroredString(node, entry, entries, local) {
  if (node.type !== 'TEXT' || !guid(node.guid) || local.get(guidToString(node.guid)) !== node)
    return false
  const variable = local.get(stringAlias(entry.variableData))
  if (
    variable?.type !== 'VARIABLE' ||
    variable.phase !== 'CREATED' ||
    variable.variableResolvedType !== 'STRING'
  )
    return false
  const forText = (item) => item?.variableField === 'TEXT_DATA'
  const mirrors = node.variableConsumptionMap?.entries?.filter(forText)
  return (
    entries.filter(forText).length === 1 &&
    mirrors?.length === 1 &&
    isDeepStrictEqual(mirrors[0], entry)
  )
}

function legacyReference(entry, field) {
  // Absent data is an explicit unbind; present but unsupported data is an error.
  if (!has(entry, 'variableData')) return undefined
  const variable = entry.variableData
  const ref = variable?.value?.propRefValue
  if (
    variable?.dataType !== 'PROP_REF' ||
    (has(variable, 'resolvedDataType') && variable.resolvedDataType !== REFERENCE_TYPES[field]) ||
    !guid(ref?.defId) ||
    has(ref, 'assetRef') ||
    Object.keys(variable.value).some((key) => key !== 'propRefValue')
  )
    return null
  return { defID: structuredClone(ref.defId), componentPropNodeField: field }
}

function sameReference(previous, replacement) {
  return (
    previous.isDeleted !== true &&
    guid(previous.defID) &&
    guidToString(previous.defID) === guidToString(replacement.defID)
  )
}

function planReferences(node, path, local, errors) {
  const entries = node.parameterConsumptionMap?.entries
  if (!Array.isArray(entries)) return undefined
  const latest = new Map()
  for (const [index, entry] of entries.entries()) {
    if (has(REFERENCE_TYPES, entry?.variableField))
      latest.set(entry.variableField, { entry, index })
  }
  let refs = [...(node.componentPropRefs ?? [])]
  let changed = 0
  for (const [field, { entry, index }] of latest) {
    const previous = refs.filter((ref) => ref.componentPropNodeField === field)
    if (field === 'TEXT_DATA' && !previous.length && mirroredString(node, entry, entries, local))
      continue
    const replacement = legacyReference(entry, field)
    if (replacement === null) {
      errors.push({
        reason: 'unsupported-modern-component-reference',
        fieldPath: `${path}.parameterConsumptionMap.entries[${index}]`,
        variableField: field
      })
      continue
    }
    if (previous.length === 1 && replacement && sameReference(previous[0], replacement)) continue
    if (!previous.length && !replacement) continue
    refs = refs.filter((ref) => ref.componentPropNodeField !== field)
    if (replacement) refs.push(replacement)
    changed++
  }
  if (changed) return { node, refs, changed }
  return undefined
}

// The latest modern parameter supersedes older references to the same field.
function materializeComponentReferences(message) {
  const local = localRecords(message.nodeChanges ?? [])
  const errors = []
  const plans = []
  visitRecords(message, (node, path) => {
    const plan = planReferences(node, path, local, errors)
    if (plan) plans.push(plan)
  })
  if (errors.length) {
    const error = new Error('Unsupported modern component property reference')
    error.code = 'UNSUPPORTED_COMPONENT_REFERENCE'
    error.errors = errors
    throw error
  }
  let changedValues = 0
  for (const { node, refs, changed } of plans) {
    node.componentPropRefs = refs
    changedValues += changed
  }
  return { changedValues }
}

export { materializeComponentValues, materializeComponentReferences }
