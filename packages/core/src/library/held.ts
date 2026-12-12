import type {
  EnabledLibraryBinding,
  LibraryAssetRecord,
  LibraryLocation,
  SceneGraph
} from '@open-pencil/scene-graph'

import type {
  ComponentLibraryManifest,
  ComponentLibraryRevision,
  LibraryVersionAssets
} from './types'

/** What a document keeps of a revision's assets (`EnabledLibraryBinding.assets`). */
export function libraryAssetRecords(manifest: ComponentLibraryManifest): LibraryAssetRecord[] {
  return manifest.assets.map(({ key, type, name, description, contentHash }) => ({
    key,
    type,
    name,
    description,
    contentHash
  }))
}

/**
 * Has the document use `revision` of its library: it keeps where the library is, `location` or
 * the place it already kept, and the revision's assets, so it can tell what a newer revision
 * changed without reading this one.
 */
export function bindLibraryRevision(
  graph: SceneGraph,
  revision: ComponentLibraryRevision,
  location: LibraryLocation | undefined = graph.enabledLibraries.get(revision.manifest.libraryId)
    ?.location
): void {
  const { libraryId, revisionId } = revision.manifest
  graph.enabledLibraries.set(libraryId, {
    libraryId,
    revisionId,
    enabled: true,
    name: revision.manifest.name,
    ...(location ? { location } : {}),
    assets: libraryAssetRecords(revision.manifest)
  })
}

/**
 * The assets of `revisionId` of a library as the document keeps them, from its binding; undefined
 * when it uses another revision, or enabled the library before documents kept them.
 */
export function heldLibraryAssets(
  graph: SceneGraph,
  libraryId: string,
  revisionId: string
): LibraryAssetRecord[] | undefined {
  const binding = graph.enabledLibraries.get(libraryId)
  return binding?.revisionId === revisionId ? binding.assets : undefined
}

/**
 * The version `binding` uses as updates compare it, from the assets the document keeps; null for
 * a binding from before documents kept them, whose version must be read back.
 */
export function heldLibraryVersion(
  graph: SceneGraph,
  binding: EnabledLibraryBinding
): { manifest: LibraryVersionAssets } | null {
  const assets = heldLibraryAssets(graph, binding.libraryId, binding.revisionId)
  return assets
    ? { manifest: { libraryId: binding.libraryId, revisionId: binding.revisionId, assets } }
    : null
}

/** The content hash an asset had in a revision of one library, as the document keeps it. */
export type HeldAssetHashes = (revisionId: string, assetKey: string) => string | undefined

/**
 * The content hashes the document keeps for the assets of a library's revisions: in its binding's
 * assets, or on the definitions it copied from them. Read once, so asking for many assets walks
 * the document once. Undefined where it keeps neither, and the revision must be read.
 */
export function heldAssetHashes(graph: SceneGraph, libraryId: string): HeldAssetHashes {
  const copied = new Map<string, string>()
  const key = (revisionId: string, assetKey: string) => `${revisionId}\u0000${assetKey}`
  for (const node of graph.getAllNodes()) {
    const source = node.librarySource
    if (source?.contentHash === undefined || source.identity.libraryId !== libraryId) continue
    const at = key(source.identity.revisionId, source.identity.assetKey)
    if (!copied.has(at)) copied.set(at, source.contentHash)
  }
  return (revisionId, assetKey) => {
    const listed = heldLibraryAssets(graph, libraryId, revisionId)?.find(
      (asset) => asset.key === assetKey
    )
    return listed ? listed.contentHash : copied.get(key(revisionId, assetKey))
  }
}
