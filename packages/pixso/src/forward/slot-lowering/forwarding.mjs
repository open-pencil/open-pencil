import { isGuid, isSlotSentinel as sentinel, slotGuidKey as key } from '../fig-slot-guid.mjs'
import { copyGuid } from './tree.mjs'

const has = Object.hasOwn

function ancestry(node, byGuid) {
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

const ownsPropertyScope = (node) => node.type === 'SYMBOL' || node.isStateGroup === true

function propertyContexts(ancestors) {
  const start = ancestors.findIndex(ownsPropertyScope)
  if (start === -1) return []
  const contexts = [ancestors[start]]
  for (const node of ancestors.slice(start + 1)) {
    if (node.type === 'SYMBOL' || node.type === 'CANVAS') break
    if (node.isStateGroup === true) contexts.push(node)
  }
  return contexts
}

// null is invalid evidence; undefined means no literal in this value arm.
function initialBoolean(initial) {
  if (initial === undefined) return undefined
  if (
    !initial ||
    typeof initial !== 'object' ||
    Array.isArray(initial) ||
    Object.keys(initial).some((field) => field !== 'boolValue')
  )
    return null
  if (!has(initial, 'boolValue')) return undefined
  return typeof initial.boolValue === 'boolean' ? initial.boolValue : null
}

function variableBoolean(variable) {
  if (variable === undefined) return undefined
  if (
    !variable ||
    variable.dataType !== 'BOOLEAN' ||
    (variable.resolvedDataType !== undefined && variable.resolvedDataType !== 'BOOLEAN')
  )
    return null
  const value = variable.value
  if (
    !value ||
    typeof value.boolValue !== 'boolean' ||
    Object.keys(value).some((field) => field !== 'boolValue')
  )
    return null
  return value.boolValue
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
    const initial = initialBoolean(found.initialValue)
    if (initial === null) return false
    const variable = variableBoolean(found.varValue)
    if (variable === null) return false
    if (initial !== undefined && variable !== undefined && initial !== variable) return false
    if (initial !== undefined || variable !== undefined) hasValue = true
    if (!has(found, 'parentPropDefId')) return hasType && hasValue
    id = key(found.parentPropDefId)
  }
  return false
}

function isVisibleReference(entry, node, ancestors) {
  const { record } = entry
  return (
    entry.container === node &&
    record.componentPropNodeField === 'VISIBLE' &&
    Object.keys(record).every((field) =>
      ['defID', 'componentPropNodeField', 'zombieFallbackName', 'isDeleted'].includes(field)
    ) &&
    (!has(record, 'zombieFallbackName') || typeof record.zombieFallbackName === 'string') &&
    (!has(record, 'isDeleted') || record.isDeleted === false) &&
    literalBooleanDefinition(record, propertyContexts(ancestors))
  )
}

function stageVisibleReference(binding, node, entry, stage) {
  const forwarded = {
    guidPath: { guids: [copyGuid(node.guid)] },
    componentPropRefs: [structuredClone(entry.record)]
  }
  binding.forwardedOverrides.push(forwarded)
  stage(
    'forward-slot-descendant-property-reference',
    entry.path,
    () => {
      const deleted = node.componentPropRefs.filter((ref) => ref.isDeleted === true)
      if (deleted.length) node.componentPropRefs = deleted
      else delete node.componentPropRefs
    },
    {
      slotGuid: copyGuid(binding.owner.guid),
      descendantGuid: copyGuid(node.guid),
      defID: structuredClone(entry.record.defID),
      guidPath: structuredClone(forwarded.guidPath.guids),
      componentPropNodeField: 'VISIBLE'
    }
  )
}

// Keep the reference in the original outer scope, but address its target
// inside the generated private master. Never copy the current BOOL value.
export function planForwardedReferences({ bindings, refsByOwner, byGuid, resolve, issue, stage }) {
  for (const binding of bindings.values()) {
    const outerAncestors = ancestry(binding.owner, byGuid)
    for (const node of binding.descendantsWithRefs) {
      const entries = refsByOwner.get(node),
        ancestors = ancestry(node, byGuid)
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
      const inside = ancestors.slice(0, boundary)
      if (inside.some(ownsPropertyScope)) continue
      if (
        ownsPropertyScope(node) ||
        outerAncestors.some((parent) => bindings.has(key(parent.guid))) ||
        inside.some((parent) => bindings.has(key(parent.guid)) || parent.type === 'INSTANCE')
      ) {
        reject('unsupported-nested-forwarding-boundary')
        continue
      }
      if (entries.length !== 1 || !isVisibleReference(entries[0], node, ancestors)) {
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
      stageVisibleReference(binding, node, entries[0], stage)
    }
  }
}
