import type { SubscribableWebhookEvent, WebhookEndpoint } from '@open-pencil/cloud/contract'
import type { MessagesOf } from '@open-pencil/vue/i18n'

type WebhookMessages = MessagesOf<'cloud/webhooks'>

/** The events a webhook can hear about, grouped by what they are about, with their labels. */
export function webhookEventGroups(t: WebhookMessages): {
  label: string
  events: { type: SubscribableWebhookEvent; label: string }[]
  /** Whether the group's events quote a comment, which a webhook may send whole. */
  quotesComments?: boolean
}[] {
  return [
    {
      label: t.eventGroupDocuments,
      events: [
        { type: 'document.created', label: t.eventDocumentCreated },
        { type: 'document.renamed', label: t.eventDocumentRenamed },
        { type: 'document.trashed', label: t.eventDocumentTrashed },
        { type: 'document.restored', label: t.eventDocumentRestored },
        { type: 'document.deleted', label: t.eventDocumentDeleted },
        { type: 'document.changed', label: t.eventDocumentChanged }
      ]
    },
    {
      label: t.eventGroupVersions,
      events: [{ type: 'version.created', label: t.eventVersionCreated }]
    },
    {
      label: t.eventGroupStatuses,
      events: [{ type: 'status.changed', label: t.eventStatusChanged }]
    },
    {
      label: t.eventGroupComments,
      quotesComments: true,
      events: [
        { type: 'comment.created', label: t.eventCommentCreated },
        { type: 'comment.resolved', label: t.eventCommentResolved },
        { type: 'comment.reopened', label: t.eventCommentReopened }
      ]
    },
    {
      label: t.eventGroupMembers,
      events: [
        { type: 'member.added', label: t.eventMemberAdded },
        { type: 'member.removed', label: t.eventMemberRemoved },
        { type: 'member.role_changed', label: t.eventMemberRoleChanged }
      ]
    },
    {
      label: t.eventGroupInvitations,
      events: [{ type: 'invitation.created', label: t.eventInvitationCreated }]
    }
  ]
}

/** Whether a webhook sends, as its row and page say it. */
export function webhookState(
  endpoint: WebhookEndpoint,
  t: WebhookMessages
): { state: 'active' | 'off' | 'paused'; label: string; description: string | null } {
  if (endpoint.paused === 'disabled')
    return { state: 'off', label: t.webhookOff, description: null }
  if (endpoint.paused === 'failing') {
    return { state: 'paused', label: t.webhookFailing, description: t.webhookFailingDescription }
  }
  if (endpoint.paused === 'gone') {
    return { state: 'paused', label: t.webhookGone, description: t.webhookGoneDescription }
  }
  return { state: 'active', label: t.webhookActive, description: null }
}
