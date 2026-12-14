import { compact } from 'es-toolkit'

import { isGuid, isSlotSentinel as sentinel, slotGuidKey as key } from '../fig-slot-guid.mjs'

export const copyGuid = (value) => ({ sessionID: value.sessionID, localID: value.localID })

// Override keys are component-local aliases; the all-ones sentinel is not an alias.
export function aliases(node) {
  return compact([key(node.guid), sentinel(node.overrideKey) ? null : key(node.overrideKey)])
}

const slotVariable = (value) =>
  value?.dataType === 'SLOT_CONTENT_ID' || value?.resolvedDataType === 'SLOT_CONTENT_ID'

function indexEntry(index, id, entry) {
  if (!index.has(id)) index.set(id, [])
  index.get(id).push(entry)
}

function collectSlotIds(definitions, assignments, slotRefs) {
  const slotIds = new Set()
  for (const { record } of definitions)
    if (record.type === 'SLOT' || slotVariable(record.varValue)) slotIds.add(key(record.id))
  for (const { record } of assignments)
    if (slotVariable(record.varValue)) slotIds.add(key(record.defID))
  for (const { record } of slotRefs) slotIds.add(key(record.defID))
  if (!slotIds.size) return slotIds

  // Definitions connected by inheritance lower together in both directions.
  let expanded = true
  while (expanded) {
    expanded = false
    for (const { record } of definitions) {
      const id = key(record.id),
        parent = key(record.parentPropDefId)
      if (parent && (slotIds.has(id) || slotIds.has(parent))) {
        for (const next of [id, parent])
          if (!slotIds.has(next)) {
            slotIds.add(next)
            expanded = true
          }
      }
    }
  }
  return slotIds
}

function createGuidAllocator(used) {
  let local = 1,
    session = 1
  return function allocate() {
    while (used.has(`${session}:${local}`)) {
      if (++local > 0xfffffffe) {
        local = 1
        session++
      }
      if (session > 0xfffffffe) throw new Error('No free GUID available for slot default component')
    }
    const guid = { sessionID: session, localID: local }
    used.add(key(guid))
    local++
    return guid
  }
}

export function discoverSlotTree(message, nodes, issue) {
  const byGuid = new Map(),
    children = new Map(),
    used = new Set()
  const definitions = [],
    assignments = [],
    refs = [],
    pathRecords = []
  const propertyFields = [
    ['componentPropDefs', definitions],
    ['componentPropAssignments', assignments],
    ['componentPropRefs', refs]
  ]
  function walk(value, path, owner, cache = false) {
    if (
      !value ||
      typeof value !== 'object' ||
      ArrayBuffer.isView(value) ||
      value instanceof ArrayBuffer
    )
      return
    if (isGuid(value)) used.add(key(value))
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`, owner, cache))
      return
    }
    for (const [field, collection] of propertyFields) {
      if (Array.isArray(value[field]))
        value[field].forEach((record, index) => {
          // Inactive definitions and refs still reserve GUIDs in the recursive walk below.
          if (field !== 'componentPropAssignments' && record.isDeleted === true) return
          collection.push({ record, owner, container: value, path: `${path}.${field}[${index}]` })
        })
    }
    if (value.guidPath?.guids)
      pathRecords.push({ record: value, owner, path: `${path}.guidPath.guids`, cache })
    for (const [field, child] of Object.entries(value))
      walk(
        child,
        `${path}.${field}`,
        owner,
        field === 'symbolOverrides' ? false : cache || field === 'derivedSymbolData'
      )
  }
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index],
      id = key(node.guid)
    if (id) {
      if (byGuid.has(id))
        issue('duplicate-node-guid', `Message.nodeChanges[${index}].guid`, { guid: id })
      byGuid.set(id, node)
    }
    const parent = key(node.parentIndex?.guid)
    if (parent) indexEntry(children, parent, node)
    walk(node, `Message.nodeChanges[${index}]`, node)
  }
  // GUID-shaped metadata outside nodeChanges also participates in allocation.
  for (const [field, value] of Object.entries(message))
    if (field !== 'nodeChanges') walk(value, `Message.${field}`, null)
  const refsByOwner = new Map()
  for (const entry of refs) indexEntry(refsByOwner, entry.owner, entry)
  const defsById = new Map()
  for (const entry of definitions) indexEntry(defsById, key(entry.record.id), entry)
  const slotRefs = refs.filter((entry) => entry.record.componentPropNodeField === 'SLOT_CONTENT_ID')
  const slotIds = collectSlotIds(definitions, assignments, slotRefs)
  return {
    byGuid,
    children,
    definitions,
    assignments,
    pathRecords,
    refsByOwner,
    defsById,
    slotRefs,
    slotIds,
    allocate: createGuidAllocator(used)
  }
}

function indexDefaultDescendants(binding, children, refsByOwner, pathSensitiveAliases, issue) {
  const seen = new Set()
  function descend(node) {
    const id = key(node.guid)
    if (seen.has(id)) {
      issue('cyclic-default-subtree', binding.path)
      return
    }
    seen.add(id)
    for (const alias of aliases(node)) pathSensitiveAliases.add(alias)
    if (refsByOwner.has(node)) binding.descendantsWithRefs.push(node)
    for (const child of children.get(id) || []) descend(child)
  }
  binding.children.forEach(descend)
}

export function findSlotBindings({ byGuid, children, refsByOwner, slotRefs, allocate }, issue) {
  const bindings = new Map(),
    byDef = new Map()
  const pathSensitiveAliases = new Set()
  for (const entry of slotRefs) {
    const { record, owner, container, path } = entry
    if (owner !== container || byGuid.get(key(owner?.guid)) !== owner || owner.type !== 'FRAME') {
      issue('slot-binding-is-not-a-local-frame', path)
      continue
    }
    if (bindings.has(key(owner.guid))) {
      issue('multiple-slot-bindings-on-frame', path)
      continue
    }
    if (
      owner.symbolData ||
      owner.isSlotContent ||
      owner.isStateGroup ||
      owner.componentPropDefs?.some((definition) => definition.isDeleted !== true) ||
      owner.componentPropAssignments?.length
    ) {
      issue('conflicting-slot-frame-role', path)
      continue
    }
    const binding = {
      ...entry,
      defaultGuid: allocate(),
      children: children.get(key(owner.guid)) || [],
      descendantsWithRefs: [],
      forwardedOverrides: []
    }
    bindings.set(key(owner.guid), binding)
    for (const alias of aliases(owner)) pathSensitiveAliases.add(alias)
    indexEntry(byDef, key(record.defID), binding)
    indexDefaultDescendants(binding, children, refsByOwner, pathSensitiveAliases, issue)
  }
  return { bindings, byDef, pathSensitiveAliases }
}
