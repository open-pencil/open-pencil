<script setup lang="ts">
import { computed } from 'vue'

import { agentModeKind } from '@/app/ai/agents/acp/modes'
import type { AgentChoiceCategory } from '@/app/ai/agents/acp/options'
import { useChatChoices } from '@/app/ai/chat/document'
import { chatAgentID } from '@/app/ai/chat/thinking'
import Tip from '@/components/ui/overlay/Tip.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import { chatAgentTheme, chatProfileTheme } from '../ui'
import ChatAgentModeIcon from './ChatAgentModeIcon.vue'

const { chatAgentChoices, chatAgentOptions, chooseAgentOption } = useChatChoices()

/**
 * How the Design agent works on the next message, such as Claude Code's Plan: the mode's icon and
 * name, as the agent names it, with the name folding away in a narrow row. A mode that runs
 * everything without asking shows in the warning colour; the menu lists the agent's modes with
 * their icons and descriptions.
 */
const { category } = defineProps<{ category: AgentChoiceCategory }>()

const profile = chatProfileTheme()
const ui = chatAgentTheme()
const offered = computed(() => chatAgentOptions.value?.[category] ?? null)
const options = computed(() =>
  (offered.value?.values ?? []).map((value) => ({
    value: value.id,
    label: value.name,
    description: value.description ?? '',
    kind: agentModeKind(chatAgentID.value, category, value.id)
  }))
)
/** The chat's choice, or the value the agent runs on while it names none. */
const selected = computed({
  get: () => chatAgentChoices.value[category] || offered.value?.current || '',
  set: (value: string) => chooseAgentOption(category, value)
})
const current = computed(() => options.value.find((option) => option.value === selected.value))
const selectedLabel = computed(() => current.value?.label ?? selected.value)
const label = computed(() => `${offered.value?.name ?? ''}: ${selectedLabel.value}`)
const risky = computed(() => current.value?.kind === 'never-asks')

function optionOf(value: string) {
  return options.value.find((option) => option.value === value)
}
</script>

<template>
  <!-- The tooltip wraps the select, so the select's trigger attributes reach the button. -->
  <Tip v-if="options.length > 0" :label="label">
    <AppSelect
      v-model="selected"
      :label="label"
      :options="options"
      :ui="{ content: ui.modeContent(), item: profile.item() }"
      data-test-id="chat-agent-mode"
    >
      <template #trigger>
        <button type="button" :class="ui.control()" :data-risky="risky || undefined">
          <ChatAgentModeIcon :kind="current?.kind ?? null" :class="ui.modeIcon({ risky })" />
          <span :class="ui.modeLabel({ risky })">{{ selectedLabel }}</span>
          <icon-lucide-chevron-down :class="ui.chevron()" aria-hidden="true" />
        </button>
      </template>
      <template #option="{ option }">
        <span :class="ui.modeOption()">
          <ChatAgentModeIcon
            :kind="optionOf(option.value)?.kind ?? null"
            :class="ui.modeOptionIcon({ risky: optionOf(option.value)?.kind === 'never-asks' })"
          />
          <span :class="profile.text()">
            <span :class="profile.name()">{{ option.label }}</span>
            <span v-if="optionOf(option.value)?.description" :class="ui.description()">
              {{ optionOf(option.value)?.description }}
            </span>
          </span>
        </span>
      </template>
    </AppSelect>
  </Tip>
</template>
