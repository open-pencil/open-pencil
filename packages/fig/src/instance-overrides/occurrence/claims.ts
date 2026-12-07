import { cloneRecord } from '#fig/node-change/clone'
import { claimedVariableMaps } from '#fig/node-change/variable/bindings'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

import { declareVariableBindingUnits } from '../bindings/variables'
import { applyDerivedEntry } from '../derived-symbol-data'
import type { PropertyLayer } from '../layers'
import {
  parentIdOf,
  recordMatches,
  resolvesInSourceComponent,
  type InterpreterIndex
} from '../source-index'
import { completeClearedStyleClaim } from '../style/cleared'
import { yieldToInheritedTextStyle } from '../style/inherited-text'
import { invalidateInheritedTextData } from '../text-provenance'
import type { DerivedSymbolOverride } from '../types'
import { markEffectsWrittenByInstance } from './create'
import {
  findSegment,
  isRootGuid,
  OCCURRENCE_TREE,
  pathError,
  resolveOccurrencePath,
  SegmentError
} from './path'
import type { InstanceOccurrence, InterpretInstanceOptions } from './types'

export interface ClaimContext {
  readonly index: InterpreterIndex
  readonly options: InterpretInstanceOptions
  /** Fields set by an owner's assignment, by the rank of that owner. */
  readonly assignedFields: WeakMap<InstanceOccurrence, Map<string, number>>
  /** Components an occurrence expanded before an outer decision replaced them. */
  readonly replacedComponents: WeakMap<InstanceOccurrence, readonly GUID[]>
  /** Instances repaired out of their definitions, which overrides may still address. */
  readonly dropped: () => ReadonlySet<string>
}

export function createClaimContext(
  index: InterpreterIndex,
  options: InterpretInstanceOptions,
  dropped: () => ReadonlySet<string> = () => new Set()
): ClaimContext {
  return {
    index,
    options,
    assignedFields: new WeakMap(),
    replacedComponents: new WeakMap(),
    dropped
  }
}

/** Whether `ancestorId` holds the record `id`, by the records' parents. */
function holds(index: InterpreterIndex, ancestorId: string, id: string): boolean {
  const parentOf = (child: string) => {
    const record = index.sources.get(child)
    return record && parentIdOf(record)
  }
  const seen = new Set<string>()
  for (let current = parentOf(id); current !== undefined; current = parentOf(current)) {
    if (current === ancestorId) return true
    if (seen.has(current)) return false
    seen.add(current)
  }
  return false
}

/**
 * The records whose layers `searched` shows without crossing into another instance: the
 * component it expands, or its own layers, and the content frames assigned to its slots.
 */
function shownRecords(searched: InstanceOccurrence): string[] {
  const shown = [searched.mainComponentId ?? searched.sourceId]
  const visit = (node: InstanceOccurrence): void => {
    if (node.slotContentId !== undefined) shown.push(node.slotContentId)
    if (OCCURRENCE_TREE.isInstance(node)) return
    for (const child of node.children) visit(child)
  }
  for (const child of searched.children) visit(child)
  return shown
}

/**
 * Whether a path segment names an instance repaired out of what `searched` shows, as Figma
 * deletes it. One left out anywhere else does not make the path valid.
 */
function isDroppedSegment(
  { index, dropped }: ClaimContext,
  searched: InstanceOccurrence,
  segment: GUID
): boolean {
  const left = dropped()
  if (left.size === 0) return false
  const shown = shownRecords(searched)
  for (const id of left) {
    const record = index.sources.get(id)
    if (record && recordMatches(record, segment) && shown.some((scope) => holds(index, scope, id)))
      return true
  }
  return false
}

function assignmentOutranksOwnClaim(field: string): boolean {
  return field === 'visible'
}

