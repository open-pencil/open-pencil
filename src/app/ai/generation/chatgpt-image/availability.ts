import { compact } from 'es-toolkit'
import { computed, type ComputedRef, type ShallowRef, shallowRef } from 'vue'

import { findModelConnectionForDraft, modelConnection } from '@/app/ai/models'
import type { AIModelConnection, AIModelProfile, AIModelProfileDraft } from '@/app/ai/models/types'
import { parseChatGPTCredential } from '@/app/ai/providers/chatgpt/credential'
import { FREE_PLAN } from '@/app/ai/providers/chatgpt/images'
import { isAIToolEnabled } from '@/app/ai/tools/catalog'
import { aiToolOverrides } from '@/app/ai/tools/preferences'

import { chatGPTSignIn, type ReadCredential } from './index'

export type ImageGenerationAvailability =
  /** Signed in to ChatGPT on a paid plan. */
  | 'available'
  /** Signed in on the Free plan. */
  | 'paid-plan'
  /** A ChatGPT connection without a sign-in. */
  | 'signed-out'
  /** Not a ChatGPT connection. */
  | 'unavailable'

/** What each ChatGPT connection's sign-in allows, by connection id. */
export const imageGenerationAvailability: ShallowRef<
  ReadonlyMap<string, ImageGenerationAvailability>
> = shallowRef(new Map())

/** One connection's state; a non-ChatGPT one is `unavailable` without a read. */
export async function imageGenerationAvailabilityOf(
  connection: Pick<AIModelConnection, 'id' | 'providerID'>,
  readCredential?: ReadCredential
): Promise<ImageGenerationAvailability> {
  if (connection.providerID !== 'chatgpt') return 'unavailable'
  const credential = await chatGPTSignIn(connection, readCredential)
  if (!credential) return 'signed-out'
  return credential.plan === FREE_PLAN ? 'paid-plan' : 'available'
}

let refresh = 0

/**
 * Reads every ChatGPT connection's sign-in and replaces the map. A connection whose sign-in
 * cannot be read is left out, as it leaves the tool unset up.
 */
export async function refreshImageGenerationAvailability(
  connections: readonly Pick<AIModelConnection, 'id' | 'providerID'>[],
  readCredential?: ReadCredential
): Promise<void> {
  const current = ++refresh
  const entries = await Promise.all(
    connections.map(async (connection) => {
      try {
        return [
          connection.id,
          await imageGenerationAvailabilityOf(connection, readCredential)
        ] as const
      } catch {
        // A locked or unavailable credential store leaves the entry out, and the views neutral.
        return null
      }
    })
  )
  // A later change may have finished first; its map stands.
  if (current === refresh) {
    imageGenerationAvailability.value = new Map(compact(entries))
  }
}

/**
 * The state of one connection: `unavailable` or `signed-out` at once where no read is
 * needed, null until read.
 */
export function imageGenerationState(
  connection: Pick<AIModelConnection, 'id' | 'providerID'> | null | undefined
): ImageGenerationAvailability | null {
  if (connection?.providerID !== 'chatgpt') return 'unavailable'
  // A connection chosen for a model that is not saved yet has nothing to read.
  if (connection.id === '') return 'signed-out'
  return imageGenerationAvailability.value.get(connection.id) ?? null
}

/**
 * The state of a model being edited. The sign-in in its key field decides first, as it is the one
 * Save stores; without one, the connection the model is saved on, which a new profile of the
 * same provider reuses.
 */
export function imageGenerationDraftState(
  draft: AIModelProfileDraft,
  keyInput: string
): ImageGenerationAvailability | null {
  if (draft.providerID !== 'chatgpt') return 'unavailable'
  const typed = parseChatGPTCredential(keyInput.trim())
  if (typed) return typed.plan === FREE_PLAN ? 'paid-plan' : 'available'
  const saved = findModelConnectionForDraft(draft)
  return saved ? imageGenerationState(saved) : 'signed-out'
}

/** Whether `generate_image_with_chatgpt` is turned on, wherever the person turned it on. */
export const imageGenerationEnabled: ComputedRef<boolean> = computed(() =>
  isAIToolEnabled('generate_image_with_chatgpt', aiToolOverrides.value)
)

export function setImageGenerationEnabled(enabled: boolean): void {
  aiToolOverrides.value = { ...aiToolOverrides.value, generate_image_with_chatgpt: enabled }
}

/** A profile generates with a paid sign-in and the tool turned on. */
export function profileGeneratesImages(profile: Pick<AIModelProfile, 'connectionId'>): boolean {
  return (
    imageGenerationEnabled.value &&
    imageGenerationState(modelConnection(profile.connectionId)) === 'available'
  )
}
