import type { AIProviderID } from '@open-pencil/core/constants'
import { randomHex } from '@open-pencil/std/random'

/** The header Go routes and caches a conversation's requests by. */
export const OPENCODE_SESSION_HEADER = 'x-opencode-session'

/** A Go session ID: the conversation's own when there is one, so a reopened chat keeps it. */
export function openCodeGoSessionID(conversationId?: string): string {
  const hex = conversationId?.replaceAll('-', '').toLowerCase()
  return `ses_${hex && /^[0-9a-f]+$/.test(hex) ? hex : randomHex(16)}`
}

/**
 * The headers that tie a request to its conversation, for providers that route or cache by one.
 * Kept apart from the adapter, so a chat reads it without loading the provider SDK.
 */
export function conversationHeaders(
  providerID: AIProviderID,
  conversationId: string | undefined
): Record<string, string> | undefined {
  if (providerID !== 'opencode-go' || !conversationId) return undefined
  return { [OPENCODE_SESSION_HEADER]: openCodeGoSessionID(conversationId) }
}
