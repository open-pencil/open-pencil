import { createSwapContext, selectContextualSlotContent } from '../fig-slot-context.mjs'
import { slotGuidKey as key } from '../fig-slot-guid.mjs'
import { copyGuid } from './tree.mjs'

function variantByAlias(root, set, guid, children, resolve) {
  const matches = []
  for (const alternate of children.get(key(set.guid)) || []) {
    if (alternate === root || alternate.type !== 'SYMBOL') continue
    for (const candidate of resolve(alternate, key(guid))) {
      if (key(candidate.node.overrideKey) === key(guid))
        matches.push({ alternate, set, found: [candidate], aliasGuid: copyGuid(guid) })
    }
  }
  return matches.length === 1 ? matches[0] : null
}

function variantByExactGuid(root, set, exact, guid, byGuid, resolve) {
  let alternate = exact
  const seen = new Set()
  while (alternate && alternate.type !== 'SYMBOL') {
    const id = key(alternate.guid)
    if (seen.has(id) || (alternate !== exact && alternate.type === 'INSTANCE')) return null
    seen.add(id)
    alternate = byGuid.get(key(alternate.parentIndex?.guid))
  }
  if (!alternate || alternate === root) return null
  if (key(alternate.parentIndex?.guid) !== key(set.guid)) return null
  const found = resolve(alternate, key(guid))
  if (found.length !== 1 || found[0].node !== exact) return null
  return { alternate, set, found }
}

// Exact source GUIDs take precedence; an alias must be unique within the same
// explicit component set. Never change the active selected component.
function conditionalVariant(root, guid, component, { byGuid, children, resolve }) {
  if (root !== component.master || root.type !== 'SYMBOL' || component.branched) return null
  const set = byGuid.get(key(root.parentIndex?.guid))
  if (set?.type !== 'FRAME' || set.isStateGroup !== true) return null
  const exact = byGuid.get(key(guid))
  return exact
    ? variantByExactGuid(root, set, exact, guid, byGuid, resolve)
    : variantByAlias(root, set, guid, children, resolve)
}

// A cached path may come from the nested instance's own literal slot
// assignment, superseded by an outer authored assignment.
function overriddenSlot({ root, component, context, prefix }, guid, { byGuid, promoted, resolve }) {
  if (!component.overlays.length) return null
  const previousContext = createSwapContext(root, component.instance, byGuid)
  const found = resolve(root, key(guid), previousContext)
  if (found.length !== 1 || found[0].assignedSlots.length !== 1) return null
  const { slot, content } = found[0].assignedSlots[0]
  const activeContent = key(selectContextualSlotContent(slot, context))
  if (!promoted.has(activeContent) || activeContent === key(content.guid)) return null
  return {
    found,
    context: previousContext,
    proof: {
      kind: 'overridden-slot-content',
      slotGuid: copyGuid(slot.guid),
      activeContent: copyGuid(byGuid.get(activeContent).guid),
      cacheContent: copyGuid(content.guid),
      boundaryInstance: copyGuid(component.instance.guid),
      pathIndex: prefix.length,
      exactGuid: copyGuid(guid)
    }
  }
}

function supersededComponent({ root, component, prefix }, guid, { byGuid, resolve }) {
  const previous = []
  for (const candidate of component.previousComponents || []) {
    const master = byGuid.get(key(candidate.guid))
    if (!master || master === root || master.type !== 'SYMBOL') continue
    for (const match of resolve(master, key(guid))) previous.push({ master, candidate, match })
  }
  if (previous.length !== 1) return null
  const { master, candidate, match } = previous[0]
  return {
    root: master,
    found: [match],
    proof: {
      kind: 'superseded-component',
      activeComponent: copyGuid(root.guid),
      cacheComponent: copyGuid(master.guid),
      selectionEvidence: candidate.reason,
      boundaryInstance: copyGuid(component.instance.guid),
      pathIndex: prefix.length,
      exactGuid: copyGuid(match.node.guid)
    }
  }
}

// Try these proofs only at a component entry in a derived cache, never for
// authored overrides, ambiguous active matches, or a mid-component suffix.
export function findConditionalBranch(cursor, guid, tree) {
  const { root, component, prefix } = cursor
  if (prefix.length !== component.entryPrefix || component.branched) return null
  const previous = overriddenSlot(cursor, guid, tree) || supersededComponent(cursor, guid, tree)
  if (previous) return previous
  const branch = conditionalVariant(root, guid, component, tree)
  if (!branch) return null
  const proof = {
    activeComponent: copyGuid(component.master.guid),
    cacheVariant: copyGuid(branch.alternate.guid),
    componentSet: copyGuid(branch.set.guid),
    boundaryInstance: copyGuid(component.instance.guid),
    pathIndex: prefix.length
  }
  if (branch.aliasGuid) {
    proof.aliasGuid = branch.aliasGuid
    proof.exactGuid = copyGuid(branch.found[0].node.guid)
  } else proof.exactGuid = copyGuid(guid)
  return { root: branch.alternate, found: branch.found, proof }
}
