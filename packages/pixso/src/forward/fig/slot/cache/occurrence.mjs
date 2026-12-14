import { figInterchange } from '@open-pencil/fig/instance-overrides'

import { slotGuidKey as key } from '../guid.mjs'

export const pathKey = (path) => path.map(key).join('/')
export const sourceEvaluator = {
  evaluator: 'OpenPencil FIG occurrence interpreter',
  derivedBounds: true
}

const { createOccurrenceInterpreter, resolveOccurrencePath } = figInterchange

export function createCacheOccurrenceEvaluator(
  nodes,
  { byId, indices, helpers, report, slotReport, issue }
) {
  const interpreter = createOccurrenceInterpreter(nodes)
  const contexts = new Map()
  const classified = new Set()
  function previousTarget(declared, diagnostic, tree) {
    const { ownerId, mainComponentId, path } = diagnostic
    const original = key(declared?.symbolData?.symbolID)
    if (
      !original ||
      original === mainComponentId ||
      !path?.length ||
      byId.get(mainComponentId)?.type !== 'SYMBOL'
    )
      return undefined
    const instances = []
    function find(current) {
      if (current.sourceId === ownerId && current.mainComponentId === mainComponentId)
        instances.push(current)
      current.children.forEach(find)
    }
    find(tree)
    if (instances.length !== 1) return undefined
    // Prove the replacement lacks even the first addressed child, not merely a
    // later stale property. Expand the original WITH the owner's local swaps.
    try {
      resolveOccurrencePath(instances[0], path.slice(0, 1))
      return undefined
    } catch (error) {
      if (error.count !== 0) return undefined
    }
    try {
      const base = interpreter.instance(ownerId, { derivedBounds: false })
      if (base.mainComponentId !== original) return undefined
      const target = resolveOccurrencePath(base, path)
      return target !== base ? target.sourceId : undefined
    } catch {
      // Missing or ambiguous even in the original: no proof.
      return undefined
    }
  }
  function classify(diagnostic, kind, tree, contextId) {
    const declared = byId.get(diagnostic.ownerId),
      path = diagnostic.path ?? []
    const cache = (declared?.derivedSymbolData ?? []).some(
      (entry) => pathKey(entry.guidPath?.guids ?? []) === pathKey(path)
    )
    const authored = (declared?.symbolData?.symbolOverrides ?? []).some(
      (entry) => pathKey(entry.guidPath?.guids ?? []) === pathKey(path)
    )
    if (
      kind === 'unresolved-property' &&
      diagnostic.reason === 'missing-target' &&
      cache &&
      !authored
    ) {
      const fieldPrefix = `Message.nodeChanges[${indices.get(diagnostic.ownerId)}].derivedSymbolData[`
      const conditional = (slotReport.conditionalCachePaths ?? []).find(
        (entry) =>
          entry.fieldPath.startsWith(fieldPrefix) && pathKey(entry.after ?? []) === pathKey(path)
      )
      const identity = `${diagnostic.ownerId}/${pathKey(path)}`
      if (!classified.has(identity)) {
        classified.add(identity)
        report.limitations.push({
          owner: diagnostic.ownerId,
          path: structuredClone(path),
          classification: conditional?.resolution ?? 'unresolved-existing-cache',
          reason: 'Retained unchanged; not materialized or certified as active geometry.'
        })
      }
      return
    }
    if (kind === 'unresolved-property' && diagnostic.reason === 'missing-target' && authored) {
      const originalTarget = previousTarget(declared, diagnostic, tree)
      if (originalTarget) {
        report.limitations.push({
          owner: diagnostic.ownerId,
          path: structuredClone(path),
          contextId,
          originalTarget,
          replacement: diagnostic.mainComponentId,
          classification: 'replaced-declaring-component',
          reason:
            'Intact on the original instance with its own inner swaps; the active replacement lacks the first segment. Retained, not applied to replacement.'
        })
        return
      }
    }
    issue(diagnostic.ownerId ?? 'Message', path, kind, { diagnostic: structuredClone(diagnostic) })
  }
  function evaluate(kind, id) {
    const identity = `${kind}/${id}`
    if (!contexts.has(identity)) {
      try {
        const diagnostics = []
        const tree = interpreter[kind](id, {
          derivedBounds: true,
          onUnresolvedProperty: (diagnostic) =>
            diagnostics.push([diagnostic, 'unresolved-property']),
          onUnresolvedAssignment: (diagnostic) =>
            diagnostics.push([diagnostic, 'unresolved-assignment']),
          onMissingComponent: (diagnostic) => diagnostics.push([diagnostic, 'missing-component']),
          onMissingSlotContent: (diagnostic) =>
            diagnostics.push([diagnostic, 'missing-slot-content'])
        })
        for (const [diagnostic, reason] of diagnostics) classify(diagnostic, reason, tree, identity)
        contexts.set(identity, tree)
      } catch (error) {
        issue(id, error.diagnostic?.path ?? [], 'occurrence-evaluation-failed', {
          detail: error.message,
          diagnostic: error.diagnostic ?? null
        })
        contexts.set(identity, null)
      }
    }
    return contexts.get(identity)
  }
  function ownerOccurrence(node) {
    const id = key(node.guid)
    if (helpers.has(id)) return evaluate('component', id)
    // Source instances inside definitions receive that definition's defaults.
    // Never borrow an arbitrary placed occurrence of the same source instance.
    let parent = byId.get(key(node.parentIndex?.guid))
    const seen = new Set()
    while (parent && !seen.has(key(parent.guid))) {
      seen.add(key(parent.guid))
      if (parent.type === 'SYMBOL') {
        const tree = evaluate('component', key(parent.guid))
        if (!tree) return null
        const matches = []
        function find(current) {
          for (const child of current.children) {
            if (child.sourceId === id) matches.push(child)
            if (child.mainComponentId === null) find(child)
          }
        }
        find(tree)
        if (matches.length !== 1) {
          issue(id, [], 'ambiguous-or-missing-source-owner-occurrence')
          return null
        }
        return matches[0]
      }
      if (parent.type === 'INSTANCE' || parent.type === 'CANVAS') break
      parent = byId.get(key(parent.parentIndex?.guid))
    }
    return evaluate('instance', id)
  }
  return { ownerOccurrence, resolveOccurrencePath }
}
