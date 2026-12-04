import { uniq } from 'es-toolkit'
import { computed, reactive, ref, watch } from 'vue'

import { acpAgentFor } from '@open-pencil/core/constants'

import {
  codingAgentDetection,
  piDetection,
  type AgentDetection
} from '@/app/ai/agents/setup/detection'
import { useAgentSetup } from '@/app/ai/agents/setup/use'
import { refreshAIProviderStatus } from '@/app/ai/chat/storage'
import {
  aiModelSettings,
  modelSettingsSnapshot,
  replaceAIModelSettings,
  setModelConnectionAPIKey
} from '@/app/ai/models'
import type { SettingsSaveResult } from '@/app/settings/save-result'
import { canRunHostProcesses } from '@/app/tauri/capabilities'
import { isTauri } from '@/app/tauri/env'

import { applyOnboardingPlan } from './apply'
import { existingOnboardingConnection, useOnboardingConnections } from './connections'
import { currentOnboardingModels } from './current'
import { useAgentImageInput } from './images'
import {
  isOnboardingAccess,
  ONBOARDING_AGENTS,
  ONBOARDING_GOALS,
  planOnboarding,
  type OnboardingAccess,
  type OnboardingGoal,
  type OnboardingAnswers,
  type PlannedModel,
  uncoveredGoals,
  usableCurrentModels
} from './plan'
import { useOnboardingRoles } from './roles'
import { useOnboardingSignIn } from './sign-in'

export const AI_SETUP_STEPS = ['goals', 'access', 'connect', 'review'] as const
export type AISetupStep = (typeof AI_SETUP_STEPS)[number]

/** Starts from what is already configured, so running setup again adjusts instead of resets. */
function initialAnswers(): OnboardingAnswers {
  const access = aiModelSettings.value.connections
    .map((connection) => connection.providerID)
    .filter(isOnboardingAccess)
    .filter((providerID) => existingOnboardingConnection(providerID))
  return {
    goals: aiModelSettings.value.assignments.vision === null ? ['design'] : ['design', 'vision'],
    access: uniq(access),
    spending: 'existing'
  }
}

interface AIOnboardingOptions {
  /** Agents run as local processes, so only a desktop app that may spawn them offers them. */
  agentsAvailable?: boolean
  /** Subscription sign-in needs the desktop app but no host process. */
  subscriptionsAvailable?: boolean
}

