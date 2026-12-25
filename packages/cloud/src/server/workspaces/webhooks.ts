import type { WorkspaceRole } from '#cloud/contract'
import { userIdText } from '#cloud/server/db'
import type { WebhookRecorder } from '#cloud/server/webhooks/record'

import type { WorkspaceDatabase } from './repository'

/** The name a member goes by, for the events about them. */
async function memberName(database: WorkspaceDatabase, memberId: string): Promise<string> {
  const user = await database
    .selectFrom('user')
    .select('user.name')
    .where(userIdText, '=', memberId)
    .executeTakeFirst()
  return user?.name ?? ''
}

/** Tells the workspace's webhooks someone's role changed, when it did. */
export async function recordRoleChanged(
  database: WorkspaceDatabase,
  webhooks: WebhookRecorder,
  change: {
    workspaceId: string
    actorId: string
    memberId: string
    role: WorkspaceRole
    previousRole: WorkspaceRole
  }
): Promise<void> {
  if (change.role === change.previousRole) return
  await webhooks.record(database, {
    workspaceId: change.workspaceId,
    type: 'member.role_changed',
    actor: { userId: change.actorId },
    data: {
      member: {
        id: change.memberId,
        name: await memberName(database, change.memberId),
        role: change.role
      },
      previousRole: change.previousRole
    }
  })
}

/** Tells the workspace's webhooks someone left it or was removed from it. */
export async function recordMemberRemoved(
  database: WorkspaceDatabase,
  webhooks: WebhookRecorder,
  removal: { workspaceId: string; actorId: string; memberId: string }
): Promise<void> {
  await webhooks.record(database, {
    workspaceId: removal.workspaceId,
    type: 'member.removed',
    actor: { userId: removal.actorId },
    data: {
      member: { id: removal.memberId, name: await memberName(database, removal.memberId) }
    }
  })
}

/** Tells the workspace's webhooks someone joined it, through an invitation they accepted. */
export async function recordMemberAdded(
  database: WorkspaceDatabase,
  webhooks: WebhookRecorder,
  member: { workspaceId: string; userId: string; name: string; role: WorkspaceRole }
): Promise<void> {
  await webhooks.record(database, {
    workspaceId: member.workspaceId,
    type: 'member.added',
    actor: { userId: member.userId, name: member.name },
    data: { member: { id: member.userId, name: member.name, role: member.role } }
  })
}

/** Tells the workspace's webhooks someone was invited to it. */
export async function recordInvited(
  database: WorkspaceDatabase,
  webhooks: WebhookRecorder,
  invitation: {
    workspaceId: string
    actorId: string
    id: string
    email: string
    role: WorkspaceRole
  }
): Promise<void> {
  const { workspaceId, actorId, ...invited } = invitation
  await webhooks.record(database, {
    workspaceId,
    type: 'invitation.created',
    actor: { userId: actorId },
    data: { invitation: invited }
  })
}
