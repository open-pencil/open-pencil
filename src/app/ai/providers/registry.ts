import { createDeepSeek } from '@ai-sdk/deepseek'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { wrapLanguageModel } from 'ai'

import { providerKind } from '@open-pencil/core/constants'
import type { AIProviderID } from '@open-pencil/core/constants'

import { profileModelID } from '@/app/ai/models/language-model'
import { chatGPTAdapter } from '@/app/ai/providers/chatgpt/adapter'
import {
  createAnthropicCompatibleAdapter,
  createOpenAICompatibleAdapter
} from '@/app/ai/providers/compatible'
import { openCodeGoAdapter } from '@/app/ai/providers/opencode/adapter'
import { toolImagesInUserMessage } from '@/app/ai/providers/tool-images'
import type { ModelProviderAdapter } from '@/app/ai/providers/types'

type DirectProviderID = Exclude<AIProviderID, `acp:${string}` | `harness:${string}`>

const MODEL_PROVIDER_ADAPTERS = {
  openrouter: {
    create(config, runtime) {
      const provider = createOpenRouter({
        apiKey: config.apiKey,
        fetch: runtime.fetch,
        headers: {
          'X-OpenRouter-Title': 'OpenPencil',
          'HTTP-Referer': 'https://github.com/open-pencil/open-pencil'
        }
      })
      return provider(profileModelID(config))
    }
  },
  anthropic: createAnthropicCompatibleAdapter(),
  openai: createOpenAICompatibleAdapter(),
  chatgpt: chatGPTAdapter,
  google: {
    create(config, runtime) {
      return createGoogleGenerativeAI({ apiKey: config.apiKey, fetch: runtime.fetch })(
        config.modelID
      )
    }
  },
  deepseek: {
    create(config, runtime) {
      return createDeepSeek({ apiKey: config.apiKey, fetch: runtime.fetch })(config.modelID)
    }
  },
  zai: createAnthropicCompatibleAdapter({ baseURL: 'https://api.z.ai/api/anthropic' }),
  minimax: {
    create(config, runtime) {
      const provider = createOpenAICompatible({
        name: 'minimax',
        apiKey: config.apiKey,
        baseURL: 'https://api.minimax.io/v1',
        fetch: runtime.fetch,
        // MiniMax streams token counts only on request; compaction and usage records need them.
        includeUsage: true
      })
      return wrapLanguageModel({
        model: provider(profileModelID(config)),
        middleware: toolImagesInUserMessage
      })
    }
  },
  'opencode-go': openCodeGoAdapter,
  'openai-compatible': createOpenAICompatibleAdapter({
    baseURL: (config) => config.customBaseURL,
    mode: 'configurable'
  }),
  'anthropic-compatible': createAnthropicCompatibleAdapter({
    baseURL: (config) => config.customBaseURL
  }),
  // The base URL and the token-carrying fetch come from Cloud's AI service, not from settings.
  openpencil: createOpenAICompatibleAdapter({
    baseURL: (config) => config.customBaseURL,
    mode: 'chat'
  })
} satisfies Record<DirectProviderID, ModelProviderAdapter>

function isDirectProviderID(providerID: AIProviderID): providerID is DirectProviderID {
  return providerKind(providerID) === 'api'
}

export function modelProviderAdapter(providerID: AIProviderID): ModelProviderAdapter {
  if (!isDirectProviderID(providerID)) {
    throw new Error('ACP providers and Harness agents do not use direct API models')
  }
  return MODEL_PROVIDER_ADAPTERS[providerID]
}
