import {
  createSwapContext,
  selectContextualSlotContent,
  selectContextualSwap
} from '../context.mjs'
import { slotGuidKey as key } from '../guid.mjs'
import { findConditionalBranch } from './conditional-path.mjs'
import { aliases, copyGuid } from './tree.mjs'

// Resolve only within one component context, never against a global alias map.
export function createSlotPathResolver({ byGuid, children, bindings, promoted, issue }) {
  return function resolve(root, id, context) {
    const found = []
    // A selected frame can be shared by many Slots in the same context. Cache
    // only misses: a second route to a match is evidence of ambiguity.
    const misses = new Set()
    const selection = { expanded: false, matched: false }
    function descend(node, ancestors, seen, expandAssigned = false, assignedSlots = []) {
      if (seen.has(key(node.guid))) {
        issue('cyclic-node-parentage', 'Message', { guid: key(node.guid) })
        return
      }
      const nextSeen = new Set(seen)
      nextSeen.add(key(node.guid))
      if (aliases(node).includes(id)) {
        found.push({ node, ancestors, assignedSlots })
        if (assignedSlots.length) selection.matched = true
      }
      if (node.type === 'INSTANCE') return
      let childRoot = node,
        childSlots = assignedSlots
      if (expandAssigned && bindings.has(key(node.guid))) {
        const selected = key(selectContextualSlotContent(node, context))
        if (promoted.has(selected)) {
          selection.expanded = true
          if (misses.has(selected)) return
          childRoot = byGuid.get(selected)
          childSlots = [...assignedSlots, { slot: node, content: childRoot }]
          if (nextSeen.has(selected)) {
            issue('cyclic-node-parentage', 'Message', { guid: selected })
            return
          }
          nextSeen.add(selected)
        }
      }
      const before = found.length
      for (const child of children.get(key(childRoot.guid)) || []) {
        if (selection.matched && found.length > 1) return
        descend(child, [...ancestors, node], nextSeen, expandAssigned, childSlots)
      }
      if (childRoot !== node && before === found.length) misses.add(key(childRoot.guid))
    }
    // A selected child can share an override key with its inline predecessor.
    // Without a selected match, retain the original tree's ambiguity checks:
    // an unrelated sibling must not silently absorb a default child's alias.
    descend(root, [], new Set(), Boolean(context))
    if (selection.expanded && !selection.matched) {
      found.length = 0
      descend(root, [], new Set())
    }
    return found
  }
}

function indexPromotedAliases({ promoted, byGuid, children, pathSensitiveAliases }) {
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
}

function matchingOverrides(layers, prefix) {
  return layers.map((layer) => {
    let relative = prefix.slice(layer.start)
    if (relative[0]?.some((id) => layer.rootAliases.has(id))) relative = relative.slice(1)
    return layer.records.filter((item) => {
      if (!Array.isArray(item.guidPath?.guids)) return false
      let candidate = item.guidPath.guids
      if (layer.rootAliases.has(key(candidate[0]))) candidate = candidate.slice(1)
      return (
        candidate.length === relative.length &&
        candidate.every((g, i) => relative[i].includes(key(g)))
      )
    })
  })
}

// A literal source base or explicit property default provides a bounded set
// of alternative components for inactive derived caches only.
function previousSelections(node, context, selected) {
  const previous = []
  const add = (guid, reason) => {
    if (
      key(guid) &&
      key(guid) !== key(selected.guid) &&
      !previous.some((candidate) => key(candidate.guid) === key(guid))
    )
      previous.push({ guid, reason })
  }
  add(node.symbolData?.symbolID, 'literal-source-base')
  add(
    selectContextualSwap(node, context).guid,
    'source-property-selection-before-explicit-override'
  )
  add(
    selectContextualSwap(node, { ...context, assignments: new Map() }).guid,
    'literal-source-property-default'
  )
  return previous
}

