<script setup lang="ts">
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/vue-table'
import { computed, h, ref } from 'vue'

import type { WebhookDelivery, WebhookEndpoint } from '@open-pencil/cloud/contract'
import { useMessages } from '@open-pencil/vue/i18n'

import { useDateFormat } from '@/app/i18n/date'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppConfirmationDialog from '@/components/ui/dialog/AppConfirmationDialog.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppCopyField from '@/components/ui/input/AppCopyField.vue'
import { useHeldContent } from '@/components/ui/overlay/held'
import AppDataTable from '@/components/ui/table/AppDataTable.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

import { cloudWorkspace } from '../ui'
import { webhookState } from './events'

/**
 * One webhook: its address and state with a switch that turns it off or on, the signing secret
 * just made for it, shown this once, its actions (Edit, Send test, Rotate secret, Delete, the last
 * two asked once more), and what was last sent to it, each delivery with its answer and Resend.
 * Nothing is sent to a paused webhook, so it offers neither Send test nor Resend until it is on;
 * once the plan has no webhooks, it can only be turned off and deleted.
 */
const {
  endpoint,
  secret = null,
  deliveries = null,
  deliveriesLoading = false,
  busy = false,
  included = true
} = defineProps<{
  endpoint: WebhookEndpoint
  /** The signing secret just made, which can't be shown again. */
  secret?: string | null
  /** Its recent deliveries, newest first; `null` until they load. */
  deliveries?: WebhookDelivery[] | null
  deliveriesLoading?: boolean
  busy?: boolean
  /** Whether the plan has webhooks, which editing and sending need. */
  included?: boolean
}>()
const emit = defineEmits<{
  back: []
  edit: []
  test: []
  rotate: []
  delete: []
  refresh: []
  redeliver: [deliveryId: string]
  enable: [enabled: boolean]
}>()

const ui = cloudWorkspace()
const t = useMessages('cloud/webhooks')
const common = useMessages('common')
const dates = useDateFormat()
const state = computed(() => webhookState(endpoint, t.value))
const enabled = computed(() => endpoint.paused === null)
/** Sending needs the plan and a webhook that is on. */
const sends = computed(() => included && enabled.value)

const confirming = ref<'rotate' | 'delete' | null>(null)
const confirmingShown = useHeldContent(confirming)
const confirmation = computed(() => {
  if (confirmingShown.value === 'delete') {
    return {
      heading: t.value.deleteWebhookHeading({ address: endpoint.url }),
      description: t.value.deleteWebhookDescription,
      confirm: t.value.deleteWebhook,
      tone: 'danger' as const
    }
  }
  return {
    heading: t.value.rotateSecretHeading,
    description: t.value.rotateSecretDescription,
    confirm: t.value.rotateSecretConfirm,
    tone: 'warning' as const
  }
})
function confirm() {
  const pending = confirming.value
  confirming.value = null
  if (pending === 'delete') emit('delete')
  else if (pending === 'rotate') emit('rotate')
}

const statusLabels = computed<Record<WebhookDelivery['status'], string>>(() => ({
  pending: t.value.deliveryPending,
  delivered: t.value.deliveryDelivered,
  failed: t.value.deliveryFailed
}))

const features = tableFeatures({ columnMeta: {} })
const column = createColumnHelper<typeof features, WebhookDelivery>()
const columns = column.columns([
  column.accessor('type', {
    header: () => t.value.deliveryEvent,
    // An event's name may break before a dot, where a narrow table or a longer language needs room.
    cell: (cell) =>
      h(
        'code',
        { class: ui.deliveryCode(), dir: 'ltr' },
        cell
          .getValue()
          .split('.')
          .flatMap((part, index) => (index === 0 ? [part] : [h('wbr'), `.${part}`]))
      )
  }),
  column.accessor('status', {
    header: () => t.value.deliveryStatus,
    // What the receiver answered goes under the status, so the row's time keeps to one line.
    cell: ({ row: { original: delivery } }) => {
      const response =
        delivery.responseStatus === null
          ? (delivery.error ?? '')
          : `HTTP ${delivery.responseStatus}`
      return h('span', { class: ui.deliveryOutcome() }, [
        h(
          'span',
          { class: ui.deliveryStatus(), 'data-status': delivery.status },
          statusLabels.value[delivery.status]
        ),
        response &&
          h('span', { class: ui.deliveryResponse(), dir: 'ltr', title: response }, response)
      ])
    }
  }),
  column.accessor('createdAt', {
    header: () => t.value.deliveryTime,
    cell: (cell) => dates.relative(cell.getValue()),
    meta: { class: 'whitespace-nowrap' }
  }),
  column.accessor('attempts', {
    header: () => t.value.deliveryAttempts,
    meta: { class: 'w-14 text-end tabular-nums' }
  }),
  column.display({
    id: 'actions',
    header: () => t.value.deliveryActions,
    meta: { actions: true, class: 'w-20 text-end' },
    cell: ({ row: { original: delivery } }) =>
      sends.value &&
      h(
        AppButton,
        {
          size: 'xs',
          variant: 'link',
          disabled: busy,
          onClick: () => emit('redeliver', delivery.id)
        },
        () => t.value.resendDelivery
      )
  })
])
const rows = computed(() => deliveries ?? [])
const table = useTable({
  features,
  columns,
  data: rows,
  getRowId: (delivery: WebhookDelivery) => delivery.id
})
const tableLoading = computed(() => {
  if (!deliveriesLoading) return false
  return deliveries ? 'refresh' : 'first'
})
</script>

