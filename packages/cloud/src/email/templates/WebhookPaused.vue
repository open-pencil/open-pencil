<script setup lang="ts">
import type { WebhookPausedPayload } from '../schema'
import BrandEmail from './BrandEmail.vue'
import EmailText from './EmailText.vue'
import { useEmailLocalization } from './localization'

/** To a workspace's admins: the server paused one of its webhooks, and why. */
const { payload } = defineProps<{ payload: WebhookPausedPayload }>()

const { t } = useEmailLocalization()
const words = { workspace: payload.workspaceName, url: payload.endpointURL }
</script>

<template>
  <BrandEmail
    :preview="t.webhookPausedPreview(words)"
    :heading="t.webhookPausedHeading"
    :action="{ label: t.webhookPausedAction, url: payload.manageURL }"
  >
    <EmailText>{{ t.webhookPaused(words) }}</EmailText>
    <EmailText>{{
      payload.reason === 'gone' ? t.webhookPausedGone : t.webhookPausedFailing
    }}</EmailText>
    <EmailText>{{ t.webhookPausedResume }}</EmailText>
  </BrandEmail>
</template>
