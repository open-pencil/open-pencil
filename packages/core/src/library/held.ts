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

/**
 * The content hash `assetKey` had in `revisionId` of a library, as the document keeps it: in its
 * binding's assets, or on the definition it copied from that revision. Undefined when it keeps
 * neither, and the revision must be read.
 */
export function heldAssetHash(
  graph: SceneGraph,
  libraryId: string,
  revisionId: string,
  assetKey: string
): string | undefined {
  const listed = heldLibraryAssets(graph, libraryId, revisionId)?.find(
    (asset) => asset.key === assetKey
  )
  if (listed) return listed.contentHash
  for (const node of graph.getAllNodes()) {
    const source = node.librarySource
    if (
      source?.contentHash !== undefined &&
      source.identity.libraryId === libraryId &&
      source.identity.revisionId === revisionId &&
      source.identity.assetKey === assetKey
    ) {
      return source.contentHash
    }
  }
  return undefined
}