export function useAIOnboarding({
  agentsAvailable = canRunHostProcesses(),
  subscriptionsAvailable = isTauri()
}: AIOnboardingOptions = {}) {
  const answers = reactive<OnboardingAnswers>(initialAnswers())
  // A configured model this app cannot run, such as an agent in a sandboxed package, does not
  // count: chat would refuse it, so setup must not finish on it.
  const current = usableCurrentModels(currentOnboardingModels(aiModelSettings.value), {
    agentsAvailable,
    subscriptionsAvailable
  })
  const configured = [current.design, current.vision, current.review, current.fast].filter(
    (model): model is PlannedModel => model !== null && model !== 'design'
  )
  const step = ref<AISetupStep>('goals')
  const busy = ref(false)
  const saveResult = ref<SettingsSaveResult | null>(null)

  const agents = useAgentSetup()
  // Whether the installed agents the person selected, or already uses, read images.
  const agentImages = useAgentImageInput(() =>
    agentsAvailable
      ? uniq([...answers.access, ...configured.map((model) => model.providerID)]).filter(
          (providerID) => agents.agentSetup(providerID).detected?.status === 'available'
        )
      : []
  )
  const availability = computed(() => ({
    agentsAvailable,
    subscriptionsAvailable,
    current,
    agentImages: agentImages.value
  }))
  const recommended = computed(() => planOnboarding(answers, availability.value))
  const roles = useOnboardingRoles(recommended, configured, agentImages)
  const { plan } = roles
  /** Requested goals nothing selected covers; setup offers OpenRouter for them. */
  const gaps = computed(() => uncoveredGoals(answers, availability.value))
  /** Setup can finish once there is a design model, planned or already configured. */
  const hasDesign = computed(() => recommended.value.design !== null || current.design !== null)

  function plannedModel(providerID: OnboardingAccess): PlannedModel | null {
    const { design, vision, review, fast } = recommended.value
    return (
      [design, vision, review, fast].find(
        (model): model is PlannedModel =>
          model !== null && model !== 'design' && model.providerID === providerID
      ) ?? null
    )
  }

  const connections = useOnboardingConnections({ plannedModel })
  const { connection, ready, markKeySaved } = connections
  const signIn = useOnboardingSignIn(connections)
  // Look for installed agents when they are offered and when they are about to be connected.
  watch(step, (current) => {
    if (current === 'access' || current === 'connect') void agents.refreshAgents()
  })

  /** What setup found of each agent on this computer, for the access step. */
  const detections = computed(() => {
    const found: Partial<Record<OnboardingAccess, AgentDetection>> = {}
    if (!agentsAvailable) return found
    for (const providerID of ONBOARDING_AGENTS) {
      const pi = agents.piSetup(providerID)
      const agent = acpAgentFor(providerID)
      if (pi) found[providerID] = piDetection(pi)
      else if (agent) found[providerID] = codingAgentDetection(agent, agents.agentSetup(providerID))
    }
    return found
  })

  const canContinue = computed(() => {
    if (step.value === 'goals') return answers.goals.length > 0
    if (step.value === 'connect') {
      return hasDesign.value && recommended.value.connections.every(ready)
    }
    return true
  })

  /** Keeps goals in their canonical order however they were picked. */
  function setGoal(goal: OnboardingGoal, wanted: boolean): void {
    answers.goals = ONBOARDING_GOALS.filter((candidate) =>
      candidate === goal ? wanted : answers.goals.includes(candidate)
    )
  }

  function next(): void {
    const index = AI_SETUP_STEPS.indexOf(step.value)
    if (canContinue.value && index < AI_SETUP_STEPS.length - 1) {
      step.value = AI_SETUP_STEPS[index + 1]
    }
  }

  /** Returns false on the first step, where going back leaves setup. */
  function back(): boolean {
    const index = AI_SETUP_STEPS.indexOf(step.value)
    if (index <= 0) return false
    step.value = AI_SETUP_STEPS[index - 1]
    return true
  }

  async function apply(): Promise<SettingsSaveResult> {
    if (busy.value) return 'failed'
    busy.value = true
    saveResult.value = null
    let persisted = false
    try {
      // Copied first: closing setup clears entered keys while the saves below are pending.
      const keys = plan.value.connections.map(
        (providerID) => [providerID, connection(providerID).apiKey.trim()] as const
      )
      const details = Object.fromEntries(
        plan.value.connections.map((providerID) => {
          const { customBaseURL, customModelID } = connection(providerID)
          return [providerID, { customBaseURL, customModelID }]
        })
      )
      const { settings, connectionIds } = applyOnboardingPlan({
        settings: modelSettingsSnapshot(),
        plan: plan.value,
        details,
        createId: () => crypto.randomUUID()
      })
      replaceAIModelSettings(settings)
      // Applying again is idempotent, so a retry after a credential failure adds nothing.
      persisted = true
      for (const [providerID, key] of keys) {
        const connectionId = connectionIds[providerID]
        if (!key || !connectionId) continue
        await setModelConnectionAPIKey(connectionId, key)
        connection(providerID).apiKey = ''
        markKeySaved(connectionId)
      }
      await refreshAIProviderStatus()
      saveResult.value = 'saved'
    } catch {
      saveResult.value = persisted ? 'partial' : 'failed'
    } finally {
      busy.value = false
    }
    return saveResult.value
  }

  return {
    agentsAvailable,
    subscriptionsAvailable,
    answers,
    step,
    recommended,
    plan,
    roles,
    gaps,
    hasDesign,
    busy,
    saveResult,
    canContinue,
    plannedModel,
    detections,
    ...connections,
    ...signIn,
    ...agents,
    setGoal,
    next,
    back,
    apply
  }
}