function enterInstance(cursor, node, byGuid) {
  const { layers, prefix, context } = cursor
  const matches = matchingOverrides(layers, prefix)
  let override
  for (const records of matches) {
    override = records.findLast((item) => item.overriddenSymbolID)
    if (override) break
  }
  const selected = selectContextualSwap(node, context, override?.overriddenSymbolID)
  const previousComponents = previousSelections(node, context, selected)
  const root = byGuid.get(key(selected.guid))
  if (!root)
    return {
      step: prefix.length - 1,
      instance: key(node.guid),
      selectedTarget: key(selected.guid),
      selectionReason: selected.reason || 'missing-local-selected-component'
    }
  const overlays = []
  for (let i = matches.length - 1; i >= 0; i--) {
    for (const row of matches[i]) {
      if (row.componentPropAssignments?.length) overlays.push(row.componentPropAssignments)
    }
  }
  cursor.root = root
  cursor.context = createSwapContext(root, node, byGuid, overlays)
  cursor.component = {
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
  return undefined
}

function resolveStep(cursor, guid, cache, tree) {
  const found = tree.resolve(cursor.root, key(guid), cursor.context)
  if (found.length || !cache) return found
  const branch = findConditionalBranch(cursor, guid, tree)
  if (!branch) return found
  cursor.branchProofs.push(branch.proof)
  if (branch.root) {
    cursor.root = branch.root
    const rootAliases = cursor.layers[cursor.layers.length - 1].rootAliases
    for (const alias of aliases(branch.root)) rootAliases.add(alias)
    cursor.context = createSwapContext(
      branch.root,
      cursor.component.instance,
      tree.byGuid,
      cursor.component.overlays
    )
  } else cursor.context = branch.context
  cursor.component = { ...cursor.component, branched: true }
  return branch.found
}

function tracePath(entry, original, root, rootContexts, tree, issue) {
  const { owner, path, cache } = entry
  const { pathSensitiveAliases, bindings, byGuid } = tree
  const rewritten = [],
    prefix = [],
    branchProofs = []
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
  const cursor = {
    root,
    context,
    prefix,
    branchProofs,
    layers,
    component: { master: root, instance: owner, overlays: [], branched: false, entryPrefix: 0 }
  }
  let boundary
  for (const guid of original) {
    const found = resolveStep(cursor, guid, cache, tree)
    if (found.length !== 1) {
      if (found.length > 1) issue('ambiguous-override-path', path, { guid: key(guid) })
      boundary = {
        step: prefix.length,
        traversalRoot: key(cursor.root.guid),
        requestedGuid: key(guid),
        candidates: found.length
      }
      break
    }
    const { node, ancestors } = found[0]
    if (aliases(node).some((alias) => pathSensitiveAliases.has(alias))) slotSensitive = true
    for (const ancestor of ancestors)
      if (ancestor !== cursor.root && bindings.has(key(ancestor.guid))) {
        rewritten.push(copyGuid(ancestor.guid))
        slotSensitive = true
      }
    // Pixso does not transport source overrideKey aliases to native templates.
    // Resolve in the original context, then use real GUIDs on slot-dependent paths.
    rewritten.push(copyGuid(node.guid))
    // Each step resolved uniquely in its own component scope, independent of
    // whether the corresponding structural override used a GUID or its key.
    prefix.push(aliases(node))
    if (node.type === 'INSTANCE' && prefix.length < original.length) {
      boundary = enterInstance(cursor, node, byGuid)
      if (boundary) break
    } else cursor.root = node
  }
  return { entry, original, rewritten, slotSensitive, branchProofs, boundary, steps: prefix.length }
}

function retainUnresolved(trace, pathSensitiveAliases, report) {
  const { entry, original, rewritten, slotSensitive, branchProofs, boundary, steps } = trace
  const { path, owner, cache } = entry
  const affectedRemainder = original
    .slice(steps)
    .some((guid) => pathSensitiveAliases.has(key(guid)))
  if (branchProofs.length || slotSensitive || rewritten.length > steps || affectedRemainder) {
    const proof = report.inactiveByPath.get(path)
    if (
      cache &&
      proof?.reason === 'source-occurrence-missing-target' &&
      proof.owner === key(owner.guid) &&
      proof.path?.length === original.length &&
      proof.path.every((guid, index) => key(guid) === key(original[index]))
    ) {
      report.inactiveCacheProofs.push(structuredClone(proof))
      report.skipped.push({
        fieldPath: path,
        reason: 'source-proven-inactive-cache-retained',
        original: structuredClone(original),
        boundary
      })
      return
    }
    report.issue('unresolved-slot-descendant-path', path, { boundary })
  }
  report.skipped.push({
    fieldPath: path,
    reason: 'unresolved-existing-contextual-path',
    original: structuredClone(original),
    boundary
  })
}

// A swap/assignment override on an enclosing instance is part of the same
// proven chain, even if its own short path does not reach the lowered slot.
function indexSensitivePrefixes(resolvedPaths) {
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
  return sensitivePrefixes
}

function planResolvedPaths(resolvedPaths, { stage, conditionalCachePaths }) {
  const sensitivePrefixes = indexSensitivePrefixes(resolvedPaths)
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
        before: structuredClone(original),
        after: structuredClone(resolved)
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
        { before: structuredClone(original), after: structuredClone(resolved) }
      )
    }
  }
}

export function planSlotPaths(tree, report) {
  indexPromotedAliases(tree)
  const { byGuid, pathRecords, pathSensitiveAliases } = tree
  const rootContexts = new WeakMap()
  const resolvedPaths = []
  for (const entry of pathRecords) {
    const { record, owner } = entry,
      original = record.guidPath.guids
    const root = byGuid.get(key(owner?.symbolData?.symbolID))
    if (!root || !Array.isArray(original)) continue
    const trace = tracePath(entry, original, root, rootContexts, tree, report.issue)
    if (trace.boundary) retainUnresolved(trace, pathSensitiveAliases, report)
    else resolvedPaths.push(trace)
  }
  planResolvedPaths(resolvedPaths, report)
}
