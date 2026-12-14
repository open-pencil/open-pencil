const has = Object.hasOwn
const key = (value) =>
  value &&
  Number.isInteger(value.sessionID) &&
  value.sessionID >= 0 &&
  value.sessionID <= 0xffffffff &&
  Number.isInteger(value.localID) &&
  value.localID >= 0 &&
  value.localID <= 0xffffffff
    ? `${value.sessionID}:${value.localID}`
    : null

// Context values belong to the containing component instance, not to the child
// instance which consumes OVERRIDDEN_SYMBOL_ID. Higher enclosing override layers
// are supplied last; a new selected component always starts a fresh context.
function createSwapContext(master, instance, byGuid, overlayGroups = []) {
  const definitions = new Map(),
    invalid = new Set(),
    assignments = new Map()
  const scopes = [master],
    seen = new Set([key(master.guid)])
  let ancestor = byGuid.get(key(master.parentIndex?.guid))
  let cyclic = false
  while (ancestor && ancestor.type !== 'CANVAS' && ancestor.type !== 'SYMBOL') {
    const id = key(ancestor.guid)
    if (seen.has(id)) {
      cyclic = true
      break
    }
    seen.add(id)
    if (ancestor.isStateGroup === true) scopes.push(ancestor)
    ancestor = byGuid.get(key(ancestor.parentIndex?.guid))
  }
  for (const scope of scopes) {
    const local = new Set()
    for (const definition of scope.componentPropDefs || []) {
      if (definition.isDeleted === true) continue
      const id = key(definition.id)
      if (!id) continue
      if (local.has(id)) invalid.add(id)
      local.add(id)
      if (!definitions.has(id)) definitions.set(id, definition)
    }
  }
  for (const group of [instance.componentPropAssignments || [], ...overlayGroups]) {
    const local = new Set()
    for (const assignment of group) {
      if (assignment.isDeleted === true) continue
      const id = key(assignment.defID)
      if (!id) continue
      if (local.has(id)) invalid.add(id)
      local.add(id)
      assignments.set(id, assignment)
    }
  }
  return { definitions, assignments, invalid, cyclic }
}

function literalSymbol(record, initial) {
  const legacy = initial ? record.initialValue : record.value
  const variable = record.varValue
  if (variable !== undefined) {
    if (
      !variable ||
      variable.dataType !== 'SYMBOL_ID' ||
      (variable.resolvedDataType !== undefined && variable.resolvedDataType !== 'SYMBOL_ID')
    )
      return null
    const value = variable.value,
      symbol = value?.symbolIdValue
    if (
      !symbol ||
      !key(symbol.guid) ||
      has(symbol, 'assetRef') ||
      has(value, 'alias') ||
      has(value, 'expression')
    )
      return null
    if (legacy && has(legacy, 'guidValue') && key(legacy.guidValue) !== key(symbol.guid))
      return null
    return symbol.guid
  }
  return legacy && key(legacy.guidValue) ? legacy.guidValue : null
}

function selectContextualSwap(node, context, explicit) {
  if (explicit !== undefined)
    return key(explicit) ? { guid: explicit } : { reason: 'invalid-explicit-instance-swap' }
  const refs = (node.componentPropRefs || []).filter(
    (ref) => ref.isDeleted !== true && ref.componentPropNodeField === 'OVERRIDDEN_SYMBOL_ID'
  )
  if (!refs.length) return { guid: node.symbolData?.symbolID }
  if (refs.length !== 1 || context.cyclic)
    return { reason: 'ambiguous-or-cyclic-instance-swap-context' }
  const chain = [],
    visited = new Set()
  let id = key(refs[0].defID),
    type
  while (id) {
    if (visited.has(id) || context.invalid.has(id))
      return { reason: 'ambiguous-or-cyclic-instance-swap-property' }
    visited.add(id)
    const definition = context.definitions.get(id)
    if (!definition) return { reason: 'missing-contextual-instance-swap-definition' }
    if (definition.type !== undefined) {
      if (definition.type !== 'INSTANCE_SWAP') return { reason: 'non-swap-contextual-property' }
      type = definition.type
    }
    chain.push({ id, definition })
    if (!has(definition, 'parentPropDefId')) break
    id = key(definition.parentPropDefId)
    if (!id) return { reason: 'invalid-instance-swap-property-alias' }
  }
  if (type !== 'INSTANCE_SWAP') return { reason: 'untyped-contextual-instance-swap-property' }
  const assigned = chain.find((entry) => context.assignments.has(entry.id))
  let target
  if (assigned) target = literalSymbol(context.assignments.get(assigned.id), false)
  else {
    const concrete = chain.find(
      (entry) =>
        has(entry.definition, 'varValue') ||
        (entry.definition.initialValue && Object.keys(entry.definition.initialValue).length)
    )
    if (concrete) target = literalSymbol(concrete.definition, true)
  }
  if (!target) return { reason: 'nonliteral-or-missing-contextual-instance-swap' }
  if (key(target) === '0:0') return { guid: node.symbolData?.symbolID }
  if (key(target) === '4294967295:4294967295')
    return { reason: 'unsupported-contextual-swap-sentinel' }
  return { guid: target }
}

// Slot frames consume a literal content assignment from the same enclosing
// component scopes as instance swaps, but the inherited sentinel keeps their
// own inline children. Do not infer content from globally matching GUIDs.
function selectContextualSlotContent(node, context) {
  const refs = (node.componentPropRefs || []).filter(
    (ref) => ref.isDeleted !== true && ref.componentPropNodeField === 'SLOT_CONTENT_ID'
  )
  if (refs.length !== 1 || !context || context.cyclic) return null
  const chain = [],
    visited = new Set()
  let id = key(refs[0].defID),
    typed = false
  while (id) {
    if (visited.has(id) || context.invalid.has(id)) return null
    visited.add(id)
    const definition = context.definitions.get(id)
    if (!definition) return null
    if (definition.type !== undefined) {
      if (definition.type !== 'SLOT') return null
      typed = true
    }
    chain.push({ id, definition })
    if (!has(definition, 'parentPropDefId')) break
    id = key(definition.parentPropDefId)
    if (!id) return null
  }
  if (!typed) return null
  const assigned = chain.find((entry) => context.assignments.has(entry.id))
  const record = assigned
    ? context.assignments.get(assigned.id)
    : chain.find(
        (entry) =>
          has(entry.definition, 'varValue') ||
          (entry.definition.initialValue && Object.keys(entry.definition.initialValue).length)
      )?.definition
  if (!record) return null
  const legacy = assigned ? record.value : record.initialValue
  let target = legacy?.guidValue
  if (record.varValue !== undefined) {
    const variable = record.varValue,
      value = variable?.value,
      slot = value?.slotContentIdValue
    if (
      variable?.dataType !== 'SLOT_CONTENT_ID' ||
      (variable.resolvedDataType !== undefined &&
        variable.resolvedDataType !== 'SLOT_CONTENT_ID') ||
      !key(slot?.guid) ||
      has(slot, 'assetRef') ||
      has(value, 'alias') ||
      has(value, 'expression')
    )
      return null
    if (target && key(target) !== key(slot.guid)) return null
    target = slot.guid
  }
  const targetId = key(target)
  return targetId && targetId !== '0:0' && targetId !== '4294967295:4294967295' ? target : null
}

export { createSwapContext, selectContextualSwap, selectContextualSlotContent }
