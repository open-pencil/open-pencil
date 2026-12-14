import { isSlotSentinel, slotGuidKey as key } from './fig-slot-guid.mjs'

const has = Object.hasOwn

function definitionScopes(master, byGuid) {
  const scopes = [master]
  const seen = new Set([key(master.guid)])
  let ancestor = byGuid.get(key(master.parentIndex?.guid))
  while (ancestor && ancestor.type !== 'CANVAS' && ancestor.type !== 'SYMBOL') {
    const id = key(ancestor.guid)
    if (seen.has(id)) return { scopes, cyclic: true }
    seen.add(id)
    if (ancestor.isStateGroup === true) scopes.push(ancestor)
    ancestor = byGuid.get(key(ancestor.parentIndex?.guid))
  }
  return { scopes, cyclic: false }
}

// Context values belong to the enclosing component instance, not to its child.
// Higher enclosing override layers are supplied last.
function createSwapContext(master, instance, byGuid, overlayGroups = []) {
  const definitions = new Map(),
    invalid = new Set(),
    assignments = new Map()
  const { scopes, cyclic } = definitionScopes(master, byGuid)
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
    if (!symbol || !key(symbol.guid) || has(symbol, 'assetRef') || Object.keys(value).length !== 1)
      return null
    if (legacy && has(legacy, 'guidValue') && key(legacy.guidValue) !== key(symbol.guid))
      return null
    return symbol.guid
  }
  return legacy && key(legacy.guidValue) ? legacy.guidValue : null
}

function activeRefs(node, field) {
  return (node.componentPropRefs ?? []).filter(
    (ref) => ref.isDeleted !== true && ref.componentPropNodeField === field
  )
}

function contextualValue(context, ref, expectedType) {
  const chain = []
  const visited = new Set()
  let id = key(ref.defID)
  let typed = false
  while (id) {
    if (visited.has(id) || context.invalid.has(id))
      return { reason: 'ambiguous-or-cyclic-instance-swap-property' }
    visited.add(id)
    const definition = context.definitions.get(id)
    if (!definition) return { reason: 'missing-contextual-instance-swap-definition' }
    if (definition.type !== undefined) {
      if (definition.type !== expectedType) return { reason: 'non-swap-contextual-property' }
      typed = true
    }
    chain.push({ id, definition })
    if (!has(definition, 'parentPropDefId')) break
    id = key(definition.parentPropDefId)
    if (!id) return { reason: 'invalid-instance-swap-property-alias' }
  }
  if (!typed) return { reason: 'untyped-contextual-instance-swap-property' }
  const assigned = chain.find((entry) => context.assignments.has(entry.id))
  if (assigned) return { record: context.assignments.get(assigned.id), initial: false }
  const concrete = chain.find(
    ({ definition }) =>
      has(definition, 'varValue') ||
      (definition.initialValue && Object.keys(definition.initialValue).length)
  )
  return { record: concrete?.definition, initial: true }
}

function selectContextualSwap(node, context, explicit) {
  if (explicit !== undefined)
    return key(explicit) ? { guid: explicit } : { reason: 'invalid-explicit-instance-swap' }
  const refs = activeRefs(node, 'OVERRIDDEN_SYMBOL_ID')
  if (!refs.length) return { guid: node.symbolData?.symbolID }
  if (refs.length !== 1 || context.cyclic)
    return { reason: 'ambiguous-or-cyclic-instance-swap-context' }
  const binding = contextualValue(context, refs[0], 'INSTANCE_SWAP')
  if (binding.reason) return { reason: binding.reason }
  const target = binding.record && literalSymbol(binding.record, binding.initial)
  if (!target) return { reason: 'nonliteral-or-missing-contextual-instance-swap' }
  if (key(target) === '0:0') return { guid: node.symbolData?.symbolID }
  if (isSlotSentinel(target)) return { reason: 'unsupported-contextual-swap-sentinel' }
  return { guid: target }
}

function literalSlotContent(record, initial) {
  const legacy = initial ? record.initialValue : record.value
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
      Object.keys(value).length !== 1
    )
      return null
    if (target && key(target) !== key(slot.guid)) return null
    target = slot.guid
  }
  const targetId = key(target)
  return targetId && targetId !== '0:0' && !isSlotSentinel(target) ? target : null
}

// The inherited sentinel keeps the Slot's own inline children.
function selectContextualSlotContent(node, context) {
  const refs = activeRefs(node, 'SLOT_CONTENT_ID')
  if (refs.length !== 1 || !context || context.cyclic) return null
  const { record, initial } = contextualValue(context, refs[0], 'SLOT')
  return record ? literalSlotContent(record, initial) : null
}

export { createSwapContext, selectContextualSwap, selectContextualSlotContent }
