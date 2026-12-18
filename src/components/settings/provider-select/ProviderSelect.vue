<script setup lang="ts">
import { promiseTimeout } from '@vueuse/core'
import { computed, onMounted, ref } from 'vue'

import {
  ACP_AGENTS,
  acpAgentFor,
  AI_PROVIDERS,
  IS_TAURI,
  type AIProviderID,
  providerKind
} from '@open-pencil/core/constants'
import { DEADLINE_MS } from '@open-pencil/std/timing'
import { useLocale, useMessages } from '@open-pencil/vue/i18n'

import { OPENPENCIL_AI_PROVIDER } from '@/app/ai/providers/openpencil/provider'
import { automationHTTPURL } from '@/app/automation/mcp/health'
import { cloudAIAvailable } from '@/app/cloud/integration'
import { canRunHostProcesses } from '@/app/tauri/capabilities'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import type { AppSelectGroup } from '@/components/ui/select/select'

const { locale } = useLocale()
const ai = useMessages('ai')
const mcpAvailable = ref(false)

async function checkMCPHealth(retries = 3, delayMs = 1000) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`${automationHTTPURL()}/health`, {
        signal: AbortSignal.timeout(DEADLINE_MS.probe)
      })
      if (res.ok) {
        mcpAvailable.value = true
        return
      }
    } catch (e) {
      console.error(
        '[MCP] health check failed (attempt',
        i + 1,
        '):',
        e instanceof Error ? e.message : e
      )
      if (i < retries - 1) await promiseTimeout(delayMs)
    }
  }
}

interface ProviderSelectProps {
  allowAgents?: boolean
  ui?: {
    trigger?: string
    content?: string
    item?: string
    label?: string
    separator?: string
  }
}

const { allowAgents = true, ui } = defineProps<ProviderSelectProps>()

// Agents run as local processes, and they reach the canvas through the MCP server.
const agentsAvailable = canRunHostProcesses()

if (agentsAvailable) {
  onMounted(() => {
    void checkMCPHealth()
  })
}

const acpAgents = computed(() =>
  allowAgents && agentsAvailable && mcpAvailable.value ? ACP_AGENTS : []
)

const providerID = defineModel<AIProviderID>({ required: true })
const providerDef = computed(
  () => AI_PROVIDERS.find((provider) => provider.id === providerID.value) ?? AI_PROVIDERS[0]
)

const displayName = computed(() => {
  if (providerKind(providerID.value) === 'harness') return 'Pi'
  if (providerKind(providerID.value) === 'acp')
    return acpAgentFor(providerID.value)?.name ?? providerID.value
  return providerDef.value.name
})

const groups = computed(() => {
  const result: AppSelectGroup<AIProviderID>[] = []

  if (acpAgents.value.length) {
    result.push({
      label: ai.value.providerGroupAgents,
      options: acpAgents.value.map((agent) => ({
        value: `acp:${agent.id}`,
        label: agent.name
      }))
    })
  }

  result.push({
    label: acpAgents.value.length ? ai.value.providerGroupProviders : undefined,
    options: AI_PROVIDERS.filter(
      (provider) =>
        // Signing in returns to a port on this computer, which only the desktop app can open.
        // A provider that answers no browser requests is likewise the desktop app's.
        (IS_TAURI || (!provider.signInOnly && !provider.desktopOnly)) &&
        // Cloud's AI service is offered while the Home server has one, and kept when chosen.
        (provider.id !== OPENPENCIL_AI_PROVIDER ||
          cloudAIAvailable.value ||
          providerID.value === OPENPENCIL_AI_PROVIDER)
    )
      .sort((left, right) => left.name.localeCompare(right.name, locale.value))
      .map((provider) => ({
        value: provider.id,
        label: provider.name
      }))
  })

  return result
})
</script>

<template>
  <AppSelect v-model="providerID" :groups="groups" :placeholder="displayName" :ui="ui" />
</template>
