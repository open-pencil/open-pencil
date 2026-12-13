<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { AgentModeKind } from '@/app/ai/agents/acp/modes'
import { useChatChoices } from '@/app/ai/chat/document'
import Tip from '@/components/ui/overlay/Tip.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import { chatAgentTheme, chatProfileTheme } from '../ui'
import ChatAgentModeIcon from './ChatAgentModeIcon.vue'

/**
 * The built-in chat's mode, shown as a coding agent's is: Build makes the changes asked for, and
 * Plan writes a plan as a spec on the canvas for the person to review and build.
 */
const { planMode } = useChatChoices()
const ai = useMessages('ai/plan')
const profile = chatProfileTheme()
const ui = chatAgentTheme()

type Mode = 'build' | 'plan'
const options = computed(() => [
  { value: 'build', label: ai.value.modeBuild, description: ai.value.modeBuildHint },
  { value: 'plan', label: ai.value.modePlan, description: ai.value.modePlanHint }
])
const selected = computed({
  get: (): Mode => (planMode.value ? 'plan' : 'build'),
  set: (value: string) => {
    planMode.value = value === 'plan'
  }
})
const selectedLabel = computed(() => (planMode.value ? ai.value.modePlan : ai.value.modeBuild))
const label = computed(() => `${ai.value.mode}: ${selectedLabel.value}`)

function optionOf(value: string) {
  return options.value.find((option) => option.value === value)
}
function kindOf(value: string): AgentModeKind {
  return value === 'plan' ? 'plan' : 'edits'
}
</script>

<template>
  <!-- The tooltip wraps the select, so the select's trigger attributes reach the button. -->
  <Tip :label="label">
    <AppSelect
      v-model="selected"
      :label="label"
      :options="options"
      :ui="{ content: ui.modeContent(), item: profile.item() }"
      data-test-id="chat-plan-mode"
    >
      <template #trigger>
        <button type="button" :class="ui.control()">
          <ChatAgentModeIcon :kind="kindOf(selected)" :class="ui.modeIcon()" />
          <span :class="ui.modeLabel()">{{ selectedLabel }}</span>
          <icon-lucide-chevron-down :class="ui.chevron()" aria-hidden="true" />
        </button>
      </template>
      <template #option="{ option }">
        <span :class="ui.modeOption()">
          <ChatAgentModeIcon :kind="kindOf(option.value)" :class="ui.modeOptionIcon()" />
          <span :class="profile.text()">
            <span :class="profile.name()">{{ option.label }}</span>
            <span :class="ui.description()">{{ optionOf(option.value)?.description }}</span>
          </span>
        </span>
      </template>
    </AppSelect>
  </Tip>
</template>
