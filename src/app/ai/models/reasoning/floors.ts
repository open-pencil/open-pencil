import * as v from 'valibot'

import { AI_PROVIDERS, REASONING_EFFORTS } from '@open-pencil/core/constants'
import type { AIProviderID, ModelOption, ReasoningEffort } from '@open-pencil/core/constants'
import { DAY_MS, DEADLINE_MS } from '@open-pencil/std/timing'

import { modelOptionsSchema } from '@/app/ai/models/catalog/schema'
import { cachedChatGPTModels } from '@/app/ai/providers/chatgpt/catalog'
import { cachedRemoteJSON } from '@/app/cache/remote'

const openRouterModelSchema = v.looseObject({
  id: v.optional(v.unknown()),
  name: v.optional(v.unknown()),
  supported_parameters: v.optional(v.unknown()),
  context_length: v.optional(v.unknown()),
  architecture: v.nullish(v.looseObject({ input_modalities: v.optional(v.unknown()) })),
  top_provider: v.nullish(v.looseObject({ max_completion_tokens: v.optional(v.unknown()) })),
  reasoning: v.nullish(
    v.looseObject({
      mandatory: v.optional(v.unknown()),
      supported_efforts: v.optional(v.unknown())
    })
  )
})

type OpenRouterModel = v.InferOutput<typeof openRouterModelSchema>

// Entries are checked one by one in `fetchOpenRouterModels`, so one odd model keeps the rest.
const openRouterModelsResponseSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ data: v.optional(v.array(v.unknown())) })
)

const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models'
const OPENROUTER_MODELS_CACHE_KEY = 'openrouter/models-v2'
const OPENROUTER_MODELS_CACHE_TTL_MS = DAY_MS
// Runtime creation waits for the list, so a stalled request falls back to the curated models.
const OPENROUTER_MODELS_TIMEOUT_MS = DEADLINE_MS.request
function curatedProviderModels(providerID: AIProviderID) {
  return AI_PROVIDERS.find((provider) => provider.id === providerID)?.models ?? []
}

const curatedOpenRouterModels = curatedProviderModels('openrouter')

function isToolCapableOpenRouterModel(model: OpenRouterModel) {
  return Array.isArray(model.supported_parameters) && model.supported_parameters.includes('tools')
}

/**
 * Models that always reason reject `none`, so Off and lower levels use the lowest effort
 * OpenRouter lists. Without a list, `minimal` lets OpenRouter pick its nearest supported level.
 */
function minReasoningEffort(model: OpenRouterModel): ReasoningEffort | undefined {
  if (model.reasoning?.mandatory !== true) return undefined
  const supported = model.reasoning.supported_efforts
  if (!Array.isArray(supported)) return 'minimal'
  return REASONING_EFFORTS.find((effort) => supported.includes(effort)) ?? 'minimal'
}

export function normalizeOpenRouterModel(model: OpenRouterModel): ModelOption | null {
  if (!isToolCapableOpenRouterModel(model)) return null
  if (typeof model.id !== 'string' || !model.id) return null
  const inputModalities = model.architecture?.input_modalities
  const maxOutputTokens = model.top_provider?.max_completion_tokens
  const normalized: ModelOption = {
    id: model.id,
    name: typeof model.name === 'string' && model.name ? model.name : model.id,
    capabilities: [
      'tools',
      ...(Array.isArray(inputModalities) && inputModalities.includes('image')
        ? (['vision'] as const)
        : [])
    ]
  }
  if (typeof maxOutputTokens === 'number' && Number.isFinite(maxOutputTokens)) {
    normalized.recommendedMaxOutputTokens = Math.min(128_000, Math.max(1024, maxOutputTokens))
  }
  const context = model.context_length
  if (typeof context === 'number' && Number.isFinite(context) && context > 0) {
    normalized.contextWindow = context
  }
  const minEffort = minReasoningEffort(model)
  if (minEffort) normalized.minReasoningEffort = minEffort
  return normalized
}

async function fetchOpenRouterModels(fetcher: typeof fetch): Promise<ModelOption[]> {
  const response = await fetcher(OPENROUTER_MODELS_URL, {
    signal: AbortSignal.timeout(OPENROUTER_MODELS_TIMEOUT_MS)
  })
  if (!response.ok) throw new Error(`OpenRouter models request failed: ${response.status}`)
  const json = v.parse(openRouterModelsResponseSchema, await response.text())
  return (json.data ?? []).flatMap((entry) => {
    const model = v.is(openRouterModelSchema, entry) ? normalizeOpenRouterModel(entry) : null
    return model ? [model] : []
  })
}

const openRouterModels = cachedRemoteJSON<ModelOption[]>({
  key: OPENROUTER_MODELS_CACHE_KEY,
  schema: modelOptionsSchema,
  maxAgeMs: OPENROUTER_MODELS_CACHE_TTL_MS,
  load: async (fetcher) => {
    const models = await fetchOpenRouterModels(fetcher)
    return models.length ? models : null
  }
})

export async function listProviderModels(
  providerID: AIProviderID,
  fetcher?: typeof fetch
): Promise<ModelOption[]> {
  if (providerID === 'openrouter') {
    return (await openRouterModels.get(fetcher)) ?? curatedOpenRouterModels
  }
  // The picker fetches the account's list; a runtime reads that copy instead of asking again.
  if (providerID === 'chatgpt') {
    return (await cachedChatGPTModels()) ?? curatedProviderModels(providerID)
  }
  return curatedProviderModels(providerID)
}

export async function resolveProviderModel(
  providerID: AIProviderID,
  modelID: string,
  fetcher?: typeof fetch
): Promise<ModelOption | undefined> {
  const listed = (await listProviderModels(providerID, fetcher)).find(
    (model) => model.id === modelID
  )
  if (listed) return listed
  // A list cached before a model shipped lacks it, and a profile saved with a model the list
  // has since dropped keeps what that model accepts.
  const provider = AI_PROVIDERS.find((candidate) => candidate.id === providerID)
  return [...(provider?.models ?? []), ...(provider?.retiredModels ?? [])].find(
    (model) => model.id === modelID
  )
}

export function resetOpenRouterModelsForTests(): void {
  openRouterModels.reset()
}
