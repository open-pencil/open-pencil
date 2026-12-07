import { setImageGenerationProvider, type ImageGenerationProvider } from '@open-pencil/core/tools'

import {
  modelConnectionCredentialStore,
  resolveModelConnectionAPIKey
} from '@/app/ai/models/runtime'
import type { AIModelConnection } from '@/app/ai/models/types'
import {
  parseChatGPTCredential,
  type ChatGPTCredential
} from '@/app/ai/providers/chatgpt/credential'
import { chatGPTImageGeneration, imageGenerationFetch } from '@/app/ai/providers/chatgpt/images'

/** Reads a model connection's stored credential. */
export type ReadCredential = (connectionId: string) => Promise<string | null>

/** The stored sign-in of a ChatGPT connection; null for any other provider or without one. */
export async function chatGPTSignIn(
  connection: Pick<AIModelConnection, 'id' | 'providerID'>,
  readCredential: ReadCredential = resolveModelConnectionAPIKey
): Promise<ChatGPTCredential | null> {
  if (connection.providerID !== 'chatgpt') return null
  const stored = await readCredential(connection.id)
  return stored ? parseChatGPTCredential(stored) : null
}

/**
 * Where `generate_image_with_chatgpt` goes: the Design model's ChatGPT sign-in, when the Design model is a
 * ChatGPT model and its sign-in is still there; otherwise nowhere.
 */
export async function imageGenerationProvider(
  connection: Pick<AIModelConnection, 'id' | 'providerID'> | null,
  readCredential?: ReadCredential
): Promise<ImageGenerationProvider | null> {
  if (!connection) return null
  const credential = await chatGPTSignIn(connection, readCredential)
  if (!credential) return null
  const store = modelConnectionCredentialStore(connection.id)
  return chatGPTImageGeneration(credential, { store, fetch: imageGenerationFetch() })
}

let refresh = 0

/**
 * Points `generate_image_with_chatgpt` at the provider for the Design model's connection. The
 * provider set before is cleared first, so no call spends the sign-in of a connection the person
 * has left while this one is read.
 */
export async function refreshImageGenerationProvider(
  connection: Pick<AIModelConnection, 'id' | 'providerID'> | null,
  readCredential?: ReadCredential
): Promise<void> {
  const current = ++refresh
  setImageGenerationProvider(null)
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
