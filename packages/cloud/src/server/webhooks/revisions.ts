import type { CloudDocumentKind } from '#cloud/contract'
import type { CloudDatabase } from '#cloud/server/db'
import type { Transaction } from 'kysely'

import type { WebhookRecorder } from './record'
import { layerStatusChanges } from './statuses'

/**
 * Tells the workspace's webhooks what a document's new current revision, saved or restored,
 * changed: its content, which they hear of once per burst of saves, and the statuses of its
 * layers. Statuses are compared only where both revisions reported theirs, so a save after one
 * that reported none, as an older editor's, never takes the blame for what came before it; a
 * document's first revision is compared with no statuses.
 */
export async function recordRevisionEvents(
  webhooks: WebhookRecorder,
  transaction: Transaction<CloudDatabase>,
  change: {
    userId: string
    workspaceId: string
    document: { id: string; name: string; kind: CloudDocumentKind }
    previousRevisionId: string | null
    revisionId: string
  }
): Promise<void> {
  const { workspaceId, previousRevisionId, revisionId } = change
  const document = webhooks.document(change.document)
  const actor = { userId: change.userId }
  await webhooks.record(transaction, {
    workspaceId,
    type: 'document.changed',
    actor,
    data: { document, revision: { id: revisionId, savedAt: new Date().toISOString() } }
  })
  const reported = async (id: string) =>
    (
      await transaction
        .selectFrom('documentRevision')
        .select('statuses')
        .where('id', '=', id)
        .executeTakeFirstOrThrow()
    ).statuses
  const next = await reported(revisionId)
  const previous = previousRevisionId ? await reported(previousRevisionId) : []
  if (!next || !previous) return
  const layers = layerStatusChanges(previous, next)
  if (layers.length === 0) return
  await webhooks.record(transaction, {
    workspaceId,
    type: 'status.changed',
    actor,
    data: { document, revision: { id: revisionId }, layers }
  })
}
