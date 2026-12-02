import { librariesContract } from '#cloud/contract'
import { libraryTokenRoutes } from '#cloud/server/api/tokens'
import { documentErrors } from '#cloud/server/documents/procedures'
import { grantReach, type SignedInProcedureContext } from '#cloud/server/tokens'
import { ORPCError } from '@orpc/client'
import { implement } from '@orpc/server'

import { LibraryTakenError } from './errors'
import type { DocumentLibraries } from './service'

/** Answers a library's ID held by another document with its code. */
async function libraryErrors<T>(options: { next: () => Promise<T> }): Promise<T> {
  try {
    return await options.next()
  } catch (error) {
    if (error instanceof LibraryTakenError) throw new ORPCError('library_taken', { cause: error })
    throw error
  }
}

/** A workspace's libraries, as the contract describes them, for the signed-in actor. */
export function createDocumentLibraryProcedures(service: DocumentLibraries) {
  const libraries = implement(librariesContract)
    .$context<SignedInProcedureContext>()
    .use(grantReach(libraryTokenRoutes))
    .use(documentErrors)
    .use(libraryErrors)
  return libraries.router({
    list: libraries.list.handler(async ({ context, input }) => ({
      libraries: await service.list(context.actor.userId, input.params.workspaceId)
    })),
    download: libraries.download.handler(async ({ context, input }) =>
      service.download(
        context.actor.userId,
        input.params.workspaceId,
        input.params.libraryId,
        input.query.revisionId
      )
    ),
    createUpload: libraries.createUpload.handler(async ({ context, input }) =>
      service.createUpload(context.actor.userId, input.params.documentId, input.body)
    ),
    publish: libraries.publish.handler(async ({ context, input }) => ({
      library: await service.publish(
        context.actor.userId,
        input.params.documentId,
        input.params.versionId,
        input.body
      )
    }))
  })
}
