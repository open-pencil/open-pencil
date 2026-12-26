<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed, ref } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { AgentDetection } from '@/app/ai/agents/setup/detection'
import { modelProviderName } from '@/app/ai/models/provider-name'
import {
  ONBOARDING_AGENTS,
  ONBOARDING_API_PROVIDERS,
  ONBOARDING_MORE_API_PROVIDERS,
  ONBOARDING_SERVER_PROVIDER,
  ONBOARDING_SUBSCRIPTIONS,
  isDesktopOnlyProvider,
  type OnboardingAccess
} from '@/app/ai/models/settings/onboarding/plan'
import ProviderLogo from '@/components/settings/provider/ProviderLogo.vue'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'
import AppCheckboxCard from '@/components/ui/toggle/AppCheckboxCard.vue'
import theme from '@/theme/settings/ai-setup/access'

import AgentsUnavailableNotice from './AgentsUnavailableNotice.vue'

const {
  agentsAvailable,
  subscriptionsAvailable = agentsAvailable,
  detections = {}
} = defineProps<{
  agentsAvailable: boolean
  /** Subscription sign-in needs the desktop app but no host process. */
  subscriptionsAvailable?: boolean
  /** What setup found of each agent on this computer. */
  detections?: Partial<Record<OnboardingAccess, AgentDetection>>
}>()
const access = defineModel<OnboardingAccess[]>({ required: true })
const ai = useMessages('ai')
const styles = tv(theme)()
// Providers that answer no browser requests are offered where subscriptions are: the desktop app.
const moreProviders = computed(() =>
  ONBOARDING_MORE_API_PROVIDERS.filter(
    (provider) => subscriptionsAvailable || !isDesktopOnlyProvider(provider)
  )
)
const moreOpen = ref(
  ONBOARDING_MORE_API_PROVIDERS.some((provider) => access.value.includes(provider))
)

function detectionText(providerID: OnboardingAccess): string | undefined {
  const detection = detections[providerID]
  if (!detection) return undefined
  if (detection.state === 'checking') return ai.value.aiSetupAgentChecking
  if (detection.state === 'not-found') return ai.value.aiSetupDetectNotFound
  if (detection.state === 'signed-out') return ai.value.aiSetupDetectSignedOut
  if (detection.state === 'signed-in') {
    return detection.account
      ? ai.value.aiSetupDetectSignedInAs({ account: detection.account })
      : ai.value.aiSetupDetectSignedIn
  }
  return ai.value.aiSetupDetectFound
}

function toggle(providerID: OnboardingAccess, checked: boolean): void {
  access.value = checked
    ? [...access.value, providerID]
    : access.value.filter((candidate) => candidate !== providerID)
}
</script>

<template>
  <section :class="styles.group()">
    <h3 :class="styles.groupHeading()">{{ ai.aiSetupAccessAgents }}</h3>
    <template v-if="agentsAvailable">
      <p :class="styles.help()">{{ ai.aiSetupAccessAgentsDescription }}</p>
      <AppCheckboxCard
        v-for="agent in ONBOARDING_AGENTS"
        :key="agent"
        :label="modelProviderName(agent)"
        :description="detectionText(agent)"
        :data-detection="detections[agent]?.state"
        :model-value="access.includes(agent)"
        @update:model-value="toggle(agent, $event)"
      >
        <template #icon><ProviderLogo :provider="agent" /></template>
      </AppCheckboxCard>
    </template>
    <!-- Subscriptions need only the desktop app, so offering them means this is a desktop install. -->
    <AgentsUnavailableNotice v-else :sandboxed="subscriptionsAvailable" />
  </section>
  <section v-if="subscriptionsAvailable" :class="styles.group()">
    <h3 :class="styles.groupHeading()">{{ ai.aiSetupAccessSubscriptions }}</h3>
    <AppCheckboxCard
      v-for="subscription in ONBOARDING_SUBSCRIPTIONS"
      :key="subscription"
      :label="modelProviderName(subscription)"
      :description="ai.aiSetupAccessChatGPT"
      :model-value="access.includes(subscription)"
      @update:model-value="toggle(subscription, $event)"
    >
      <template #icon><ProviderLogo :provider="subscription" /></template>
    </AppCheckboxCard>
  </section>
  <section :class="styles.group()">
    <h3 :class="styles.groupHeading()">{{ ai.aiSetupAccessAPI }}</h3>
    <AppCheckboxCard
      v-for="provider in ONBOARDING_API_PROVIDERS"
      :key="provider"
      :label="modelProviderName(provider)"
      :model-value="access.includes(provider)"
      @update:model-value="toggle(provider, $event)"
    >
      <template #icon><ProviderLogo :provider="provider" /></template>
    </AppCheckboxCard>
    <AppCollapsible
      v-model:open="moreOpen"
      :label="ai.aiSetupAccessMore"
      :ui="{ trigger: styles.moreTrigger() }"
    >
      <div :class="styles.moreGroup()">
        <AppCheckboxCard
          v-for="provider in moreProviders"
          :key="provider"
          :label="modelProviderName(provider)"
          :model-value="access.includes(provider)"
          @update:model-value="toggle(provider, $event)"
        >
          <template #icon><ProviderLogo :provider="provider" /></template>
        </AppCheckboxCard>
      </div>
    </AppCollapsible>
  </section>
  <section :class="styles.group()">
    <AppCheckboxCard
      :label="ai.aiSetupAccessServer"
      :description="ai.aiSetupAccessServerDescription"
      :model-value="access.includes(ONBOARDING_SERVER_PROVIDER)"
      @update:model-value="toggle(ONBOARDING_SERVER_PROVIDER, $event)"
    >
      <template #icon><ProviderLogo :provider="ONBOARDING_SERVER_PROVIDER" /></template>
    </AppCheckboxCard>
  </section>
</template>
