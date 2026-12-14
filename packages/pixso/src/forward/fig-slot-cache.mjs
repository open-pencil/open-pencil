import { findCacheOwners, indexCacheSources } from './fig-slot-cache/dependencies.mjs'
import { createGeometryProvenance } from './fig-slot-cache/geometry.mjs'
import { createNumericVariableResolver } from './fig-slot-cache/numeric-variables.mjs'
import {
  createCacheOccurrenceEvaluator,
  pathKey,
  sourceEvaluator
} from './fig-slot-cache/occurrence.mjs'
import { stageOwnerCache } from './fig-slot-cache/owner-cache.mjs'
import { createCacheSourceView } from './fig-slot-cache/source-view.mjs'
import { slotGuidKey as key } from './fig-slot-guid.mjs'

export { verifyInactiveSlotCaches } from './fig-slot-cache/inactive.mjs'

/** Complete only slot-dependent owners; all source edits are committed after evaluation. */
export async function completeSlotInstanceCaches(message, slotReport, computeLayout) {
  const report = {
    policy:
      'Materialize effective descendant geometry for generated slot helpers and transitively dependent source instances using the installed OpenPencil occurrence interpreter; retain every existing cache entry and present field, and commit atomically.',
    changedValues: 0,
    changes: [],
    helpers: [],
    limitations: [],
    proofs: [],
    sourceEvaluator: null
  }
  const mappings = (slotReport?.mappings ?? []).filter((mapping) => mapping.kind === 'default')
  if (!mappings.length) return report
  const { flowWitness, selectedBox } = await import('./flow.mjs')
  for (const entry of slotReport.conditionalCachePaths ?? [])
    report.limitations.push({
      fieldPath: entry.fieldPath,
      path: structuredClone(entry.after ?? []),
      classification: entry.resolution ?? 'conditional-inactive-variant-cache',
      reason: 'Retained unchanged; not materialized or certified as active geometry.'
    })
  const errors = [],
    operations = []
  const issue = (owner, path, reason, details = {}) =>
    errors.push({ owner, path: structuredClone(path), reason, ...details })
  function reject() {
    if (!errors.length) return
    const error = new Error(
      `Unsupported slot default cache: ${errors.map((item) => `${item.reason} at ${item.owner}/${pathKey(item.path)}`).join('; ')}`
    )
    error.code = 'UNSUPPORTED_SLOT_DEFAULT_CACHE'
    error.errors = errors
    error.sourceEvaluator = report.sourceEvaluator
    throw error
  }
  const nodes = message?.nodeChanges
  if (!Array.isArray(nodes)) {
    issue('Message', [], 'missing-node-changes')
    reject()
  }
  const { byId, indices, children, contents, helpers } = indexCacheSources(
    nodes,
    mappings,
    slotReport,
    issue
  )
  reject()

  const owners = findCacheOwners(nodes, byId, helpers)
  const { view, ancestors, scopes, forwarded } = createCacheSourceView({
    byId,
    children,
    helpers,
    issue
  })
  reject()
  report.sourceEvaluator = {
    ...sourceEvaluator,
    contextPolicy:
      'Read-only source view: restore validated forwarded VISIBLE refs and literal BOOL alias scope on generated symbols; adapt canonical local swap defaults to the interpreter initialValue API. Source definitions, assignments and bindings are never changed.',
    numericVariablePolicy:
      'OpenPencil resolveVariableInModes over strict local VARIABLE/VARIABLE_SET projections: inherited explicit modes or declared default, exact selected-mode values, literal FLOAT/alias chains only, no remote/expression/cycle or fallback mode values. Field-only consumption entries explicitly unbind; present malformed variableData is rejected. Resolved numbers must agree exactly at float32 precision with effective geometry after declaration-space scaling; bindings and existing caches remain unchanged.',
    restoredForwardedReferences: forwarded.length
  }
  const { ownerOccurrence, resolveOccurrencePath } = createCacheOccurrenceEvaluator(
    nodes.map((node) => view.get(key(node.guid)) ?? node),
    { byId, indices, helpers, report, slotReport, issue }
  )
  const resolveNumericVariable = createNumericVariableResolver(nodes, byId)
  const geometryProvenance = createGeometryProvenance({ byId, indices, resolveOccurrencePath })
  const context = {
    ownerOccurrence,
    byId,
    indices,
    helpers,
    contents,
    ancestors,
    scopes,
    forwarded,
    resolveOccurrencePath,
    resolveNumericVariable,
    geometryProvenance,
    computeLayout,
    flowWitness,
    selectedBox,
    issue,
    operations,
    report
  }
  for (const node of owners) stageOwnerCache(node, context)
  reject()
  operations.forEach((apply) => apply())
  report.changedValues = report.changes.length
  report.limitations.push(
    'Only size/transform are added. Existing typography/vector caches, authored overrides, bindings and definitions remain unchanged; this is not font/glyph or native-rendering certification.'
  )
  report.limitations.push(
    'The source evaluator does not solve auto-layout reflow or unresolved geometry variables. Visibility changes affecting live flow and resized flow without saved effective child bounds fail atomically instead of synthesizing layout.'
  )
  return report
}
