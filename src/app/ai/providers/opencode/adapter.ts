import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { wrapLanguageModel } from 'ai'

import { randomHex } from '@open-pencil/std/random'

import { profileModelID } from '@/app/ai/models/language-model'
import { toolImagesInUserMessage } from '@/app/ai/providers/tool-images'
import type { ModelProviderAdapter } from '@/app/ai/providers/types'
import { APP_VERSION } from '@/app/runtime/version'

/** Chat Completions for every Go model; Console translates for models whose own API differs. */
export const OPENCODE_GO_BASE_URL = 'https://opencode.ai/inference/go/openai/v1'

/** The header Go routes and caches a conversation's requests by. */
export const OPENCODE_SESSION_HEADER = 'x-opencode-session'

/**
 * OpenCode Go accepts coding-agent traffic that names its own client and sends one stable session
 * ID per conversation (https://opencode.ai/docs/console/go/#where-can-i-use-it). A chat keeps its
 * model for the conversation, so each model gets its own session, as ChatGPT's prompt cache key.
 */
export const openCodeGoAdapter: ModelProviderAdapter = {
  create(config, runtime) {
    const provider = createOpenAICompatible({
      name: 'opencode-go',
      apiKey: config.apiKey,
      baseURL: OPENCODE_GO_BASE_URL,
      fetch: runtime.fetch,
      headers: {
        'User-Agent': `OpenPencil/${APP_VERSION}`,
        [OPENCODE_SESSION_HEADER]: `ses_${randomHex(16)}`
      },
      // Token counts stream only on request; compaction and usage records need them.
      includeUsage: true
    })
    return wrapLanguageModel({
      model: provider(profileModelID(config)),
      middleware: toolImagesInUserMessage
    })
  }
}
