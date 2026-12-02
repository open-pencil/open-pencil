import type { TimestampColumn } from './tables'

/**
 * What a version holds of the library its document was published as there, and the file the
 * editor built of that library revision; see migration 024.
 */
export interface DocumentVersionLibraryColumns {
  libraryId: string | null
  libraryRevisionId: string | null
  libraryName: string | null
  libraryAssetCount: number | null
  libraryPublishedAt: TimestampColumn | null
  libraryObjectId: string | null
}

/** A checkpoint the server kept, or a version someone named; see migration 004. */
export interface DocumentVersionTable extends DocumentVersionLibraryColumns {
  id: string
  documentId: string
  revisionId: string
  kind: 'checkpoint' | 'named'
  name: string | null
  description: string | null
  createdBy: string
  restoredFromVersionId: string | null
  createdAt: TimestampColumn
}
