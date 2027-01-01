import { idOf, parentIdOf } from '#fig/instance-overrides/source-index'
import { isComponentSetRecord } from '#fig/node-change/convert'

import type { NodeChange, Paint } from '@open-pencil/kiwi/fig/codec'
import { appendAll } from '@open-pencil/std/arrays'

import type { ResourceResolver } from '../resource-reference'
import { vectorStyleTable } from '../style-dependencies'
import {
  componentDependencies,
  patternSourceDependencies,
  slotContentDependencies
} from './dependencies'

/** Which components reading a document's pages builds, by GUID, found while the archive opens. */
export interface ComponentNeeds {
  readonly pageIds: readonly string[]
  /**
   * By page, component, or other layer records name, what reading it builds besides it. Each
   * target leads on to its own, as the dependency closure does.
   */
  readonly targets: ReadonlyMap<string, readonly string[]>
}

const hasPattern = (paints: readonly Paint[] | undefined): boolean =>
  paints?.some((paint) => paint.type === 'PATTERN') ?? false

function mayNameLayers(record: NodeChange): boolean {
  return (
    record.symbolData !== undefined ||
    record.componentPropDefs !== undefined ||
    record.componentPropAssignments !== undefined ||
    [record, ...vectorStyleTable(record), ...(record.textData?.styleOverrideTable ?? [])].some(
      ({ fillPaints, strokePaints, textDecorationFillPaints }) =>
        [fillPaints, strokePaints, textDecorationFillPaints].some(hasPattern)
    )
  )
}

const ignoreExternalPreferred = (): void => undefined

/**
 * Collects a document's `ComponentNeeds` from its records, whole, as the archive's are only while
 * it opens. Reading them again later would decode the whole document a second time.
 */
export function createComponentNeeds(
  sources: ReadonlyMap<string, NodeChange>,
  resolveReference: ResourceResolver
) {
  const named: Array<[string, string[]]> = []
  const holders = new Set<string>()
  const sets = new Set<string>()

  const holderOf = (recordId: string | undefined): string | undefined => {
    const seen = new Set<string>()
    for (let id = recordId; id !== undefined && !seen.has(id);) {
      if (holders.has(id)) {
        return id
      }
      seen.add(id)
      const record = sources.get(id)
      id = record && parentIdOf(record)
    }
    return undefined
  }

  return {
    add(record: NodeChange): void {
      const id = idOf(record)
      if (id === undefined) {
        return
      }
      const isSet = record.type === 'FRAME' && isComponentSetRecord(record)
      if (isSet) {
        sets.add(id)
      }
      if (isSet || record.type === 'CANVAS' || record.type === 'SYMBOL') {
        holders.add(id)
      }
      if (!mayNameLayers(record)) {
        return
      }
      const targets = [
        ...componentDependencies(record, resolveReference, ignoreExternalPreferred),
        ...slotContentDependencies(record),
        ...patternSourceDependencies(record)
      ]
      if (targets.length > 0) {
        named.push([id, targets])
      }
    },

    needs(): ComponentNeeds {
      for (const [, targets] of named) {
        for (const target of targets) {
          holders.add(target)
        }
      }
      const needs = new Map<string, string[]>()
      const need = (holder: string | undefined, targets: readonly string[]): void => {
        if (holder === undefined) {
          return
        }
        const list = needs.get(holder)
        if (list) {
          appendAll(list, targets)
        } else {
          needs.set(holder, [...targets])
        }
      }
      for (const [id, targets] of named) {
        need(holderOf(id), targets)
      }
      for (const id of holders) {
        const record = sources.get(id)
        if (!record || record.type === 'CANVAS') {
          continue
        }
        const parentId = parentIdOf(record)
        need(holderOf(parentId), [id])
        if (record.type === 'SYMBOL' && parentId !== undefined && sets.has(parentId)) {
          need(id, [parentId])
        }
      }
      const pageIds = [...holders].filter((id) => sources.get(id)?.type === 'CANVAS')
      return { pageIds, targets: needs }
    }
  }
}

/** Every component and named layer that reading the pages not loaded yet builds, by GUID. */
export function neededByUnloadedPages(
  { pageIds, targets }: ComponentNeeds,
  loadedPageIds: ReadonlySet<string>
): ReadonlySet<string> {
  const needed = new Set<string>()
  const pending = pageIds.filter((id) => !loadedPageIds.has(id))
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    for (const target of targets.get(id) ?? []) {
      if (!needed.has(target)) {
        needed.add(target)
        pending.push(target)
      }
    }
  }
  return needed
}
