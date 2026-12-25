<script setup lang="ts">
import { parseURL } from 'ufo'
import { computed, ref, useId } from 'vue'

import type {
  CreateWebhookEndpointInput,
  SubscribableWebhookEvent,
  UpdateWebhookEndpointInput,
  WebhookEndpoint
} from '@open-pencil/cloud/contract'
import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppFormField from '@/components/ui/input/AppFormField.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

import { cloudWorkspace } from '../ui'
import { webhookEventGroups } from './events'

/** The longest description the server keeps. */
const DESCRIPTION_MAX_LENGTH = 200

/**
 * Adding a webhook, or editing one: its address, what it is for, the events it hears about by
 * group, and whether comment events carry the whole comment; an existing one can also be turned
 * off, or back on, which resumes one the server paused. The parent mounts it afresh for each
 * webhook, so its fields start from `endpoint`.
 */
const {
  endpoint = null,
  busy = false,
  addressRefused = null
} = defineProps<{
  /** The webhook to edit; `null` adds one. */
  endpoint?: WebhookEndpoint | null
  busy?: boolean
  /** Why the server refused the address, already worded. */
  addressRefused?: string | null
}>()
const emit = defineEmits<{
  create: [input: CreateWebhookEndpointInput]
  update: [input: UpdateWebhookEndpointInput]
  cancel: []
}>()

const ui = cloudWorkspace()
const t = useMessages('cloud/webhooks')
const common = useMessages('common')
const id = useId()

const url = ref(endpoint?.url ?? '')
const description = ref(endpoint?.description ?? '')
const events = ref(new Set<SubscribableWebhookEvent>(endpoint?.events))
const includeCommentText = ref(endpoint?.includeCommentText ?? false)
const wasEnabled = endpoint ? endpoint.paused === null : true
const enabled = ref(wasEnabled)
const urlChecked = ref(false)
const eventsChecked = ref(false)
/** The address last sent, whose refusal shows until the address changes. */
const submittedURL = ref<string | null>(null)

const groups = computed(() => webhookEventGroups(t.value))
/** Whether an event chosen quotes a comment, without which the whole comment has nothing to say. */
const quotesComments = computed(() =>
  groups.value.some(
    (group) => group.quotesComments && group.events.some((event) => events.value.has(event.type))
  )
)

/**
 * Whether `text` is a web address at all. Which ones the server takes is its own rule: HTTPS, or
 * plain HTTP too where its operator allows private addresses, so it answers for the rest.
 */
function isWebAddress(text: string): boolean {
  const parsed = parseURL(text)
  return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && Boolean(parsed.host)
}
const urlError = computed(() => {
  const address = url.value.trim()
  if (urlChecked.value && !isWebAddress(address)) return t.value.webhookURLInvalid
  return address === submittedURL.value ? addressRefused : null
})
const eventsError = computed(() =>
  eventsChecked.value && events.value.size === 0 ? t.value.webhookEventsRequired : null
)

function toggle(type: SubscribableWebhookEvent, on: boolean) {
  const next = new Set(events.value)
  if (on) next.add(type)
  else next.delete(type)
  events.value = next
}

function submit() {
  urlChecked.value = true
  eventsChecked.value = true
  const address = url.value.trim()
  if (!isWebAddress(address)) {
    document.getElementById(`${id}-url`)?.focus()
    return
  }
  if (eventsError.value) {
    document.getElementById(`${id}-events`)?.querySelector('button')?.focus()
    return
  }
  submittedURL.value = address
  const input = {
    url: address,
    description: description.value.trim(),
    events: [...events.value],
    includeCommentText: includeCommentText.value
  }
  if (!endpoint) {
    emit('create', input)
    return
  }
  emit('update', enabled.value === wasEnabled ? input : { ...input, enabled: enabled.value })
}
</script>

<template>
  <form :class="[ui.stack(), '@container/webhook-form']" novalidate @submit.prevent="submit">
    <AppFormField
      :id="`${id}-url`"
      :label="t.webhookURL"
      :hint="t.webhookURLHint"
      :error="urlError"
    >
      <template #default="{ id: fieldId, invalid, describedBy }">
        <AppInput
          :id="fieldId"
          v-model="url"
          type="url"
          dir="ltr"
          autocomplete="off"
          placeholder="https://"
          :disabled="busy"
          :aria-invalid="invalid || undefined"
          :aria-describedby="describedBy"
        />
      </template>
    </AppFormField>
    <AppFormField :label="t.webhookDescription" :hint="t.webhookDescriptionHint">
      <template #default="{ id: fieldId, describedBy }">
        <AppInput
          :id="fieldId"
          v-model="description"
          :maxlength="DESCRIPTION_MAX_LENGTH"
          :disabled="busy"
          :aria-describedby="describedBy"
        />
      </template>
    </AppFormField>
    <AppFormField :label="t.webhookEvents" :label-for="false" :error="eventsError">
      <template #default="{ labelId, describedBy }">
        <div
          :id="`${id}-events`"
          role="group"
          :aria-labelledby="labelId"
          :aria-describedby="describedBy"
          :class="ui.eventGroups()"
        >
          <div
            v-for="(group, groupIndex) in groups"
            :key="group.label"
            role="group"
            :aria-labelledby="`${id}-group-${groupIndex}`"
            :class="ui.eventGroup()"
          >
            <p :id="`${id}-group-${groupIndex}`" :class="ui.eventGroupTitle()">
              {{ group.label }}
            </p>
            <label v-for="event in group.events" :key="event.type" :class="ui.eventChoice()">
              <AppCheckbox
                :model-value="events.has(event.type)"
                :disabled="busy"
                :ariaLabelledby="`${id}-${event.type}`"
                @update:model-value="(on) => toggle(event.type, on)"
              />
              <span :id="`${id}-${event.type}`">{{ event.label }}</span>
            </label>
            <label v-if="group.quotesComments" :class="ui.eventOption()">
              <AppCheckbox
                v-model="includeCommentText"
                :disabled="busy || !quotesComments"
                :ariaLabelledby="`${id}-comment-text`"
                :aria-describedby="`${id}-comment-text-hint`"
              />
              <span :class="ui.person()">
                <span :id="`${id}-comment-text`">{{ t.webhookIncludeCommentText }}</span>
                <span :id="`${id}-comment-text-hint`" :class="ui.personDetail()">
                  {{ t.webhookIncludeCommentTextHint }}
                </span>
              </span>
            </label>
          </div>
        </div>
      </template>
    </AppFormField>
    <div v-if="endpoint" :class="ui.switchRow()">
      <span :class="ui.person()">
        <span :class="ui.personName()">{{ t.webhookEnabled }}</span>
        <span :class="ui.personDetail()">{{ t.webhookEnabledHint }}</span>
      </span>
      <AppSwitch v-model="enabled" :label="t.webhookEnabled" />
    </div>
    <div :class="ui.formActions()">
      <AppButton variant="ghost" :disabled="busy" @click="emit('cancel')">
        {{ common.cancel }}
      </AppButton>
      <AppButton type="submit" color="primary" variant="solid" :loading="busy">
        {{ endpoint ? common.save : t.add }}
      </AppButton>
    </div>
  </form>
</template>
