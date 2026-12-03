import type { SceneGraph } from '../graph'
import { sharedStyleLayers } from '../shared-styles'
import type { SceneNode, Variable, VariableCollection, VariableCollectionMode } from '../types'

/** A library asset's identity: its key and the version references by key carry with it. */
interface LibraryIdentity {
  key?: string
  version?: string
}

function sameAsset(a: LibraryIdentity, b: LibraryIdentity): boolean {
  return !!a.key && a.key === b.key && a.version === b.version
}

/** One string per library asset, to index copies by; none for an asset without a key. */
function assetId({ key, version }: LibraryIdentity): string | undefined {
  return key ? `${key}\u0000${version ?? ''}` : undefined
}

/** A copy without the library key and version it came with: the document's own. */
export function withoutLibraryKey<T extends LibraryIdentity>(item: T): T {
  const copy = { ...item }
  delete copy.key
  delete copy.version
  return copy
}

/** The library key and version a style taken from a library keeps from its file. */
function styleLibraryIdentity(style: SceneNode): LibraryIdentity {
  const { key, version } = style.source.fig.rawNodeFields
  return {
    key: typeof key === 'string' ? key : undefined,
    version: typeof version === 'string' ? version : undefined
  }
}

function matchLibraryStyles(
  target: SceneGraph,
  sourceStyles: Iterable<SceneNode>,
  targetStyles?: ReadonlyMap<string, SceneNode>
): Map<string, string> {
  const incoming = [...sourceStyles].flatMap((style) => {
    const key = assetId(styleLibraryIdentity(style))
    return key && style.source.id ? [{ key, id: style.source.id }] : []
  })
  const styles = new Map<string, string>()
  if (incoming.length === 0) return styles

  const unmatched = new Set(incoming.map((style) => style.key))
  const copies = new Map<string, string>()
  for (const style of (targetStyles ?? sharedStyleLayers(target)).values()) {
    const key = assetId(styleLibraryIdentity(style))
    if (!key || !unmatched.delete(key)) continue
    // Older documents can hold duplicates. Use the first matching copy, as before.
    if (style.source.id) copies.set(key, style.source.id)
    if (unmatched.size === 0) break
  }
  for (const { key, id } of incoming) {
    const copyId = copies.get(key)
    if (copyId) styles.set(id, copyId)
  }
  return styles
}

/** The library mode a mode stands for: the one it came from, or else itself. */
export function libraryModeOf(mode: VariableCollectionMode): string {
  return mode.libraryModeId ?? mode.modeId
}

/**
 * Which of `copy`'s modes each of `collection`'s stands for, or undefined when one has none. A mode
 * takes the copy's mode that came from the same library mode; where there is none, as in a copy
 * made before modes kept that link, an unpaired mode with its name, as `pairModes` in Core's
 * library import pairs them.
 */
function pairedModes(
  collection: VariableCollection,
  copy: VariableCollection
): Map<string, string> | undefined {
  const unpaired = new Map(copy.modes.map((mode) => [mode.modeId, mode]))
  const paired = new Map<string, string>()
  const pair = (
    mode: VariableCollectionMode,
    match: (candidate: VariableCollectionMode) => boolean
  ) => {
    const found = [...unpaired.values()].find(match)
    if (!found) return
    unpaired.delete(found.modeId)
    paired.set(mode.modeId, found.modeId)
  }
  for (const mode of collection.modes)
    pair(mode, (candidate) => candidate.libraryModeId === libraryModeOf(mode))
  for (const mode of collection.modes)
    if (!paired.has(mode.modeId)) pair(mode, (candidate) => candidate.name === mode.name)
  return paired.size === collection.modes.length ? paired : undefined
}

/**
 * How a transfer meets the copies the target already holds of the library resources it brings,
 * so that a document keeps one copy of each library asset, as Figma does: a pasted layer binds
 * to the copy the document has, which the reader would otherwise find twice under one key.
 */
export interface LibraryReuse {
  /** Source collections the target holds, by the target collection holding them. */
  collections: Map<string, string>
  /** Modes of those collections, by the target mode each stands for. */
  modes: Map<string, string>
  /** Source variables the target holds, by the target variable. */
  variables: Map<string, string>
  /** Source styles the target holds, by the style ID layers name the target's copy with. */
  styles: Map<string, string>
  /**
   * Library resources the target holds a copy of that cannot take this one's place, such as a
   * collection whose modes do not pair: the transfer makes them its own, without their key.
   */
  local: Set<string>
}

/**
 * Matches the library resources a transfer brings against the copies the target holds.
 * `targetStyles` is the target's `sharedStyleLayers` when the caller has it already; the target
 * is searched for styles only when the transfer brings one.
 */
export function matchLibraryResources(
  target: SceneGraph,
  source: {
    collections: Iterable<VariableCollection>
    variables: Iterable<Variable>
    styles: Iterable<SceneNode>
  },
  targetStyles?: ReadonlyMap<string, SceneNode>
): LibraryReuse {
  const reuse: LibraryReuse = {
    collections: new Map(),
    modes: new Map(),
    variables: new Map(),
    styles: new Map(),
    local: new Set()
  }
  // A transfer can bring one library asset twice, as a file 0.17 saved can hold it: the first
  // copy is the library's, and the others become the document's own.
  const claimed = new Set<string>()
  const firstCopy = (item: LibraryIdentity & { id: string }): boolean => {
    const identity = assetId(item)
    if (!identity) return true
    if (claimed.has(identity)) {
      reuse.local.add(item.id)
      return false
    }
    claimed.add(identity)
    return true
  }
  const collections = [...target.variableCollections.values()]
  for (const collection of source.collections) {
    if (!firstCopy(collection)) continue
    const copy = collections.find((candidate) => sameAsset(candidate, collection))
    if (!copy) continue
    const modes = copy.deleted ? undefined : pairedModes(collection, copy)
    if (!modes) {
      reuse.local.add(collection.id)
      continue
    }
    reuse.collections.set(collection.id, copy.id)
    for (const [mode, targetMode] of modes) reuse.modes.set(mode, targetMode)
  }
  const variables = [...target.variables.values()]
  for (const variable of source.variables) {
    if (!firstCopy(variable)) continue
    const copy = variables.find((candidate) => sameAsset(candidate, variable))
    if (!copy) continue
    if (reuse.collections.get(variable.collectionId) === copy.collectionId && !copy.deleted)
      reuse.variables.set(variable.id, copy.id)
    else reuse.local.add(variable.id)
  }
  reuse.styles = matchLibraryStyles(target, source.styles, targetStyles)
  return reuse
}
