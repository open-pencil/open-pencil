import { isComponentSetRecord } from '#fig/node-change/convert'
import { idOf, parentIdOf } from '#fig/records/identity'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'

import { bringsEveryVariant, isDeletedStyle } from '../dependency-closure'
import { recordDependencies } from '../record-dependencies'
import type { ResourceResolver } from '../resource-reference'

/** Which components reading a document's pages builds, by GUID, found while the archive opens. */
export interface ComponentNeeds {
  readonly pageIds: readonly string[]
  /**
   * By page, component, or other layer records name, what reading it builds besides it. Each
   * target leads on to its own, as the dependency closure does.
   */
  readonly targets: ReadonlyMap<string, ReadonlySet<string>>
}

/** Styles and shader definitions, which hold no layers and matter for what they name alone. */
const isDefinition = (record: NodeChange | undefined): boolean =>
  record?.styleType !== undefined || record?.type === 'CODE_COMPONENT'

const ignoreExternalPreferred = (): void => undefined

/**
 * Collects a document's `ComponentNeeds` from its records, whole and prepared as page reads have
 * them, which the archive's are only while it opens. Reading them again later would decode the
 * whole document a second time.
 */
export function createComponentNeeds(
  sources: ReadonlyMap<string, NodeChange>,
  resolveReference: ResourceResolver
) {
  const named = new Map<string, string[]>()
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
      const isSet = isComponentSetRecord(record)
      if (isSet) {
        sets.add(id)
      }
      if (isSet || record.type === 'CANVAS' || record.type === 'SYMBOL') {
        holders.add(id)
      }
      if (isDeletedStyle(record)) {
        return
      }
      const { components, slotContent, others } = recordDependencies(
        record,
        sources,
        resolveReference,
        ignoreExternalPreferred
      )
      const targets: string[] = []
      for (const dependency of [components, slotContent, ...others]) {
        for (const target of dependency) {
          targets.push(target)
        }
      }
      if (targets.length > 0) {
        named.set(id, targets)
      }
    },

    needs(): ComponentNeeds {
      const leadsToLayers = (target: string): boolean =>
        named.has(target) || !isDefinition(sources.get(target))
      const leading: Array<[string, string[]]> = []
      for (const [id, targets] of named) {
        const kept = targets.filter(leadsToLayers)
        if (kept.length > 0) {
          leading.push([id, kept])
        }
        for (const target of kept) {
          holders.add(target)
        }
      }
      const isSet = (record: NodeChange): boolean => sets.has(idOf(record) ?? '')
      const needs = new Map<string, Set<string>>()
      const need = (holder: string | undefined, targets: readonly string[]): void => {
        if (holder === undefined) {
          return
        }
        const held = needs.get(holder) ?? new Set<string>()
        for (const target of targets) {
          held.add(target)
        }
        needs.set(holder, held)
      }
      for (const [id, targets] of leading) {
        need(holderOf(id), targets)
      }
      for (const id of holders) {
        const record = sources.get(id)
        if (!record || record.type === 'CANVAS') {
          continue
        }
        const parentId = parentIdOf(record)
        need(holderOf(parentId), [id])
        const parent = record.type === 'SYMBOL' ? sources.get(parentId ?? '') : undefined
        if (parentId !== undefined && parent && bringsEveryVariant(parent, sources, isSet)) {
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
