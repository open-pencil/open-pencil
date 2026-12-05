<script setup lang="ts">
import { computed } from 'vue'

import type { DocumentKind } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'

import type { AgentActivity } from '@/app/ai/chat/activity'
import { DOCUMENT_KIND_ICONS } from '@/components/document/kinds'
import Tip from '@/components/ui/overlay/Tip.vue'
import { motionStyles } from '@/theme/motion/styles'

/**
 * A document tab's icon while its agent has something to show: the AI sparkle, pulsing, while it
 * works, which a tab still loading its document never shows, as that one spins; a badge on the
 * document's icon once it has news. The tab's own dot keeps saying whether the document is saved.
 */
const { activity, kind } = defineProps<{
  activity: AgentActivity
  /** The kind of the document, whose icon a badge marks. */
  kind?: DocumentKind
}>()

const ai = useMessages('ai')

const label = computed(() => {
  if (activity === 'needs-you') return ai.value.tabAgentNeedsYou
  if (activity === 'failed') return ai.value.tabAgentFailed
  if (activity === 'working') return ai.value.tabAgentWorking
  return ai.value.tabAgentFinished
})
</script>

<template>
  <Tip :label side="bottom">
    <span
      role="img"
      :aria-label="label"
      data-test-id="tabbar-agent"
      :data-activity="activity"
      class="relative flex size-3 shrink-0 items-center justify-center"
    >
      <icon-lucide-sparkles
        v-if="activity === 'working'"
        class="size-3 text-primary"
        :class="motionStyles.pulse"
      />
      <template v-else>
        <component :is="DOCUMENT_KIND_ICONS[kind]" v-if="kind" class="size-3 opacity-50" />
        <icon-lucide-file v-else class="size-3 opacity-50" />
        <span
          class="absolute -top-0.5 -inset-e-0.5 size-1.5 rounded-full"
          :class="activity === 'finished' ? 'bg-success' : 'bg-warning'"
        />
      </template>
    </span>
  </Tip>
</template>
