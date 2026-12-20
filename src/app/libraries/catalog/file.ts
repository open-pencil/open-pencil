import * as v from 'valibot'

import {
  encodeStoredLibraryRevision,
  MAX_LIBRARY_REVISION_BYTES,
  readLibraryRevision,
  storedLibraryRevisionSchema
} from '@open-pencil/core/library'
import type { ComponentLibraryRevision } from '@open-pencil/core/library'

const textDecoder = new TextDecoder()
const textEncoder = new TextEncoder()

const revisionSchema = v.pipe(v.string(), v.parseJson(), storedLibraryRevisionSchema)

/** A library revision as a remote catalog stores it: one JSON file. */
export function encodeLibraryRevisionFile(revision: ComponentLibraryRevision): Uint8Array {
  return textEncoder.encode(JSON.stringify(encodeStoredLibraryRevision(revision)))
}

/**
 * The revision a remote catalog's file holds, once it is the one asked for and passes
 * validation; a file past the size limit is refused before it is read.
 */
export async function decodeLibraryRevisionFile(
  bytes: Uint8Array,
  expected: { libraryId: string; revisionId: string }
): Promise<ComponentLibraryRevision> {
  if (bytes.byteLength > MAX_LIBRARY_REVISION_BYTES)
    throw new Error('Component library revision exceeds size limit')
  const parsed = v.safeParse(revisionSchema, textDecoder.decode(bytes))
  if (!parsed.success)
    throw new Error(`Invalid component library revision: ${v.summarize(parsed.issues)}`)
  const { manifest } = parsed.output
  if (manifest.libraryId !== expected.libraryId || manifest.revisionId !== expected.revisionId) {
    throw new Error('Library revision identity mismatch')
  }
  return readLibraryRevision(parsed.output)
}
