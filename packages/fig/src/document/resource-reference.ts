import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

/** Record identities by key, then by version (`''` for a record without one), first record first. */
function resourceKeys(resources: readonly NodeChange[]) {
  const keys = new Map<string, Map<string, string[]>>()
  for (const resource of resources) {
    if (!resource.guid || typeof resource.key !== 'string') continue
    const versions = keys.get(resource.key) ?? new Map<string, string[]>()
    const version = typeof resource.version === 'string' ? resource.version : ''
    const ids = versions.get(version) ?? []
    const id = guidToString(resource.guid)
    if (!ids.includes(id)) ids.push(id)
    versions.set(version, ids)
    keys.set(resource.key, versions)
  }
  return keys
}

/**
 * Exact versioned lookup; explicit unversioned records win, otherwise ambiguous keys reject.
 * Of records sharing a key and version, which name one library asset, the first answers;
 * `candidates` lists them all.
 */
export function createResourceResolver(resources: readonly NodeChange[]) {
  const keys = resourceKeys(resources)
  const candidates = (reference: NodeChange['variableSetID']): readonly string[] => {
    if (reference?.guid) return [guidToString(reference.guid)]
    const asset = reference?.assetRef
    if (!asset) return []
    const versions = keys.get(asset.key)
    if (asset.version) return versions?.get(asset.version) ?? []
    if (versions?.has('')) return versions.get('') ?? []
    return versions?.size === 1 ? (versions.values().next().value ?? []) : []
  }
  return Object.assign(
    (reference: NodeChange['variableSetID']): string | undefined => candidates(reference)[0],
    { candidates }
  )
}

/** Finds the record a style, variable set, or component reference names. */
export type ResourceResolver = ReturnType<typeof createResourceResolver>

/**
 * Records past the first of a key and version, which Figma never writes: OpenPencil 0.17 saved
 * one each time a paste brought in a library style or variable the document already had, and
 * opening such a document makes them its own (`makeDuplicateResourcesLocal` in Core).
 * Remove in 0.19.
 */
export function duplicateResourceIds(resources: readonly NodeChange[]): string[] {
  return [...resourceKeys(resources).values()].flatMap((versions) =>
    [...versions.values()].flatMap((ids) => ids.slice(1))
  )
}
