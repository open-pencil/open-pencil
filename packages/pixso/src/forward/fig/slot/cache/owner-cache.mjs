import { isDeepStrictEqual } from 'node:util'

import { compact } from 'es-toolkit'

import { nodeChangeToProps, variableConsumptionEntries } from '@open-pencil/fig/node-change'
import { stringToGuid } from '@open-pencil/kiwi/fig/guid'
import { includedStrokeWeights } from '@open-pencil/scene-graph/layout'

import { slotGuidKey as key } from '../guid.mjs'
import { validateContextualSwap } from './contextual-swap.mjs'
import { floatRecord, validateGeometryBindings } from './geometry.mjs'
import { pinnedGridOrigin, sameGrid } from './grid-origin.mjs'
import { pathKey } from './occurrence.mjs'

const has = Object.hasOwn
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

const flowModes = [
  'stackMode',
  'stackWrap',
  'stackCounterAlignContent',
  'stackReverseZIndex',
  'bordersTakeSpace',
  'minSize',
  'maxSize'
]
const flowPadding = [
  'stackHorizontalPadding',
  'stackVerticalPadding',
  'stackPaddingRight',
  'stackPaddingBottom'
]

function sameStrokeInsets(master, current, scale) {
  if (!current.bordersTakeSpace) return true
  const before = includedStrokeWeights(nodeChangeToProps(master, [], 'occurrence'))
  const after = includedStrokeWeights(nodeChangeToProps(current, [], 'occurrence'))
  return Object.keys(before).every((side) => before[side] * scale === after[side])
}

function sameFlowSettings(master, current, scale) {
  // The solve fixes both outer axes; HUG versus FIXED alone does not move a child.
  return (
    (current.stackMode !== 'GRID' || sameGrid(master, current)) &&
    flowModes.every((key) => isDeepStrictEqual(master[key], current[key])) &&
    sameStrokeInsets(master, current, scale) &&
    (master.stackPrimaryAlignItems ?? master.stackJustify) ===
      (current.stackPrimaryAlignItems ?? current.stackJustify) &&
    (master.stackCounterAlignItems ?? master.stackCounterAlign) ===
      (current.stackCounterAlignItems ?? current.stackCounterAlign) &&
    flowPadding.every((key) =>
      Object.is(
        (master[key] ?? master.stackPadding ?? 0) * scale,
        current[key] ?? current.stackPadding ?? 0
      )
    ) &&
    ['stackSpacing', 'stackCounterSpacing'].every((key) =>
      Object.is((master[key] ?? 0) * scale, current[key] ?? 0)
    )
  )
}

