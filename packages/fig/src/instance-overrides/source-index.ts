import { createDocumentVariables, type DocumentVariables } from '#fig/document/variables'
import { partition } from 'es-toolkit'

import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString, isUnsetGuid } from '@open-pencil/kiwi/fig/guid'
import { compareOrderKeys } from '@open-pencil/scene-graph/order-keys'

import {
  assetIdsByKey,
  createTextStyleLookup,
  type TextStyleLookup
} from '../node-change/style/lookup'
import type { ComponentLoops } from './loops'
import { findWithinBoundary, type TreeShape } from './tree'
import { MAX_LAYER_DEPTH, type ComponentPropRef } from './types'

/** Archive records indexed by GUID, with children in saved order. */
export interface SourceIndex {
  readonly sources: ReadonlyMap<string, NodeChange>
  readonly children: ReadonlyMap<string, readonly NodeChange[]>
}

export interface InterpreterIndex extends SourceIndex {
  readonly variables: DocumentVariables
  readonly textStyle: TextStyleLookup
  /**
   * The document's component loops, for an index over part of a document: which instance a
   * loop loses depends on the whole document's layer order.
   */
  readonly componentLoops?: ComponentLoops
}

/** A record's archive identity, or undefined for the rare record without a GUID. */
export function idOf(record: NodeChange): string | undefined {
  return record.guid ? guidToString(record.guid) : undefined
}

export function isActiveRecord(record: Pick<NodeChange, 'phase'>): boolean {
  return record.phase !== 'REMOVED'
}

/**
 * The records a document is read from: the live ones, and the last of those that repeat a GUID.
 * Pasting a component into another document once left it listed on the page as well as in its
 * frame, so saves wrote it twice, the misplaced record first.
 */
export function currentRecords(records: readonly NodeChange[]): NodeChange[] {
  const live = records.filter(isActiveRecord)
  const last = indexRecords(live)
  return live.filter((record) => {
    const id = idOf(record)
    return id === undefined || last.get(id) === record
  })
}

export function parentIdOf(record: NodeChange): string | undefined {
  return record.parentIndex?.guid ? guidToString(record.parentIndex.guid) : undefined
}

/** Records by identity, without the child ordering the full index also builds. */
export function indexRecords(changes: readonly NodeChange[]): Map<string, NodeChange> {
  const sources = new Map<string, NodeChange>()
  for (const change of changes) {
    const id = idOf(change)
    if (id !== undefined) sources.set(id, change)
  }
  return sources
}

/** Saved sibling order: the fractional position string, compared as text. */
export function bySavedPosition(a: NodeChange, b: NodeChange): number {
  return compareOrderKeys(a.parentIndex?.position ?? '', b.parentIndex?.position ?? '')
}

export function createSourceIndex(changes: readonly NodeChange[]): SourceIndex {
  const sources = new Map<string, NodeChange>()
  const children = new Map<string, NodeChange[]>()
  const childIds = new Map<string, string[]>()
  const tops: string[] = []
  for (const change of changes) {
    const id = idOf(change)
    if (id === undefined) continue
    if (sources.has(id))
      throw new Error(`Duplicate source node ${id}${change.name ? ` (${change.name})` : ''}`)
    sources.set(id, change)
    const parentId = parentIdOf(change)
    if (parentId === undefined) {
      tops.push(id)
      continue
    }
    const ids = childIds.get(parentId)
    if (ids) ids.push(id)
    else childIds.set(parentId, [id])
    const siblings = children.get(parentId)
    if (siblings) siblings.push(change)
    else children.set(parentId, [change])
  }
  for (const siblings of children.values()) siblings.sort(bySavedPosition)
  refuseDeepLayers(sources, childIds, tops)
  return { sources, children }
}

/** The error for layers nested deeper than a read follows. */
export function tooDeepLayers(): Error {
  return new Error(`Layers nest more than ${MAX_LAYER_DEPTH} levels deep`)
}

/**
 * Refuses records nested more than `MAX_LAYER_DEPTH` levels below their page, walking down
 * one level at a time without recursing, before any walk down the hierarchy can exhaust the stack.
 */
function refuseDeepLayers(
  sources: ReadonlyMap<string, NodeChange>,
  childIds: ReadonlyMap<string, readonly string[]>,
  tops: readonly string[]
): void {
  const below = (ids: readonly string[]) => ids.flatMap((id) => childIds.get(id) ?? [])
  // The document is level -1, and a page, or the top of records read without one, level 0.
  const orphans = [...childIds].flatMap(([parentId, ids]) => (sources.has(parentId) ? [] : ids))
  const [documents, others] = partition(
    [...tops, ...orphans],
    (id) => sources.get(id)?.type === 'DOCUMENT'
  )
  let level = [...others, ...below(documents)]
  let reached = documents.length
  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth > MAX_LAYER_DEPTH) throw tooDeepLayers()
    reached += level.length
    level = below(level)
  }
  if (reached < sources.size) refuseDeepLayersBelowCycles(sources)
}

