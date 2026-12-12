import * as v from 'valibot'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import {
  OPEN_PENCIL_PLUGIN_DATA,
  readPluginData,
  withPluginData
} from '@open-pencil/scene-graph/plugin-data'

import { ensureLibraryAssetKeys } from './asset-keys'
import { createLibraryRevision } from './revision'
import { storedLibraryRevisionSchema } from './schema'
import {
  deserializeLibraryRevision,
  encodeStoredLibraryValue,
  serializeLibraryRevision
} from './serialization'
import { readSourceLibraryPublication, writeSourceLibraryPublication } from './source-publication'
import type { ComponentLibraryRevision, PublishLibraryInput } from './types'
import { LibraryRevisionIntegrityError, validateLibraryRevision } from './validation'

const { publishedLibraryRevision } = OPEN_PENCIL_PLUGIN_DATA

/**
 * Keeps `revision` in the library's own document as the version it published, so the file is the
 * library wherever it goes. Its images join the document's own under their SHA-1, which a `.fig`
 * stores them by, and the revision names them by that instead of holding them twice.
 */
export function writePublishedLibraryRevision(
  graph: SceneGraph,
  revision: ComponentLibraryRevision
): void {
  const root = graph.getNode(graph.rootId)
  if (!root) return
  const serialized = serializeLibraryRevision(revision)
  const images = serialized.graph.images.map(([name, bytes]): [string, string] => {
    const hash = computeImageHash(bytes)
    if (!graph.images.has(hash)) graph.images.set(hash, bytes)
    return [name, hash]
  })
  const stored = encodeStoredLibraryValue({
    ...serialized,
    graph: { ...serialized.graph, images: [] }
  })
  graph.updateNode(root.id, {
    pluginData: withPluginData(root.pluginData, publishedLibraryRevision, {
      revision: stored,
      images
    })
  })
}

/**
 * The version the document last published as a library, read back with its images and checked as
 * a catalog checks a revision; null when it published none.
 */
export async function readPublishedLibraryRevision(
  graph: SceneGraph
): Promise<ComponentLibraryRevision | null> {
  const stored = readPluginData(graph.getNode(graph.rootId)?.pluginData, publishedLibraryRevision)
  if (!stored) return null
  const parsed = v.safeParse(storedLibraryRevisionSchema, stored.revision)
  if (!parsed.success) {
    throw new LibraryRevisionIntegrityError(
      `Invalid published library revision: ${v.summarize(parsed.issues)}`
    )
  }
  const images = stored.images.map(([name, hash]): [string, Uint8Array] => {
    const bytes = graph.images.get(hash)
    if (!bytes) throw new LibraryRevisionIntegrityError(`Published library image missing: ${hash}`)
    return [name, bytes]
  })
  const revision = deserializeLibraryRevision({
    ...parsed.output,
    graph: { ...parsed.output.graph, images }
  })
  await validateLibraryRevision(revision)
  return revision
}

/**
 * Records `revision` as what the document publishes: the version itself and the publication the
 * next one follows.
 */
export function keepLibraryPublication(
  graph: SceneGraph,
  revision: ComponentLibraryRevision
): void {
  writePublishedLibraryRevision(graph, revision)
  writeSourceLibraryPublication(graph, {
    libraryId: revision.manifest.libraryId,
    revisionId: revision.manifest.revisionId,
    name: revision.manifest.name
  })
}

/** A publication of a whole document into itself (`publishLibraryInDocument`). */
export type DocumentPublicationInput = Omit<
  PublishLibraryInput,
  'graph' | 'previousRevisionId' | 'keepLayerIdentities'
>

/**
 * Publishes the document as a library into itself, as a library file publishes: every component,
 * style, and collection it can publish, unless `assetIds` picks some, following the version it
 * last published of the same library. A component without an asset key takes one from its name.
 */
export async function publishLibraryInDocument(
  graph: SceneGraph,
  input: DocumentPublicationInput
): Promise<ComponentLibraryRevision> {
  ensureLibraryAssetKeys(graph, input.assetIds)
  const kept = readSourceLibraryPublication(graph)
  const previousRevisionId = kept?.libraryId === input.libraryId ? kept.revisionId : null
  const revision = await createLibraryRevision({ ...input, graph, previousRevisionId })
  keepLibraryPublication(graph, revision)
  return revision
}
