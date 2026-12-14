import { isDeepStrictEqual } from 'node:util'

import { createSwapContext, selectContextualSwap } from '../fig-slot-context.mjs'
import { slotGuidKey as key } from '../fig-slot-guid.mjs'

function assignmentOverlays(chain, enclosing, byId, resolveOccurrencePath) {
  const overlays = []
  for (const ancestor of chain.slice(0, chain.indexOf(enclosing)).reverse()) {
    const group = []
    for (const layer of byId.get(ancestor.sourceId)?.symbolData?.symbolOverrides ?? []) {
      if (!layer.componentPropAssignments?.length || !layer.guidPath?.guids?.length) continue
      try {
        if (resolveOccurrencePath(ancestor, layer.guidPath.guids) === enclosing)
          for (const assignment of layer.componentPropAssignments) group.push(assignment)
      } catch {
        // Not an assignment to this placed instance.
        continue
      }
    }
    if (group.length) overlays.push(group)
  }
  return overlays
}

function explicitSwap(current, chain, byId, resolveOccurrencePath) {
  let explicit
  for (const ancestor of [...chain, current]) {
    for (const override of byId.get(ancestor.sourceId)?.symbolData?.symbolOverrides ?? []) {
      if (!override.overriddenSymbolID || !override.guidPath?.guids?.length) continue
      try {
        if (
          resolveOccurrencePath(ancestor, override.guidPath.guids) === current &&
          explicit === undefined
        )
          explicit = override.overriddenSymbolID
      } catch {
        // An inactive layer is not an active swap decision.
        continue
      }
    }
  }
  return explicit
}

function activeSwapContext(master, chain, byId, resolveOccurrencePath) {
  const enclosing = [...chain]
    .reverse()
    .find((ancestor) => (ancestor.mainComponentId ?? ancestor.sourceId) === key(master.guid))
  const assignments = enclosing?.properties.componentPropAssignments ?? []
  const context = createSwapContext(master, { componentPropAssignments: assignments }, byId)
  if (!enclosing || !context.invalid.size) return context

  // The interpreter concatenates assignment groups inner-first. Only recover
  // boundaries if the *whole* sequence matches the original addressed groups.
  const base = byId.get(enclosing.sourceId)
  const overlays = assignmentOverlays(chain, enclosing, byId, resolveOccurrencePath)
  if (
    overlays.length &&
    isDeepStrictEqual([...(base.componentPropAssignments ?? []), ...overlays.flat()], assignments)
  )
    return createSwapContext(master, base, byId, overlays)
  return context
}

export function validateContextualSwap(
  current,
  chain,
  path,
  { owner, byId, scopes, issue, resolveOccurrencePath }
) {
  const raw = byId.get(current.sourceId)
  if (
    !(raw?.componentPropRefs ?? []).some(
      (ref) => !ref.isDeleted && ref.componentPropNodeField === 'OVERRIDDEN_SYMBOL_ID'
    )
  )
    return
  const master = scopes(raw)[0]
  if (!master) {
    issue(owner, path, 'missing-source-swap-scope')
    return
  }
  const context = activeSwapContext(master, chain, byId, resolveOccurrencePath)
  const explicit = explicitSwap(current, chain, byId, resolveOccurrencePath)
  const selected = selectContextualSwap(raw, context, explicit)
  if (!selected.guid) issue(owner, path, selected.reason ?? 'unresolved-contextual-swap')
  else if (key(selected.guid) !== key(current.properties.symbolData?.symbolID))
    issue(owner, path, 'source-evaluator-contextual-swap-disagreement', {
      expectedComponent: key(selected.guid),
      evaluatedComponent: key(current.properties.symbolData?.symbolID)
    })
}
