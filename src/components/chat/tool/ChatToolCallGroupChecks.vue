<script setup lang="ts">
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { ToolCallPart } from '@/app/ai/chat/tool-calls/display'
import ChatToolCallCard from '@/components/chat/tool/ChatToolCallCard.vue'
import { toolCallState } from '@/components/chat/tool/state'
import AppBadge from '@/components/ui/feedback/AppBadge.vue'
import { collapsibleContentMotion } from '@/theme/collapsible/collapsible'

import { chatToolGroupTheme } from './ui'

/**
 * Consecutive calls that only looked, such as inspecting layers, exporting them to check, or
 * reading files, folded into one quiet row that lists them when opened. `recovered`: the calls
 * that failed and the reply went on past.
 */
const { parts, undone, recovered } = defineProps<{
  parts: ToolCallPart[]
  undone?: ReadonlySet<string>
  recovered?: ReadonlySet<string>
}>()
const steps = useMessages('ai/steps')
const ui = chatToolGroupTheme()

const states = computed(() => parts.map(toolCallState))
const running = computed(() => states.value.includes('pending'))
/** A failure the reply has not gone on past shows on the row, as a call of its own would. */
const failed = computed(() =>
  parts.some((part, index) => states.value[index] === 'error' && !recovered?.has(part.toolCallId))
)
</script>

<template>
  <CollapsibleRoot :class="ui.root()" data-slot="chat-tool-checks">
    <CollapsibleTrigger :class="ui.trigger()">
      <icon-lucide-loader-circle
        v-if="running"
        :class="[ui.icon(), 'animate-spin motion-reduce:animate-none']"
        aria-hidden="true"
      />
      <icon-lucide-triangle-alert v-else-if="failed" :class="ui.failedIcon()" aria-hidden="true" />
      <icon-lucide-eye v-else :class="ui.icon()" aria-hidden="true" />
      <span :class="ui.names()">{{ running ? steps.checking : steps.checks }}</span>
      <AppBadge>{{ parts.length }}</AppBadge>
      <icon-lucide-chevron-down :class="ui.chevron()" aria-hidden="true" />
    </CollapsibleTrigger>
    <CollapsibleContent :class="collapsibleContentMotion">
      <div :class="ui.items()">
        <ChatToolCallCard
          v-for="part in parts"
          :key="part.toolCallId"
          :part="part"
          :undone="undone?.has(part.toolCallId)"
          :recovered="recovered?.has(part.toolCallId)"
        />
      </div>
    </CollapsibleContent>
  </CollapsibleRoot>
</template>
