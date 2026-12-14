import { figInterchange } from '@open-pencil/fig/instance-overrides'

import { slotGuidKey as key } from '../guid.mjs'
import { pathKey, sourceEvaluator } from './occurrence.mjs'

const { createOccurrenceInterpreter, resolveOccurrencePath } = figInterchange
const cacheField = /^Message\.nodeChanges\[(\d+)\]\.derivedSymbolData\[(\d+)\]\.guidPath\.guids$/

function isPlacedOwner(owner, byId) {
  let parent = byId.get(key(owner.parentIndex?.guid))
  const seen = new Set([key(owner.guid)])
  while (parent && parent.type !== 'CANVAS' && parent.type !== 'DOCUMENT') {
    if (
      parent.type === 'SYMBOL' ||
      parent.type === 'INSTANCE' ||
      parent.isSlotContent ||
      seen.has(key(parent.guid))
    )
      return false
    seen.add(key(parent.guid))
    parent = byId.get(key(parent.parentIndex?.guid))
  }
  return parent?.type === 'CANVAS' && parent.internalOnly !== true
}

function orphanCandidate(candidate, nodes, byId) {
  const [, nodeIndex, cacheIndex] = candidate.fieldPath.match(cacheField)
  const owner = nodes[Number(nodeIndex)]
  const path = owner?.derivedSymbolData?.[Number(cacheIndex)]?.guidPath?.guids
  if (
    owner?.type !== 'INSTANCE' ||
    !Array.isArray(path) ||
    !path.length ||
    path.some((g) => !key(g))
  )
    return null
  const authored = (owner.symbolData?.symbolOverrides || []).some(
    (row) => pathKey(row.guidPath?.guids ?? []) === pathKey(path)
  )
  return !authored && isPlacedOwner(owner, byId) ? { id: key(owner.guid), path } : null
}

function evaluatePlacedOwner(interpreter, id) {
  const evidence = { unresolved: false }
  const markUnresolved = () => {
    evidence.unresolved = true
  }
  try {
    const occurrence = interpreter.instance(id, {
      derivedBounds: false,
      onUnresolvedProperty: markUnresolved,
      onUnresolvedAssignment: markUnresolved,
      onMissingComponent: markUnresolved,
      onMissingSlotContent: markUnresolved
    })
    return evidence.unresolved ? null : occurrence
  } catch {
    // An unevaluated owner cannot prove an orphan.
    return null
  }
}

function isMissingTarget(occurrence, path) {
  try {
    resolveOccurrencePath(occurrence, path)
    return false
  } catch (error) {
    return error.count === 0
  }
}

/** Prove orphaned derived caches against the original, unmodified occurrence tree.
 * Only placed instances are eligible: a component-template instance can acquire
 * different assignments in other occurrences. Never certify an authored path,
 * ambiguous target or an owner with unresolved source semantics.
 */
export async function verifyInactiveSlotCaches(message, errors) {
  const candidates = (errors || []).filter(
    (row) => row.reason === 'unresolved-slot-descendant-path' && cacheField.test(row.fieldPath)
  )
  const proofs = []
  if (!candidates.length) return { proofs, sourceEvaluator: null }
  const nodes = message.nodeChanges
  const byId = new Map(nodes.map((node) => [key(node.guid), node]))
  const interpreter = createOccurrenceInterpreter(nodes)
  const evaluated = new Map()
  for (const candidate of candidates) {
    const address = orphanCandidate(candidate, nodes, byId)
    if (!address) continue
    const { id, path } = address
    if (!evaluated.has(id)) evaluated.set(id, evaluatePlacedOwner(interpreter, id))
    const occurrence = evaluated.get(id)
    if (!occurrence || !isMissingTarget(occurrence, path)) continue
    proofs.push({
      fieldPath: candidate.fieldPath,
      owner: id,
      path: structuredClone(path),
      reason: 'source-occurrence-missing-target',
      activeComponent: occurrence.mainComponentId
    })
  }
  return { proofs, sourceEvaluator: { ...sourceEvaluator, derivedBounds: false } }
}
