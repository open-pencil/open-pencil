import { slotGuidKey as key } from '../guid.mjs'

export function indexCacheSources(nodes, mappings, slotReport, issue) {
  const byId = new Map(),
    indices = new Map(),
    children = new Map()
  for (const [index, node] of nodes.entries()) {
    const id = key(node.guid)
    if (!id) continue
    if (byId.has(id)) issue(id, [], 'duplicate-source-guid')
    byId.set(id, node)
    indices.set(id, index)
    const parent = key(node.parentIndex?.guid)
    if (!children.has(parent)) children.set(parent, [])
    children.get(parent).push(node)
  }
  const contents = new Set(
    (slotReport.mappings ?? [])
      .filter((m) => m.kind === 'content' && key(m.sourceGuid) === key(m.componentGuid))
      .map((m) => key(m.componentGuid))
  )
  const helpers = new Map()
  for (const mapping of mappings) {
    const id = key(mapping.generatedComponentGuid),
      slot = key(mapping.sourceSlotGuid)
    if (
      !id ||
      !slot ||
      byId.get(id)?.type !== 'SYMBOL' ||
      byId.get(slot)?.type !== 'INSTANCE' ||
      helpers.has(id)
    )
      issue(id ?? 'Message', [], 'invalid-generated-helper-mapping')
    else helpers.set(id, slot)
  }
  return { byId, indices, children, contents, helpers }
}

export function findCacheOwners(nodes, byId, helpers) {
  // Reverse edges include containment, swaps and property-selected components, not
  // just the base symbolID. A source owner can select a helper only in an overlay.
  const reverse = new Map()
  function dependency(owner, target) {
    if (!target || !byId.has(target)) return
    if (!reverse.has(target)) reverse.set(target, new Set())
    reverse.get(target).add(owner)
  }
  function references(value, owner) {
    if (
      !value ||
      typeof value !== 'object' ||
      value.isDeleted === true ||
      ArrayBuffer.isView(value) ||
      value instanceof ArrayBuffer
    )
      return
    for (const [field, child] of Object.entries(value)) {
      if (field === 'derivedSymbolData' || field === 'parentIndex' || field === 'guidPath') continue
      if (['symbolID', 'overriddenSymbolID', 'guidValue'].includes(field))
        dependency(owner, key(child))
      else if (field === 'symbolIdValue') dependency(owner, key(child?.guid))
      else if (!key(child)) references(child, owner)
    }
  }
  for (const [id, node] of byId) {
    if (node.isDeleted) continue
    dependency(key(node.parentIndex?.guid), id)
    references(node, id)
  }
  const affected = new Set(helpers.keys()),
    pending = [...affected]
  while (pending.length)
    for (const owner of reverse.get(pending.pop()) ?? [])
      if (owner && !affected.has(owner)) {
        affected.add(owner)
        pending.push(owner)
      }
  return nodes.filter(
    (node) =>
      helpers.has(key(node.guid)) || (node.type === 'INSTANCE' && affected.has(key(node.guid)))
  )
}
