import { compact } from 'es-toolkit'

import {
  createSwapContext,
  selectContextualSwap,
  selectContextualSlotContent
} from './fig-slot-context.mjs'
import { isGuid, isSlotSentinel as sentinel, slotGuidKey as key } from './fig-slot-guid.mjs'

const has = Object.hasOwn
const copyGuid = (value) => ({ sessionID: value.sessionID, localID: value.localID })
const slotVariable = (value) =>
  value?.dataType === 'SLOT_CONTENT_ID' || value?.resolvedDataType === 'SLOT_CONTENT_ID'
const clone = (value) => structuredClone(value)

// Plan against the original tree. In particular, paths must be resolved before
// moving default children or turning their ancestor frames into instances.
function lowerSlotContent(message, verifiedInactive = {}) {
  const changes = [],
    skipped = [],
    mappings = [],
    errors = [],
    operations = [],
    conditionalCachePaths = [],
    inactiveCacheProofs = []
  const inactiveByPath = new Map(
    (verifiedInactive.proofs || []).map((proof) => [proof.fieldPath, proof])
  )
  const limitations = [
    'Slot insertion constraints (stretch/min/max/preferred-only) have no native instance-swap authoring equivalent; slotPropConfig remains in canonical input and this report, not the native schema, and is not enforced natively.',
    'Shared/inherited sentinel defaults become native no-swap GUID 0:0, never an arbitrary variant choice; each slot instance retains its own generated default master.'
  ]
  const report = () => ({
    policy:
      'Lower literal local SLOT_CONTENT_ID bindings to editable component instance swaps, preserving content GUIDs and resolving slot-dependent contextual aliases to real source template GUIDs across generated helpers. Before/after paths retain original locators in this report. Unsupported shapes fail before mutation.',
    changedValues: changes.length,
    changes,
    skippedValues: skipped.length,
    skipped,
    mappings,
    limitations,
    conditionalCachePaths,
    inactiveCacheProofs,
    inactiveCacheEvaluator: inactiveCacheProofs.length ? verifiedInactive.sourceEvaluator : null
  })
  if (!Array.isArray(message?.nodeChanges)) return report()
  const nodes = message.nodeChanges
  const byGuid = new Map(),
    children = new Map(),
    used = new Set()
  const definitions = [],
    assignments = [],
    refs = [],
    pathRecords = []
  function issue(reason, path, details = {}) {
    errors.push({ reason, fieldPath: path, ...details })
  }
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
    for (const [field, collection] of [
      ['componentPropDefs', definitions],
      ['componentPropAssignments', assignments],
      ['componentPropRefs', refs]
    ]) {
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
    if (parent) {
      if (!children.has(parent)) children.set(parent, [])
      children.get(parent).push(node)
    }
    walk(node, `Message.nodeChanges[${index}]`, node)
  }
  // GUID-shaped metadata outside nodeChanges also participates in allocation.
  for (const [field, value] of Object.entries(message))
    if (field !== 'nodeChanges') walk(value, `Message.${field}`, null)
  const refsByOwner = new Map()
  for (const entry of refs) {
    if (!refsByOwner.has(entry.owner)) refsByOwner.set(entry.owner, [])
    refsByOwner.get(entry.owner).push(entry)
  }
  const defsById = new Map()
  for (const entry of definitions) {
    const id = key(entry.record.id)
    if (!defsById.has(id)) defsById.set(id, [])
    defsById.get(id).push(entry)
  }
  const slotIds = new Set()
  for (const { record } of definitions)
    if (record.type === 'SLOT' || slotVariable(record.varValue)) slotIds.add(key(record.id))
  for (const { record } of assignments)
    if (slotVariable(record.varValue)) slotIds.add(key(record.defID))
  const slotRefs = refs.filter((entry) => entry.record.componentPropNodeField === 'SLOT_CONTENT_ID')
  for (const { record } of slotRefs) slotIds.add(key(record.defID))
  if (!slotIds.size && !slotRefs.length) return report()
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
  if (slotIds.has(null)) issue('invalid-slot-property-guid', 'Message')
  for (const id of slotIds)
    if (!defsById.has(id)) issue('missing-slot-property-definition', 'Message', { defID: id })
  let local = 1,
    session = 1
  function allocate() {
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
  function stage(kind, path, apply, details = {}) {
    changes.push({ kind, fieldPath: path, ...details })
    operations.push(apply)
  }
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
    const id = key(record.defID)
    if (!byDef.has(id)) byDef.set(id, [])
    byDef.get(id).push(binding)
    const seen = new Set()
    function checkDescendants(node) {
      const id = key(node.guid)
      if (seen.has(id)) {
        issue('cyclic-default-subtree', path)
        return
      }
      seen.add(id)
      for (const alias of aliases(node)) pathSensitiveAliases.add(alias)
      if (refsByOwner.has(node)) binding.descendantsWithRefs.push(node)
      for (const child of children.get(id) || []) checkDescendants(child)
    }
    binding.children.forEach(checkDescendants)
  }
  // A NodeChange in SymbolData.symbolOverrides can carry componentPropRefs.
  // Keep the reference in the original outer scope, but address its target
  // inside the generated private master. Never copy the current BOOL value.
  function ancestry(node) {
    const result = [],
      seen = new Set([key(node.guid)])
    let parent = byGuid.get(key(node.parentIndex?.guid))
    while (parent) {
      const id = key(parent.guid)
      if (seen.has(id)) return null
      seen.add(id)
      result.push(parent)
      parent = byGuid.get(key(parent.parentIndex?.guid))
    }
    return result
  }
  function propertyContexts(ancestors) {
    const start = ancestors.findIndex(
      (node) => node.type === 'SYMBOL' || node.isStateGroup === true
    )
    if (start === -1) return []
    const contexts = [ancestors[start]]
    for (const node of ancestors.slice(start + 1)) {
      if (node.type === 'SYMBOL' || node.type === 'CANVAS') break
      if (node.isStateGroup === true) contexts.push(node)
    }
    return contexts
  }
  function literalBooleanDefinition(reference, contexts) {
    const seen = new Set()
    let id = key(reference.defID),
      hasType = false,
      hasValue = false
    while (id) {
      if (seen.has(id)) return false
      seen.add(id)
      const definitionId = id
      const candidates = contexts.flatMap((context) =>
        (context.componentPropDefs || []).filter(
          (def) => def.isDeleted !== true && key(def.id) === definitionId
        )
      )
      if (candidates.length !== 1) return false
      const found = candidates[0]
      if (!found || found.isDeleted || (found.type !== undefined && found.type !== 'BOOL'))
        return false
      if (found.type === 'BOOL') hasType = true
      const initial = found.initialValue,
        variable = found.varValue
      if (initial !== undefined) {
        if (
          !initial ||
          typeof initial !== 'object' ||
          Array.isArray(initial) ||
          Object.keys(initial).some((field) => field !== 'boolValue')
        )
          return false
        if (has(initial, 'boolValue')) {
          if (typeof initial.boolValue !== 'boolean') return false
          hasValue = true
        }
      }
      if (variable !== undefined) {
        if (
          !variable ||
          variable.dataType !== 'BOOLEAN' ||
          (variable.resolvedDataType !== undefined && variable.resolvedDataType !== 'BOOLEAN')
        )
          return false
        const value = variable.value
        if (
          !value ||
          typeof value.boolValue !== 'boolean' ||
          Object.keys(value).some((field) => field !== 'boolValue')
        )
          return false
        if (has(initial || {}, 'boolValue') && initial.boolValue !== value.boolValue) return false
        hasValue = true
      }
      if (!has(found, 'parentPropDefId')) return hasType && hasValue
      id = key(found.parentPropDefId)
    }
    return false
  }
  for (const binding of bindings.values()) {
    const outerAncestors = ancestry(binding.owner)
    for (const node of binding.descendantsWithRefs) {
      const entries = refsByOwner.get(node),
        ancestors = ancestry(node)
      const reject = (forwardingReason) =>
        issue('default-descendant-property-reference-needs-forwarding', binding.path, {
          descendant: key(node.guid),
          forwardingReason
        })
      if (!outerAncestors || !ancestors) {
        reject('cyclic-component-context')
        continue
      }
      const boundary = ancestors.indexOf(binding.owner)
      if (boundary === -1) {
        reject('missing-slot-ancestor')
        continue
      }
      // A real component inside the moved tree retains its own property scope.
      // An INSTANCE is not such a boundary: its own refs bind in its parent.
      if (
        ancestors
          .slice(0, boundary)
          .some((parent) => parent.type === 'SYMBOL' || parent.isStateGroup === true)
      )
        continue
      if (
        node.type === 'SYMBOL' ||
        node.isStateGroup === true ||
        outerAncestors.some((parent) => bindings.has(key(parent.guid))) ||
        ancestors
          .slice(0, boundary)
          .some((parent) => bindings.has(key(parent.guid)) || parent.type === 'INSTANCE')
      ) {
        reject('unsupported-nested-forwarding-boundary')
        continue
      }
      const contexts = propertyContexts(ancestors)
      if (
        entries.length !== 1 ||
        entries[0].container !== node ||
        entries[0].record.componentPropNodeField !== 'VISIBLE' ||
        Object.keys(entries[0].record).some(
          (field) =>
            !['defID', 'componentPropNodeField', 'zombieFallbackName', 'isDeleted'].includes(field)
        ) ||
        (has(entries[0].record, 'zombieFallbackName') &&
          typeof entries[0].record.zombieFallbackName !== 'string') ||
        (has(entries[0].record, 'isDeleted') && entries[0].record.isDeleted !== false) ||
        !literalBooleanDefinition(entries[0].record, contexts)
      ) {
        reject('unsupported-or-unresolved-visible-bool-reference')
        continue
      }
      const alias =
        !sentinel(node.overrideKey) && isGuid(node.overrideKey) ? node.overrideKey : node.guid
      const targets = resolve(binding.owner, key(alias))
      if (targets.length !== 1 || targets[0].node !== node) {
        reject('ambiguous-or-unreachable-descendant-alias')
        continue
      }
      const forwarded = {
        guidPath: { guids: [copyGuid(node.guid)] },
        componentPropRefs: [clone(entries[0].record)]
      }
      binding.forwardedOverrides.push(forwarded)
      stage(
        'forward-slot-descendant-property-reference',
        entries[0].path,
        () => {
          const deleted = node.componentPropRefs.filter((ref) => ref.isDeleted === true)
          if (deleted.length) node.componentPropRefs = deleted
          else delete node.componentPropRefs
        },
        {
          slotGuid: copyGuid(binding.owner.guid),
          descendantGuid: copyGuid(node.guid),
          defID: clone(entries[0].record.defID),
          guidPath: clone(forwarded.guidPath.guids),
          componentPropNodeField: 'VISIBLE'
        }
      )
    }
  }
  const noSwap = { sessionID: 0, localID: 0 }
  function defaultFor(id, owner) {
    const root = owner?.type === 'INSTANCE' ? byGuid.get(key(owner.symbolData?.symbolID)) : owner
    const list = (byDef.get(id) || []).filter((binding) => {
      const seen = new Set()
      let node = binding.owner
      while (node && !seen.has(key(node.guid))) {
        if (node === root) return true
        seen.add(key(node.guid))
        node = byGuid.get(key(node.parentIndex?.guid))
      }
      return false
    })
    if (root?.isStateGroup) return list.length ? noSwap : null
    if (list.length > 1 && !root?.isStateGroup)
      issue('multiple-default-slots-in-one-component', 'Message', {
        defID: id,
        owner: key(root?.guid)
      })
    if (list.length === 1) return list[0].defaultGuid
    return list.length ? noSwap : null
  }
  function readLiteral(record, fieldPath, allowAbsent) {
    const variable = record.varValue
    if (!variable) {
      const legacy = allowAbsent ? record.initialValue : record.value
      if (isGuid(legacy?.guidValue)) {
        if (key(legacy.guidValue) === '0:0') {
          issue('unsupported-zero-slot-literal', fieldPath)
          return undefined
        }
        return legacy.guidValue
      }
      if (allowAbsent) return null
      issue('slot-assignment-without-literal', fieldPath)
      return undefined
    }
    if (
      variable.dataType !== 'SLOT_CONTENT_ID' ||
      (variable.resolvedDataType !== undefined && variable.resolvedDataType !== 'SLOT_CONTENT_ID')
    ) {
      issue('dynamic-or-conflicting-slot-value', fieldPath)
      return undefined
    }
    const value = variable.value,
      literal = value?.slotContentIdValue
    if (
      !literal ||
      !isGuid(literal.guid) ||
      has(literal, 'assetRef') ||
      has(value, 'alias') ||
      has(value, 'expression')
    ) {
      issue('external-or-invalid-slot-literal', fieldPath)
      return undefined
    }
    if (key(literal.guid) === '0:0') {
      issue('unsupported-zero-slot-literal', fieldPath)
      return undefined
    }
    return literal.guid
  }
  const promoted = new Set()
  function contentTarget(guid, path) {
    const id = key(guid),
      node = byGuid.get(id)
    if (!node || node.type !== 'FRAME' || node.isSlotContent !== true || bindings.has(id)) {
      issue('slot-content-is-not-a-local-content-frame', path, { guid: id })
      return
    }
    if (!promoted.has(id)) {
      promoted.add(id)
      stage(
        'promote-slot-content',
        path,
        () => {
          node.type = 'SYMBOL'
          delete node.isSlotContent
        },
        { sourceGuid: copyGuid(guid), componentGuid: copyGuid(guid) }
      )
      mappings.push({ kind: 'content', sourceGuid: copyGuid(guid), componentGuid: copyGuid(guid) })
    }
  }
  function symbolVariable(variable, guid) {
    const value = { ...variable?.value }
    delete value.slotContentIdValue
    value.symbolIdValue = { guid: copyGuid(guid) }
    return { ...variable, dataType: 'SYMBOL_ID', resolvedDataType: 'SYMBOL_ID', value }
  }
  for (const entry of definitions) {
    const { record, path } = entry,
      id = key(record.id)
    if (!slotIds.has(id)) continue
    if (record.type !== undefined && record.type !== 'SLOT')
      issue('conflicting-slot-definition-type', path, { type: record.type })
    const literal = readLiteral(record, path, true),
      concrete = defaultFor(id, entry.owner)
    if (literal === undefined) continue
    const target = literal && !sentinel(literal) ? literal : concrete || (literal ? noSwap : null)
    if (target && key(target) !== key(noSwap) && key(target) !== key(concrete))
      contentTarget(target, path)
    if (
      record.initialValue !== undefined &&
      (!record.initialValue ||
        typeof record.initialValue !== 'object' ||
        Array.isArray(record.initialValue))
    )
      issue('invalid-slot-default-container', path)
    if (
      record.initialValue?.guidValue &&
      literal &&
      key(record.initialValue.guidValue) !== key(literal)
    )
      issue('conflicting-slot-default-values', path)
    stage(
      'lower-slot-definition',
      path,
      () => {
        record.type = 'INSTANCE_SWAP'
        if (target) record.varValue = symbolVariable(record.varValue, target)
        // A shared parent sentinel must not pick any variant's contents.
        if (target) record.initialValue = { ...record.initialValue, guidValue: copyGuid(target) }
      },
      {
        defID: clone(record.id),
        sourceDefaultGuid: literal ? copyGuid(literal) : null,
        defaultGuid: target ? copyGuid(target) : null,
        sharedDefaultUsesBaseMaster: key(target) === key(noSwap),
        sourceSlotPropConfig: record.slotPropConfig ? clone(record.slotPropConfig) : null
      }
    )
  }
  for (const { record, path, owner } of assignments) {
    const id = key(record.defID)
    if (!slotIds.has(id)) continue
    const literal = readLiteral(record, path, false)
    if (!literal) continue
    const target = sentinel(literal) ? defaultFor(id, owner) || noSwap : literal
    if (!sentinel(literal) && key(target) !== key(noSwap)) contentTarget(target, path)
    if (
      record.value !== undefined &&
      (!record.value || typeof record.value !== 'object' || Array.isArray(record.value))
    )
      issue('invalid-slot-assignment-container', path)
    if (record.value?.guidValue && key(record.value.guidValue) !== key(literal))
      issue('conflicting-slot-assignment-values', path)
    stage(
      'lower-slot-assignment',
      path,
      () => {
        record.varValue = symbolVariable(record.varValue, target)
        record.value = { ...record.value, guidValue: copyGuid(target) }
      },
      {
        defID: clone(record.defID),
        contentGuid: copyGuid(target),
        defaultSelection: sentinel(literal)
      }
    )
  }
  // Resolve only within one component context. Override keys are aliases, not
  // globally unique node IDs; the all-ones sentinel is never a usable alias.
  function aliases(node) {
    return compact([key(node.guid), sentinel(node.overrideKey) ? null : key(node.overrideKey)])
  }
  function resolve(root, id, context) {
    const found = []
    function descend(node, ancestors, seen, expandAssigned = false, assignedSlots = []) {
      if (seen.has(key(node.guid))) {
        issue('cyclic-node-parentage', 'Message', { guid: key(node.guid) })
        return
      }
      const nextSeen = new Set(seen)
      nextSeen.add(key(node.guid))
      if (
        (!expandAssigned && aliases(node).includes(id)) ||
        (assignedSlots.length && key(node.guid) === id)
      )
        found.push({ node, ancestors, assignedSlots })
      if (node.type === 'INSTANCE') return
      let childRoot = node,
        childSlots = assignedSlots
      if (expandAssigned && bindings.has(key(node.guid))) {
        const selected = key(selectContextualSlotContent(node, context))
        if (promoted.has(selected)) {
          childRoot = byGuid.get(selected)
          childSlots = [...assignedSlots, { slot: node, content: childRoot }]
          if (nextSeen.has(selected)) {
            issue('cyclic-node-parentage', 'Message', { guid: selected })
            return
          }
          nextSeen.add(selected)
        }
      }
      for (const child of children.get(key(childRoot.guid)) || [])
        descend(child, [...ancestors, node], nextSeen, expandAssigned, childSlots)
    }
    descend(root, [], new Set())
    // Figma's source occurrence path addresses the inserted children directly;
    // Pixso needs the generated slot instance boundary. Prove the assigned
    // frame with the actual enclosing property context, and match exact GUIDs.
    if (!found.length && context) descend(root, [], new Set(), true)
    return found
  }
  // Only unchanged suffixes whose aliases cannot name moved/default-content
  // records are demonstrably unaffected by this lowering.
  const pendingContent = [...promoted].map((id) => byGuid.get(id)),
    seenContent = new Set()
  while (pendingContent.length) {
    const node = pendingContent.pop(),
      id = key(node.guid)
    if (seenContent.has(id)) continue
    seenContent.add(id)
    for (const alias of aliases(node)) pathSensitiveAliases.add(alias)
    for (const child of children.get(id) || []) pendingContent.push(child)
  }
  const rootContexts = new WeakMap()
  // A cache may retain a path for an inactive sibling variant. Exact source
  // GUIDs take precedence; an alias is usable only if unique inside the same
  // explicit component set. Never change the active selected component.
  function conditionalVariant(root, guid, component) {
    if (root !== component.master || root.type !== 'SYMBOL' || component.branched) return null
    const set = byGuid.get(key(root.parentIndex?.guid))
    if (set?.type !== 'FRAME' || set.isStateGroup !== true) return null
    const exact = byGuid.get(key(guid))
    if (!exact) {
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
  const resolvedPaths = []
  for (const entry of pathRecords) {
    const { record, owner, path, cache } = entry,
      original = record.guidPath.guids
    let root = byGuid.get(key(owner?.symbolData?.symbolID))
    if (!root || !Array.isArray(original)) continue
    const rewritten = [],
      prefix = []
    let slotSensitive = aliases(owner).some((alias) => pathSensitiveAliases.has(alias))
    const layers = [
      {
        records: owner.symbolData.symbolOverrides || [],
        start: 0,
        rootAliases: new Set(aliases(root))
      }
    ]
    let context = rootContexts.get(owner)
    if (!context) {
      context = createSwapContext(root, owner, byGuid)
      rootContexts.set(owner, context)
    }
    let component = { master: root, instance: owner, overlays: [], branched: false, entryPrefix: 0 }
    const branchProofs = []
    let unresolved = false,
      boundary
    for (const guid of original) {
      let found = resolve(root, key(guid), context)
      if (
        !found.length &&
        cache &&
        prefix.length === component.entryPrefix &&
        !component.branched &&
        component.overlays.length
      ) {
        // A cached path may be from the nested instance's own literal slot
        // assignment, replaced by an outer authored assignment. Keep that
        // conditional path, but never reinterpret authored overrides this way.
        const previousContext = createSwapContext(root, component.instance, byGuid)
        const previous = resolve(root, key(guid), previousContext)
        if (previous.length === 1 && previous[0].assignedSlots.length === 1) {
          const { slot, content } = previous[0].assignedSlots[0]
          const activeContent = key(selectContextualSlotContent(slot, context))
          if (promoted.has(activeContent) && activeContent !== key(content.guid)) {
            branchProofs.push({
              kind: 'overridden-slot-content',
              slotGuid: copyGuid(slot.guid),
              activeContent: copyGuid(byGuid.get(activeContent).guid),
              cacheContent: copyGuid(content.guid),
              boundaryInstance: copyGuid(component.instance.guid),
              pathIndex: prefix.length,
              exactGuid: copyGuid(guid)
            })
            found = previous
            context = previousContext
            component = { ...component, branched: true }
          }
        }
      }
      if (
        !found.length &&
        cache &&
        prefix.length === component.entryPrefix &&
        !component.branched
      ) {
        const previous = []
        for (const candidate of component.previousComponents || []) {
          const master = byGuid.get(key(candidate.guid))
          if (!master || master === root || master.type !== 'SYMBOL') continue
          for (const match of resolve(master, key(guid)))
            previous.push({ master, candidate, match })
        }
        if (previous.length === 1) {
          const { master, candidate, match } = previous[0]
          branchProofs.push({
            kind: 'superseded-component',
            activeComponent: copyGuid(root.guid),
            cacheComponent: copyGuid(master.guid),
            selectionEvidence: candidate.reason,
            boundaryInstance: copyGuid(component.instance.guid),
            pathIndex: prefix.length,
            exactGuid: copyGuid(match.node.guid)
          })
          root = master
          for (const alias of aliases(root)) layers[layers.length - 1].rootAliases.add(alias)
          context = createSwapContext(root, component.instance, byGuid, component.overlays)
          component = { ...component, branched: true }
          found = [match]
        }
      }
      if (!found.length && cache && prefix.length === component.entryPrefix) {
        const branch = conditionalVariant(root, guid, component)
        if (branch) {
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
          branchProofs.push(proof)
          root = branch.alternate
          for (const alias of aliases(root)) layers[layers.length - 1].rootAliases.add(alias)
          context = createSwapContext(root, component.instance, byGuid, component.overlays)
          component = { ...component, branched: true }
          found = branch.found
        }
      }
      if (found.length !== 1) {
        if (found.length > 1) issue('ambiguous-override-path', path, { guid: key(guid) })
        boundary = {
          step: prefix.length,
          traversalRoot: key(root.guid),
          requestedGuid: key(guid),
          candidates: found.length
        }
        unresolved = true
        break
      }
      const { node, ancestors } = found[0]
      if (aliases(node).some((alias) => pathSensitiveAliases.has(alias))) slotSensitive = true
      for (const ancestor of ancestors)
        if (ancestor !== root && bindings.has(key(ancestor.guid))) {
          rewritten.push(copyGuid(ancestor.guid))
          slotSensitive = true
        }
      // FusionCore does not transport source overrideKey aliases onto native
      // templates. Resolve in the original context first, then use real template
      // GUIDs for every boundary of a slot-dependent path, never a global alias map.
      rewritten.push(copyGuid(node.guid))
      prefix.push(guid)
      if (node.type === 'INSTANCE' && prefix.length < original.length) {
        const matches = layers.map((layer) => {
          let relative = prefix.slice(layer.start)
          if (layer.rootAliases.has(key(relative[0]))) relative = relative.slice(1)
          return layer.records.filter((item) => {
            if (!Array.isArray(item.guidPath?.guids)) return false
            let candidate = item.guidPath.guids
            if (layer.rootAliases.has(key(candidate[0]))) candidate = candidate.slice(1)
            return (
              candidate.length === relative.length &&
              candidate.every((g, i) => key(g) === key(relative[i]))
            )
          })
        })
        let override
        for (const records of matches) {
          override = records.find((item) => item.overriddenSymbolID)
          if (override) break
        }
        const selected = selectContextualSwap(node, context, override?.overriddenSymbolID)
        // A literal source base or explicit property default provides a bounded
        // set of alternative components for inactive derived caches only.
        const previousComponents = []
        const addPrevious = (guid, reason) => {
          if (
            key(guid) &&
            key(guid) !== key(selected.guid) &&
            !previousComponents.some((candidate) => key(candidate.guid) === key(guid))
          )
            previousComponents.push({ guid, reason })
        }
        addPrevious(node.symbolData?.symbolID, 'literal-source-base')
        addPrevious(
          selectContextualSwap(node, context).guid,
          'source-property-selection-before-explicit-override'
        )
        addPrevious(
          selectContextualSwap(node, { ...context, assignments: new Map() }).guid,
          'literal-source-property-default'
        )
        root = byGuid.get(key(selected.guid))
        if (!root) {
          boundary = {
            step: prefix.length - 1,
            instance: key(node.guid),
            selectedTarget: key(selected.guid),
            selectionReason: selected.reason || 'missing-local-selected-component'
          }
          unresolved = true
          break
        }
        const overlays = []
        for (let i = matches.length - 1; i >= 0; i--) {
          const assigned = matches[i].flatMap((item) => item.componentPropAssignments || [])
          if (assigned.length) overlays.push(assigned)
        }
        context = createSwapContext(root, node, byGuid, overlays)
        component = {
          master: root,
          instance: node,
          overlays,
          previousComponents,
          branched: false,
          entryPrefix: prefix.length
        }
        const base = byGuid.get(key(node.symbolData?.symbolID))
        layers.push({
          records: node.symbolData?.symbolOverrides || [],
          start: prefix.length,
          rootAliases: new Set([...aliases(root), ...(base ? aliases(base) : [])])
        })
      } else root = node
    }
    if (unresolved) {
      const affectedRemainder = original
        .slice(prefix.length)
        .some((guid) => pathSensitiveAliases.has(key(guid)))
      if (
        branchProofs.length ||
        slotSensitive ||
        rewritten.length > prefix.length ||
        affectedRemainder
      ) {
        const proof = inactiveByPath.get(path)
        if (
          cache &&
          proof?.reason === 'source-occurrence-missing-target' &&
          proof.owner === key(owner.guid) &&
          proof.path?.length === original.length &&
          proof.path.every((guid, index) => key(guid) === key(original[index]))
        ) {
          inactiveCacheProofs.push(clone(proof))
          skipped.push({
            fieldPath: path,
            reason: 'source-proven-inactive-cache-retained',
            original: clone(original),
            boundary
          })
          continue
        }
        issue('unresolved-slot-descendant-path', path, { boundary })
      }
      skipped.push({
        fieldPath: path,
        reason: 'unresolved-existing-contextual-path',
        original: clone(original),
        boundary
      })
    } else {
      resolvedPaths.push({ entry, original, rewritten, slotSensitive, branchProofs })
    }
  }
  // A swap/assignment override on an enclosing instance is part of the same
  // proven chain, even if its own short path does not reach the lowered slot.
  const sensitivePrefixes = new Map()
  for (const { entry, rewritten, slotSensitive } of resolvedPaths)
    if (slotSensitive) {
      if (!sensitivePrefixes.has(entry.owner)) sensitivePrefixes.set(entry.owner, new Set())
      const prefixes = sensitivePrefixes.get(entry.owner)
      let prefix = ''
      for (const guid of rewritten) {
        prefix = prefix ? `${prefix}/${key(guid)}` : key(guid)
        prefixes.add(prefix)
      }
    }
  for (const { entry, original, rewritten, slotSensitive, branchProofs } of resolvedPaths) {
    const sensitive =
      slotSensitive || sensitivePrefixes.get(entry.owner)?.has(rewritten.map(key).join('/'))
    const resolved = sensitive ? rewritten : original
    if (branchProofs.length) {
      let resolution = 'conditional-inactive-variant-cache'
      if (branchProofs.some((proof) => proof.kind === 'overridden-slot-content'))
        resolution = 'conditional-inactive-slot-cache'
      else if (branchProofs.some((proof) => proof.kind === 'superseded-component'))
        resolution = 'conditional-inactive-component-cache'
      conditionalCachePaths.push({
        fieldPath: entry.path,
        resolution,
        branches: branchProofs,
        before: clone(original),
        after: clone(resolved)
      })
    }
    if (
      resolved.length !== original.length ||
      resolved.some((guid, index) => key(guid) !== key(original[index]))
    ) {
      stage(
        branchProofs.length ? 'rebase-conditional-cache-path' : 'rebase-slot-descendant-path',
        entry.path,
        () => {
          entry.record.guidPath.guids = resolved
        },
        { before: clone(original), after: clone(resolved) }
      )
    }
  }
  let internalCanvas = nodes.find((node) => node.type === 'CANVAS' && node.internalOnly === true)
  if (bindings.size && !internalCanvas) {
    const canvas = nodes.find((node) => node.type === 'CANVAS')
    const parentGuid =
      nodes.find((node) => node.type === 'DOCUMENT')?.guid || canvas?.parentIndex?.guid
    if (!isGuid(parentGuid)) issue('document-has-no-canvas-root', 'Message')
    else {
      internalCanvas = {
        guid: allocate(),
        type: 'CANVAS',
        phase: 'CREATED',
        name: 'Slot compatibility masters',
        internalOnly: true,
        parentIndex: { guid: copyGuid(parentGuid), position: '~' }
      }
      stage(
        'create-internal-canvas',
        'Message.nodeChanges',
        () => {
          nodes.push(internalCanvas)
        },
        { generatedCanvasGuid: copyGuid(internalCanvas.guid) }
      )
    }
  }
  for (const binding of bindings.values()) {
    const { owner, record, path, defaultGuid } = binding
    const component = clone(owner)
    component.guid = copyGuid(defaultGuid)
    component.type = 'SYMBOL'
    component.name = `${owner.name || 'Slot'} · default content`
    delete component.overrideKey
    if (component.componentPropDefs?.length) delete component.componentPropDefs
    delete component.componentPropRefs
    delete component.isSlotContent
    if (component.transform) component.transform = { ...component.transform, m02: 0, m12: 0 }
    if (!internalCanvas) issue('slot-has-no-internal-canvas', path)
    else
      component.parentIndex = {
        ...component.parentIndex,
        guid: copyGuid(internalCanvas.guid),
        position: `~${key(defaultGuid)}`
      }
    stage(
      'lower-slot-frame',
      path,
      () => {
        owner.type = 'INSTANCE'
        owner.symbolData = {
          symbolID: copyGuid(defaultGuid),
          symbolOverrides: clone(binding.forwardedOverrides),
          uniformScaleFactor: 1
        }
        record.componentPropNodeField = 'OVERRIDDEN_SYMBOL_ID'
        for (const child of binding.children) child.parentIndex.guid = copyGuid(defaultGuid)
        nodes.push(component)
      },
      {
        slotGuid: clone(owner.guid),
        defID: clone(record.defID),
        defaultComponentGuid: copyGuid(defaultGuid),
        defaultChildren: binding.children.map((n) => clone(n.guid))
      }
    )
    mappings.push({
      kind: 'default',
      sourceSlotGuid: clone(owner.guid),
      defID: clone(record.defID),
      generatedComponentGuid: copyGuid(defaultGuid),
      children: binding.children.map((n) => clone(n.guid))
    })
  }
  if (errors.length) {
    const error = new Error(
      `Unsupported slot content: ${errors.map((item) => `${item.reason} at ${item.fieldPath}`).join('; ')}`
    )
    error.code = 'UNSUPPORTED_SLOT_CONTENT'
    error.errors = errors
    throw error
  }
  operations.forEach((apply) => apply())
  return report()
}

export { lowerSlotContent }
