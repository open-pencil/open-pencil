import { oc } from '@orpc/contract'
import * as v from 'valibot'

import {
  communityDocumentsSchema,
  communityDownloadQuerySchema,
  communityDownloadSchema
} from '../community'
import { documentImageLinkSchema, requestImageLinksSchema } from '../documents'
import {
  cloudLibraryDownloadSchema,
  cloudLibraryIdSchema,
  communityLibrarySchema
} from '../libraries'
import { DOCUMENT_ERRORS } from './errors'
import { documentParamsSchema } from './params'
import { at } from './route'

const route = oc.errors(DOCUMENT_ERRORS)

/**
 * The community gallery for anyone, signed in or not: the list, a document or one of its named
 * versions to open read-only, the links of its images, and the libraries its documents publish.
 * A deployment without a gallery answers not found.
 */
export const communityContract = {
  list: route.meta(at('GET', '/community', { outputStructure: 'detailed' })).output(
    v.object({
      /** The gallery changes on a publish; a few minutes' copy spares the database repeat visits. */
      headers: v.object({ 'cache-control': v.string() }),
      body: communityDocumentsSchema
    })
  ),
  document: route
    .meta(at('GET', '/community/{documentId}/document'))
    .input(v.object({ params: documentParamsSchema, query: communityDownloadQuerySchema }))
    .output(communityDownloadSchema),
  imageLinks: route
    .meta(at('POST', '/community/{documentId}/images'))
    .input(v.object({ params: documentParamsSchema, body: requestImageLinksSchema }))
    .output(v.object({ images: v.array(documentImageLinkSchema) })),
  /** The gallery's libraries, which any workspace may use read-only, each at its newest revision. */
  libraries: route.meta(at('GET', '/community/libraries', { outputStructure: 'detailed' })).output(
    v.object({
      headers: v.object({ 'cache-control': v.string() }),
      body: v.object({ libraries: v.array(communityLibrarySchema) })
    })
  ),
  /** A revision of a gallery library, its newest by default, and where to download its file. */
  library: route
    .meta(at('GET', '/community/libraries/{libraryId}'))
    .input(
      v.object({
        params: v.object({ libraryId: cloudLibraryIdSchema }),
        query: v.object({ revisionId: v.optional(v.pipe(v.string(), v.minLength(1))) })
      })
    )
    .output(cloudLibraryDownloadSchema)
}