export function stageOwnerCache(
  node,
  {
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
) {
  const owner = key(node.guid),
    root = ownerOccurrence(node)
  if (!root) return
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
  const placed = new Map()
  const fields = (n) => placed.get(n) ?? n.properties
  const geometryContext = {
    owner,
    fields,
    issue,
    resolveNumericVariable,
    modeRecords,
    geometryProvenance
  }
  validateGeometryBindings(root, [], [], geometryContext)
  if (node.derivedSymbolData !== undefined && !Array.isArray(node.derivedSymbolData)) {
    issue(owner, [], 'invalid-existing-cache-container')
    return
  }
  const existing = node.derivedSymbolData ?? []
  const rows = []
  function visit(current, prefix, ancestors) {
    for (const child of current.children) {
      // Native templates retain source GUIDs, not Figma overrideKey aliases.
      const segment = stringToGuid(child.sourceId),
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
  const swapContext = { owner, byId, scopes, issue, resolveOccurrencePath }
  validateContextualSwap(root, [], [], swapContext)
  for (const row of rows)
    validateContextualSwap(row.occurrence, row.ancestors, row.path, swapContext)
  function indexActiveCaches() {
    const targets = new Map()
    for (const [index, entry] of existing.entries()) {
      const path = entry.guidPath?.guids
      if (!Array.isArray(path) || !path.length) continue
      try {
        const target = resolveOccurrencePath(root, path)
        if (target === root) continue
        const geometry = targets.get(target)?.geometry ?? {}
        for (const field of ['size', 'transform'])
          if (has(entry, field)) geometry[field] = entry[field]
        targets.set(target, { entry, index, geometry })
      } catch {
        // Existing inactive/stale records are retained and classified by evaluation.
        continue
      }
    }
    return targets
  }
  const targets = indexActiveCaches()
  function hasSavedField(target, chain, field) {
    if (targets.get(target)?.geometry[field]) return true
    for (const ancestor of chain) {
      for (const id of new Set(compact([ancestor.sourceId, ancestor.mainComponentId]))) {
        for (const entry of byId.get(id)?.derivedSymbolData ?? []) {
          if (!entry[field] || !entry.guidPath?.guids?.length) continue
          try {
            if (resolveOccurrencePath(ancestor, entry.guidPath.guids) === target) return true
          } catch {
            // Inactive caches do not prove active child geometry.
            continue
          }
        }
      }
    }
    return false
  }
  const savedSize = (target, chain) => hasSavedField(target, chain, 'size')
  const options = (ancestors) => ({
    byId,
    fields,
    computeLayout,
    bindings: variableConsumptionEntries,
    resolve: (data) => resolveNumericVariable(data, modeRecords(ancestors)),
    saved: (child) => placed.has(child) || savedSize(child, ancestors)
  })
  function proveSelectedBoxes() {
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
  }
  proveSelectedBoxes()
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
  function matchingInnerTransforms(instance, parent, child) {
    return (instance.derivedSymbolData ?? []).filter((entry) => {
      if (!entry.transform || !entry.guidPath?.guids?.length) return false
      try {
        return resolveOccurrencePath(parent, entry.guidPath.guids) === child
      } catch {
        return false
      }
    })
  }
  function hasSingleAssignedHiddenChild(parent) {
    return (
      parent.children.length === 1 &&
      parent.properties.visible === false &&
      parent.bindingClaims.some((c) => c.field === 'visible' && c.origin === 'assignment')
    )
  }
  function dormantDelta(parent, child, chain, witness) {
    if (witness.error !== 'sibling-moved' || !hasSingleAssignedHiddenChild(parent)) return false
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
    const local = matchingInnerTransforms(instance, parent, child)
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
      path: structuredClone(outer.guidPath.guids),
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
    if (!master?.size || !p.size) return
    const sameHeightAndFlow =
      master.size.y * scale === p.size.y && sameFlowSettings(master, p, scale)
    if (sameHeightAndFlow && master.size.x * scale === p.size.x) return
    const inScope = [...chain, parent]
    for (const child of parent.children) {
      if (child.properties.stackPositioning === 'ABSOLUTE') continue
      if (savedSize(child, inScope)) {
        if (hasSavedField(child, inScope, 'transform')) continue
        if (sameHeightAndFlow && pinnedGridOrigin(p, fields(child))) {
          report.proofs.push({
            owner,
            path: pathKey(path),
            child: child.sourceId,
            kind: 'grid-origin'
          })
          continue
        }
      }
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
  function effectiveVisibility(forwardedRef, props, chain, path) {
    let effectiveVisible = props.visible ?? forwardedRef?.value ?? true
    if (forwardedRef)
      for (const ancestor of [...chain].reverse()) {
        if (!forwardedRef.scopeIds.includes(ancestor.mainComponentId ?? ancestor.sourceId)) continue
        for (const assignment of ancestor.properties.componentPropAssignments ?? []) {
          if (!forwardedRef.definitionIds.includes(key(assignment.defID)) || assignment.isDeleted)
            continue
          const value = assignment.value?.boolValue ?? assignment.varValue?.value?.boolValue
          if (typeof value !== 'boolean') issue(owner, path, 'unresolved-forwarded-bool-assignment')
          else effectiveVisible = value
        }
      }
    return effectiveVisible
  }
  function checkVisibility(occurrence, path, chain, props) {
    const raw = byId.get(occurrence.sourceId)
    const forwardedRef = forwarded.find((ref) => ref.targetId === occurrence.sourceId)
    const effectiveVisible = effectiveVisibility(forwardedRef, props, chain, path)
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
        return false
      }
      report.proofs.push({
        owner,
        path: pathKey(path),
        child: occurrence.sourceId,
        kind: 'assigned-hidden-out-of-flow',
        ...witness
      })
    }
    return true
  }
  checkFlow(root, [], [])
  function stageDescendants() {
    let added = 0,
      filled = 0
    for (const { occurrence, path, ancestors: chain } of rows) {
      const props = fields(occurrence),
        cached = targets.get(occurrence),
        values = {}
      if (!checkVisibility(occurrence, path, chain, props)) continue
      if (!has(props, 'size') && leafTypes.has(props.type)) {
        issue(owner, path, 'missing-effective-leaf-size')
        continue
      }
      for (const [field, fields] of [
        ['size', ['x', 'y']],
        ['transform', matrixFields]
      ]) {
        if (!has(props, field) || props[field] === undefined) continue
        const value = floatRecord(
          props[field],
          fields,
          owner,
          path,
          field,
          () => geometryProvenance(occurrence, chain, field),
          issue
        )
        if (value) values[field] = value
      }
      validateGeometryBindings(occurrence, chain, path, geometryContext)
      checkFlow(occurrence, chain, path)
      if (retainOnly.has(occurrence)) continue
      if (cached) {
        for (const [field, value] of Object.entries(values))
          if (!has(cached.geometry, field)) {
            operations.push(() => {
              cached.entry[field] = value
            })
            report.changes.push({
              kind: 'fill-existing-cache-geometry',
              owner,
              path: structuredClone(cached.entry.guidPath.guids),
              fieldPath: `Message.nodeChanges[${indices.get(owner)}].derivedSymbolData[${cached.index}].${field}`,
              field
            })
            filled++
          }
      } else if (Object.keys(values).length) {
        const entry = { guidPath: { guids: structuredClone(path) }, ...values }
        operations.push(() => {
          if (!node.derivedSymbolData) node.derivedSymbolData = []
          node.derivedSymbolData.push(entry)
        })
        report.changes.push({
          kind: 'add-effective-occurrence-cache',
          owner,
          path: structuredClone(path),
          fields: Object.keys(values)
        })
        added++
      }
    }
    return { added, filled }
  }
  const { added, filled } = stageDescendants()
  report.helpers.push({
    owner,
    kind: helpers.has(owner) ? 'generated-slot-helper' : 'affected-source-instance',
    added,
    filled,
    existingEntries: existing.length
  })
}
