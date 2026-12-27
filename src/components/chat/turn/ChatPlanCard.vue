<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { ChatReference } from '@/app/ai/chat/references/link'
import ChatReferenceChip from '@/components/chat/reference/ChatReferenceChip.vue'
import AppButton from '@/components/ui/button/AppButton.vue'

import { chatPlanTheme } from '../ui'

/**
 * The plan a Plan mode reply wrote, as a spec on the canvas. The person reviews it there, edits
 * it if they want, and Build sends it to the Design model as their message.
 */
const { specId, canBuild = false } = defineProps<{
  specId: string
  /** Whether the chat is ready to take a message. */
  canBuild?: boolean
}>()
const emit = defineEmits<{ build: [] }>()
const ai = useMessages('ai/plan')
const ui = chatPlanTheme()
const reference = computed<ChatReference>(() => ({
  kind: 'node',
  id: specId,
  label: ai.value.cardTitle
}))
</script>

<template>
  <section :class="ui.root()" data-test-id="chat-plan" :aria-label="ai.cardTitle">
    <header :class="ui.header()">
      <icon-lucide-list-checks :class="ui.icon()" aria-hidden="true" />
      {{ ai.cardTitle }}
    </header>
    <span :class="ui.spec()">
      <ChatReferenceChip :reference="reference" />
    </span>
    <div :class="ui.actions()">
      <AppButton size="xs" variant="ghost" :disabled="!canBuild" @click="emit('build')">
        <icon-lucide-hammer class="size-3" aria-hidden="true" />
        {{ ai.build }}
      </AppButton>
    </div>
  </section>
</template>
