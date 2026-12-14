import { isDeepStrictEqual } from 'node:util'

const has = Object.hasOwn
const uint32 = (value) => Number.isInteger(value) && value >= 0 && value <= 0xffffffff
const guid = (value) => value && uint32(value.sessionID) && uint32(value.localID)

const MEMBERS = { SYMBOL_ID: 'guidValue', BOOLEAN: 'boolValue', TEXT_DATA: 'textValue' }
const GROUPS = [
  ['componentPropAssignments', 'value', 'assignment'],
  ['componentPropDefs', 'initialValue', 'definition']
]

function literalValue(variable, type) {
  if (
    variable.dataType !== type ||
    (variable.resolvedDataType !== undefined && variable.resolvedDataType !== type)
  ) {
    return { reason: 'nonliteral-or-conflicting-type' }
  }
  const value = variable.value
  if (type === 'BOOLEAN') {
    return typeof value?.boolValue === 'boolean'
      ? { value: value.boolValue }
      : { reason: 'missing-or-invalid-boolean-literal' }
  }
  if (type === 'TEXT_DATA') {
    const text = value?.textDataValue
    return text &&
      typeof text === 'object' &&
      !Array.isArray(text) &&
      typeof text.characters === 'string'
      ? { value: structuredClone(text) }
      : { reason: 'missing-or-invalid-text-data-literal' }
  }
  const symbol = value?.symbolIdValue
  if (!symbol || has(symbol, 'assetRef'))
    return { reason: 'external-or-unresolved-symbol-reference' }
  return guid(symbol.guid)
    ? { value: { sessionID: symbol.guid.sessionID, localID: symbol.guid.localID } }
    : { reason: 'missing-or-invalid-literal-guid' }
}

