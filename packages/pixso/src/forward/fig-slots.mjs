import { isGuid, isSlotSentinel as sentinel, slotGuidKey as key } from './fig-slot-guid.mjs'
import { planForwardedReferences } from './slot-lowering/forwarding.mjs'
import { createSlotPathResolver, planSlotPaths } from './slot-lowering/paths.mjs'
import { copyGuid, discoverSlotTree, findSlotBindings } from './slot-lowering/tree.mjs'

const has = Object.hasOwn
const clone = (value) => structuredClone(value)
const noSwap = { sessionID: 0, localID: 0 }

function readLiteral(record, fieldPath, allowAbsent, issue) {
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
    Object.keys(value).length !== 1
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

function symbolVariable(variable, guid) {
  const value = { ...variable?.value }
  delete value.slotContentIdValue
  value.symbolIdValue = { guid: copyGuid(guid) }
  return { ...variable, dataType: 'SYMBOL_ID', resolvedDataType: 'SYMBOL_ID', value }
}

function invalidLegacyContainer(value) {
  return value !== undefined && (!value || typeof value !== 'object' || Array.isArray(value))
}

function planSlotValues(tree, { issue, stage, mappings }) {
  const { byDef, byGuid, bindings, promoted, definitions, assignments, slotIds } = tree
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
    if (list.length > 1)
      issue('multiple-default-slots-in-one-component', 'Message', {
        defID: id,
        owner: key(root?.guid)
      })
    if (list.length === 1) return list[0].defaultGuid
    return list.length ? noSwap : null
  }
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
  function planDefinition({ record, path, owner }, id) {
    if (record.type !== undefined && record.type !== 'SLOT')
      issue('conflicting-slot-definition-type', path, { type: record.type })
    const literal = readLiteral(record, path, true, issue),
      concrete = defaultFor(id, owner)
    if (literal === undefined) return
    const target = literal && !sentinel(literal) ? literal : concrete || (literal ? noSwap : null)
    if (target && key(target) !== key(noSwap) && key(target) !== key(concrete))
      contentTarget(target, path)
    if (invalidLegacyContainer(record.initialValue)) issue('invalid-slot-default-container', path)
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
  function planAssignment({ record, path, owner }, id) {
    const literal = readLiteral(record, path, false, issue)
    if (!literal) return
    const target = sentinel(literal) ? defaultFor(id, owner) || noSwap : literal
    if (!sentinel(literal) && key(target) !== key(noSwap)) contentTarget(target, path)
    if (invalidLegacyContainer(record.value)) issue('invalid-slot-assignment-container', path)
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
  for (const entry of definitions) {
    const id = key(entry.record.id)
    if (slotIds.has(id)) planDefinition(entry, id)
  }
  for (const entry of assignments) {
    const id = key(entry.record.defID)
    if (slotIds.has(id)) planAssignment(entry, id)
  }
}

function planInternalCanvas(nodes, bindings, allocate, { issue, stage }) {
  const internalCanvas = nodes.find((node) => node.type === 'CANVAS' && node.internalOnly === true)
  if (internalCanvas || !bindings.size) return internalCanvas
  const canvas = nodes.find((node) => node.type === 'CANVAS')
  const parentGuid =
    nodes.find((node) => node.type === 'DOCUMENT')?.guid || canvas?.parentIndex?.guid
  if (!isGuid(parentGuid)) {
    issue('document-has-no-canvas-root', 'Message')
    return
  }
  const generated = {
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
      nodes.push(generated)
    },
    { generatedCanvasGuid: copyGuid(generated.guid) }
  )
  return generated
}

function planDefaultMasters(nodes, { bindings, allocate }, report) {
  const { issue, stage, mappings } = report
  const internalCanvas = planInternalCanvas(nodes, bindings, allocate, report)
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
}

// Plan against the original tree. In particular, paths must be resolved before
// moving default children or turning their ancestor frames into instances.
export function lowerSlotContent(message, verifiedInactive = {}) {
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
  function issue(reason, path, details = {}) {
    errors.push({ reason, fieldPath: path, ...details })
  }
  function stage(kind, path, apply, details = {}) {
    changes.push({ kind, fieldPath: path, ...details })
    operations.push(apply)
  }
  const discovered = discoverSlotTree(message, nodes, issue)
  const { slotIds, slotRefs, defsById } = discovered
  if (!slotIds.size && !slotRefs.length) return report()
  if (slotIds.has(null)) issue('invalid-slot-property-guid', 'Message')
  for (const id of slotIds)
    if (!defsById.has(id)) issue('missing-slot-property-definition', 'Message', { defID: id })
  const tree = { ...discovered, ...findSlotBindings(discovered, issue), promoted: new Set() }
  const resolve = createSlotPathResolver({ ...tree, issue })
  const plan = {
    issue,
    stage,
    mappings,
    skipped,
    conditionalCachePaths,
    inactiveCacheProofs,
    inactiveByPath
  }
  planForwardedReferences({ ...tree, resolve, issue, stage })
  planSlotValues(tree, plan)
  planSlotPaths({ ...tree, resolve }, plan)
  planDefaultMasters(nodes, tree, plan)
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