/**
 * The same refusal for records the walk down never reached, which hang below a parent cycle:
 * each is counted from where its ancestors start repeating. Reading reports the cycle itself.
 */
function refuseDeepLayersBelowCycles(sources: ReadonlyMap<string, NodeChange>): void {
  const depths = new Map<string, number>()
  for (const id of sources.keys()) {
    const chain: string[] = []
    const seen = new Set<string>()
    let above: number | undefined
    for (let at: string | undefined = id; at !== undefined && !seen.has(at);) {
      above = depths.get(at)
      const record = sources.get(at)
      if (above !== undefined || !record) break
      seen.add(at)
      chain.push(at)
      at = parentIdOf(record)
    }
    above ??= -1
    for (const at of chain.toReversed()) {
      above += 1
      if (above > MAX_LAYER_DEPTH) throw tooDeepLayers()
      depths.set(at, above)
    }
  }
}

export function createInterpreterIndex(changes: readonly NodeChange[]): InterpreterIndex {
  const activeRecords = currentRecords(changes)
  const index = createSourceIndex(activeRecords)
  return {
    ...index,
    variables: createDocumentVariables(activeRecords),
    textStyle: createTextStyleLookup(index.sources, assetIdsByKey(activeRecords))
  }
}

export function sameGuid(left: GUID | undefined, right: GUID): boolean {
  return left?.sessionID === right.sessionID && left.localID === right.localID
}

export function readOverrideKey(value: unknown): GUID | undefined {
  if (!value || typeof value !== 'object' || !('sessionID' in value) || !('localID' in value))
    return undefined
  if (typeof value.sessionID !== 'number' || typeof value.localID !== 'number') return undefined
  const key = { sessionID: value.sessionID, localID: value.localID }
  // Layers without an override key share the unset GUID, so it identifies none of them.
  return isUnsetGuid(key) ? undefined : key
}

/** A path segment addresses a record by GUID or by its stable override key. */
export function recordMatches(record: NodeChange, guid: GUID): boolean {
  return sameGuid(record.guid, guid) || sameGuid(readOverrideKey(record.overrideKey), guid)
}

export interface StaticMatch {
  count: number
  /** The single matching record, when exactly one exists. */
  record?: NodeChange
  /** The direct child whose subtree holds that record. */
  topChild?: NodeChange
}

/** Source records as a tree: children by saved order, instances as boundaries. */
export function recordTree({ children }: SourceIndex): TreeShape<NodeChange> {
  return {
    childrenOf: (record) => children.get(idOf(record) ?? '') ?? [],
    isInstance: (record) => record.symbolData?.symbolID !== undefined
  }
}

type SavedPropRef = ComponentPropRef & { isDeleted?: boolean }

/** A record's component property references, deleted ones included. */
export function propRefsOf(record: NodeChange): SavedPropRef[] {
  return (record.componentPropRefs ?? []) as SavedPropRef[]
}

/** Whether a record is a slot frame: it shows the content a slot property assigns. */
export function isSlotFrame(record: NodeChange): boolean {
  return propRefsOf(record).some(
    (ref) => ref.componentPropNodeField === 'SLOT_CONTENT_ID' && !ref.isDeleted
  )
}

/**
 * Find a segment among a record's static descendants, searching through ordinary
 * containers but never into an instance.
 */
export function findStaticSegment(index: SourceIndex, parentId: string, guid: GUID): StaticMatch {
  const { count, match, top } = findWithinBoundary(
    index.children.get(parentId) ?? [],
    recordTree(index),
    (record) => recordMatches(record, guid)
  )
  return { count, record: match, topChild: top }
}

/** Whether a path resolves in a component's own source tree, following raw instance links. */
export function resolvesInSourceComponent(
  index: SourceIndex,
  componentId: GUID,
  path: readonly GUID[]
): boolean {
  let sourceId = guidToString(componentId)
  for (const [position, segment] of path.entries()) {
    const source = index.sources.get(sourceId)
    if (!source) return false
    if (position === 0 && recordMatches(source, segment)) continue
    const { record } = findStaticSegment(index, sourceId, segment)
    if (!record) return false
    if (position === path.length - 1) return true
    if (!record.symbolData?.symbolID) return false
    sourceId = guidToString(record.symbolData.symbolID)
  }
  return false
}

/** The nearest component holding a record, the record included. */
export function definitionOf({ sources }: SourceIndex, id: string): string | undefined {
  const seen = new Set<string>()
  for (let current: string | undefined = id; current !== undefined && !seen.has(current);) {
    seen.add(current)
    const record = sources.get(current)
    if (!record) return undefined
    if (record.type === 'SYMBOL') return current
    current = parentIdOf(record)
  }
  return undefined
}

/** Follow raw symbol references to the component definition an instance ultimately expands. */
export function terminalComponent(index: SourceIndex, id: string): string {
  let current = id
  const seen = new Set<string>()
  while (!seen.has(current)) {
    seen.add(current)
    const record = index.sources.get(current)
    if (record?.type !== 'INSTANCE' || !record.symbolData?.symbolID) return current
    current = guidToString(record.symbolData.symbolID)
  }
  return current
}
