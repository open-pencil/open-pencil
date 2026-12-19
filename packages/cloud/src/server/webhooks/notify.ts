import { userIdText } from '#cloud/server/db'
import type { CloudDatabase } from '#cloud/server/db'
import type { TransactionalEmailService } from '#cloud/server/email/types'
import type { Transaction } from 'kysely'

import type { WebhookPause } from './delivery'

/**
 * Queues an email to a workspace's admins that the server paused one of its webhooks, in their
 * own language, in the transaction that paused it. Each pause is told once: its key names the
 * endpoint and when it was paused.
 */
export async function notifyWebhookPaused(
  database: Transaction<CloudDatabase>,
  email: TransactionalEmailService,
  publicURL: string,
  pause: WebhookPause,
  now = new Date()
): Promise<void> {
  const admins = await database
    .selectFrom('workspaceMember')
    .innerJoin('workspace', 'workspace.id', 'workspaceMember.workspaceId')
    .innerJoin('user', (join) => join.onRef(userIdText, '=', 'workspaceMember.userId'))
    .select([
      'workspace.name as workspaceName',
      'workspaceMember.userId',
      'user.email',
      'user.locale'
    ])
    .where('workspaceMember.workspaceId', '=', pause.workspaceId)
    .where('workspaceMember.role', '=', 'admin')
    .execute()
  for (const admin of admins) {
    await email.enqueue(
      {
        idempotencyKey: `webhook-paused/${pause.endpointId}/${now.getTime()}/${admin.userId}`,
        kind: 'webhook-paused',
        recipientEmail: admin.email,
        recipientLocale: admin.locale,
        payload: {
          workspaceName: admin.workspaceName,
          endpointURL: pause.url,
          reason: pause.reason,
          manageURL: publicURL
        }
      },
      database
    )
  }
}
