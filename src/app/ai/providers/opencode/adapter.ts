import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { wrapLanguageModel } from 'ai'

import { profileModelID } from '@/app/ai/models/language-model'
import { toolImagesInUserMessage } from '@/app/ai/providers/tool-images'
import type { ModelProviderAdapter } from '@/app/ai/providers/types'
import { APP_VERSION } from '@/app/runtime/version'

import { OPENCODE_SESSION_HEADER, openCodeGoSessionID } from './session'

/** Chat Completions for every Go model; Console translates for models whose own API differs. */
export const OPENCODE_GO_BASE_URL = 'https://opencode.ai/inference/go/openai/v1'

/**
 * OpenCode Go accepts coding-agent traffic that names its own client and sends one stable session
 * ID per conversation (https://opencode.ai/docs/console/go/#where-can-i-use-it). A chat sends
 * its conversation's session with each request (`conversationHeaders`); a model's own session is
 * for requests outside a conversation, such as naming one.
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
        [OPENCODE_SESSION_HEADER]: openCodeGoSessionID()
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
