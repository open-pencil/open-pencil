import type { SceneGraph, SceneNode, VariableCollection } from '@open-pencil/scene-graph'

import type { LibraryThumbnailRenderer } from './thumbnails'

/**
 * The revision format this build writes. 3 records instance overrides by layer path, which builds
 * that read only 2 would misread, so they refuse it instead.
 */
export const COMPONENT_LIBRARY_SCHEMA_VERSION = 3 as const

/** The revision formats this build reads: 2, whose overrides are keyed by copy ids, migrates. */
export const READABLE_LIBRARY_SCHEMA_VERSIONS = [2, COMPONENT_LIBRARY_SCHEMA_VERSION] as const

/**
 * The format a revision was published in, which it keeps once read: its ID hashes it, so a
 * catalog checks a format-2 revision against the version it was published with.
 */
export type LibrarySchemaVersion = (typeof READABLE_LIBRARY_SCHEMA_VERSIONS)[number]

/** What a library publishes: components and sets to insert, shared styles, and variable collections. */
export type LibraryAssetType = 'COMPONENT' | 'COMPONENT_SET' | 'STYLE' | 'VARIABLE_COLLECTION'

export type LibraryComponentAssetType = Extract<LibraryAssetType, 'COMPONENT' | 'COMPONENT_SET'>

export interface LibraryAssetDescriptor {
  key: string
  type: LibraryAssetType
  name: string
  description: string
  /** The revision's layer for a component, set, or style; its collection for a collection. */
  sourceId: string
  contentHash: string
  /** A PNG of the asset as published, for catalogs that cannot draw the revision. */
  thumbnail?: Uint8Array
}

export interface ComponentLibraryManifest {
  schemaVersion: LibrarySchemaVersion
  libraryId: string
  name: string
  revisionId: string
  previousRevisionId: string | null
  publishedAt: string
  description: string
  assets: LibraryAssetDescriptor[]
}

export interface ComponentLibraryRevision {
  manifest: ComponentLibraryManifest
  graph: SceneGraph
}

export interface PublishLibraryInput {
  libraryId: string
  name: string
  graph: SceneGraph
  description?: string
  previousRevisionId?: string | null
  /** The components, sets, styles, and collections to publish; every publishable one by default. */
  assetIds?: string[]
  publishedAt?: string
  /** Draws the components' thumbnails; a revision published without it has none. */
  renderThumbnail?: LibraryThumbnailRenderer
  /**
   * The graph holds layers copied from revisions, as a selective publication's does, so each
   * keeps the layer identity it carries and updates pair it with the layer it was.
   */
  keepLayerIdentities?: boolean
}

export interface LibrarySummary {
  libraryId: string
  name: string
  latestRevisionId: string
  publishedAt: string
  assetCount: number
  /** The license it is shared under, as an SPDX identifier, where its catalog says. */
  license?: string
}

export interface StoredLibraryLatestManifest {
  schemaVersion: LibrarySchemaVersion
  summary: LibrarySummary
}

/**
 * A library's version its reader already holds, read and checked from the file with this checksum,
 * or null. The revision's ID alone doesn't tell: it leaves out the library's name, and two places
 * can publish the same assets under one library ID.
 */
export type HeldLibraryRevision = (
  revisionId: string,
  checksum: string
) => Promise<ComponentLibraryRevision | null>

export interface LibraryCatalog {
  listLibraries(): Promise<LibrarySummary[]>
  /**
   * A version of a library, by default its newest. A catalog whose files take long to parse may
   * answer with the reader's own copy from `held`, once the library's file proves intact.
   */
  getRevision(
    libraryId: string,
    revisionId?: string,
    held?: HeldLibraryRevision
  ): Promise<ComponentLibraryRevision>
  publishRevision(input: PublishLibraryInput): Promise<ComponentLibraryRevision>
}

/** What updates compare of an asset, which a document keeps of the version it uses. */
export type LibraryAssetSummary = Pick<
  LibraryAssetDescriptor,
  'key' | 'type' | 'name' | 'description' | 'contentHash'
>

/** A version of a library as updates compare it: its assets, without their content. */
export interface LibraryVersionAssets {
  libraryId: string
  revisionId: string
  assets: readonly LibraryAssetSummary[]
}

export type LibraryAssetChange =
  | { kind: 'added'; asset: LibraryAssetDescriptor }
  | { kind: 'removed'; asset: LibraryAssetSummary }
  | {
      kind: 'modified' | 'renamed'
      previous: LibraryAssetSummary
      asset: LibraryAssetDescriptor
    }

export interface PortableLibrarySnapshot {
  graph: SceneGraph
  /** The published components, sets, and styles, as the snapshot's layers. */
  assetRoots: SceneNode[]
  /** The published collections, as the snapshot's. */
  collections: VariableCollection[]
}
