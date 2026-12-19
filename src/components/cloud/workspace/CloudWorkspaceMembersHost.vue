<script setup lang="ts">
import { computed, watch } from 'vue'

import { MAX_WEBHOOK_ENDPOINTS } from '@open-pencil/cloud/contract'
import { useMessages } from '@open-pencil/vue/i18n'

import {
  changeWorkspaceRole,
  deleteWorkspace,
  inviteToWorkspace,
  lastInvitation,
  lastResent,
  leaveWorkspace,
  membersBusy,
  membersFailure,
  membersLoading,
  membersOpen,
  membersSelf,
  membersWorkspace,
  removeWorkspaceMember,
  renameWorkspace,
  resendWorkspaceInvitation,
  revokeWorkspaceInvitation,
  workspaceMembers,
  type WorkspaceFailure
} from '@/app/cloud/workspaces/manage'
import {
  createWorkspaceWebhook,
  deleteWorkspaceWebhook,
  editWebhook,
  loadWebhookDeliveries,
  redeliverWorkspaceWebhook,
  rotateWorkspaceWebhookSecret,
  setWorkspaceWebhookEnabled,
  showWebhook,
  showWebhookList,
  testWorkspaceWebhook,
  updateWorkspaceWebhook,
  webhookDeliveries,
  webhookDeliveriesLoading,
  webhookEndpoints,
  webhookSecret,
  webhooksIncluded,
  webhooksShown,
  webhooksBusy,
  webhooksFailure,
  webhooksLoading,
  webhookView,
  type WebhookFailure
} from '@/app/cloud/workspaces/webhooks'
import { useHeldContent } from '@/components/ui/overlay/held'

import CloudWorkspaceMembersDialog from './CloudWorkspaceMembersDialog.vue'
import CloudWorkspaceWebhooks from './webhooks/CloudWorkspaceWebhooks.vue'

/** The one Members dialog, for whichever workspace Home opened it from. */
const t = useMessages('cloud/editor')
const webhookMessages = useMessages('cloud/webhooks')
// Leaving or deleting the workspace drops it; the dialog closes and keeps drawing it as it fades.
const workspace = useHeldContent(membersWorkspace)
watch(membersWorkspace, (current) => {
  if (!current) membersOpen.value = false
})
const failure = computed(() => {
  const kind = membersFailure.value
  if (!kind) return null
  const words: Record<WorkspaceFailure, string> = {
    'not-empty': t.value.workspaceNotEmpty,
    'cleanup-pending': t.value.workspaceCleanupPending,
    'already-member': t.value.workspaceAlreadyMember,
    'last-admin': t.value.workspaceLastAdmin,
    forbidden: t.value.workspaceForbidden,
    'not-found': t.value.workspaceNotFound,
    unavailable: t.value.workspaceFailed
  }
  return words[kind]
})
/** A refused address shows on the form's address field rather than above the tab. */
const webhookFailure = computed(() => {
  const kind = webhooksFailure.value
  if (!kind || kind === 'address-refused') return null
  const words: Record<Exclude<WebhookFailure, 'address-refused'>, string> = {
    'limit-reached': webhookMessages.value.failedLimit({ count: MAX_WEBHOOK_ENDPOINTS }),
    plan: webhookMessages.value.failedPlan,
    paused: webhookMessages.value.failedPaused,
    forbidden: webhookMessages.value.failedForbidden,
    'not-found': webhookMessages.value.failedNotFound,
    unavailable: webhookMessages.value.failed
  }
  return words[kind]
})
const addressRefused = computed(() =>
  webhooksFailure.value === 'address-refused' ? webhookMessages.value.webhookURLRefused : null
)
const shownDeliveries = computed(() => {
  const view = webhookView.value
  const shown = webhookDeliveries.value
  return view.kind === 'endpoint' && shown?.endpointId === view.endpointId ? shown.deliveries : null
})
const shownSecret = computed(() => {
  const view = webhookView.value
  const secret = webhookSecret.value
  return view.kind === 'endpoint' && secret?.endpointId === view.endpointId ? secret.secret : null
})
</script>

<template>
  <CloudWorkspaceMembersDialog
    v-if="workspace"
    v-model:open="membersOpen"
    :workspace-name="workspace.name"
    :can-manage="workspace.role === 'admin'"
    :self="membersSelf"
    :members="workspaceMembers"
    :loading="membersLoading"
    :busy="membersBusy"
    :failure="failure"
    :invitation-link="lastInvitation?.link ?? null"
    :resent="lastResent"
    :webhooks="webhooksShown"
    @rename="renameWorkspace"
    @invite="inviteToWorkspace"
    @revoke="revokeWorkspaceInvitation"
    @resend="resendWorkspaceInvitation"
    @change-role="changeWorkspaceRole"
    @remove="removeWorkspaceMember"
    @leave="leaveWorkspace"
    @delete="deleteWorkspace"
  >
    <template #webhooks>
      <CloudWorkspaceWebhooks
        :endpoints="webhookEndpoints"
        :view="webhookView"
        :loading="webhooksLoading"
        :busy="webhooksBusy"
        :failure="webhookFailure"
        :address-refused="addressRefused"
        :secret="shownSecret"
        :deliveries="shownDeliveries"
        :deliveries-loading="webhookDeliveriesLoading"
        :included="webhooksIncluded"
        @list="showWebhookList"
        @show="showWebhook"
        @edit="editWebhook"
        @create="createWorkspaceWebhook"
        @update="updateWorkspaceWebhook"
        @delete="deleteWorkspaceWebhook"
        @rotate="rotateWorkspaceWebhookSecret"
        @test="testWorkspaceWebhook"
        @refresh="loadWebhookDeliveries"
        @redeliver="redeliverWorkspaceWebhook"
        @enable="setWorkspaceWebhookEnabled"
      />
    </template>
  </CloudWorkspaceMembersDialog>
</template>
