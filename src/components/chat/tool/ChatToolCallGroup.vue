<script setup lang="ts">
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { toolDisplayName, type ToolCallPart } from '@/app/ai/chat/tool-calls/display'
import ChatToolCallCard from '@/components/chat/tool/ChatToolCallCard.vue'
import { toolCallState } from '@/components/chat/tool/state'
import AppBadge from '@/components/ui/feedback/AppBadge.vue'
import { collapsibleContentMotion } from '@/theme/collapsible/collapsible'

import { chatToolGroupTheme } from './ui'

/** Runs up to this long stay expanded; longer ones fold all but the latest call. */
const INLINE_CALLS = 3

/** `undone`: the calls whose edit the user undid. */
const { parts, undone } = defineProps<{ parts: ToolCallPart[]; undone?: ReadonlySet<string> }>()
const ai = useMessages('ai')
const ui = chatToolGroupTheme()

const earlier = computed(() => parts.slice(0, -1))
const latest = computed(() => parts.at(-1))
const failed = computed(
  () => earlier.value.filter((part) => toolCallState(part) === 'error').length
)
/** The earlier steps by name, one line that truncates; the badges carry the counts. */
const names = computed(() => earlier.value.map(toolDisplayName).join(' · '))
const label = computed(() => {
  const steps = ai.value.toolSteps({ count: earlier.value.length })
  return failed.value ? `${steps} · ${ai.value.toolStepsFailed({ count: failed.value })}` : steps
})
</script>

<template>
  <div v-if="parts.length <= INLINE_CALLS" class="space-y-1.5">
    <ChatToolCallCard
      v-for="part in parts"
      :key="part.toolCallId"
      :part="part"
      :undone="undone?.has(part.toolCallId)"
    />
  </div>
  <div v-else class="space-y-1.5">
    <CollapsibleRoot :class="ui.root()" data-slot="chat-tool-group">
      <CollapsibleTrigger :class="ui.trigger()" :aria-label="label">
        <icon-lucide-list-checks :class="ui.icon()" aria-hidden="true" />
        <span :class="ui.names()" aria-hidden="true">{{ names }}</span>
        <AppBadge v-if="failed" :ui="{ base: ui.failed() }" aria-hidden="true">
          {{ ai.toolStepsFailed({ count: failed }) }}
        </AppBadge>
        <AppBadge aria-hidden="true">{{ earlier.length }}</AppBadge>
        <icon-lucide-chevron-down :class="ui.chevron()" aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent :class="collapsibleContentMotion">
        <div :class="ui.items()">
          <ChatToolCallCard
            v-for="part in earlier"
            :key="part.toolCallId"
            :part="part"
            :undone="undone?.has(part.toolCallId)"
          />
        </div>
      </CollapsibleContent>
    </CollapsibleRoot>
    <!-- One row follows the newest call, so its spinner keeps turning as calls start. -->
    <ChatToolCallCard
      v-if="latest"
      key="latest"
      :part="latest"
      :undone="undone?.has(latest.toolCallId)"
    />
  </div>
</template>