// FusionCore reads legacy typed members even when modern varValue survives.
// A present empty container is not an explicit typed value. Never overwrite a
// present member, flatten a dynamic reference, or synthesize rich text caches.
function materializeComponentValues(message) {
  const changes = []
  const skipped = []
  let changedAssignments = 0,
    changedDefinitions = 0
  let skippedAssignments = 0,
    skippedDefinitions = 0
  function visit(value, path, owner = null) {
    if (
      !value ||
      typeof value !== 'object' ||
      ArrayBuffer.isView(value) ||
      value instanceof ArrayBuffer
    )
      return
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`, owner))
      return
    }
    if (guid(value.guid) && has(value, 'name'))
      owner = { guid: { ...value.guid }, name: value.name }
    for (const [group, container, kind] of GROUPS) {
      if (!Array.isArray(value[group])) continue
      value[group].forEach((record, index) => {
        const variable = record?.varValue
        if (!variable) return
        const type = has(MEMBERS, variable.dataType) ? variable.dataType : variable.resolvedDataType
        if (!has(MEMBERS, type)) return
        const member = MEMBERS[type]
        const legacy = record[container]
        const evidence = {
          kind,
          dataType: type,
          fieldPath: `${path}.${group}[${index}]`,
          owner,
          defID: record.defID ?? record.id ?? null,
          container,
          member
        }
        let reason
        if (
          has(record, container) &&
          (!legacy || typeof legacy !== 'object' || Array.isArray(legacy))
        ) {
          reason = 'explicit-invalid-legacy-container-preserved'
        } else if (legacy && has(legacy, member)) reason = 'explicit-legacy-member-preserved'
        const projection = reason ? null : literalValue(variable, type)
        reason ??= projection?.reason
        if (reason) {
          skipped.push({ ...evidence, reason })
          if (kind === 'assignment') skippedAssignments++
          else skippedDefinitions++
          return
        }
        if (!has(record, container)) record[container] = {}
        record[container][member] = projection.value
        changes.push({ ...evidence, added: { [member]: structuredClone(projection.value) } })
        if (kind === 'assignment') changedAssignments++
        else changedDefinitions++
      })
    }
    for (const key of Object.keys(value)) visit(value[key], `${path}.${key}`, owner)
  }
  visit(message, 'Message')
  return {
    policy:
      'Add only absent typed legacy members in assignment value or definition initialValue from literal local SYMBOL_ID, BOOLEAN or complete TEXT_DATA. Preserve every present member, modern value, alias and external reference; STRING is not projected.',
    changedValues: changes.length,
    changedAssignments,
    changedDefinitions,
    skippedValues: skipped.length,
    skippedAssignments,
    skippedDefinitions,
    changes,
    skipped
  }
}

// Modern parameter entries supersede an older reference for the same field.
// An entry without variableData explicitly unbinds it; it is not a request to
// resurrect the legacy reference after the fixed-schema compiler drops the map.
function materializeComponentReferences(message) {
  const types = {
    VISIBLE: 'BOOLEAN',
    TEXT_DATA: 'TEXT_DATA',
    OVERRIDDEN_SYMBOL_ID: 'SYMBOL_ID',
    SLOT_CONTENT_ID: 'SLOT_CONTENT_ID'
  }
  const changes = [],
    errors = [],
    operations = []
  // Some TEXT parameters repeat a direct variable binding. This is not a property
  // reference. Leave it to the wire variable writer only when both maps agree.
  const local = new Map()
  const key = (g) => `${g.sessionID}:${g.localID}`
  for (const n of message.nodeChanges ?? [])
    if (guid(n?.guid)) {
      const id = key(n.guid)
      local.set(id, local.has(id) ? null : n)
    }
  function mirroredString(node, entry, entries) {
    const data = entry.variableData,
      alias = data?.value?.alias
    if (
      node.type !== 'TEXT' ||
      !guid(node.guid) ||
      local.get(key(node.guid)) !== node ||
      data?.dataType !== 'ALIAS' ||
      data.resolvedDataType !== 'STRING' ||
      !guid(alias?.guid) ||
      Object.keys(alias).length !== 1 ||
      Object.keys(data.value).length !== 1 ||
      (alias.guid.sessionID === 0 && alias.guid.localID === 0)
    )
      return false
    const variable = local.get(key(alias.guid))
    if (
      variable?.type !== 'VARIABLE' ||
      variable.phase !== 'CREATED' ||
      variable.variableResolvedType !== 'STRING'
    )
      return false
    const forText = (e) => e?.variableField === 'TEXT_DATA'
    const mirrors = node.variableConsumptionMap?.entries?.filter(forText)
    return (
      entries.filter(forText).length === 1 &&
      mirrors?.length === 1 &&
      isDeepStrictEqual(mirrors[0], entry)
    )
  }
  function visit(value, path) {
    if (
      !value ||
      typeof value !== 'object' ||
      ArrayBuffer.isView(value) ||
      value instanceof ArrayBuffer
    )
      return
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`))
      return
    }
    const entries = value.parameterConsumptionMap?.entries
    if (Array.isArray(entries)) {
      const latest = new Map()
      entries.forEach((entry, index) => {
        if (has(types, entry?.variableField)) latest.set(entry.variableField, { entry, index })
      })
      let refs = [...(value.componentPropRefs || [])],
        changed = false
      for (const [field, { entry, index }] of latest) {
        const fieldPath = `${path}.parameterConsumptionMap.entries[${index}]`
        const variable = entry.variableData
        const previous = refs.filter((ref) => ref.componentPropNodeField === field)
        if (field === 'TEXT_DATA' && !previous.length && mirroredString(value, entry, entries))
          continue
        let replacement
        if (has(entry, 'variableData')) {
          const ref = variable?.value?.propRefValue
          if (
            variable?.dataType !== 'PROP_REF' ||
            (has(variable, 'resolvedDataType') && variable.resolvedDataType !== types[field]) ||
            !guid(ref?.defId) ||
            has(ref, 'assetRef') ||
            Object.keys(variable.value || {}).some((key) => key !== 'propRefValue')
          ) {
            errors.push({
              reason: 'unsupported-modern-component-reference',
              fieldPath,
              variableField: field
            })
            continue
          }
          replacement = { defID: structuredClone(ref.defId), componentPropNodeField: field }
        }
        if (
          previous.length === 1 &&
          replacement &&
          previous[0].isDeleted !== true &&
          previous[0].defID?.sessionID === replacement.defID.sessionID &&
          previous[0].defID?.localID === replacement.defID.localID
        )
          continue
        if (!previous.length && !replacement) continue
        refs = refs.filter((ref) => ref.componentPropNodeField !== field)
        if (replacement) refs.push(replacement)
        changes.push({
          kind: replacement ? 'materialize-property-reference' : 'unbind-property-reference',
          fieldPath,
          variableField: field,
          ownerGuid: value.guid ? structuredClone(value.guid) : null,
          before: previous,
          after: replacement ? structuredClone(replacement) : null
        })
        changed = true
      }
      if (changed) {
        const planned = refs
        operations.push(() => {
          value.componentPropRefs = planned
        })
      }
    }
    for (const [key, child] of Object.entries(value)) visit(child, `${path}.${key}`)
  }
  visit(message, 'Message')
  if (errors.length) {
    const error = new Error('Unsupported modern component property reference')
    error.code = 'UNSUPPORTED_COMPONENT_REFERENCE'
    error.errors = errors
    throw error
  }
  operations.forEach((apply) => apply())
  return {
    policy:
      'Project only local PROP_REF parameters into legacy references before fixed-schema loss; modern explicit unbind removes the older reference. Preserve original parameter bytes in source evidence.',
    changedValues: changes.length,
    changes
  }
}

export { materializeComponentValues, materializeComponentReferences }
