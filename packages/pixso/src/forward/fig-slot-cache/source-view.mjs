import * as slotContext from '../fig-slot-context.mjs'
import { slotGuidKey as key } from '../fig-slot-guid.mjs'

const has = Object.hasOwn

function validBoolInitial(initial) {
  return (
    initial === undefined ||
    (!!initial &&
      typeof initial === 'object' &&
      !Array.isArray(initial) &&
      Object.keys(initial).every((field) => field === 'boolValue') &&
      (!has(initial, 'boolValue') || typeof initial.boolValue === 'boolean'))
  )
}

function validBoolVariable(variable, initial) {
  return (
    variable === undefined ||
    (!!variable &&
      variable.dataType === 'BOOLEAN' &&
      (variable.resolvedDataType === undefined || variable.resolvedDataType === 'BOOLEAN') &&
      !!variable.value &&
      typeof variable.value.boolValue === 'boolean' &&
      Object.keys(variable.value).every((field) => field === 'boolValue') &&
      (!has(initial ?? {}, 'boolValue') || initial.boolValue === variable.value.boolValue))
  )
}

function materializeBoolDefinitions(chain) {
  return chain.map((definition, index) => {
    const concrete = chain
      .slice(index)
      .find(
        (candidate) =>
          typeof candidate.initialValue?.boolValue === 'boolean' ||
          typeof candidate.varValue?.value?.boolValue === 'boolean'
      )
    const literal = concrete?.initialValue?.boolValue ?? concrete?.varValue?.value?.boolValue
    return {
      ...structuredClone(definition),
      initialValue: literal === undefined ? {} : { boolValue: literal }
    }
  })
}

export function createCacheSourceView({ byId, children, helpers, issue }) {
  // Only the evaluator receives this view. A generated master no longer has its
  // original enclosing property scope; follow mapping jumps to recover that scope.
  const view = new Map(byId)
  function editable(id) {
    if (view.get(id) === byId.get(id)) view.set(id, structuredClone(byId.get(id)))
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
    if (first === -1) return []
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
      const definitionId = id
      const candidates = contexts.flatMap((context) =>
        (context.componentPropDefs ?? []).filter(
          (def) => def.isDeleted !== true && key(def.id) === definitionId
        )
      )
      if (candidates.length !== 1) break
      const def = candidates[0]
      if (def.isDeleted || (def.type !== undefined && def.type !== 'BOOL')) break
      typed ||= def.type === 'BOOL'
      const initial = def.initialValue,
        variable = def.varValue
      if (!validBoolInitial(initial) || !validBoolVariable(variable, initial)) break
      const literal = initial?.boolValue ?? variable?.value?.boolValue
      if (value === undefined && literal !== undefined) value = literal
      chain.push(def)
      if (!has(def, 'parentPropDefId')) {
        if (typed && typeof value === 'boolean') return materializeBoolDefinitions(chain)
        break
      }
      id = key(def.parentPropDefId)
    }
    // Resolving a captured BOOL in the source cache does not prove that native PIX
    // carries it across the generated instance boundary.
    issue(owner, path, 'unresolved-forwarded-bool-scope')
    return []
  }
  function mergeForwardedDefinitions(definitions, chain, slotId, path) {
    for (const definition of chain) {
      const id = key(definition.id),
        previous = definitions.get(id)
      if (previous && previous.initialValue.boolValue !== definition.initialValue.boolValue)
        issue(slotId, path, 'conflicting-forwarded-bool-scope')
      definitions.set(id, definition)
    }
  }
  function restoreForwardedVisibility() {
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
            if (
              path.length === 1 &&
              [key(child.guid), key(child.overrideKey)].includes(key(path[0]))
            )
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
        mergeForwardedDefinitions(definitions, chain, slotId, path)
        if (!chain.length) continue
        if (target.componentPropRefs?.some((ref) => ref.isDeleted !== true)) {
          issue(slotId, path, 'conflicting-transient-forwarded-reference')
          continue
        }
        editable(key(target.guid)).componentPropRefs = structuredClone(refs)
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
    return forwarded
  }
  const forwarded = restoreForwardedVisibility()
  // componentBindings consumes legacy initialValue, while lowering intentionally
  // preserves canonical literal varValue and inherited component-set aliases.
  // Translate those declarations only in the evaluator's private symbol view.
  function adaptSwapDefinitions(source) {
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
            symbolData: { symbolID: { sessionID: 0, localID: 0 } },
            componentPropRefs: [
              { defID: definition.id, componentPropNodeField: 'OVERRIDDEN_SYMBOL_ID' }
            ]
          },
          context
        )
        if (selected.guid)
          definitions.push({
            ...structuredClone(definition),
            initialValue:
              key(selected.guid) === '0:0' ? {} : { guidValue: structuredClone(selected.guid) }
          })
        else definitions.push(structuredClone(definition))
      } else definitions.push(structuredClone(definition))
    }
    return definitions
  }
  for (const [id, source] of byId) {
    if (source.type !== 'SYMBOL' || helpers.has(id)) continue
    const definitions = adaptSwapDefinitions(source)
    if (definitions.length) editable(id).componentPropDefs = definitions
  }
  return { view, ancestors, scopes, forwarded }
}
