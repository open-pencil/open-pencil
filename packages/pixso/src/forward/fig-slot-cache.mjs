import { isDeepStrictEqual } from 'node:util'

import { figInterchange } from '@open-pencil/fig/instance-overrides'
import * as variableBindings from '@open-pencil/fig/node-change'
import * as variableResolution from '@open-pencil/scene-graph/variables'

import * as slotContext from './fig-slot-context.mjs'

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
const guid = (value) => {
  const [sessionID, localID] = value.split(':').map(Number)
  return { sessionID, localID }
}
const copy = (value) => structuredClone(value)
const pathKey = (path) => path.map(key).join('/')
const matrixFields = ['m00', 'm01', 'm02', 'm10', 'm11', 'm12']
const leafTypes = new Set([
  'TEXT',
  'VECTOR',
  'RECTANGLE',
  'ROUNDED_RECTANGLE',
  'ELLIPSE',
  'LINE',
  'STAR',
  'REGULAR_POLYGON',
  'BOOLEAN_OPERATION'
])
const geometryVariables = new Set([
  'WIDTH',
  'HEIGHT',
  'MIN_WIDTH',
  'MIN_HEIGHT',
  'MAX_WIDTH',
  'MAX_HEIGHT',
  'X_POSITION',
  'Y_POSITION',
  'ROTATION'
])
const runtime = {
  implementation: figInterchange,
  variableBindings,
  variableResolution,
  createResourceResolver: figInterchange.createResourceResolver,
  provenance: { evaluator: 'OpenPencil FIG occurrence interpreter', derivedBounds: true }
}

/** Prove orphaned derived caches against the original, unmodified occurrence tree.
 * Only placed instances are eligible: a component-template instance can acquire
 * different assignments in other occurrences. Never certify an authored path,
 * ambiguous target or an owner with unresolved source semantics.
 */
