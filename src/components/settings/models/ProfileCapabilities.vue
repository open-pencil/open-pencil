<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { AgentChoiceCategory } from '@/app/ai/agents/acp/options'
import {
  imageGenerationEnabled,
  setImageGenerationEnabled,
  type ImageGenerationAvailability
} from '@/app/ai/generation/chatgpt-image/availability'
import type { AIModelCapability, HarnessPermissionMode, ThinkingLevel } from '@/app/ai/models'
import type { AgentOptionControl } from '@/app/ai/models/settings/profile-editor/selection'
import { thinkingLevelOptions as buildThinkingLevelOptions } from '@/app/ai/models/thinking'
import { formatNumber } from '@/app/i18n/number'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import SettingsRow from '@/components/settings/layout/SettingsRow.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import ProviderSettingsField from '@/components/settings/provider/ProviderSettingsField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

/**
 * What a model can do and how it answers. A model the catalog knows shows its capabilities; one
 * it doesn't takes them from the person.
 */
const {
  detected,
  capabilities,
  outputTokens,
  thinking = false,
  agentOptions = [],
  agentOptionValue = () => '',
  acp = false,
  harness = false,
  imageGeneration = null
} = defineProps<{
  /** The catalog knows the model, so `capabilities` are its and not editable. */
  detected: boolean
  capabilities: AIModelCapability[]
  outputTokens: number
  /** The provider takes a thinking level. */
  thinking?: boolean
  /** The ACP agent's options for the model, such as its effort and mode; empty when it offers none. */
  agentOptions?: AgentOptionControl[]
  /** The value the profile names for one of the agent's options. */
  agentOptionValue?: (category: AgentChoiceCategory) => string
  /** The model runs through an ACP coding agent, which always has tools and sets its own limits. */
  acp?: boolean
  /**
   * The model runs through the Pi companion, which asks which tools it may use. Its turn is text
   * alone, so it has no image input to declare.
   */
  harness?: boolean
  /** What the connection's ChatGPT sign-in allows; null until it is read. */
  imageGeneration?: ImageGenerationAvailability | null
}>()
const tools = defineModel<boolean>('tools', { required: true })
const vision = defineModel<boolean>('vision', { required: true })
const thinkingLevel = defineModel<ThinkingLevel>('thinkingLevel', { required: true })
const permissionMode = defineModel<HarnessPermissionMode>('permissionMode', { required: true })

const emit = defineEmits<{ agentOption: [category: AgentChoiceCategory, value: string] }>()

const ai = useMessages('ai')
const generation = useMessages('ai/image-generation')
const common = useMessages('common')
const thinkingLevelOptions = computed(() => buildThinkingLevelOptions(ai.value))
const permissionOptions = computed(() => [
  { value: 'allow-reads', label: ai.value.harnessPermissionReads },
  { value: 'allow-edits', label: ai.value.harnessPermissionEdits },
  { value: 'allow-all', label: ai.value.harnessPermissionAll }
])
const support = (capability: AIModelCapability) =>
  capabilities.includes(capability) ? common.value.supported : common.value.unsupported
/** What the row says about image generation; null until the sign-in is read. */
const imageGenerationNote = computed(() => {
  switch (imageGeneration) {
    case 'available':
      return imageGenerationEnabled.value ? generation.value.on : generation.value.off
    case 'paid-plan':
      return generation.value.paidPlan
    case 'signed-out':
      return generation.value.signedOut
    case 'unavailable':
      return generation.value.unavailable
    default:
      return null
  }
})
</script>

<template>
  <SettingsSection>
    <template #title>{{ ai.modelCapabilities }}</template>
    <template v-if="!harness" #description>{{
      acp
        ? ai.agentImageInputHint
        : detected
          ? ai.modelCapabilitiesDetected
          : ai.modelCapabilitiesManual
    }}</template>
    <SettingsGroup>
      <SettingsRow
        v-if="!acp && !harness"
        :as="detected ? 'div' : 'label'"
        :label="ai.modelCapabilityTools"
      >
        <span v-if="detected" class="text-xs text-surface">{{ support('tools') }}</span>
        <AppSwitch v-else v-model="tools" :label="ai.modelCapabilityTools" />
      </SettingsRow>
      <SettingsRow
        v-if="!harness"
        :as="detected ? 'div' : 'label'"
        :label="ai.modelCapabilityVision"
      >
        <span v-if="detected" class="text-xs text-surface">{{ support('vision') }}</span>
        <AppSwitch v-else v-model="vision" :label="ai.modelCapabilityVision" />
      </SettingsRow>
      <!-- A tool-access setting: it applies at once, so Save does not keep it nor Cancel drop it. -->
      <SettingsRow
        v-if="!acp && !harness"
        :label="ai.modelCapabilityImageGeneration"
        :description="imageGenerationNote ?? undefined"
      >
        <AppButton
          v-if="imageGeneration === 'available'"
          size="xs"
          variant="outline"
          @click="setImageGenerationEnabled(!imageGenerationEnabled)"
        >
          {{ imageGenerationEnabled ? generation.turnOff : generation.turnOn }}
        </AppButton>
      </SettingsRow>
      <SettingsRow v-if="!acp" :label="ai.outputLimit" :description="ai.outputLimitAutomatic">
        <span class="text-xs text-surface tabular-nums"
          >{{ formatNumber(outputTokens) }} {{ common.tokens }}</span
        >
      </SettingsRow>
    </SettingsGroup>
    <ProviderSettingsField
      v-if="thinking"
      v-slot="{ control }"
      :label="ai.thinkingLevel"
      :hint="ai.thinkingLevelDescription"
    >
      <AppSelect
        v-bind="control"
        v-model="thinkingLevel"
        :label="ai.thinkingLevel"
        :options="thinkingLevelOptions"
      />
    </ProviderSettingsField>
    <ProviderSettingsField
      v-for="option in agentOptions"
      :key="option.category"
      v-slot="{ control }"
      :label="option.label"
      :hint="option.category === 'thought_level' ? ai.thinkingLevelDescription : undefined"
    >
      <AppSelect
        v-bind="control"
        :model-value="agentOptionValue(option.category)"
        :label="option.label"
        :options="option.options"
        :data-test-id="`profile-agent-option-${option.category}`"
        @update:model-value="emit('agentOption', option.category, $event)"
      />
    </ProviderSettingsField>
    <ProviderSettingsField v-if="harness" v-slot="{ control }" :label="ai.harnessToolPermissions">
      <AppSelect
        v-bind="control"
        v-model="permissionMode"
        :label="ai.harnessToolPermissions"
        :options="permissionOptions"
      />
    </ProviderSettingsField>
  </SettingsSection>
</template>