function applyPropertyClaim(
  { index, assignedFields }: ClaimContext,
  owner: InstanceOccurrence,
  ownerRank: number,
  target: InstanceOccurrence,
  layer: PropertyLayer
): void {
  const bound = assignedFields.get(target)
  const assignmentSupersedes = (field: string): boolean => {
    const rank = bound?.get(field)
    if (rank === undefined) {
      return false
    }
    return assignmentOutranksOwnClaim(field) ? rank <= ownerRank : rank < ownerRank
  }
  const retained = Object.fromEntries(
    Object.entries(layer.props).filter(([field]) => !assignmentSupersedes(field))
  )
  yieldToInheritedTextStyle(target, retained, index.textStyle)
  if (Object.keys(retained).length === 0) {
    return
  }
  completeClearedStyleClaim(target, retained, index.sources.get(target.sourceId))
  declareVariableBindingUnits(target, retained)
  invalidateInheritedTextData(target.properties, retained)
  Object.assign(
    target.properties,
    cloneRecord(retained),
    claimedVariableMaps(target.properties, retained as NodeChange)
  )
  if ('name' in retained) {
    target.hasOwnName = true
  }
  if ('effects' in retained) {
    markEffectsWrittenByInstance(target)
  }
  // The claim keeps the values it read rather than a copy: claims are only read, when
  // materializing records which fields an instance overrides.
  owner.propertyClaims.push({
    declaredBy: owner.sourceId,
    path: structuredClone(layer.path),
    properties: retained
  })
}

/**
 * A claim that addressed a component an instance on its path no longer expands is
 * stale, not wrong: some outer decision replaced that subtree after it was written.
 */
function isRemovedTarget(
  context: ClaimContext,
  owner: InstanceOccurrence,
  path: readonly GUID[]
): boolean {
  const { index, replacedComponents } = context
  let current = owner
  for (const [position, segment] of path.entries()) {
    const rest = path.slice(position)
    const replaced = replacedComponents.get(current) ?? []
    if (replaced.some((component) => resolvesInSourceComponent(index, component, rest))) {
      return true
    }
    if (position === 0 && isRootGuid(current, segment)) {
      continue
    }
    try {
      current = findSegment(current, segment)
    } catch (error) {
      if (!(error instanceof SegmentError)) {
        throw error
      }
      return error.count === 0 && isDroppedSegment(context, current, segment)
    }
  }
  return false
}

/** Resolve an owner's declared path in its built subtree, or decide how to skip it. */
function resolveClaimTarget(
  context: ClaimContext,
  owner: InstanceOccurrence,
  path: readonly GUID[]
): InstanceOccurrence | undefined {
  try {
    return resolveOccurrencePath(owner, path)
  } catch (cause) {
    if (!(cause instanceof SegmentError)) {
      throw cause
    }
    const error = pathError(owner.sourceId, owner.mainComponentId, path, cause)
    if (error.diagnostic.reason === 'missing-target' && isRemovedTarget(context, owner, path)) {
      return undefined
    }
    const { options } = context
    if (!options.onUnresolvedProperty) {
      throw error
    }
    options.onUnresolvedProperty(error.diagnostic)
    return undefined
  }
}

export function applyPropertyClaims(
  context: ClaimContext,
  owner: InstanceOccurrence,
  ownerRank: number,
  claims: readonly PropertyLayer[]
): void {
  for (const claim of claims) {
    const target = resolveClaimTarget(context, owner, claim.path)
    if (target) {
      applyPropertyClaim(context, owner, ownerRank, target, claim)
    }
  }
}

export function applyDerivedBounds(
  context: ClaimContext,
  owner: InstanceOccurrence,
  source: NodeChange
): void {
  if (!context.options.derivedBounds) {
    return
  }
  const derived = source.derivedSymbolData as DerivedSymbolOverride[] | undefined
  for (const entry of derived ?? []) {
    const path = entry.guidPath?.guids
    if (!path?.length) {
      continue
    }
    const target = resolveClaimTarget(context, owner, path)
    // Placed root bounds belong to its NodeChange.
    if (!target || target === owner) {
      continue
    }
    applyDerivedEntry(target, entry)
  }
}