export async function verifyInactiveSlotCaches(message, errors) {
  const candidates = (errors || []).filter(
    (row) =>
      row.reason === 'unresolved-slot-descendant-path' &&
      /^Message\.nodeChanges\[\d+\]\.derivedSymbolData\[\d+\]\.guidPath\.guids$/.test(row.fieldPath)
  )
  const proofs = []
  if (!candidates.length) return { proofs, sourceEvaluator: null }
  const { createOccurrenceInterpreter, resolveOccurrencePath } = runtime.implementation
  const nodes = message.nodeChanges,
    byId = new Map(nodes.map((node) => [key(node.guid), node]))
  const interpreter = createOccurrenceInterpreter(nodes),
    evaluated = new Map()
  for (const candidate of candidates) {
    const [, nodeIndex, cacheIndex] = candidate.fieldPath.match(
      /^Message\.nodeChanges\[(\d+)\]\.derivedSymbolData\[(\d+)\]\.guidPath\.guids$/
    )
    const owner = nodes[Number(nodeIndex)],
      entry = owner?.derivedSymbolData?.[Number(cacheIndex)],
      path = entry?.guidPath?.guids
    if (
      owner?.type !== 'INSTANCE' ||
      !Array.isArray(path) ||
      !path.length ||
      path.some((g) => !key(g))
    )
      continue
    const id = key(owner.guid),
      authored = (owner.symbolData?.symbolOverrides || []).some(
        (row) => pathKey(row.guidPath?.guids ?? []) === pathKey(path)
      )
    if (authored) continue
    let parent = byId.get(key(owner.parentIndex?.guid))
    const seen = new Set([id])
    while (parent && parent.type !== 'CANVAS' && parent.type !== 'DOCUMENT') {
      if (
        parent.type === 'SYMBOL' ||
        parent.type === 'INSTANCE' ||
        parent.isSlotContent ||
        seen.has(key(parent.guid))
      ) {
        parent = null
        break
      }
      seen.add(key(parent.guid))
      parent = byId.get(key(parent.parentIndex?.guid))
    }
    if (parent?.type !== 'CANVAS' || parent.internalOnly === true) continue
    if (!evaluated.has(id)) {
      const diagnostics = [],
        record = (diagnostic) => diagnostics.push(diagnostic)
      let occurrence = null
      try {
        occurrence = interpreter.instance(id, {
          derivedBounds: false,
          onUnresolvedProperty: record,
          onUnresolvedAssignment: record,
          onMissingComponent: record,
          onMissingSlotContent: record
        })
      } catch {
        /* An unevaluated owner cannot prove an orphan. */
      }
      evaluated.set(id, diagnostics.length ? null : occurrence)
    }
    const occurrence = evaluated.get(id)
    if (!occurrence) continue
    try {
      resolveOccurrencePath(occurrence, path)
    } catch (error) {
      if (error.count === 0)
        proofs.push({
          fieldPath: candidate.fieldPath,
          owner: id,
          path: copy(path),
          reason: 'source-occurrence-missing-target',
          activeComponent: occurrence.mainComponentId
        })
    }
  }
  return { proofs, sourceEvaluator: runtime.provenance }
}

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
      path: copy(entry.after ?? []),
      classification: entry.resolution ?? 'conditional-inactive-variant-cache',
      reason: 'Retained unchanged; not materialized or certified as active geometry.'
    })
  const errors = [],
    operations = []
  const issue = (owner, path, reason, details = {}) =>
    errors.push({ owner, path: copy(path), reason, ...details })
  function reject() {
    if (!errors.length) return
    const error = new Error(
      `Unsupported slot default cache: ${errors.map((item) => `${item.reason} at ${item.owner}/${item.path.map(key).join('/')}`).join('; ')}`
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
  reject()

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
  const owners = nodes.filter(
    (node) =>
      helpers.has(key(node.guid)) || (node.type === 'INSTANCE' && affected.has(key(node.guid)))
  )

  // Only the evaluator receives this view. A generated master no longer has its
  // original enclosing property scope; follow mapping jumps to recover that scope.
  const view = new Map(byId)
  function editable(id) {
    if (view.get(id) === byId.get(id)) view.set(id, copy(byId.get(id)))
    return view.get(id)
  }
  function ancestors(node) {
    const result = [],
      seen = new Set([key(node.guid)])
    let id = key(node.parentIndex?.guid)
    while (id && byId.has(id)) {
      if (seen.has(id)) {
        issue(key(node.guid), [], 'cyclic-component-context')
        return []
      }
      seen.add(id)
      if (helpers.has(id)) {
        id = helpers.get(id)
        continue
      }
      const parent = byId.get(id)
      result.push(parent)
      id = key(parent.parentIndex?.guid)
    }
    return result
  }
  function scopes(node) {
    const chain = ancestors(node),
      first = chain.findIndex((parent) => parent.type === 'SYMBOL' || parent.isStateGroup === true)
    if (first < 0) return []
    const result = [chain[first]]
    for (const parent of chain.slice(first + 1)) {
      if (parent.type === 'SYMBOL' || parent.type === 'CANVAS') break
      if (parent.isStateGroup === true) result.push(parent)
    }
    return result
  }
  function boolDefinitions(ref, contexts, owner, path) {
    const chain = [],
      seen = new Set()
    let id = key(ref.defID),
      typed = false,
      value
    while (id) {
      if (seen.has(id)) break
      seen.add(id)
      const candidates = contexts.flatMap((context) =>
        (context.componentPropDefs ?? []).filter((def) => key(def.id) === id)
      )
      if (candidates.length !== 1) break
      const def = candidates[0]
      if (def.isDeleted || (def.type !== undefined && def.type !== 'BOOL')) break
      typed ||= def.type === 'BOOL'
      const initial = def.initialValue,
        variable = def.varValue
      if (
        initial !== undefined &&
        (!initial ||
          typeof initial !== 'object' ||
          Array.isArray(initial) ||
          Object.keys(initial).some((field) => field !== 'boolValue') ||
          (has(initial, 'boolValue') && typeof initial.boolValue !== 'boolean'))
      )
        break
      if (
        variable !== undefined &&
        (!variable ||
          variable.dataType !== 'BOOLEAN' ||
          (variable.resolvedDataType !== undefined && variable.resolvedDataType !== 'BOOLEAN') ||
          !variable.value ||
          typeof variable.value.boolValue !== 'boolean' ||
          Object.keys(variable.value).some((field) => field !== 'boolValue') ||
          (has(initial ?? {}, 'boolValue') && initial.boolValue !== variable.value.boolValue))
      )
        break
      const literal = initial?.boolValue ?? variable?.value?.boolValue
      if (value === undefined && literal !== undefined) value = literal
      chain.push(def)
      if (!has(def, 'parentPropDefId')) {
        if (typed && typeof value === 'boolean')
          return chain.map((definition, index) => {
            const concrete = chain
              .slice(index)
              .find(
                (candidate) =>
                  typeof candidate.initialValue?.boolValue === 'boolean' ||
                  typeof candidate.varValue?.value?.boolValue === 'boolean'
              )
            const literal =
              concrete?.initialValue?.boolValue ?? concrete?.varValue?.value?.boolValue
            return {
              ...copy(definition),
              initialValue: literal === undefined ? {} : { boolValue: literal }
            }
          })
        break
      }
      id = key(def.parentPropDefId)
    }
    //TODO [N3, туду.md]: captured BOOL across a generated INSTANCE still lacks proven native transport; source-cache resolution alone must not enable whole-document acceptance.
    issue(owner, path, 'unresolved-forwarded-bool-scope')
    return []
  }
  const forwarded = []
  for (const [helperId, slotId] of helpers) {
    const helper = editable(helperId),
      slot = byId.get(slotId),
      contexts = scopes(slot),
      definitions = new Map()
    for (const override of slot.symbolData?.symbolOverrides ?? []) {
      const refs = override.componentPropRefs
      if (!refs?.length) continue
      const path = override.guidPath?.guids ?? []
      // Lowering forwards only an exact single-boundary VISIBLE reference.
      const candidates = []
      function descend(parent) {
        for (const child of children.get(parent) ?? []) {
          if (path.length === 1 && [key(child.guid), key(child.overrideKey)].includes(key(path[0])))
            candidates.push(child)
          if (child.type !== 'INSTANCE') descend(key(child.guid))
        }
      }
      descend(helperId)
      if (
        path.length !== 1 ||
        candidates.length !== 1 ||
        refs.length !== 1 ||
        refs[0].componentPropNodeField !== 'VISIBLE'
      ) {
        issue(slotId, path, 'unsupported-forwarded-reference-shape')
        continue
      }
      const target = candidates[0],
        chain = boolDefinitions(refs[0], contexts, slotId, path)
      for (const definition of chain) {
        const id = key(definition.id),
          previous = definitions.get(id)
        if (previous && previous.initialValue.boolValue !== definition.initialValue.boolValue)
          issue(slotId, path, 'conflicting-forwarded-bool-scope')
        definitions.set(id, definition)
      }
      if (!chain.length) continue
      if (target.componentPropRefs?.length) {
        issue(slotId, path, 'conflicting-transient-forwarded-reference')
        continue
      }
      editable(key(target.guid)).componentPropRefs = copy(refs)
      forwarded.push({
        helperId,
        slotId,
        targetId: key(target.guid),
        value: chain[0].initialValue.boolValue,
        definitionIds: chain.map((definition) => key(definition.id)),
        scopeIds: contexts.map((context) => key(context.guid))
      })
    }
    if (definitions.size)
      helper.componentPropDefs = [...(helper.componentPropDefs ?? []), ...definitions.values()]
  }
  // componentBindings consumes legacy initialValue, while lowering intentionally
  // preserves canonical literal varValue and inherited component-set aliases.
  // Translate those declarations only in the evaluator's private symbol view.
  for (const [id, source] of byId) {
    if (source.type !== 'SYMBOL' || helpers.has(id)) continue
    const context = slotContext.createSwapContext(source, {}, byId)
    const definitions = []
    for (const definition of source.componentPropDefs ?? []) {
      const chain = [],
        seen = new Set()
      let next = key(definition.id)
      while (next && !seen.has(next) && !context.invalid.has(next)) {
        seen.add(next)
        const found = context.definitions.get(next)
        if (!found) break
        chain.push(found)
        if (!has(found, 'parentPropDefId')) break
        next = key(found.parentPropDefId)
      }
      if (chain.some((candidate) => candidate.type === 'INSTANCE_SWAP')) {
        const selected = slotContext.selectContextualSwap(
          {
            symbolData: { symbolID: guid('0:0') },
            componentPropRefs: [
              { defID: definition.id, componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID' }
            ]
          },
          context
        )
        if (selected.guid)
          definitions.push({
            ...copy(definition),
            initialValue: key(selected.guid) === '0:0' ? {} : { guidValue: copy(selected.guid) }
          })
        else definitions.push(copy(definition))
      } else definitions.push(copy(definition))
    }
    if (definitions.length) editable(id).componentPropDefs = definitions
  }
  reject()
  report.sourceEvaluator = {
    ...runtime.provenance,
    contextPolicy:
      'Read-only source view: restore validated forwarded VISIBLE refs and literal BOOL alias scope on generated symbols; adapt canonical local swap defaults to the interpreter initialValue API. Source definitions, assignments and bindings are never changed.',
    numericVariablePolicy:
      'OpenPencil resolveVariableInModes over strict local VARIABLE/VARIABLE_SET projections: inherited explicit modes or declared default, exact selected-mode values, literal FLOAT/alias chains only, no remote/expression/cycle or fallback mode values. Field-only consumption entries explicitly unbind; present malformed variableData is rejected. Resolved numbers must agree exactly at float32 precision with effective geometry after declaration-space scaling; bindings and existing caches remain unchanged.',
    restoredForwardedReferences: forwarded.length
  }
  const { createOccurrenceInterpreter, resolveOccurrencePath } = runtime.implementation
  const interpreter = createOccurrenceInterpreter(
    nodes.map((node) => view.get(key(node.guid)) ?? node)
  )
  let resolveAsset
  function localReference(reference) {
    if (reference && Object.keys(reference).length === 1) {
      if (key(reference.guid)) return key(reference.guid)
      const asset = reference.assetRef
      if (
        asset &&
        typeof asset.key === 'string' &&
        asset.key &&
        typeof asset.version === 'string' &&
        asset.version &&
        Object.keys(asset).length === 2
      ) {
        resolveAsset ??= runtime.createResourceResolver(
          nodes.filter((n) => n.type === 'VARIABLE' || n.type === 'VARIABLE_SET')
        )
        // 0.16 rejects duplicates while indexing; 0.18 exposes all candidates.
        const ids = resolveAsset.candidates?.(reference) ?? [resolveAsset(reference)]
        if (ids.length === 1 && ids[0]) return ids[0]
      }
    }
    throw new Error('Geometry variables require an exact local reference')
  }
  function resolveNumericVariable(data, modeRecords) {
    const graph = { variables: new Map(), variableCollections: new Map() },
      visiting = new Set(),
      modes = new Map()
    function modeFor(collectionId) {
      if (modes.has(collectionId)) return modes.get(collectionId)
      const collection = byId.get(collectionId),
        declared = collection?.variableSetModes ?? []
      if (
        collection?.type !== 'VARIABLE_SET' ||
        collection.isDeleted ||
        !declared.length ||
        declared.some((mode) => !key(mode.id)) ||
        new Set(declared.map((mode) => key(mode.id))).size !== declared.length
      )
        throw new Error(`Invalid local variable collection ${collectionId}`)
      const positioned = declared.filter(
        (m) => typeof m.sortPosition === 'string' && m.sortPosition
      )
      const first = positioned.reduce(
        (a, b) => (!a || b.sortPosition < a.sortPosition ? b : a),
        null
      )
      let mode = key((first ?? declared[0]).id)
      for (const record of modeRecords) {
        const entries = record?.variableModeBySetMap?.entries ?? [],
          local = new Set()
        for (const entry of entries) {
          const id = localReference(entry.variableSetID)
          if (id !== collectionId) continue
          if (local.has(id)) throw new Error(`Ambiguous inherited variable mode for ${id}`)
          local.add(id)
          const selected = key(entry.variableModeID)
          if (!selected || !declared.some((candidate) => key(candidate.id) === selected))
            throw new Error(`Unknown explicit variable mode for ${collectionId}`)
          mode = selected
        }
      }
      modes.set(collectionId, mode)
      graph.variableCollections.set(collectionId, { defaultModeId: key(declared[0].id) })
      return mode
    }
    function definition(entry) {
      if (
        !entry ||
        (entry.resolvedDataType !== undefined && entry.resolvedDataType !== 'FLOAT') ||
        !entry.value ||
        typeof entry.value !== 'object'
      )
        throw new Error('Geometry variable is not a numeric literal or alias')
      const type = entry.dataType ?? entry.resolvedDataType
      if (
        type === 'FLOAT' &&
        Object.keys(entry.value).length === 1 &&
        typeof entry.value.floatValue === 'number' &&
        Number.isFinite(entry.value.floatValue)
      )
        return entry.value.floatValue
      if (type === 'ALIAS' && Object.keys(entry.value).length === 1 && entry.value.alias) {
        const aliasId = localReference(entry.value.alias)
        collect(aliasId)
        return { aliasId }
      }
      throw new Error('Dynamic, remote or nonnumeric geometry variable')
    }
    function collect(id) {
      if (visiting.has(id) || visiting.size >= 64)
        throw new Error(`Cyclic or excessive geometry variable alias chain at ${id}`)
      if (graph.variables.has(id)) return
      const variable = byId.get(id)
      if (
        variable?.type !== 'VARIABLE' ||
        variable.isDeleted ||
        variable.variableResolvedType !== 'FLOAT'
      )
        throw new Error(`Missing or nonnumeric local geometry variable ${id}`)
      const collectionId = variable.variableSetID
        ? localReference(variable.variableSetID)
        : key(variable.parentIndex?.guid)
      const mode = modeFor(collectionId),
        values = (variable.variableDataValues?.entries ?? []).filter(
          (entry) => key(entry.modeID) === mode
        )
      if (values.length !== 1) throw new Error(`Missing or ambiguous selected mode value for ${id}`)
      visiting.add(id)
      try {
        graph.variables.set(id, {
          id,
          type: 'FLOAT',
          collectionId,
          valuesByMode: { [mode]: definition(values[0].variableData) }
        })
      } finally {
        visiting.delete(id)
      }
    }
    const value = definition(data)
    return typeof value === 'number'
      ? value
      : runtime.variableResolution.resolveVariableInModes(graph, value.aliasId, modeFor)
  }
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
      return
    const instances = []
    function find(current) {
      if (current.sourceId === ownerId && current.mainComponentId === mainComponentId)
        instances.push(current)
      current.children.forEach(find)
    }
    find(tree)
    if (instances.length !== 1) return
    // Prove the replacement lacks even the first addressed child, not merely a
    // later stale property. Expand the original WITH the owner's local swaps.
    try {
      resolveOccurrencePath(instances[0], path.slice(0, 1))
      return
    } catch (error) {
      if (error.count !== 0) return
    }
    try {
      const base = interpreter.instance(ownerId, { derivedBounds: false })
      if (base.mainComponentId !== original) return
      const target = resolveOccurrencePath(base, path)
      if (target !== base) return target.sourceId
    } catch {
      /* Missing or ambiguous even in the original: no proof. */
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
          path: copy(path),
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
          path: copy(path),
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
    issue(diagnostic.ownerId ?? 'Message', path, kind, { diagnostic: copy(diagnostic) })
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
  // JSON.stringify maps NaN/Infinity to null. Diagnostics must distinguish actual
  // source non-finite coordinates from absent fields and nullable schema records.
  function diagnosticValue(value) {
    if (value === undefined) return '[absent]'
    if (typeof value === 'number' && !Number.isFinite(value)) return String(value)
    if (Array.isArray(value)) return value.map(diagnosticValue)
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([field, child]) => [field, diagnosticValue(child)])
      )
    return value
  }
  function floatRecord(value, fields, owner, path, field, provenance) {
    if (
      !value ||
      typeof value !== 'object' ||
      fields.some(
        (name) =>
          typeof value[name] !== 'number' ||
          !Number.isFinite(value[name]) ||
          !Number.isFinite(Math.fround(value[name]))
      )
    ) {
      issue(owner, path, `incomplete-or-nonfinite-${field}`, { provenance: provenance() })
      return null
    }
    if (field === 'size' && (value.x < 0 || value.y < 0)) {
      issue(owner, path, 'negative-size')
      return null
    }
    return Object.fromEntries(fields.map((name) => [name, Math.fround(value[name])]))
  }
  for (const node of owners) {
    const owner = key(node.guid),
      root = ownerOccurrence(node)
    if (!root) continue
    const sourceModeRoot = byId.get(helpers.get(root.sourceId) ?? root.sourceId)
    const inheritedModeRecords = sourceModeRoot ? ancestors(sourceModeRoot).reverse() : []
    function modeRecords(chain) {
      const result = [...inheritedModeRecords]
      for (const current of chain) {
        if (current.mainComponentId) result.push(byId.get(current.mainComponentId))
        result.push(current.properties)
      }
      return result
    }
    function geometryProvenance(target, chain, field, variableField) {
      const layoutFields = [
        'stackMode',
        'stackPrimarySizing',
        'stackCounterSizing',
        'stackPositioning',
        'stackChildPrimaryGrow',
        'stackChildAlignSelf',
        'textAutoResize',
        'resizeToFit',
        'preserveRatio',
        'targetAspectRatio',
        'horizontalConstraint',
        'verticalConstraint',
        'minSize',
        'maxSize'
      ]
      const layout = (record) =>
        Object.fromEntries(layoutFields.map((name) => [name, diagnosticValue(record[name])]))
      function declaration(record) {
        return {
          present: has(record, field),
          value: diagnosticValue(record[field]),
          layout: layout(record),
          ...(variableField
            ? {
                legacyBindings: diagnosticValue(
                  (record.variableConsumptionMap?.entries ?? []).filter(
                    (entry) => entry.variableField === variableField
                  )
                ),
                parameterBindings: diagnosticValue(
                  (record.parameterConsumptionMap?.entries ?? []).filter(
                    (entry) => entry.variableField === variableField
                  )
                )
              }
            : {})
        }
      }
      const sourceRecords = []
      for (const id of new Set([target.sourceId, target.mainComponentId].filter(Boolean))) {
        const source = byId.get(id)
        if (source) sourceRecords.push({ declaredBy: id, ...declaration(source) })
      }
      const propertyClaims = [],
        derivedRecords = [],
        seenDerived = new Set()
      for (const ancestor of new Set([...chain, target])) {
        for (const claim of ancestor.propertyClaims ?? []) {
          const record = claim.properties
          if (
            !has(record, field) &&
            !layoutFields.some((name) => has(record, name)) &&
            !(
              variableField &&
              runtime.variableBindings
                .variableConsumptionEntries(record)
                .some((entry) => entry.variableField === variableField)
            )
          )
            continue
          try {
            if (resolveOccurrencePath(ancestor, claim.path) === target)
              propertyClaims.push({
                declaredBy: claim.declaredBy,
                path: copy(claim.path),
                ...declaration(record)
              })
          } catch {
            /* Report only declarations that resolve to this active occurrence. */
          }
        }
        for (const id of new Set([ancestor.sourceId, ancestor.mainComponentId].filter(Boolean))) {
          for (const [index, entry] of (byId.get(id)?.derivedSymbolData ?? []).entries()) {
            if (
              !has(entry, field) ||
              !entry.guidPath?.guids?.length ||
              seenDerived.has(`${id}/${index}`)
            )
              continue
            try {
              if (resolveOccurrencePath(ancestor, entry.guidPath.guids) !== target) continue
              seenDerived.add(`${id}/${index}`)
              derivedRecords.push({
                declaredBy: id,
                index,
                fieldPath: `Message.nodeChanges[${indices.get(id)}].derivedSymbolData[${index}].${field}`,
                path: copy(entry.guidPath.guids),
                value: diagnosticValue(entry[field])
              })
            } catch {
              /* Inactive cache records are not this occurrence's basis. */
            }
          }
        }
      }
      return {
        sourceId: target.sourceId,
        mainComponentId: target.mainComponentId,
        field,
        layoutScale: target.layoutScale ?? 1,
        ...(variableField
          ? {
              variableBindingScale:
                target.variableBindingScales?.[
                  runtime.variableBindings.VARIABLE_BINDING_FIELDS_INVERSE[variableField]
                ] ?? 1
            }
          : {}),
        effective: diagnosticValue(target.properties[field]),
        layout: layout(target.properties),
        sourceRecords,
        propertyClaims,
        derivedRecords,
        ancestors: chain.map((ancestor) => ({
          sourceId: ancestor.sourceId,
          mainComponentId: ancestor.mainComponentId,
          size: diagnosticValue(ancestor.properties.size),
          layout: layout(ancestor.properties)
        })),
        children: target.children.map((child) => ({
          sourceId: child.sourceId,
          size: diagnosticValue(child.properties.size),
          layout: layout(child.properties)
        })),
        basisPolicy:
          'Source/component declarations, active property claims and matching saved cache records are evidence, not interchangeable values. Installed interpretation applies declaration-space scaling and placed constraints before saved derived bounds. A mismatch does not establish cache corruption or that a scalar binding wins: aspect locks, HUG, text measurement and width/height override precedence require independent layout evaluation, which this occurrence interpreter does not perform.'
      }
    }
    const placed = new Map()
    const fields = (n) => placed.get(n) ?? n.properties
    function validateGeometryBindings(occurrence, chain, path) {
      const props = fields(occurrence)
      for (const binding of runtime.variableBindings.variableConsumptionEntries(props)) {
        if (!geometryVariables.has(binding.variableField)) continue
        // The installed map merger preserves field-only entries specifically as
        // unbind tombstones (including modern entries that clear legacy aliases).
        if (!has(binding, 'variableData')) continue
        const geometryField = ['WIDTH', 'HEIGHT'].includes(binding.variableField)
          ? 'size'
          : binding.variableField.startsWith('MIN_')
            ? 'minSize'
            : binding.variableField.startsWith('MAX_')
              ? 'maxSize'
              : 'transform'
        let literal
        try {
          literal = resolveNumericVariable(
            binding.variableData,
            modeRecords([...chain, occurrence])
          )
        } catch (error) {
          issue(owner, path, 'unresolved-active-geometry-variable', {
            variableField: binding.variableField,
            detail: error.message,
            binding: diagnosticValue(binding),
            provenance: geometryProvenance(occurrence, chain, geometryField, binding.variableField)
          })
          continue
        }
        const field =
          runtime.variableBindings.VARIABLE_BINDING_FIELDS_INVERSE[binding.variableField]
        const expected = literal * (occurrence.variableBindingScales?.[field] ?? 1)
        let actual
        if (binding.variableField === 'WIDTH') actual = props.size?.x
        else if (binding.variableField === 'HEIGHT') actual = props.size?.y
        else if (binding.variableField === 'X_POSITION') actual = props.transform?.m02
        else if (binding.variableField === 'Y_POSITION') actual = props.transform?.m12
        else if (binding.variableField === 'MIN_WIDTH') actual = props.minSize?.value?.x
        else if (binding.variableField === 'MIN_HEIGHT') actual = props.minSize?.value?.y
        else if (binding.variableField === 'MAX_WIDTH') actual = props.maxSize?.value?.x
        else if (binding.variableField === 'MAX_HEIGHT') actual = props.maxSize?.value?.y
        else if (binding.variableField === 'ROTATION' && props.transform) {
          const matrix = props.transform,
            reflected = matrix.m00 * matrix.m11 - matrix.m01 * matrix.m10 < 0
          actual = Math.atan2(matrix.m10, reflected ? matrix.m11 : matrix.m00) * (180 / Math.PI)
        } else {
          issue(owner, path, 'unsupported-resolved-geometry-variable-field', {
            variableField: binding.variableField
          })
          continue
        }
        if (
          !Number.isFinite(expected) ||
          !Number.isFinite(actual) ||
          Math.fround(actual) !== Math.fround(expected)
        )
          issue(owner, path, 'literal-geometry-binding-disagrees-with-effective-size', {
            variableField: binding.variableField,
            expected,
            evaluated: diagnosticValue(actual),
            expectedFloat32: diagnosticValue(Math.fround(expected)),
            evaluatedFloat32: diagnosticValue(Math.fround(actual)),
            binding: diagnosticValue(binding),
            provenance: geometryProvenance(occurrence, chain, geometryField, binding.variableField)
          })
      }
    }
    validateGeometryBindings(root, [], [])
    if (node.derivedSymbolData !== undefined && !Array.isArray(node.derivedSymbolData)) {
      issue(owner, [], 'invalid-existing-cache-container')
      continue
    }
    const existing = node.derivedSymbolData ?? [],
      targets = new Map(),
      rows = []
    function visit(current, prefix, ancestors) {
      for (const child of current.children) {
        // Native templates retain source GUIDs, not Figma overrideKey aliases.
        const segment = guid(child.sourceId),
          path = [...prefix, segment]
        try {
          if (resolveOccurrencePath(root, path) !== child) {
            issue(owner, path, 'emitted-path-resolves-to-different-occurrence')
            continue
          }
        } catch (error) {
          issue(owner, path, 'unresolvable-emitted-occurrence-path', { detail: error.message })
          continue
        }
        rows.push({ occurrence: child, path, ancestors })
        visit(child, child.mainComponentId !== null ? path : prefix, [...ancestors, child])
      }
    }
    visit(root, [], [root])
    function validateContextualSwap(current, chain, path) {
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
      const enclosing = [...chain]
        .reverse()
        .find((ancestor) => (ancestor.mainComponentId ?? ancestor.sourceId) === key(master.guid))
      const assignments = enclosing?.properties.componentPropAssignments ?? []
      let context = slotContext.createSwapContext(
        master,
        { componentPropAssignments: assignments },
        byId
      )
      // The interpreter concatenates assignment groups inner-first. Only recover
      // boundaries if the *whole* sequence matches the original addressed groups.
      if (enclosing && context.invalid.size) {
        const base = byId.get(enclosing.sourceId),
          overlays = []
        for (const ancestor of chain.slice(0, chain.indexOf(enclosing)).reverse()) {
          const group = []
          for (const layer of byId.get(ancestor.sourceId)?.symbolData?.symbolOverrides ?? []) {
            if (!layer.componentPropAssignments?.length || !layer.guidPath?.guids?.length) continue
            try {
              if (resolveOccurrencePath(ancestor, layer.guidPath.guids) === enclosing)
                group.push(...layer.componentPropAssignments)
            } catch {
              /* Not an assignment to this placed instance. */
            }
          }
          if (group.length) overlays.push(group)
        }
        if (
          overlays.length &&
          isDeepStrictEqual(
            [...(base.componentPropAssignments ?? []), ...overlays.flat()],
            assignments
          )
        ) {
          context = slotContext.createSwapContext(master, base, byId, overlays)
        }
      }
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
            /* An inactive layer is not an active swap decision. */
          }
        }
      }
      const selected = slotContext.selectContextualSwap(raw, context, explicit)
      if (!selected.guid) issue(owner, path, selected.reason ?? 'unresolved-contextual-swap')
      else if (key(selected.guid) !== key(current.properties.symbolData?.symbolID))
        issue(owner, path, 'source-evaluator-contextual-swap-disagreement', {
          expectedComponent: key(selected.guid),
          evaluatedComponent: key(current.properties.symbolData?.symbolID)
        })
    }
    validateContextualSwap(root, [], [])
    for (const row of rows) validateContextualSwap(row.occurrence, row.ancestors, row.path)
    for (const [index, entry] of existing.entries()) {
      const path = entry.guidPath?.guids
      if (!Array.isArray(path) || !path.length) continue
      try {
        const target = resolveOccurrencePath(root, path)
        if (target !== root) targets.set(target, { entry, index })
      } catch {
        /* Existing inactive/stale records are retained and classified by evaluation. */
      }
    }
    function savedSize(target, chain) {
      if (targets.get(target)?.entry.size) return true
      for (const ancestor of chain) {
        for (const id of new Set([ancestor.sourceId, ancestor.mainComponentId].filter(Boolean))) {
          for (const entry of byId.get(id)?.derivedSymbolData ?? []) {
            if (!entry.size || !entry.guidPath?.guids?.length) continue
            try {
              if (resolveOccurrencePath(ancestor, entry.guidPath.guids) === target) return true
            } catch {
              /* Inactive caches do not prove active child geometry. */
            }
          }
        }
      }
      return false
    }
    const options = (ancestors) => ({
      byId,
      fields,
      computeLayout,
      bindings: runtime.variableBindings.variableConsumptionEntries,
      resolve: (data) => resolveNumericVariable(data, modeRecords(ancestors)),
      saved: (child) => placed.has(child) || savedSize(child, ancestors)
    })
    for (const { occurrence: current, ancestors: chain, path } of rows) {
      if (
        !contents.has(current.mainComponentId) ||
        !current.bindingClaims.some((c) => c.field === 'symbolData' && c.origin === 'assignment')
      )
        continue
      const raw = byId.get(current.sourceId)
      if (
        helpers.get(key(raw?.symbolData?.symbolID)) !== current.sourceId ||
        savedSize(current, chain)
      )
        continue
      const box = selectedBox(current, chain, {
        raw,
        master: byId.get(current.mainComponentId),
        originalChild: byId.get(current.children[0]?.sourceId),
        resolvePath: resolveOccurrencePath,
        options
      })
      if (!box) continue
      placed.set(current, box.candidate)
      report.proofs.push({
        owner,
        path: pathKey(path),
        child: current.sourceId,
        kind: 'selected-content-box',
        ...box.evidence
      })
    }
    const checked = new Map()
    function proof(parent, chain) {
      if (!checked.has(parent)) {
        const ancestors = [...chain, parent]
        const result = flowWitness(parent, options(ancestors))
        checked.set(parent, result)
      }
      return checked.get(parent)
    }
    const retainOnly = new Set()
    function dormantDelta(parent, child, chain, witness) {
      if (
        witness.error !== 'sibling-moved' ||
        parent.children.length !== 1 ||
        parent.properties.visible !== false ||
        !parent.bindingClaims.some((c) => c.field === 'visible' && c.origin === 'assignment')
      )
        return false
      const outer = targets.get(child)?.entry,
        raw = byId.get(child.sourceId),
        instance = byId.get(parent.sourceId)
      if (
        !outer?.transform ||
        Object.keys(outer).some((k) => k !== 'guidPath' && k !== 'transform') ||
        !isDeepStrictEqual(outer.transform, raw?.transform) ||
        !isDeepStrictEqual(outer.transform, child.properties.transform) ||
        !isDeepStrictEqual(raw.size, child.properties.size) ||
        key(instance?.symbolData?.symbolID) !== parent.mainComponentId
      )
        return false
      const local = (instance.derivedSymbolData ?? []).filter((entry) => {
        if (!entry.transform || !entry.guidPath?.guids?.length) return false
        try {
          return resolveOccurrencePath(parent, entry.guidPath.guids) === child
        } catch {
          return false
        }
      })
      if (local.length !== 1) return false
      // Verify the inner instance's own placement separately. Keep the hidden
      // outer delta exactly as supplied, not a certificate for a later reveal.
      const shown = flowWitness(parent, {
        ...options([...chain, parent]),
        fields: (n) =>
          n === child
            ? { ...n.properties, transform: local[0].transform }
            : { ...n.properties, visible: true }
      })
      if (shown.active?.length !== 1 || !isDeepStrictEqual(shown.active[0].solved, witness.solved))
        return false
      retainOnly.add(child)
      report.limitations.push({
        owner,
        path: copy(outer.guidPath.guids),
        classification: 'hidden-existing-placement',
        inner: shown.active[0].solved,
        retained: witness.placed,
        reason:
          'Existing transform in an explicitly hidden instance differs from its inner layout. Not completed; recheck after reveal.'
      })
      return true
    }
    function checkFlow(parent, chain, path) {
      const p = fields(parent)
      if (!p.stackMode || p.stackMode === 'NONE' || parent.mainComponentId === null) return
      const master = byId.get(parent.mainComponentId),
        scale = parent.layoutScale ?? 1
      if (
        !master?.size ||
        !p.size ||
        (master.size.x * scale === p.size.x && master.size.y * scale === p.size.y)
      )
        return
      for (const child of parent.children) {
        if (
          child.properties.stackPositioning === 'ABSOLUTE' ||
          savedSize(child, [...chain, parent])
        )
          continue
        const witness = proof(parent, chain)
        if (witness.error) {
          if (dormantDelta(parent, child, chain, witness)) continue
          issue(owner, path, 'uncached-auto-layout-reflow', { child: child.sourceId, witness })
        } else
          report.proofs.push({
            owner,
            path: pathKey(path),
            child: child.sourceId,
            kind: 'verified-linear-flow',
            ...witness
          })
      }
    }
    checkFlow(root, [], [])
    let added = 0,
      filled = 0
    for (const { occurrence, path, ancestors: chain } of rows) {
      const props = fields(occurrence),
        cached = targets.get(occurrence),
        values = {}
      const raw = byId.get(occurrence.sourceId)
      const forwardedRef = forwarded.find((ref) => ref.targetId === occurrence.sourceId)
      let effectiveVisible = props.visible ?? forwardedRef?.value ?? true
      if (forwardedRef)
        for (const ancestor of [...chain].reverse()) {
          if (!forwardedRef.scopeIds.includes(ancestor.mainComponentId ?? ancestor.sourceId))
            continue
          for (const assignment of ancestor.properties.componentPropAssignments ?? []) {
            if (!forwardedRef.definitionIds.includes(key(assignment.defID)) || assignment.isDeleted)
              continue
            const value = assignment.value?.boolValue ?? assignment.varValue?.value?.boolValue
            if (typeof value !== 'boolean')
              issue(owner, path, 'unresolved-forwarded-bool-assignment')
            else effectiveVisible = value
          }
        }
      const savedVisible = raw?.visible ?? true
      if (
        effectiveVisible !== savedVisible &&
        chain.some(
          (parent) => parent.properties.stackMode && parent.properties.stackMode !== 'NONE'
        ) &&
        props.stackPositioning !== 'ABSOLUTE'
      ) {
        const assignedHidden =
          !forwardedRef &&
          props.visible === false &&
          occurrence.bindingClaims.some(
            (claim) => claim.field === 'visible' && claim.origin === 'assignment'
          )
        const witness = assignedHidden
          ? proof(chain.at(-1), chain.slice(0, -1))
          : { error: 'unproven-visibility' }
        if (witness.error) {
          issue(owner, path, 'forwarded-visibility-changes-live-auto-layout', { witness })
          continue
        }
        report.proofs.push({
          owner,
          path: pathKey(path),
          child: occurrence.sourceId,
          kind: 'assigned-hidden-out-of-flow',
          ...witness
        })
      }
      if (!has(props, 'size') && leafTypes.has(props.type)) {
        issue(owner, path, 'missing-effective-leaf-size')
        continue
      }
      for (const [field, fields] of [
        ['size', ['x', 'y']],
        ['transform', matrixFields]
      ]) {
        if (!has(props, field) || props[field] === undefined) continue
        const value = floatRecord(props[field], fields, owner, path, field, () =>
          geometryProvenance(occurrence, chain, field)
        )
        if (value) values[field] = value
      }
      validateGeometryBindings(occurrence, chain, path)
      checkFlow(occurrence, chain, path)
      if (retainOnly.has(occurrence)) continue
      if (cached) {
        for (const [field, value] of Object.entries(values))
          if (!has(cached.entry, field)) {
            operations.push(() => {
              cached.entry[field] = value
            })
            report.changes.push({
              kind: 'fill-existing-cache-geometry',
              owner,
              path: copy(cached.entry.guidPath.guids),
              fieldPath: `Message.nodeChanges[${indices.get(owner)}].derivedSymbolData[${cached.index}].${field}`,
              field
            })
            filled++
          }
      } else if (Object.keys(values).length) {
        const entry = { guidPath: { guids: copy(path) }, ...values }
        operations.push(() => {
          if (!node.derivedSymbolData) node.derivedSymbolData = []
          node.derivedSymbolData.push(entry)
        })
        report.changes.push({
          kind: 'add-effective-occurrence-cache',
          owner,
          path: copy(path),
          fields: Object.keys(values)
        })
        added++
      }
    }
    report.helpers.push({
      owner,
      kind: helpers.has(owner) ? 'generated-slot-helper' : 'affected-source-instance',
      added,
      filled,
      existingEntries: existing.length
    })
  }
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