<template>
  <div :class="ui.stack()">
    <div :class="ui.webhookHeader()">
      <AppButton size="sm" variant="ghost" @click="emit('back')">
        <template #leading>
          <icon-lucide-chevron-left class="size-3.5" data-direction="reading" />
        </template>
        {{ t.allWebhooks }}
      </AppButton>
    </div>
    <section :class="ui.section()">
      <p :class="ui.webhookURL()" dir="ltr">{{ endpoint.url }}</p>
      <p v-if="endpoint.description" :class="ui.personDetail()">{{ endpoint.description }}</p>
      <p :class="ui.personDetail()">
        <span :class="ui.webhookState()" :data-state="state.state">{{ state.label }}</span>
        · {{ t.webhookEventCount(endpoint.events.length) }}
      </p>
      <div :class="ui.webhookActions()">
        <template v-if="included">
          <AppButton size="sm" variant="outline" :disabled="busy" @click="emit('edit')">
            {{ t.editWebhook }}
          </AppButton>
          <AppButton
            v-if="sends"
            size="sm"
            variant="outline"
            :disabled="busy"
            @click="emit('test')"
          >
            {{ t.sendTest }}
          </AppButton>
          <AppButton size="sm" variant="outline" :disabled="busy" @click="confirming = 'rotate'">
            {{ t.rotateSecret }}
          </AppButton>
        </template>
        <AppButton
          size="sm"
          color="error"
          variant="outline"
          :disabled="busy"
          @click="confirming = 'delete'"
        >
          {{ t.deleteWebhook }}
        </AppButton>
      </div>
    </section>

    <AppAlert v-if="!included" tone="warning" :heading="t.planEnded" />
    <AppAlert v-else-if="state.description" tone="warning" :heading="state.label">
      {{ state.description }}
    </AppAlert>

    <!-- Without the plan a webhook can be turned off, never back on. -->
    <div v-if="included || enabled" :class="ui.switchRow()">
      <span :class="ui.person()">
        <span :class="ui.personName()">{{ t.webhookEnabled }}</span>
        <span v-if="included" :class="ui.personDetail()">{{ t.webhookEnabledHint }}</span>
      </span>
      <AppSwitch
        :model-value="enabled"
        :label="t.webhookEnabled"
        :disabled="busy"
        @update:model-value="(on) => emit('enable', on)"
      />
    </div>

    <AppAlert v-if="secret" tone="success" :heading="t.secretHeading">
      <div :class="ui.secret()">
        <p>{{ t.secretDescription }}</p>
        <AppCopyField :value="secret" :copy-label="t.copySecret" :copied-label="common.copied" />
      </div>
    </AppAlert>

    <section :class="ui.section()">
      <div :class="ui.inline()">
        <h3 :class="[ui.sectionTitle(), 'flex-1']">{{ t.recentDeliveries }}</h3>
        <AppButton size="xs" variant="ghost" :disabled="deliveriesLoading" @click="emit('refresh')">
          <template #leading><icon-lucide-refresh-cw class="size-3" /></template>
          {{ common.refresh }}
        </AppButton>
      </div>
      <AppDataTable
        :table="table"
        :label="t.recentDeliveries"
        :loading="tableLoading"
        :loading-label="t.deliveriesLoading"
      >
        <template #empty>
          <AppPlaceholder
            size="compact"
            :fill="false"
            :label="t.noDeliveries"
            :description="t.noDeliveriesDescription"
          >
            <template #icon><icon-lucide-send class="size-5" /></template>
          </AppPlaceholder>
        </template>
      </AppDataTable>
    </section>
  </div>
  <AppConfirmationDialog
    :open="confirming !== null"
    :tone="confirmation.tone"
    :heading="confirmation.heading"
    :description="confirmation.description"
    :confirm-label="confirmation.confirm"
    @update:open="(isOpen) => !isOpen && (confirming = null)"
    @confirm="confirm"
  />
</template>
