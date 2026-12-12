import {
  heldAssetHashes,
  libraryIdentityForComponent,
  type ComponentLibraryRevision,
  type LibrarySummary
} from '@open-pencil/core/library'

import type { EditorStore } from '@/app/editor/session'

export interface LibraryAssetUpdateGroup {
  libraryId: string
  assetKey: string
  name: string
  instanceIds: string[]
  currentPageCount: number
  allPagesCount: number
}

/** Reads a library revision, or the latest one when `revisionId` is left out. */
export type LibraryRevisionReader = (
  libraryId: string,
  revisionId?: string
) => Promise<ComponentLibraryRevision>

function pageIdForNode(editor: EditorStore, nodeId: string): string | null {
  let node = editor.graph.getNode(nodeId)
  while (node?.parentId) {
    const parent = editor.graph.getNode(node.parentId)
    if (parent?.type === 'CANVAS') return parent.id
    node = parent
  }
  return null
}

export function scopeLibraryUpdateGroups(
  editor: EditorStore,
  groups: LibraryAssetUpdateGroup[],
  allPages: boolean
): LibraryAssetUpdateGroup[] {
  if (allPages) return groups
  return groups.flatMap((group) => {
    const instanceIds = group.instanceIds.filter(
      (instanceId) => pageIdForNode(editor, instanceId) === editor.state.currentPageId
    )
    return instanceIds.length > 0
      ? [{ ...group, instanceIds, currentPageCount: instanceIds.length }]
      : []
  })
}

/** An instance of a library asset from a revision older than the library's latest. */
type OutdatedInstance = { nodeId: string; assetKey: string; revisionId: string }

/** The document's instances from an older revision of each listed library, by library ID. */
function outdatedInstances(
  editor: EditorStore,
  summaries: readonly LibrarySummary[]
): Map<string, OutdatedInstance[]> {
  const latest = new Map(summaries.map((summary) => [summary.libraryId, summary.latestRevisionId]))
  const byLibrary = new Map<string, OutdatedInstance[]>()
  for (const node of editor.graph.getAllNodes()) {
    if (node.type !== 'INSTANCE' || !node.componentId) continue
    const identity = libraryIdentityForComponent(editor.graph, node.componentId)
    if (!identity) continue
    const latestId = latest.get(identity.libraryId)
    if (!latestId || identity.revisionId === latestId) continue
    const instances = byLibrary.get(identity.libraryId) ?? []
    instances.push({
      nodeId: node.id,
      assetKey: identity.assetKey,
      revisionId: identity.revisionId
    })
    byLibrary.set(identity.libraryId, instances)
  }
  return byLibrary
}

/**
 * Groups the document's instances of each library asset whose content changed between the
 * revision the instance comes from and the library's latest one. Only the libraries the document
 * has older instances of are read, so a listed library it does not use is never downloaded.
 */
export async function collectLibraryUpdateGroups(
  editor: EditorStore,
  summaries: readonly LibrarySummary[],
  getRevision: LibraryRevisionReader
): Promise<LibraryAssetUpdateGroup[]> {
  const groups: LibraryAssetUpdateGroup[] = []
  const outdated = outdatedInstances(editor, summaries)
  for (const summary of summaries) {
    const instances = outdated.get(summary.libraryId)
    if (!instances) continue
    const latest = await getRevision(summary.libraryId, summary.latestRevisionId)
    const assets = new Map(latest.manifest.assets.map((asset) => [asset.key, asset]))
    const previousAssetsByRevision = new Map<string, Map<string, string>>()
    const instancesByAsset = new Map<string, string[]>()
    const heldHash = heldAssetHashes(editor.graph, summary.libraryId)
    // The hashes a revision's assets had, read back only where the document keeps none.
    const previousHash = async (revisionId: string, assetKey: string) => {
      const held = heldHash(revisionId, assetKey)
      if (held !== undefined) return held
      let previousAssets = previousAssetsByRevision.get(revisionId)
      if (!previousAssets) {
        const previous = await getRevision(summary.libraryId, revisionId)
        previousAssets = new Map(
          previous.manifest.assets.map((asset) => [asset.key, asset.contentHash])
        )
        previousAssetsByRevision.set(revisionId, previousAssets)
      }
      return previousAssets.get(assetKey)
    }
    for (const { nodeId, assetKey, revisionId } of instances) {
      const latestAsset = assets.get(assetKey)
      if (!latestAsset) continue
      if ((await previousHash(revisionId, assetKey)) === latestAsset.contentHash) continue
      const ids = instancesByAsset.get(assetKey) ?? []
      ids.push(nodeId)
      instancesByAsset.set(assetKey, ids)
    }
    for (const [assetKey, instanceIds] of instancesByAsset) {
      const asset = assets.get(assetKey)
      if (!asset) continue
      groups.push({
        libraryId: summary.libraryId,
        assetKey,
        name: asset.name,
        instanceIds,
        currentPageCount: instanceIds.length,
        allPagesCount: instanceIds.length
      })
    }
  }
  return groups
}
