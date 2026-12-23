import type { LanguageModel } from 'ai'

import { AI_PROVIDERS } from '@open-pencil/core/constants'
import { MINUTE_MS } from '@open-pencil/std/timing'

import type { ModelConfig, ModelProviderRuntime } from '@/app/ai/providers/types'
import type { FetchFunction } from '@/app/http/types'
import { isTauri } from '@/app/tauri/env'
import { createTauriFetch } from '@/app/tauri/http'

export type { ModelConfig } from '@/app/ai/providers/types'

/**
 * The model a profile names: the ID typed in when there is one, else the one picked from a list.
 * Empty for an agent's profile that leaves the choice to the agent.
 */
export function profileModelID(profile: Pick<ModelConfig, 'modelID' | 'customModelID'>): string {
  return profile.customModelID.trim() || profile.modelID.trim()
}

/** The model a provider is asked for: a typed-in ID only where the provider takes one. */
export function resolveLanguageModelID(
  config: Pick<ModelConfig, 'providerID' | 'modelID' | 'customModelID'>
): string {
  const provider = AI_PROVIDERS.find((definition) => definition.id === config.providerID)
  return provider?.supportsCustomModel ? profileModelID(config) : config.modelID
}

/**
 * Reasoning models and local servers can spend over 30 seconds prefilling a large prompt or
 * image before they send the first SSE chunk. The proxy's default 30 s idle limit closes the
 * socket during that pause, so model requests use a limit that tolerates long prefills while
 * still bounding a truly stalled connection.
 */
export const MODEL_READ_TIMEOUT_MS = 10 * MINUTE_MS

function desktopFetch(): FetchFunction | undefined {
  return isTauri() ? createTauriFetch({ readTimeoutMs: MODEL_READ_TIMEOUT_MS }) : undefined
}

/**
 * `runtime.credentials` is the connection's store, for providers whose sign-in refreshes; a
 * `runtime.fetch`, such as Cloud's AI service's, replaces the desktop fetch. The provider SDKs
 * load with the first request, not with the editor.
 */
export async function createLanguageModel(
  config: ModelConfig,
  runtime: ModelProviderRuntime = {}
): Promise<LanguageModel> {
  const { modelProviderAdapter } = await import('@/app/ai/providers/registry')
  return modelProviderAdapter(config.providerID).create(config, {
    ...runtime,
    fetch: runtime.fetch ?? desktopFetch()
  })
}
