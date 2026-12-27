import { uniq } from 'es-toolkit'

import { AI_PROVIDERS } from '@open-pencil/core/constants'

import { isAgentProvider } from '@/app/ai/models/agent'
import { profileModelID } from '@/app/ai/models/language-model'
import type {
  AIModelConnection,
  AIModelProfile,
  AIModelProfileId,
  AIModelSettings
} from '@/app/ai/models/types'

import {
  isOnboardingAccess,
  ONBOARDING_SERVER_PROVIDER,
  type OnboardingAccess,
  type OnboardingPlan,
  type PlannedModel
} from './plan'

const DEFAULT_MAX_OUTPUT_TOKENS = 16_384
/** The profile a fresh install starts with before anything is configured. */
const PLACEHOLDER_PROFILE_ID = 'model-default'

/** Details entered while connecting; only a server needs an address and its own model ID. */
export interface OnboardingConnectionDetails {
  customBaseURL: string
  customModelID: string
}

export interface ApplyOnboardingInput {
  settings: AIModelSettings
  /** The final model for every role; a `null` design keeps the current design model. */
  plan: OnboardingPlan
  details: Partial<Record<OnboardingAccess, OnboardingConnectionDetails>>
  createId: () => string
}

export interface ApplyOnboardingResult {
  settings: AIModelSettings
  /** Connection used for each planned provider, so the caller can store its API key. */
  connectionIds: Partial<Record<OnboardingAccess, string>>
}

function recommendedMaxOutputTokens(providerID: string, modelID: string): number {
  const provider = AI_PROVIDERS.find((definition) => definition.id === providerID)
  const model = provider?.models.find((candidate) => candidate.id === modelID)
  return model?.recommendedMaxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS
}

function isPlaceholder(settings: AIModelSettings, profile: AIModelProfile): boolean {
  if (profile.id !== PLACEHOLDER_PROFILE_ID || profileModelID(profile)) return false
  const connection = settings.connections.find((candidate) => candidate.id === profile.connectionId)
  return connection?.providerID === ONBOARDING_SERVER_PROVIDER && !connection.customBaseURL
}

function isUnusedPlaceholder(settings: AIModelSettings, profile: AIModelProfile): boolean {
  return (
    isPlaceholder(settings, profile) && !Object.values(settings.assignments).includes(profile.id)
  )
}

/** True while the settings hold only the empty profile a fresh install starts with. */
export function isUnconfiguredModelSettings(settings: AIModelSettings): boolean {
  return settings.models.length === 1 && isPlaceholder(settings, settings.models[0])
}

/**
 * Clears a vision assignment the model settings would reject: vision needs a model that accepts
 * images, whether assigned directly or through the design model.
 */
function enforceRoleRules(settings: AIModelSettings): void {
  const assignment = settings.assignments.vision
  if (assignment === null) return
  const profileId = assignment === 'design' ? settings.assignments.design : assignment
  const profile = settings.models.find((candidate) => candidate.id === profileId)
  if (profile && !profile.capabilities.includes('vision')) settings.assignments.vision = null
}

function removeUnusedPlaceholder(settings: AIModelSettings): void {
  const placeholder = settings.models.find((profile) => isUnusedPlaceholder(settings, profile))
  if (!placeholder) return
  settings.models = settings.models.filter((profile) => profile !== placeholder)
  if (!settings.models.some((profile) => profile.connectionId === placeholder.connectionId)) {
    settings.connections = settings.connections.filter(
      (connection) => connection.id !== placeholder.connectionId
    )
  }
}

/**
 * Merges a confirmed onboarding plan into the current settings. Matching connections and
 * profiles are reused, and anything configured in the advanced settings is kept.
 */
export function applyOnboardingPlan({
  settings: current,
  plan,
  details,
  createId
}: ApplyOnboardingInput): ApplyOnboardingResult {
  const settings = structuredClone(current)
  const connectionIds: ApplyOnboardingResult['connectionIds'] = {}

  function connectionFor(providerID: OnboardingAccess): AIModelConnection {
    const customBaseURL = details[providerID]?.customBaseURL.trim() ?? ''
    const existing = settings.connections.find(
      (connection) =>
        connection.providerID === providerID && connection.customBaseURL === customBaseURL
    )
    const connection = existing ?? {
      id: `connection-${createId()}`,
      providerID,
      customBaseURL,
      customAPIType: 'completions' as const,
      credentialProfileId: ''
    }
    if (!existing) {
      connection.credentialProfileId = connection.id
      settings.connections.push(connection)
    }
    connectionIds[providerID] = connection.id
    return connection
  }

  /** An agent's profile takes the image input its agent reported, so one profile serves both roles. */
  function grantAgentCapabilities(profile: AIModelProfile, model: PlannedModel): void {
    profile.capabilities = uniq([...profile.capabilities, ...model.capabilities])
  }

  function profileFor(model: PlannedModel): AIModelProfileId | null {
    if (model.profileId) {
      const kept = settings.models.find((profile) => profile.id === model.profileId)
      if (!kept) return null
      if (isAgentProvider(model.providerID)) grantAgentCapabilities(kept, model)
      return kept.id
    }
    if (!isOnboardingAccess(model.providerID)) return null
    const connection = connectionFor(model.providerID)
    const customModelID = details[model.providerID]?.customModelID.trim() ?? ''
    const wanted = customModelID || model.modelID
    const agent = isAgentProvider(model.providerID)
    // Reuse only a profile that can do everything the plan relies on, or an agent's, which gains it.
    const existing = settings.models.find(
      (profile) =>
        profile.connectionId === connection.id &&
        profileModelID(profile) === wanted &&
        (agent ||
          model.capabilities.every((capability) => profile.capabilities.includes(capability)))
    )
    if (existing) {
      if (agent) grantAgentCapabilities(existing, model)
      return existing.id
    }
    const profile: AIModelProfile = {
      id: `model-${createId()}`,
      name: customModelID || model.name,
      connectionId: connection.id,
      modelID: model.modelID,
      customModelID,
      maxOutputTokens: recommendedMaxOutputTokens(model.providerID, model.modelID),
      thinkingLevel: 'default',
      capabilities: [...model.capabilities]
    }
    settings.models.push(profile)
    return profile.id
  }

  if (plan.design) {
    settings.assignments.design = profileFor(plan.design) ?? settings.assignments.design
  }
  for (const role of ['vision', 'review', 'fast'] as const) {
    const choice = plan[role]
    settings.assignments[role] =
      choice === null || choice === 'design' ? choice : profileFor(choice)
  }

  enforceRoleRules(settings)
  removeUnusedPlaceholder(settings)

  return { settings, connectionIds }
}
