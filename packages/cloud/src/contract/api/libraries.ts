import { oc } from '@orpc/contract'
import * as v from 'valibot'

import { objectUploadSchema } from '../documents'
import {
  cloudLibraryDownloadSchema,
  cloudLibraryIdSchema,
  cloudLibrarySchema,
  createLibraryUploadSchema,
  publishLibrarySchema
} from '../libraries'
import { DOCUMENT_ERRORS, LIBRARY_ERRORS } from './errors'
import {
  documentParamsSchema,
  documentVersionParamsSchema,
  uuidParamSchema,
  workspaceParamsSchema
} from './params'
import { at } from './route'

const route = oc.errors({ ...DOCUMENT_ERRORS, ...LIBRARY_ERRORS })

const libraryParamsSchema = v.object({
  workspaceId: uuidParamSchema,
  libraryId: cloudLibraryIdSchema
})

/**
 * A workspace's libraries: documents its editors published, each at the version they last
 * published it at, which anyone in the workspace may use.
 */
export const librariesContract = {
  list: route
    .meta(at('GET', '/workspaces/{workspaceId}/libraries'))
    .input(v.object({ params: workspaceParamsSchema }))
    .output(v.object({ libraries: v.array(cloudLibrarySchema) })),
  download: route
    .meta(at('GET', '/workspaces/{workspaceId}/libraries/{libraryId}'))
    .input(
      v.object({
        params: libraryParamsSchema,
        query: v.object({ revisionId: v.optional(v.pipe(v.string(), v.minLength(1))) })
      })
    )
    .output(cloudLibraryDownloadSchema),
  createUpload: route
    .meta(at('POST', '/documents/{documentId}/library/uploads', { successStatus: 201 }))
    .input(v.object({ params: documentParamsSchema, body: createLibraryUploadSchema }))
    .output(v.object({ id: v.pipe(v.string(), v.uuid()), upload: objectUploadSchema })),
  publish: route
    .meta(at('POST', '/documents/{documentId}/versions/{versionId}/library'))
    .input(v.object({ params: documentVersionParamsSchema, body: publishLibrarySchema }))
    .output(v.object({ library: cloudLibrarySchema }))
}
