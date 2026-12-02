import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

import { symbolDataOf, symbolOverridesOf } from '../instance-overrides/types'
import { variableModeIds } from '../node-change/variable/maps'
import { guidKey } from './entry'
import { scannedRecords } from './scan'

/** The id of the nearest record of `type` from `id` up through its parents, itself included. */
function nearestOfType(
  byId: ReadonlyMap<string, NodeChange>,
  id: string,
  type: string
): string | undefined {
  const seen = new Set<string>()
  for (let current = byId.get(id); current;) {
    const currentId = guidKey(current.guid)
    if (!currentId || seen.has(currentId)) return undefined
    seen.add(currentId)
    if (current.type === type) return currentId
    const parent = guidKey(current.parentIndex?.guid)
    current = parent ? byId.get(parent) : undefined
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
}

function componentUseIndex(records: readonly NodeChange[]): ComponentUseIndex {
  const instancesOf = new Map<string, string[]>()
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
  }
  return { byId: recordsById(records), instancesOf }
}

function usePages({ byId, instancesOf }: ComponentUseIndex, componentIds: readonly string[]) {
  const nearest = (id: string, type: string) => nearestOfType(byId, id, type)
  const pages = new Set<string>()
  const visited = new Set<string>()
  const pending = [...componentIds]
  for (let componentId = pending.pop(); componentId !== undefined; componentId = pending.pop()) {
    if (visited.has(componentId)) continue
    visited.add(componentId)
    for (const instanceId of instancesOf.get(componentId) ?? []) {
      const page = nearest(instanceId, 'CANVAS')
      if (page) pages.add(page)
      const owner = nearest(instanceId, 'SYMBOL')
      if (owner) pending.push(owner)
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

function modeUsePages(byId: ReadonlyMap<string, NodeChange>, modeIds: readonly string[]): string[] {
  const wanted = new Set(modeIds)
  const setsWanted = (source: Record<string, unknown>) =>
    variableModeIds(source).some((modeId) => wanted.has(modeId))
  const pages = new Set<string>()
  for (const [id, record] of byId) {
    if (!(setsWanted(record) || symbolOverridesOf(record).some(setsWanted))) {
      continue
    }
    const page = nearestOfType(byId, id, 'CANVAS')
    if (page) {
      pages.add(page)
    }
  }
  return [...pages]
}

export function figArchiveModeUsePages(bytes: ArrayBuffer, modeIds: readonly string[]): string[] {
  return modeUsePages(archiveComponentUses(bytes).byId, modeIds)
}

/** `figRecordPages` over an encoded archive, reading only what it needs of each record. */
export function figArchiveRecordPages(
  bytes: ArrayBuffer,
  ids: readonly string[]
): (string | undefined)[] {
  const { byId } = archiveComponentUses(bytes)
  return ids.map((id) => nearestOfType(byId, id, 'CANVAS'))
}
