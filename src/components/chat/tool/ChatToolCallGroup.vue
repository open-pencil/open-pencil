<script setup lang="ts">
import { CollapsibleContent, CollapsibleRoot, CollapsibleTrigger } from 'reka-ui'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { ToolCallPart } from '@/app/ai/chat/tool-calls/display'
import { toolStepRows, toolStepTitle, type ToolStepRow } from '@/app/ai/chat/tool-calls/step'
import ChatToolCallCard from '@/components/chat/tool/ChatToolCallCard.vue'
import ChatToolCallGroupChecks from '@/components/chat/tool/ChatToolCallGroupChecks.vue'
import { recoveredFailures } from '@/components/chat/tool/state'
import AppBadge from '@/components/ui/feedback/AppBadge.vue'
import { collapsibleContentMotion } from '@/theme/collapsible/collapsible'

import { chatToolGroupTheme } from './ui'

/** Runs up to this many rows stay expanded; longer ones fold all but the latest row. */
const INLINE_ROWS = 3

/**
 * `undone`: the calls whose edit the user undid. `followed`: the reply went on after the run, as
 * with text or another step, so a failure at its end did not end the reply.
 */
const {
  parts,
  undone,
  followed = false
} = defineProps<{ parts: ToolCallPart[]; undone?: ReadonlySet<string>; followed?: boolean }>()
const ai = useMessages('ai')
const steps = useMessages('ai/steps')
const ui = chatToolGroupTheme()

const rows = computed(() => toolStepRows(parts))
const recovered = computed(() => recoveredFailures(parts, followed))
const earlier = computed(() => rows.value.slice(0, -1))
const latest = computed(() => rows.value.at(-1))
const earlierCalls = computed(() =>
  earlier.value.reduce((count, row) => count + (row.kind === 'call' ? 1 : row.parts.length), 0)
)

function rowName(row: ToolStepRow): string {
  return row.kind === 'call' ? toolStepTitle(row.part, steps.value) : steps.value.checks
}

/** The earlier rows by name, one line that truncates; the badge carries the count. */
const names = computed(() => earlier.value.map(rowName).join(' · '))
const label = computed(() => ai.value.toolSteps({ count: earlierCalls.value }))

function rowKey(row: ToolStepRow): string {
  return row.kind === 'call' ? row.part.toolCallId : `checks-${row.parts[0]?.toolCallId}`
}
</script>

<template>
  <div v-if="rows.length <= INLINE_ROWS" class="space-y-1.5">
    <template v-for="row in rows" :key="rowKey(row)">
      <ChatToolCallCard
        v-if="row.kind === 'call'"
        :part="row.part"
        :undone="undone?.has(row.part.toolCallId)"
        :recovered="recovered.has(row.part.toolCallId)"
      />
      <ChatToolCallGroupChecks v-else :parts="row.parts" :undone :recovered />
    </template>
  </div>
  <div v-else class="space-y-1.5">
    <CollapsibleRoot :class="ui.root()" data-slot="chat-tool-group">
      <CollapsibleTrigger :class="ui.trigger()" :aria-label="label">
        <icon-lucide-list-checks :class="ui.icon()" aria-hidden="true" />
        <span :class="ui.names()" aria-hidden="true">{{ names }}</span>
        <AppBadge aria-hidden="true">{{ earlierCalls }}</AppBadge>
        <icon-lucide-chevron-down :class="ui.chevron()" aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent :class="collapsibleContentMotion">
        <div :class="ui.items()">
          <template v-for="row in earlier" :key="rowKey(row)">
            <ChatToolCallCard
              v-if="row.kind === 'call'"
              :part="row.part"
              :undone="undone?.has(row.part.toolCallId)"
              :recovered="recovered.has(row.part.toolCallId)"
            />
            <ChatToolCallGroupChecks v-else :parts="row.parts" :undone :recovered />
          </template>
        </div>
      </CollapsibleContent>
    </CollapsibleRoot>
    <!-- One row follows the newest call, so its spinner keeps turning as calls start. -->
    <ChatToolCallCard
      v-if="latest?.kind === 'call'"
      key="latest"
      :part="latest.part"
      :undone="undone?.has(latest.part.toolCallId)"
      :recovered="recovered.has(latest.part.toolCallId)"
    />
    <ChatToolCallGroupChecks
      v-else-if="latest"
      key="latest-checks"
      :parts="latest.parts"
      :undone
      :recovered
    />
  </div>
</template>
