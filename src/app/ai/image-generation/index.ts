import { setImageGenerationProvider, type ImageGenerationProvider } from '@open-pencil/core/tools'

import {
  modelConnectionCredentialStore,
  resolveModelConnectionAPIKey
} from '@/app/ai/models/runtime'
import type { AIModelConnection } from '@/app/ai/models/types'
import { parseChatGPTCredential } from '@/app/ai/providers/chatgpt/credential'
import { chatGPTImageGeneration, imageGenerationFetch } from '@/app/ai/providers/chatgpt/images'

/**
 * Where `generate_image` goes: the Design model's ChatGPT sign-in, when the Design model is a
 * ChatGPT model and its sign-in is still there; otherwise nowhere.
 */
type ReadCredential = (connectionId: string) => Promise<string | null>

export async function imageGenerationProvider(
  connection: Pick<AIModelConnection, 'id' | 'providerID'> | null,
  readCredential: ReadCredential = resolveModelConnectionAPIKey
): Promise<ImageGenerationProvider | null> {
  if (connection?.providerID !== 'chatgpt') return null
  const stored = await readCredential(connection.id)
  const credential = stored ? parseChatGPTCredential(stored) : null
  if (!credential) return null
  const store = modelConnectionCredentialStore(connection.id)
  return chatGPTImageGeneration(credential, { store, fetch: imageGenerationFetch() })
}

let refresh = 0

/** Points `generate_image` at the provider for the Design model's connection. */
export async function refreshImageGenerationProvider(
  connection: Pick<AIModelConnection, 'id' | 'providerID'> | null,
  readCredential?: ReadCredential
): Promise<void> {
  const current = ++refresh
  const provider = await imageGenerationProvider(connection, readCredential).catch(
    (error: unknown) => {
      // A locked or unavailable credential store leaves the tool unset up, and the chat whole.
      console.warn('Could not read the ChatGPT sign-in for image generation', error)
      return null
    }
  )
  // A later change may have finished first; its provider stands.
  if (current === refresh) setImageGenerationProvider(provider)
}
