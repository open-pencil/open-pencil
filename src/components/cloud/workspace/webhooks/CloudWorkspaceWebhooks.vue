<script setup lang="ts">
import { computed } from 'vue'

import {
  MAX_WEBHOOK_ENDPOINTS,
  type CreateWebhookEndpointInput,
  type UpdateWebhookEndpointInput,
  type WebhookDelivery,
  type WebhookEndpoint
} from '@open-pencil/cloud/contract'
import { useMessages } from '@open-pencil/vue/i18n'

import type { WebhookView } from '@/app/cloud/workspaces/webhooks'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'

import { cloudWorkspace } from '../ui'
import CloudWorkspaceWebhooksEndpoint from './CloudWorkspaceWebhooksEndpoint.vue'
import CloudWorkspaceWebhooksForm from './CloudWorkspaceWebhooksForm.vue'
import { webhookState } from './events'

/**
 * A workspace's webhooks, for its admins: the list, each by its address, description, how many
 * events it hears about, and whether it sends; one webhook with its deliveries; or the form that
 * adds or edits one. Which of these shows is `view`, which the owner moves on as changes land.
 */
const {
  endpoints = null,
  view = { kind: 'list' },
  loading = false,
  busy = false,
  failure = null,
  addressRefused = null,
  secret = null,
  deliveries = null,
  deliveriesLoading = false,
  included = true
} = defineProps<{
  endpoints?: WebhookEndpoint[] | null
  view?: WebhookView
  loading?: boolean
  busy?: boolean
  /** Why the last change was refused, already worded. */
  failure?: string | null
  /** Why the server refused the address in the form, already worded. */
  addressRefused?: string | null
  /** The signing secret just made for the webhook shown, which can't be shown again. */
  secret?: string | null
  /** The shown webhook's recent deliveries, newest first. */
  deliveries?: WebhookDelivery[] | null
  deliveriesLoading?: boolean
  /**
   * Whether the plan has webhooks. Without them, the webhooks left can only be turned off and
   * deleted.
   */
  included?: boolean
}>()
const emit = defineEmits<{
  list: []
  show: [endpointId: string]
  edit: [endpointId: string | null]
  create: [input: CreateWebhookEndpointInput]
  update: [endpointId: string, input: UpdateWebhookEndpointInput]
  delete: [endpointId: string]
  rotate: [endpointId: string]
  test: [endpointId: string]
  refresh: [endpointId: string]
  redeliver: [endpointId: string, deliveryId: string]
  enable: [endpointId: string, enabled: boolean]
}>()

const ui = cloudWorkspace()
const t = useMessages('cloud/webhooks')

const all = computed(() => endpoints ?? [])
const full = computed(() => all.value.length >= MAX_WEBHOOK_ENDPOINTS)
const rows = computed(() =>
  all.value.map((endpoint) => ({ endpoint, state: webhookState(endpoint, t.value) }))
)
/** The webhook the view names, once the list has it. */
const shown = computed(() =>
  view.kind === 'list' || view.endpointId === null
    ? null
    : (all.value.find((endpoint) => endpoint.id === view.endpointId) ?? null)
)
</script>

<template>
  <div :class="ui.stack()">
    <AppAlert v-if="failure" tone="error" :heading="failure" />

    <CloudWorkspaceWebhooksForm
      v-if="included && view.kind === 'form' && (view.endpointId === null || shown)"
      :key="view.endpointId ?? 'new'"
      :endpoint="shown"
      :busy="busy"
      :address-refused="addressRefused"
      @create="(input) => emit('create', input)"
      @update="(input) => shown && emit('update', shown.id, input)"
      @cancel="shown ? emit('show', shown.id) : emit('list')"
    />

    <CloudWorkspaceWebhooksEndpoint
      v-else-if="view.kind === 'endpoint' && shown"
      :endpoint="shown"
      :secret="secret"
      :deliveries="deliveries"
      :deliveries-loading="deliveriesLoading"
      :busy="busy"
      :included="included"
      @back="emit('list')"
      @edit="emit('edit', shown.id)"
      @test="emit('test', shown.id)"
      @rotate="emit('rotate', shown.id)"
      @delete="emit('delete', shown.id)"
      @refresh="emit('refresh', shown.id)"
      @redeliver="(deliveryId) => shown && emit('redeliver', shown.id, deliveryId)"
      @enable="(enabled) => shown && emit('enable', shown.id, enabled)"
    />

    <template v-else>
      <p v-if="loading && !endpoints" :class="ui.note()" role="status">{{ t.webhooksLoading }}</p>
      <template v-else-if="all.length">
        <AppAlert v-if="!included" tone="warning" :heading="t.planEnded" />
        <div v-else :class="ui.inline()">
          <p :class="[ui.note(), 'flex-1']">
            {{ full ? t.webhookLimit({ count: MAX_WEBHOOK_ENDPOINTS }) : t.webhooksDescription }}
          </p>
          <AppButton
            size="sm"
            variant="outline"
            :disabled="busy || full"
            @click="emit('edit', null)"
          >
            <template #leading><icon-lucide-plus class="size-3.5" /></template>
            {{ t.addWebhook }}
          </AppButton>
        </div>
        <ul :class="ui.list()">
          <li v-for="row in rows" :key="row.endpoint.id">
            <button type="button" :class="ui.webhookRow()" @click="emit('show', row.endpoint.id)">
              <span :class="ui.person()">
                <span :class="ui.webhookURL()" dir="ltr">{{ row.endpoint.url }}</span>
                <span :class="ui.personEmail()">
                  <template v-if="row.endpoint.description">
                    {{ row.endpoint.description }} ·
                  </template>
                  {{ t.webhookEventCount(row.endpoint.events.length) }}
                </span>
              </span>
              <span :class="ui.webhookState()" :data-state="row.state.state">
                {{ row.state.label }}
              </span>
              <icon-lucide-chevron-right
                class="size-3.5 shrink-0 text-muted"
                data-direction="reading"
                aria-hidden="true"
              />
            </button>
          </li>
        </ul>
      </template>
      <!-- A list that did not load is not an empty one: the failure above says why. -->
      <AppPlaceholder
        v-else-if="endpoints"
        size="compact"
        :fill="false"
        :label="t.noWebhooks"
        :description="t.noWebhooksDescription"
      >
        <template #icon><icon-lucide-webhook class="size-5" /></template>
        <template v-if="included" #action>
          <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('edit', null)">
            <template #leading><icon-lucide-plus class="size-3.5" /></template>
            {{ t.addWebhook }}
          </AppButton>
        </template>
      </AppPlaceholder>
    </template>
  </div>
</template>
