<script setup lang="ts">
import { computed } from 'vue'

import { IS_TAURI, type AIProviderID } from '@open-pencil/core/constants'
import { useMessages } from '@open-pencil/vue/i18n'

import { aiModelSettings, modelConnection } from '@/app/ai/models'
import { modelProviderName } from '@/app/ai/models/provider-name'
import {
  ONBOARDING_AGENTS,
  ONBOARDING_API_PROVIDERS,
  ONBOARDING_MORE_API_PROVIDERS,
  ONBOARDING_SERVER_PROVIDER,
  ONBOARDING_SUBSCRIPTIONS,
  isDesktopOnlyProvider
} from '@/app/ai/models/settings/onboarding/plan'
import { OPENPENCIL_AI_PROVIDER } from '@/app/ai/providers/openpencil/provider'
import { cloudAIAvailable } from '@/app/cloud/integration'
import { canRunHostProcesses } from '@/app/tauri/capabilities'
import AgentsUnavailableNotice from '@/components/settings/ai-setup/AgentsUnavailableNotice.vue'
import SettingsSection from '@/components/settings/layout/SettingsSection.vue'
import ProviderLogo from '@/components/settings/provider/ProviderLogo.vue'
import AppBadge from '@/components/ui/feedback/AppBadge.vue'
import AppActionRow from '@/components/ui/list/AppActionRow.vue'

/**
 * What a new model runs on, chosen before its form, in guided setup's groups: coding agents and
 * subscriptions on the desktop, API accounts, servers, and Cloud's models while it offers them.
 */
const emit = defineEmits<{ choose: [providerID: AIProviderID] }>()
const ai = useMessages('ai')
const agentsAvailable = canRunHostProcesses()

/** Providers a model in the list already runs on; choosing one again adds another model. */
const setUp = computed(
  () =>
    new Set(
      aiModelSettings.value.models.flatMap(
        (model) => modelConnection(model.connectionId)?.providerID ?? []
      )
    )
)

interface Choice {
  id: AIProviderID
  description?: string
}

const groups = computed(() => {
  const groups: { key: string; title: string; description?: string; choices: Choice[] }[] = []
  // Agents run on this computer, which a sandboxed package cannot do.
  if (agentsAvailable) {
    groups.push({
      key: 'agents',
      title: ai.value.aiSetupAccessAgents,
      description: ai.value.aiSetupAccessAgentsDescription,
      choices: ONBOARDING_AGENTS.map((id) => ({ id }))
    })
  }
  // Subscriptions sign in through a local port, which any desktop install can open.
  if (IS_TAURI) {
    groups.push({
      key: 'subscriptions',
      title: ai.value.aiSetupAccessSubscriptions,
      choices: ONBOARDING_SUBSCRIPTIONS.map((id) => ({
        id,
        description: ai.value.aiSetupAccessChatGPT
      }))
    })
  }
  groups.push(
    {
      key: 'api',
      title: ai.value.aiSetupAccessAPI,
      choices: [...ONBOARDING_API_PROVIDERS, ...ONBOARDING_MORE_API_PROVIDERS]
        .filter((id) => IS_TAURI || !isDesktopOnlyProvider(id))
        .map((id) => ({ id }))
    },
    {
      key: 'servers',
      title: ai.value.aiSetupAccessServer,
      choices: [
        { id: ONBOARDING_SERVER_PROVIDER, description: ai.value.aiSetupAccessServerDescription },
        { id: 'anthropic-compatible' }
      ]
    }
  )
  if (cloudAIAvailable.value) {
    groups.push({
      key: 'cloud',
      title: modelProviderName(OPENPENCIL_AI_PROVIDER),
      choices: [{ id: OPENPENCIL_AI_PROVIDER }]
    })
  }
  return groups
})
</script>

<template>
  <div class="flex flex-col gap-6" data-test-id="settings-model-provider-chooser">
    <!-- As guided setup says it: agents need a desktop install that may start them. -->
    <SettingsSection v-if="!agentsAvailable">
      <template #title>{{ ai.aiSetupAccessAgents }}</template>
      <AgentsUnavailableNotice :sandboxed="IS_TAURI" />
    </SettingsSection>
    <SettingsSection v-for="group in groups" :key="group.key">
      <template #title>{{ group.title }}</template>
      <template v-if="group.description" #description>{{ group.description }}</template>
      <div class="flex flex-col gap-1.5">
        <AppActionRow
          v-for="choice in group.choices"
          :key="choice.id"
          :data-provider="choice.id"
          :data-set-up="setUp.has(choice.id) || undefined"
          @click="emit('choose', choice.id)"
        >
          <template #leading><ProviderLogo :provider="choice.id" /></template>
          {{ modelProviderName(choice.id) }}
          <template v-if="choice.description" #description>{{ choice.description }}</template>
          <template #trailing>
            <AppBadge v-if="setUp.has(choice.id)" :ui="{ base: 'bg-hover text-surface' }">{{
              ai.modelProviderSetUp
            }}</AppBadge>
            <icon-lucide-chevron-right data-direction="reading" class="size-3.5" />
          </template>
        </AppActionRow>
      </div>
    </SettingsSection>
  </div>
</template>
