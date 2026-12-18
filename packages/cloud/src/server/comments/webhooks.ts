import { userIdText } from '#cloud/server/db'
import type { CloudDatabase } from '#cloud/server/db'
import type { WebhookRecorder } from '#cloud/server/webhooks/record'
import type { Transaction } from 'kysely'

import { commentExcerpt } from './notify'

/**
 * Tells the document's workspace's webhooks about a comment: a new one, or a thread resolved or
 * reopened, which names the comment that starts it. The event carries the comment's start, and
 * its whole text for endpoints that asked for it.
 */
export async function recordCommentEvent(
  transaction: Transaction<CloudDatabase>,
  webhooks: WebhookRecorder,
  event: {
    type: 'comment.created' | 'comment.resolved' | 'comment.reopened'
    actorId: string
    documentId: string
    threadId: string
    /** The comment the event is about; the thread's first when left out. */
    commentId?: string
  }
): Promise<void> {
  const document = await transaction
    .selectFrom('document')
    .select(['id', 'workspaceId', 'name', 'kind'])
    .where('id', '=', event.documentId)
    .executeTakeFirstOrThrow()
  let query = transaction
    .selectFrom('comment')
    .select(['id', 'authorId', 'importedAuthorName', 'body'])
    .where('threadId', '=', event.threadId)
  query = event.commentId
    ? query.where('id', '=', event.commentId)
    : query.orderBy('createdAt').orderBy('id').limit(1)
  const comment = await query.executeTakeFirst()
  if (!comment) return
  const author = comment.authorId
    ? await transaction
        .selectFrom('user')
        .select('user.name')
        .where(userIdText, '=', comment.authorId)
        .executeTakeFirst()
    : undefined
  await webhooks.record(transaction, {
    workspaceId: document.workspaceId,
    type: event.type,
    actor: { userId: event.actorId },
    data: {
      document: webhooks.document(document),
      comment: {
        id: comment.id,
        threadId: event.threadId,
        author: {
          id: comment.authorId ?? '',
          name: author?.name ?? comment.importedAuthorName ?? ''
        },
        excerpt: await commentExcerpt(comment.body),
        body: comment.body,
        url: webhooks.commentLink(document.id, event.threadId)
      }
    }
  })
}
