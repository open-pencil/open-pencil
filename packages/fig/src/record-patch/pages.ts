import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

import { slotContentDependencies } from '../document/component/dependencies'
import { symbolDataOf, symbolOverridesOf } from '../instance-overrides/types'
import { guidKey } from './entry'
import { scannedRecords } from './scan'

/** A record's id and record, then its parents', nearest first; a missing parent or a cycle ends it. */
function* selfAndAncestors(
  byId: ReadonlyMap<string, NodeChange>,
  id: string
): Generator<[string, NodeChange]> {
  const seen = new Set<string>()
  for (let current = byId.get(id); current;) {
    const currentId = guidKey(current.guid)
    if (!currentId || seen.has(currentId)) return
    seen.add(currentId)
    yield [currentId, current]
    const parent = guidKey(current.parentIndex?.guid)
    current = parent ? byId.get(parent) : undefined
  }
}

/** The id of the nearest record of `type` from `id` up through its parents, itself included. */
function nearestOfType(
  byId: ReadonlyMap<string, NodeChange>,
  id: string,
  type: string
): string | undefined {
  for (const [currentId, record] of selfAndAncestors(byId, id)) {
    if (record.type === type) return currentId
  }
  return undefined
}

function recordsById(records: readonly NodeChange[]): Map<string, NodeChange> {
  const byId = new Map<string, NodeChange>()
  for (const record of records) {
    const id = guidKey(record.guid)
    if (id) byId.set(id, record)
  }
  return byId
}

/** The page each record is on, by its GUID, through its parents; undefined off every page. */
export function figRecordPages(
  records: readonly NodeChange[],
  ids: readonly string[]
): (string | undefined)[] {
  const byId = recordsById(records)
  return ids.map((id) => nearestOfType(byId, id, 'CANVAS'))
}

/** The records by GUID, and the instances that use each component, directly or by a swap. */
interface ComponentUseIndex {
  byId: ReadonlyMap<string, NodeChange>
  instancesOf: ReadonlyMap<string, readonly string[]>
  slotUsers: ReadonlyMap<string, readonly string[]>
}

function componentUseIndex(records: readonly NodeChange[]): ComponentUseIndex {
  const instancesOf = new Map<string, string[]>()
  const slotUsers = new Map<string, string[]>()
  const use = (componentId: string | undefined, instanceId: string) => {
    if (!componentId) return
    const instances = instancesOf.get(componentId) ?? []
    instances.push(instanceId)
    instancesOf.set(componentId, instances)
  }
  for (const record of records) {
    const id = guidKey(record.guid)
    if (!id || record.type !== 'INSTANCE') continue
    use(guidKey(symbolDataOf(record)?.symbolID), id)
    for (const override of symbolOverridesOf(record)) use(guidKey(override.overriddenSymbolID), id)
    for (const contentId of slotContentDependencies(record)) {
      const users = slotUsers.get(contentId) ?? []
      users.push(id)
      slotUsers.set(contentId, users)
    }
  }
  return { byId: recordsById(records), instancesOf, slotUsers }
}

function usePages(
  { byId, instancesOf, slotUsers }: ComponentUseIndex,
  componentIds: readonly string[]
) {
  const nearest = (id: string, type: string) => nearestOfType(byId, id, type)
  const pages = new Set<string>()
  const visited = new Set<string>()
  const pending = [...componentIds]
  const visitedInstances = new Set<string>()
  const pendingInstances: string[] = []
  while (pending.length > 0 || pendingInstances.length > 0) {
    const componentId = pending.pop()
    if (componentId !== undefined) {
      if (visited.has(componentId)) continue
      visited.add(componentId)
      for (const instance of instancesOf.get(componentId) ?? []) pendingInstances.push(instance)
      continue
    }
    const instance = pendingInstances.pop()
    if (instance === undefined || visitedInstances.has(instance)) continue
    visitedInstances.add(instance)
    const page = nearest(instance, 'CANVAS')
    if (page) pages.add(page)
    const owner = nearest(instance, 'SYMBOL')
    if (owner) pending.push(owner)

    // A slot frame lives on the internal canvas, but its instances are displayed by the
    // records that assign that frame. Follow those uses as well as the saved parent chain.
    if (slotUsers.size === 0) continue
    for (const [id] of selfAndAncestors(byId, instance)) {
      for (const user of slotUsers.get(id) ?? []) pendingInstances.push(user)
    }
  }
  return [...pages]
}

/**
 * The pages whose instances use these components, directly or through a component that nests
 * one of them. Their records carry overrides and sizes derived from the components.
 */
export function figComponentUsePages(
  records: readonly NodeChange[],
  componentIds: readonly string[]
): string[] {
  return usePages(componentUseIndex(records), componentIds)
}

/** Each archive's records and component uses, scanned once: its bytes are never written to. */
const archiveIndexes = new WeakMap<ArrayBuffer, ComponentUseIndex>()

function archiveComponentUses(bytes: ArrayBuffer): ComponentUseIndex {
  let index = archiveIndexes.get(bytes)
  if (!index) {
    index = componentUseIndex(scannedRecords(bytes))
    archiveIndexes.set(bytes, index)
  }
  return index
}

/** `figComponentUsePages` over an encoded archive, reading only what it needs of each record. */
export function figArchiveComponentUsePages(
  bytes: ArrayBuffer,
  componentIds: readonly string[]
): string[] {
  return usePages(archiveComponentUses(bytes), componentIds)
}

/** `figRecordPages` over an encoded archive, reading only what it needs of each record. */
export function figArchiveRecordPages(
  bytes: ArrayBuffer,
  ids: readonly string[]
): (string | undefined)[] {
  const { byId } = archiveComponentUses(bytes)
  return ids.map((id) => nearestOfType(byId, id, 'CANVAS'))
}
